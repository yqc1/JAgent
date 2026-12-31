package dev.jagent.knowledge;

import dev.jagent.core.Json;

import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;

import static dev.jagent.knowledge.Inputs.*;

/** Uses only Git plumbing. Never checks out a tree, follows a submodule, or runs a repository script. */
final class GitSource {
    private static final Pattern OID = Pattern.compile("(?:[a-f0-9]{40}|[a-f0-9]{64})");
    private static final Pattern HOST = Pattern.compile("[a-zA-Z0-9][a-zA-Z0-9.-]{0,250}");
    private static final Pattern SCP = Pattern.compile("git@([a-zA-Z0-9.-]+):(.+)");
    private static final String WORKSPACE = "workspace";
    private final Path program;
    private final Path workspace;
    private final Path cache;

    GitSource(Path program, Path workspace, Path cache) {
        this.program = program;
        this.workspace = workspace;
        this.cache = cache;
    }

    static String address(String raw) {
        if (WORKSPACE.equals(raw)) return raw;
        var match = SCP.matcher(raw);
        if (match.matches()) raw = "ssh://git@" + match.group(1) + "/" + match.group(2);
        URI url;
        try { url = URI.create(raw); }
        catch (IllegalArgumentException e) { throw new IllegalStateException("请填写不带凭据的 HTTPS 或 SSH 仓库地址"); }
        boolean ssh = "ssh".equals(url.getScheme());
        require((ssh || "https".equals(url.getScheme())) && url.getHost() != null && HOST.matcher(url.getHost()).matches()
                && (url.getRawUserInfo() == null || (ssh && url.getRawUserInfo().equals("git")))
                && url.getQuery() == null && url.getFragment() == null && url.getPort() <= 65535
                && url.getRawPath().matches("/[\\p{L}\\p{N}._~+/-]+") && !url.getRawPath().contains("//")
                && Arrays.stream(url.getPath().split("/")).noneMatch(p -> p.equals(".") || p.equals("..")),
                "只接受不含令牌、密码或查询参数的 HTTPS / SSH Git 地址");
        String path = url.getRawPath().replaceFirst("/$", "");
        require(!path.isBlank(), "请填写完整的仓库路径");
        return url.getScheme() + "://" + (url.getRawUserInfo() == null ? "" : "git@")
                + url.getHost().toLowerCase(Locale.ROOT) + (url.getPort() < 0 ? "" : ":" + url.getPort()) + path;
    }

    record Branch(String name, String commit, boolean primary) {}

    List<Branch> branches(String address) throws Exception {
        var local = WORKSPACE.equals(address);
        if (local) require(Files.isDirectory(workspace.resolve(".git"), LinkOption.NOFOLLOW_LINKS),
                "当前工作区不是独立的 Git 工作树，请使用远端地址");
        String ref = "";
        Map<String, String> resolved = new TreeMap<>();
        String lines;
        if (local) {
            ref = command(workspace, "symbolic-ref", "-q", "HEAD").strip();
            lines = command(workspace, "for-each-ref", "--format=%(objectname)%09%(refname)", "refs/heads/");
        } else {
            lines = command(cache, "ls-remote", "--symref", "--", address, "HEAD", "refs/heads/*");
        }
        for (var line : lines.split("\n")) {
            String[] parts = line.strip().split("\t", 2);
            if (parts.length != 2) continue;
            if (parts[1].equals("HEAD") && parts[0].startsWith("ref: ")) ref = parts[0].substring(5);
            if (parts[1].startsWith("refs/heads/") && OID.matcher(parts[0]).matches()) {
                require(resolved.size() < 10000, "分支数量超过 10,000，请缩小仓库范围");
                resolved.put(parts[1], parts[0]);
            }
        }
        var result = new ArrayList<Branch>();
        for (var entry : resolved.entrySet())
            result.add(new Branch(entry.getKey().substring(11), entry.getValue(), entry.getKey().equals(ref)));
        result.sort(Comparator.comparing(Branch::primary).reversed());
        return result;
    }

    String head(Snapshot.Origin origin) throws Exception {
        return branches(origin.address()).stream().filter(b -> b.name().equals(origin.branch()))
                .map(Branch::commit).findFirst().orElseThrow(() -> new IllegalStateException(
                        "该分支已移除或不可见。已保留原有版本，请重新选择分支"));
    }

    Snapshot load(Snapshot.Origin origin, Snapshot.Prior prior, List<String> paths, String baseline) throws Exception {
        return load(origin, prior, paths, baseline, false);
    }

    Snapshot load(Snapshot.Origin origin, Snapshot.Prior prior, List<String> paths, String baseline, boolean directoryOnly) throws Exception {
        String head = head(origin);
        String pin = baseline.isBlank() ? head : baseline.toLowerCase(Locale.ROOT);
        require(OID.matcher(pin).matches() && (baseline.isBlank() || prior.snapshot() == 0),
                "首次初始化可选用该分支历史中的完整提交 ID");
        Path dir = workspace;
        if (!WORKSPACE.equals(origin.address())) {
            dir = cache.resolve(origin.key());
            if (!Files.exists(dir.resolve("HEAD"))) {
                var init = new ArrayList<>(List.of("init", "--bare", "--template="));
                if (head.length() == 64) init.add("--object-format=sha256");
                command(dir, init.toArray(String[]::new));
            }
            if (!head.equals(readPin(dir))) {
                command(dir, "fetch", "--filter=blob:none", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance",
                        "--no-write-fetch-head", "--force", "--", origin.address(), "refs/heads/" + origin.branch() + ":refs/heads/pinned");
            }
            require(command(dir, "rev-parse", "refs/heads/pinned").strip().equals(head),
                    "远端分支在读取期间发生变化，请重试");
        }
        if (!pin.equals(head)) require(ancestor(dir, pin, head), "该提交不在所选分支历史中");
        boolean rebuild = prior.snapshot() > 0 && (prior.parser() != TextIndex.PARSER ||
                !prior.pin().equals(pin) && !ancestor(dir, prior.pin(), pin));
        var scope = paths.stream().map(s -> s.replaceFirst("/+$", "")).sorted().distinct().toList();
        for (var path : scope)
            require(!path.isEmpty() && !path.startsWith("/") && !path.contains("\\") && !path.contains(".."),
                    "请使用仓库内的相对目录或文件名");
        var next = new Snapshot(origin, prior, Json.write(scope), pin, head, rebuild);
        if (prior.snapshot() > 0 && !rebuild && !prior.pin().equals(pin)) {
            var delta = command(dir, "diff-tree", "-r", "-z", "-M100%", "--no-textconv", "--no-ext-diff",
                    "--name-status", "--no-commit-id", prior.pin(), pin, "--").split("\0");
            for (int i = 0; i + 1 < delta.length;) {
                boolean rename = delta[i++].startsWith("R");
                String path = delta[i++];
                if (rename && i < delta.length) next.renames.put(delta[i++], path);
            }
        }
        if (directoryOnly) {
            for (var path : command(dir, "ls-tree", "-r", "-z", "--name-only", next.pin, "--").split("\0")) {
                if (!path.isEmpty() && TextIndex.exclusion(path, 1).isEmpty())
                    next.folders.merge(path.split("/",2)[0], 1, Integer::sum);
            }
        } else listFiles(dir, next, scope);
        return next;
    }

    private boolean ancestor(Path dir, String old, String current) throws Exception {
        return run(dir, List.of("merge-base", "--is-ancestor", old, current), new byte[0], 1024).exit == 0;
    }

    private record Entry(String path, String oid, int size) {}

    private String readPin(Path dir) throws Exception {
        var result = run(dir, List.of("rev-parse", "--verify", "--quiet", "refs/heads/pinned"), new byte[0], 128);
        return result.exit == 0 ? new String(result.output, StandardCharsets.US_ASCII).strip() : "";
    }

    private Map<String, Long> sizes(Path dir, Collection<String> objects) throws Exception {
        var sizes = new HashMap<String, Long>();
        byte[] request = (String.join("\n", objects) + "\n").getBytes(StandardCharsets.US_ASCII);
        var check = run(dir, List.of("cat-file", "--batch-check"), request, 1024 * 1024);
        require(check.exit == 0, "Git 文件列表校验失败");
        for (var line : new String(check.output, StandardCharsets.US_ASCII).split("\n")) {
            var parts = line.split(" ");
            if (parts.length == 3 && parts[1].equals("blob")) sizes.put(parts[0], Long.parseLong(parts[2]));
        }
        return sizes;
    }

    private void listFiles(Path dir, Snapshot next, List<String> selected) throws Exception {
        var rows = command(dir, "ls-tree", "-r", "-z", next.pin, "--").split("\0");
        var requested = new LinkedHashMap<String,String>();
        var load = new ArrayList<Entry>();
        long bytes = 0;
        var found = new HashSet<String>();
        for (String row : rows) {
            checkCancelled();
            if (row.isEmpty()) continue;
            int tab = row.indexOf('\t');
            require(tab > 0, "无法解析仓库清单");
            String[] info = row.substring(0, tab).strip().split("\\s+");
            String path = row.substring(tab + 1);
            String root = path.contains("/") ? path.substring(0, path.indexOf('/')) : path;
            next.folders.merge(root, 1, Integer::sum);
            boolean include = selected.isEmpty();
            for (String prefix : selected) {
                if (path.equals(prefix) || path.startsWith(prefix + "/")) {
                    include = true;
                    found.add(prefix);
                }
            }
            if (!include) continue;
            if (!(info[0].equals("100644") || info[0].equals("100755")) || !info[1].equals("blob")) {
                next.exclude(path, "符号链接或子模块");
                continue;
            }
            String reason = TextIndex.exclusion(path, 1);
            if (!reason.isEmpty()) { next.exclude(path, reason); continue; }
            var old = next.prior.files().get(path);
            if (!next.rebuild && old != null && info[2].equals(old.object())) next.add(old);
            else requested.put(path, info[2]);
            require(requested.size() <= 4000, "请按目录选择。单次最多 4,000 份文本");
        }
        require(next.prior.snapshot() > 0 && !next.rescope() || found.size() == selected.size(),
                "有目录或文件不在当前提交中，请检查路径");
        if (requested.isEmpty()) return;
        var ids = new LinkedHashSet<>(requested.values());
        var sizes = sizes(dir, ids);
        ids.removeAll(sizes.keySet());
        if (!ids.isEmpty() && !WORKSPACE.equals(next.origin.address())) {
            // Fetch only blobs selected by the user. A retry reuses already verified objects.
            var remaining = new ArrayList<>(ids);
            for (int i = 0; i < remaining.size(); i += 256) {
                var chunk = remaining.subList(i, Math.min(i + 256, remaining.size()));
                var body = (String.join("\n", chunk) + "\n").getBytes(StandardCharsets.US_ASCII);
                var fetch = run(dir, List.of("fetch", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance",
                        "--no-write-fetch-head", "--stdin", "--", next.origin.address()), body, 1024 * 1024);
                require(fetch.exit == 0, "拉取所选文件失败，请检查网络和 Git 服务器的部分克隆支持");
                sizes.putAll(sizes(dir, chunk));
            }
        }
        for (var file : requested.entrySet()) {
            Long size = sizes.get(file.getValue());
            require(size != null, "Git 文件不完整，请重试");
            String reason = TextIndex.exclusion(file.getKey(), size);
            if (!reason.isEmpty()) { next.exclude(file.getKey(), reason); continue; }
            bytes += size;
            require(bytes <= 40L * 1024 * 1024, "请按目录选择。单次最多 32 MiB 有效文本");
            load.add(new Entry(file.getKey(), file.getValue(), size.intValue()));
        }
        if (load.isEmpty()) return;
        var input = new StringBuilder();
        load.forEach(e -> input.append(e.oid).append('\n'));
        var result = run(dir, List.of("cat-file", "--batch"), input.toString().getBytes(StandardCharsets.US_ASCII),
                42 * 1024 * 1024);
        require(result.exit == 0, "读取 Git 文件失败，未改变当前版本");
        try (var stream = new ByteArrayInputStream(result.output)) {
            for (var entry : load) {
                checkCancelled();
                var header = (entry.oid + " blob " + entry.size + "\n").getBytes(StandardCharsets.US_ASCII);
                require(Arrays.equals(header, stream.readNBytes(header.length)), "Git 文件快照校验失败");
                var body = TextIndex.decode(stream.readNBytes(entry.size));
                require(stream.read() == '\n', "Git 快照不完整");
                String reason = TextIndex.rejection(body);
                if (!reason.isEmpty()) next.exclude(entry.path, reason);
                else next.add(Snapshot.File.text(entry.path, entry.oid, body));
            }
        }
    }

    private String command(Path dir, String... arguments) throws Exception {
        var result = run(dir, List.of(arguments), new byte[0], 16 * 1024 * 1024);
        if (result.exit != 0) {
            if (arguments[0].equals("symbolic-ref")) return "";
            throw new IllegalStateException("Git 读取失败。请检查网络、仓库地址、分支及系统 Git 身份，原索引未更改");
        }
        String text = TextIndex.decode(result.output);
        require(text != null, "Git 路径必须是 UTF-8 文本");
        return text;
    }

    private record Result(int exit, byte[] output) {}

    private Result run(Path dir, List<String> args, byte[] stdin, int limit) throws Exception {
        checkCancelled();
        require(program != null && program.isAbsolute() && Files.isRegularFile(program), "请先在本机安装 Git 并重新连接工作区");
        if (!Files.exists(dir)) Files.createDirectories(dir);
        require(!Files.isSymbolicLink(dir), "请检查本机知识库目录");
        var argv = new ArrayList<>(List.of(program.toString(), "--no-pager", "--no-replace-objects",
                "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "protocol.ssh.allow=always",
                "-c", "core.hooksPath=" + cache.resolve("no-hooks"), "-c", "core.fsmonitor=false",
                "-c", "http.version=HTTP/1.1", "-c", "http.followRedirects=false",
                "-c", "fetch.fsckObjects=true", "-c", "credential.interactive=false", "-c", "gc.auto=0"));
        argv.addAll(args);
        var builder = new ProcessBuilder(argv).directory(dir.toFile()).redirectError(ProcessBuilder.Redirect.DISCARD);
        var env = builder.environment();
        env.keySet().removeIf(k -> {
            String key = k.toUpperCase(Locale.ROOT);
            return key.startsWith("GIT_") || key.startsWith("JAGENT_") || key.endsWith("_API_KEY") || key.endsWith("_TOKEN");
        });
        env.put("GIT_TERMINAL_PROMPT", "0");
        env.put("GCM_INTERACTIVE", "Never");
        env.put("GIT_SSH_COMMAND", "ssh -oBatchMode=yes -oStrictHostKeyChecking=yes -oConnectTimeout=15");
        env.put("GIT_OPTIONAL_LOCKS", "0");
        env.put("GIT_NO_LAZY_FETCH", "1");
        var process = builder.start();
        FutureTask<byte[]> output = new FutureTask<>(() -> {
            try (var stream = process.getInputStream()) {
                byte[] data = stream.readNBytes(limit + 1);
                require(data.length <= limit, "Git 结果超过本机读取上限，请缩小范围");
                return data;
            }
        });
        Thread.startVirtualThread(output);
        try {
            try (var writer = process.getOutputStream()) { writer.write(stdin); }
            require(process.waitFor(120, TimeUnit.SECONDS), "Git 读取超时，已保留原版本");
            return new Result(process.exitValue(), output.get(10, TimeUnit.SECONDS));
        } catch (ExecutionException e) {
            if (e.getCause() instanceof IllegalStateException problem) throw problem;
            throw new IllegalStateException("Git 数据读取失败");
        } finally {
            if (process.isAlive()) {
                process.descendants().forEach(ProcessHandle::destroyForcibly);
                process.destroyForcibly();
            }
            output.cancel(true);
        }
    }
}
