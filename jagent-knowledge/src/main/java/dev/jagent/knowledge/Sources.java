package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.net.URI;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;

import static dev.jagent.knowledge.Inputs.*;

/** All non-Git inputs are supplied by the signed-in human or a registered identity-bound reader. */
final class Sources {
    private static final Pattern SENSITIVE_FIELD = Pattern.compile(
            "(?i)password|passwd|secret|token|credential|api[_-]?key|cookie|authorization|密[码钥]|令牌");
    private static final Set<String> KINDS = Set.of("git", "github", "file", "web", "db", "api", "record", "message", "note");
    private static final List<String> GITHUB_FIELDS = List.of("id","number","title","state","name","tag_name",
            "sha","merged","merged_at","closed_at","published_at","updated_at","created_at","merge_commit_sha",
            "target_commitish","draft","prerelease","html_url","body");
    final GitSource git;
    final GitHubReader github;
    final LocalRecords local;
    final Map<String,RecordSource> connectors;

    Sources(Path workspace, Path program, Path cache, Map<String,RecordSource> connectors) {
        git = new GitSource(program, workspace, cache);
        github = new GitHubReader(cache, workspace);
        local = new LocalRecords(workspace);
        this.connectors = connectors;
    }

    static boolean repository(String kind) { return kind.equals("git") || kind.equals("github"); }

    static Snapshot.Origin origin(JsonNode request) {
        var kind = field(request, "kind", 20);
        require(KINDS.contains(kind), "未知的来源类型");
        String address = field(request, "address", 700);
        require(!TextIndex.sensitive(address) && address.chars().noneMatch(Character::isISOControl), "请移除凭据和控制字符");
        String branch = "";
        switch (kind) {
            case "github", "git" -> {
                address = kind.equals("github") ? GitHubReader.address(address) : GitSource.address(address);
                branch = field(request, "branch", 400);
                require(branch.chars().noneMatch(Character::isISOControl), "无效的 Git 分支");
            }
            case "db" -> branch = field(request, "table", 80);
            case "web", "api" -> {
                URI url;
                try { url = URI.create(address); }
                catch (IllegalArgumentException ex) { throw new IllegalStateException("请检查来源网址"); }
                require(Set.of("https","http").contains(Objects.toString(url.getScheme(), "")) && url.getHost() != null
                        && url.getUserInfo() == null && url.getQuery() == null && url.getFragment() == null,
                        "来源网址不能包含登录信息、参数或锚点");
            }
            case "message", "note" -> require(address.length() <= 160, "请缩短标题");
            default -> {}
        }
        return new Snapshot.Origin(kind, address, branch);
    }

    Snapshot collect(JsonNode request, Snapshot.Origin origin, Snapshot.Prior prior) throws Exception {
        var paths = strings(request, "paths", 120, 500);
        String pin = optional(request, "baseline", 64);
        String address = origin.address();
        return switch (origin.kind()) {
            case "git" -> git.load(origin, prior, paths, pin);
            case "github" -> github.load(origin, prior, paths, pin);
            case "file" -> {
                var file = local.file(address);
                String error = TextIndex.exclusion(address, Files.size(file));
                require(error.isEmpty(), error);
                byte[] bytes;
                try (var input = Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS)) {
                    bytes = input.readNBytes(TextIndex.MAX_FILE + 1);
                }
                require(bytes.length <= TextIndex.MAX_FILE, "文件超过 512 KiB");
                yield text(origin, prior, address, TextIndex.decode(bytes));
            }
            case "message", "note", "web" -> {
                String body = request.path("text").textValue();
                require(body != null && !body.isBlank() && body.length() <= 100000, "请选择要收录的文本，最多 10 万字");
                yield text(origin, prior, address, body);
            }
            case "db" -> {
                var fields = strings(request, "fields", 24, 80);
                var data = local.read(address, origin.branch(), fields);
                yield records(origin, prior, data.key(), data.rows(), fields, "sqlite");
            }
            case "api" -> {
                if (request.path("githubCli").asBoolean(false)) {
                    require(address.startsWith("https://api.github.com/repos/"), "GitHub CLI 只读取 api.github.com");
                    var response = github.record(address.substring("https://api.github.com/".length()));
                    String primary = response.has("id") ? "id" : "sha";
                    var selected = strings(request,"fields",24,80);
                    require(GITHUB_FIELDS.containsAll(selected), "请仅选择 GitHub 记录中的可用字段");
                    var limited = new LinkedHashSet<String>();
                    limited.add(primary);
                    if (selected.isEmpty()) {
                        limited.addAll(GITHUB_FIELDS);
                        limited.remove("body");
                    } else limited.addAll(selected);
                    yield records(origin, prior, primary, List.of(response), List.copyOf(limited), "github");
                }
                var data = ApiRecords.parse(request);
                String key = field(request,"key",80);
                var fields = strings(request,"fields",24,80);
                if (request.has("pointer")) {
                    String pointer = optional(request,"pointer",240);
                    var rows = ApiRecords.project(data,pointer,key,fields);
                    yield records(origin,prior,key,rows,fields,"mapping",pointer);
                }
                yield records(origin,prior,key,ApiRecords.rows(data),fields,"selection");
            }
            case "record" -> {
                var connector = connectors.get(address);
                require(connector != null && connector.allowed(), "此业务来源未获授权");
                var rows = connector.read();
                require(connector.allowed(), "读取期间授权已改变");
                yield records(origin, prior, connector.keyField(), rows, List.of(), "host");
            }
            default -> throw new IllegalStateException("来源不可用");
        };
    }

    private Snapshot text(Snapshot.Origin origin, Snapshot.Prior prior, String path, String body) {
        String reason = TextIndex.rejection(body);
        require(reason.isEmpty(), reason);
        var file = Snapshot.File.text(path, "", body);
        var result = new Snapshot(origin, prior, "{}", file.digest(), "", prior.snapshot() > 0 && prior.parser() != TextIndex.PARSER);
        result.add(file);
        return result;
    }

    private Snapshot records(Snapshot.Origin origin, Snapshot.Prior prior, String key, List<JsonNode> records,
                             List<String> fields, String method) throws Exception {
        return records(origin,prior,key,records,fields,method,null);
    }

    static boolean allowedField(String name) {
        return !SENSITIVE_FIELD.matcher(name).find();
    }

    private Snapshot records(Snapshot.Origin origin, Snapshot.Prior prior, String key, List<JsonNode> records,
                             List<String> fields, String method, String pointer) throws Exception {
        require(records.size() <= 500, "单次最多收录 500 条业务记录");
        require(!key.isBlank() && (fields.isEmpty() || fields.contains(key)), "请将主键加入可见字段");
        var files = new TreeMap<String,Snapshot.File>();
        for (var row : records) {
            checkCancelled();
            require(row.isObject() && (row.path(key).isTextual() || row.path(key).isIntegralNumber()), "每条记录都需要唯一主键");
            String pk = field(Json.object().put("key", row.path(key).asText()), "key", 160);
            require(pk.chars().noneMatch(Character::isISOControl), "记录主键无效");
            var safe = Json.object();
            var names = row.fieldNames();
            while (names.hasNext()) {
                String name = names.next();
                if (!fields.isEmpty() && !fields.contains(name)) continue;
                require(allowedField(name),
                        "请在数据源中移除敏感字段");
                if (row.path(name).isNull()) continue;
                require(row.path(name).isValueNode() && row.path(name).asText().length() <= 4096 && safe.size() < 40,
                        "仅收录有限的平铺字段，请先在来源中选择字段或注册适配器");
                safe.set(name, row.path(name));
            }
            String body = Json.write(safe);
            require(body.length() <= 5500 && TextIndex.rejection(body).isEmpty(), "记录包含疑似凭据或内容过长，请缩小可见范围");
            String path = key + "=" + pk;
            require(files.putIfAbsent(path, Snapshot.File.text(path,"", body)) == null, "存在重复主键，无法确认对象身份");
        }
        var scope = Json.object().put("method", method).put("key", key);
        scope.set("fields",tree(fields));
        if (pointer != null) scope.put("pointer",pointer);
        String pin = hash(Json.write(files.values().stream().map(Snapshot.File::digest).toList()));
        var next = new Snapshot(origin, prior, Json.write(scope), pin, "", prior.snapshot() > 0 && prior.parser() != TextIndex.PARSER);
        files.values().forEach(next::add);
        return next;
    }

    void check(Snapshot plan, JsonNode request) throws Exception {
        switch (plan.origin.kind()) {
            case "git" -> require(git.head(plan.origin).equals(plan.head), "远端分支已变化，请重新预览");
            case "github" -> github.recheck(plan);
            case "db", "record", "file", "api" -> {
                if (plan.origin.kind().equals("api") && !request.path("githubCli").asBoolean()) return;
                var fresh = collect(request, plan.origin, plan.prior);
                require(fresh.pin.equals(plan.pin) && fresh.scope.equals(plan.scope), "来源已变化，请重新预览");
            }
            default -> {}
        }
    }
}
