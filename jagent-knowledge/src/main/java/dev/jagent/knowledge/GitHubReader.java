package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;

import static dev.jagent.knowledge.Inputs.*;

/** Explicit alternative to native Git. Only fixed, read-only GitHub operations are exposed. */
final class GitHubReader {
    private static final Pattern REPO = Pattern.compile("https://github\\.com/([\\w.-]+)/([\\w.-]+)");
    private static final Pattern OBJECT = Pattern.compile("[a-f0-9]{40}");
    private final Path executable;
    private final Path home;

    GitHubReader(Path home, Path workspace) {
        this.home = home;
        String root = System.getenv("ProgramFiles");
        var paths = new ArrayList<Path>();
        String trusted = System.getProperty("jagent.knowledge.gh");
        if (trusted != null) paths.add(Path.of(trusted).normalize());
        if (root != null && System.getProperty("os.name").startsWith("Windows"))
            paths.add(Path.of(root, "GitHub CLI", "gh.exe"));
        else paths.addAll(List.of(Path.of("/usr/bin/gh"), Path.of("/usr/local/bin/gh"), Path.of("/opt/homebrew/bin/gh")));
        this.executable = paths.stream().filter(p -> p.isAbsolute() && !p.startsWith(workspace) && Files.isRegularFile(p))
                .findFirst().orElse(null);
    }

    boolean available() { return executable != null; }

    static String address(String raw) {
        String url = GitSource.address(raw).replaceFirst("\\.git$", "");
        require(REPO.matcher(url).matches(), "GitHub CLI 仅支持 https://github.com/所有者/仓库");
        return url;
    }

    record Repository(String id, String account, String login, List<GitSource.Branch> branches) {
        String head(String branch) {
            return branches.stream().filter(b -> b.name().equals(branch)).map(GitSource.Branch::commit).findFirst()
                    .orElseThrow(() -> new IllegalStateException("未找到此分支，请检查访问权限或重新选择分支"));
        }
    }

    private String repo(String address) { return address(address).substring("https://github.com/".length()); }

    private JsonNode graphql(String address, String fields, String cursor) throws Exception {
        var name = repo(address).split("/");
        var payload = Json.object();
        payload.put("query", "query($owner:String!,$name:String!" + (cursor == null ? "" : ",$cursor:String")
                + "){viewer{id login} repository(owner:$owner,name:$name){id " + fields + "}}");
        var variables = payload.putObject("variables").put("owner", name[0]).put("name", name[1]);
        if (cursor != null && !cursor.isEmpty()) variables.put("cursor", cursor);
        var response = call(List.of("graphql", "--input", "-"), Json.write(payload));
        require(!response.has("errors") && response.at("/data/repository/id").isTextual()
                && response.at("/data/viewer/id").isTextual(), "GitHub 未返回完整数据，请检查访问权限和请求限额");
        return response.path("data");
    }

    Repository discover(String address) throws Exception {
        String cursor = "";
        var branches = new ArrayList<GitSource.Branch>();
        Repository result = null;
        do {
            var data = graphql(address, """
                    defaultBranchRef{name}
                    refs(refPrefix:"refs/heads/",first:100,after:$cursor){
                      pageInfo{hasNextPage endCursor} nodes{name target{oid}}
                    }
                    """, cursor);
            var repo = data.path("repository");
            if (result == null) result = new Repository(repo.path("id").asText(), data.at("/viewer/id").asText(),
                    data.at("/viewer/login").asText(), branches);
            verify(data, result);
            for (var ref : repo.at("/refs/nodes")) {
                String name = ref.path("name").asText();
                String commit = ref.at("/target/oid").asText();
                require(!name.isEmpty() && OBJECT.matcher(commit).matches(), "GitHub 分支信息不完整");
                branches.add(new GitSource.Branch(name, commit, name.equals(repo.at("/defaultBranchRef/name").asText())));
            }
            boolean more = repo.at("/refs/pageInfo/hasNextPage").asBoolean();
            cursor = more ? repo.at("/refs/pageInfo/endCursor").asText() : "";
            require(!more || (!cursor.isEmpty() && branches.size() < 10000), "分支数量超过支持范围");
        } while (!cursor.isEmpty());
        branches.sort(Comparator.comparing(GitSource.Branch::primary).reversed());
        return result;
    }

    private void verify(JsonNode data, Repository expected) {
        require(data.at("/repository/id").asText().equals(expected.id)
                && data.at("/viewer/id").asText().equals(expected.account), "GitHub 账号或仓库身份已变更，请重新核对");
    }

    private void checkScope(Repository repository, String scope) {
        var original = Json.parse(scope);
        require(repository.id.equals(original.path("repo").asText()) && repository.account.equals(original.path("account").asText()),
                "仓库或 GitHub CLI 身份已改变，无法复用原有快照");
    }

    void recheck(Snapshot plan) throws Exception {
        var repository = discover(plan.origin.address());
        checkScope(repository, plan.scope);
        require(repository.head(plan.origin.branch()).equals(plan.head), "远端分支已经更新，请重新预览");
    }

    Snapshot load(Snapshot.Origin origin, Snapshot.Prior prior, List<String> paths, String baseline) throws Exception {
        return load(origin, prior, paths, baseline, false);
    }

    Snapshot load(Snapshot.Origin origin, Snapshot.Prior prior, List<String> paths, String baseline, boolean directoryOnly) throws Exception {
        var repository = discover(origin.address());
        if (prior.snapshot() > 0) checkScope(repository, prior.scope());
        String current = repository.head(origin.branch());
        String pin = baseline.isEmpty() ? current : baseline.toLowerCase(Locale.ROOT);
        require(OBJECT.matcher(pin).matches() && (prior.snapshot() == 0 || baseline.isEmpty()),
                "仅首次收录可选用所选分支上的完整历史提交 ID");
        String base = "repos/" + repo(origin.address());
        if (!pin.equals(current)) require(descends(base, pin, current), "该提交不在所选分支的历史中");
        boolean rebuild = prior.snapshot() > 0 && (prior.parser() != TextIndex.PARSER ||
                !prior.pin().equals(pin) && !descends(base, prior.pin(), pin));
        var selected = paths.stream().map(p -> p.replaceFirst("/+$", "")).sorted().distinct().toList();
        var scope = Json.object().put("repo", repository.id).put("account", repository.account).set("paths", tree(selected));
        var next = new Snapshot(origin, prior, Json.write(scope), pin, current, rebuild);
        var listing = call(List.of(base + "/git/trees/" + pin + "?recursive=1"), "");
        require(!listing.path("truncated").asBoolean(true) && listing.path("tree").isArray(),
                "GitHub 返回的目录不完整，请改用 Git 方式");
        var batch = new LinkedHashMap<String, List<String>>();
        var found = new HashSet<String>();
        long bytes = 0;
        int count = 0;
        for (var file : listing.path("tree")) {
            if (file.path("type").asText().equals("tree")) continue;
            String path = file.path("path").asText();
            String object = file.path("sha").asText();
            if (TextIndex.exclusion(path, 1).isEmpty()) next.folders.merge(path.split("/", 2)[0], 1, Integer::sum);
            if (directoryOnly) continue;
            boolean include = selected.isEmpty();
            for (String prefix : selected) if (path.equals(prefix) || path.startsWith(prefix + "/")) {
                include = true;
                found.add(prefix);
            }
            if (!include) continue;
            if (!file.path("mode").asText().matches("100(644|755)")) {
                next.exclude(path, "符号链接或子模块");
                continue;
            }
            long size = file.path("size").asLong(-1);
            String reason = TextIndex.exclusion(path, size);
            if (!reason.isEmpty()) { next.exclude(path, reason); continue; }
            var old = prior.files().get(path);
            if (!rebuild && old != null && old.object().equals(object)) { next.add(old); continue; }
            require(OBJECT.matcher(object).matches(), "GitHub 对象信息不完整");
            require(++count <= 4000 && (bytes += size) <= 40L * 1024 * 1024, "请缩小目录范围");
            batch.computeIfAbsent(object, unused -> new ArrayList<>()).add(path);
            if (batch.size() >= 32 || bytes - next.bytes > 1024 * 1024) read(next, repository, batch);
        }
        require(prior.snapshot() > 0 && !next.rescope() || found.size() == selected.size(), "所选路径在此提交中不存在");
        if (!batch.isEmpty()) read(next, repository, batch);
        var removed = new LinkedHashMap<String,Deque<String>>();
        for (var file : prior.files().values()) if (!next.files.containsKey(file.path()))
            removed.computeIfAbsent(file.object(), key -> new ArrayDeque<>()).add(file.path());
        for (var file : next.files.values()) {
            var from = removed.get(file.object());
            if (!prior.files().containsKey(file.path()) && from != null && !from.isEmpty())
                next.renames.put(file.path(), from.removeFirst());
        }
        return next;
    }

    private boolean descends(String base, String before, String after) throws Exception {
        String status = call(List.of(base + "/compare/" + before + "..." + after + "?per_page=1"), "").path("status").asText();
        return "ahead".equals(status) || "identical".equals(status);
    }

    private void read(Snapshot next, Repository repository, Map<String, List<String>> batch) throws Exception {
        var query = new StringBuilder();
        for (String oid : batch.keySet())
            query.append("b").append(oid).append(":object(oid:\"").append(oid)
                    .append("\"){... on Blob{oid isTruncated text}} ");
        var data = graphql(next.origin.address(), query.toString(), null);
        verify(data, repository);
        for (var entry : batch.entrySet()) {
            var file = data.path("repository").path("b" + entry.getKey());
            require(file.path("oid").asText().equals(entry.getKey()) && !file.path("isTruncated").asBoolean(true),
                    "GitHub 返回了截断的文件，已停止收录");
            String body = file.path("text").textValue();
            String reason = TextIndex.rejection(body);
            for (var path : entry.getValue()) {
                if (!reason.isEmpty()) next.exclude(path, reason);
                else next.add(Snapshot.File.text(path, entry.getKey(), body));
            }
        }
        batch.clear();
    }

    JsonNode record(String path) throws Exception {
        require(path.matches("repos/[\\w.-]+/[\\w.-]+/(?:pulls/\\d+|issues/\\d+|releases/(?:latest|\\d+)|commits/[a-fA-F0-9]{7,40})")
                && !path.contains("/../") && !path.contains("/./"), "请选择公开的 GitHub 议题、PR、发行版或提交 API 记录");
        return call(List.of(path), "");
    }

    private JsonNode call(List<String> arguments, String input) throws Exception {
        require(executable != null, "未找到 GitHub CLI，请改用本机 Git 或先登录系统安装的 gh");
        checkCancelled();
        Files.createDirectories(home);
        var args = new ArrayList<>(List.of(executable.toString(), "api", "--hostname", "github.com"));
        args.addAll(arguments);
        var builder = new ProcessBuilder(args).directory(home.toFile()).redirectError(ProcessBuilder.Redirect.DISCARD);
        var env = builder.environment();
        env.keySet().removeIf(k -> !k.toUpperCase(Locale.ROOT).matches(
                "HOME|SYSTEMROOT|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|LANG|XDG_CONFIG_HOME|DBUS_SESSION_BUS_ADDRESS|HTTPS_PROXY|NO_PROXY"));
        env.put("GH_PROMPT_DISABLED", "1");
        env.put("GH_NO_UPDATE_NOTIFIER", "1");
        env.put("GH_NO_EXTENSION_UPDATE_NOTIFIER", "1");
        env.put("GH_HOST", "github.com");
        env.put("NO_COLOR", "1");
        var child = builder.start();
        var response = new FutureTask<>(() -> {
            try (var stream = child.getInputStream()) { return stream.readNBytes(24 * 1024 * 1024 + 1); }
        });
        Thread.startVirtualThread(response);
        try {
            try (var writer = child.getOutputStream()) { writer.write(input.getBytes(StandardCharsets.UTF_8)); }
            require(child.waitFor(50, TimeUnit.SECONDS), "GitHub CLI 读取超时，请检查网络");
            require(child.exitValue() == 0, "GitHub CLI 读取失败，请检查本机 gh 登录身份、仓库权限、网络与请求限额");
            var bytes = response.get(5, TimeUnit.SECONDS);
            require(bytes.length <= 24 * 1024 * 1024, "GitHub 响应过大，请改用 Git 方式");
            return Json.parse(new String(bytes, StandardCharsets.UTF_8));
        } finally {
            if (child.isAlive()) child.destroyForcibly();
            response.cancel(true);
        }
    }
}
