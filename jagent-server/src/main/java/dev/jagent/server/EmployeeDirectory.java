package dev.jagent.server;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.*;
import dev.jagent.team.AutoTeam;

import java.io.IOException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/** One local profile, one roster. The tool and manual edits use the same optimistic revision. */
final class EmployeeDirectory {
    static final Set<String> MANAGEMENT = Set.of("create_employee", "list_employees");
    private static final int MAX_BYTES = 480 * 1024;
    private static final long MAX_REVISION = 9_007_199_254_740_991L;
    // Keep in sync with desktop/shared/employee-privacy.ts and hasLoginLink.
    private static final Pattern ACCOUNT = Pattern.compile("(?i)(?:[账帐][号户]|用户名|username|login)\\s*[:：=是为]\\s*\\S");
    private static final Pattern PASSWORD = Pattern.compile("(?i)密码|口令|验证码|密钥|password|passwd|\\bpwd\\b");
    private static final Pattern SECRET = Pattern.compile(
            "(?i)(?:\\b(?:sk-|gh[oprsu]_|github_pat_|Bearer\\s+)[\\w-]{16,}"
            + "|(?:密码|口令|验证码|密钥|令牌|(?:access|refresh|auth|session|id|api|bearer|csrf)?[-_]?token"
            + "|password|passwd|pwd|(?:api|private|secret|access)[-_ ]?key|client[-_]?secret)[\"'”]?\\s*[为是=：:]\\s*\\S)");
    private static final Pattern LOGIN_LINK = Pattern.compile(
            "(?i)(?:https?:)?//[^/\\s]*@|[?&#;](?:key|sig|sid|sso|jwt|sso[-_]?ticket|auth)(?:=|%|:)"
            + "|[?&#/;](?:j?session(?:[-_]?id)?|(?:api|access|private|secret)[-_]?key"
            + "|(?:refresh|access|auth|id|api|bearer|csrf|session)?[-_]?token|magic[-_]?link|password|passwd"
            + "|ticket|(?:oauth|auth)?[-_]?code|assertion|samlresponse|client[-_]?secret|signature|x-amz-signature)"
            + "(?:[=/:;?&#]|%|$)");
    private static final Pattern PERCENT = Pattern.compile("%[a-fA-F0-9]{2}");
    private final Path folder;
    private final Path file;

    record Employee(String id, String name, String duty, List<String> triggers, String rules, boolean active) {
        Employee {
            if (id == null || !UUID.fromString(id).toString().equals(id)) throw bad();
            name = label(name);
            if (name.matches("(?i)主\\s*agent|atlas") || name.matches(".*[，。；@、,;:：].*")) throw bad();
            if (duty == null || duty.isBlank() || duty.length() > 600 || rules == null || rules.length() > 1600
                    || triggers == null || triggers.size() > 8) throw bad();
            duty = trim(duty);
            rules = trim(rules);
            if (duty.isEmpty()) throw bad();
            triggers = triggers.stream().map(EmployeeDirectory::label).distinct().toList();
            if (Stream.concat(Stream.of(name, duty, rules), triggers.stream()).anyMatch(EmployeeDirectory::unsafe))
                throw new IllegalArgumentException("员工档案不能包含凭据或隐藏字符。");
            for (String trigger : triggers) {
                if (trigger.length() < 2 || trigger.startsWith("@") || trigger.matches(".*[、,，；;].*")
                        || trigger.matches("^(?:请)?(?:我(?:想要|想|要|需要))?(?:帮我|给我|替我)?(?:新建|创建|添加|建|生成)(?:一个|一位|个)?网页员工[。！! ]*$")) throw bad();
            }
        }

        boolean matches(AutoTeam.Employee assignment) {
            return active && id.equals(assignment.id()) && name.equals(assignment.name())
                    && (rules.isEmpty() ? duty : duty + "\n" + rules).equals(assignment.brief());
        }
    }

    record Snapshot(long revision, List<Employee> entries) {
        Snapshot {
            if (revision < 0 || revision > MAX_REVISION || entries == null || entries.size() > 500) throw bad();
            entries = List.copyOf(entries);
            Set<String> ids = new HashSet<>(), names = new HashSet<>(), triggers = new HashSet<>();
            for (var person : entries) {
                if (!ids.add(person.id()) || !names.add(person.name()))
                    throw new IllegalArgumentException("员工名称已存在，请改用其他名称。");
                for (String word : person.triggers()) if (!triggers.add(word.toLowerCase(Locale.ROOT)))
                    throw new IllegalArgumentException("接活关键词已被其他员工使用。");
            }
        }
    }

    EmployeeDirectory(Path storage, Path workspace) throws IOException {
        folder = storage.toRealPath();
        if (!Files.isDirectory(folder) || folder.startsWith(workspace.toRealPath()))
            throw new IllegalArgumentException("Store employee profiles outside the tool workspace");
        file = folder.resolve("employees.json");
    }

    private static boolean unsafe(String s) {
        s = s.replace("\u200d", "");
        for (String word : s.split("[\\s，。；、（）<>]+")) {
            if (word.chars().noneMatch(c -> "/?&#;".indexOf(c) >= 0)) continue;
            for (int level = 0; level < 3; level++) {
                if (LOGIN_LINK.matcher(word).find()) return true;
                if (!PERCENT.matcher(word).find()) break;
                try {
                    word = URLDecoder.decode(word.replace("+", "%2B"), StandardCharsets.UTF_8);
                } catch (IllegalArgumentException malformed) {
                    return true;
                }
            }
        }
        if (ACCOUNT.matcher(s).find() && PASSWORD.matcher(s).find()) return true;
        return SECRET.matcher(s).find() || s.codePoints().anyMatch(c -> Character.getType(c) == Character.FORMAT
                || (Character.isISOControl(c) && c != '\n' && c != '\t' && c != '\r'));
    }

    private static String label(String s) {
        if (s == null || s.isBlank() || s.length() > 40 || s.codePoints().anyMatch(
                c -> Character.isISOControl(c) || Character.getType(c) == Character.FORMAT)) throw bad();
        String name = trim(s);
        if (name.isEmpty()) throw bad();
        return name;
    }

    private static String trim(String value) {
        return value.replaceAll("^[\\s\\p{Z}\\uFEFF]+|[\\s\\p{Z}\\uFEFF]+$", "");
    }

    private static IllegalArgumentException bad() {
        return new IllegalArgumentException("请核对员工名称、职责、关键词与工作要求。");
    }

    Snapshot read() {
        try {
            if (!folder.equals(folder.toRealPath())) throw bad();
            if (Files.notExists(file, LinkOption.NOFOLLOW_LINKS)) return new Snapshot(0, List.of());
            if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS) || Files.size(file) > MAX_BYTES) throw bad();
            return parse(Json.parse(Files.readString(file)));
        } catch (Exception e) {
            throw new IllegalStateException("员工名册无法读取，已暂停修改。");
        }
    }

    static Snapshot parse(JsonNode value) {
        if (value == null || !value.isObject() || value.size() != 2 || !value.path("revision").isIntegralNumber()
                || !value.path("revision").canConvertToLong() || !value.path("entries").isArray()) throw bad();
        for (var e : value.get("entries")) {
            if (!e.isObject() || e.size() != 6 || !e.path("id").isTextual() || !e.path("name").isTextual()
                    || !e.path("duty").isTextual() || !e.path("active").isBoolean() || !e.path("rules").isTextual()
                    || !e.path("triggers").isArray() || e.path("triggers").valueStream().anyMatch(t -> !t.isTextual()))
                throw bad();
        }
        try {
            return Json.convert(value, Snapshot.class);
        } catch (RuntimeException invalid) {
            throw bad();
        }
    }

    Snapshot save(Snapshot proposed) throws IOException {
        return save(proposed, () -> {});
    }

    private synchronized Snapshot save(Snapshot proposed, Runnable check) throws IOException {
        check.run();
        if (!folder.equals(folder.toRealPath())) throw bad();
        try (var channel = FileChannel.open(folder.resolve("employees.lock"), StandardOpenOption.CREATE,
                StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
             var lock = channel.tryLock()) {
            if (lock == null || read().revision() != proposed.revision())
                throw new IllegalStateException("员工名册已更改，请刷新后再试。");
            check.run();
            var next = new Snapshot(Math.addExact(proposed.revision(), 1), proposed.entries());
            byte[] bytes = Json.write(next).getBytes(java.nio.charset.StandardCharsets.UTF_8);
            if (bytes.length > MAX_BYTES) throw bad();
            Path tmp = Files.createTempFile(folder, "employees-", ".tmp");
            try {
                Files.write(tmp, bytes);
                check.run();
                Files.move(tmp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                return next;
            } finally {
                Files.deleteIfExists(tmp);
            }
        }
    }

    void verify(List<AutoTeam.Employee> selected) {
        var current = read();
        for (var requested : selected) {
            if (current.entries().stream().noneMatch(e -> e.matches(requested)))
                throw new IllegalStateException("员工已修改、停用或不在当前名册，请重新核对。");
        }
    }

    List<Tool> tools() {
        var listing = new Tool.Spec("list_employees", "List this profile's employee names and active status when the user asks.",
                Json.parse("""
                {"type":"object","properties":{},"additionalProperties":false}
                """), Tool.Risk.READ);
        return List.of(new Create(), Tool.of(listing, (a,c) -> Json.write(read().entries().stream()
                .map(e -> Map.of("name", e.name(), "active", e.active())).toList())));
    }

    private final class Create implements Tool {
        private final Spec spec = new Spec("create_employee",
                "Create a named employee from the user's description. A human reviews the profile before saving. "
                + "The employee shares local workspace tools. This does not schedule background work or grant accounts. No secrets.",
                Json.parse("""
                {"type":"object","additionalProperties":false,"required":["name","duty","triggers"],"properties":{
                  "name":{"type":"string","description":"Short distinct name such as Git 日报助理. Up to 40 characters."},
                  "duty":{"type":"string","description":"One clear responsibility, up to 600 characters."},
                  "triggers":{"type":"array","items":{"type":"string"},"description":"0–8 distinct phrases, 2–40 characters each. Use one string per phrase without commas or separators. Empty for explicit mentions only."},
                  "rules":{"type":"string","description":"How to do the work, expected output and boundaries. Up to 1600 characters."}}}
                """), Risk.WRITE);

        @Override public Spec spec() { return spec; }

        @Override public Prepared prepare(JsonNode args) {
            var person = new Employee(UUID.randomUUID().toString(), args.path("name").textValue(),
                    args.path("duty").textValue(), args.path("triggers").valueStream().map(JsonNode::textValue).toList(),
                    args.path("rules").asText(""), true);
            var current = read();
            var rows = new ArrayList<>(current.entries());
            rows.add(person);
            var proposed = new Snapshot(current.revision(), rows);
            var preview = new Preview("创建员工 · " + person.name(), Long.toString(current.revision()), List.of(
                    new Change("员工名称", null, person.name()), new Change("日常职责", null, person.duty()),
                    new Change("接活关键词", null, person.triggers().isEmpty() ? "仅点名时参与" : String.join("、", person.triggers())),
                    new Change("工作要求", null, person.rules().isEmpty() ? "遵循当前任务要求" : person.rules())),
                    List.of("当前账号的员工名册", "保存后按职责参与，未设置后台定时任务。"));
            return new Prepared(preview, true, (a, ctx) -> {
                ctx.check();
                if (!"assistant".equals(ctx.path())) throw new IllegalStateException("Only the main agent can manage employees");
                save(proposed, ctx::check);
                return Json.write(Map.of("status", "created", "name", person.name(), "triggers", person.triggers(),
                        "scheduled", false));
            });
        }
        @Override public String invoke(JsonNode args, RunContext ctx) {
            throw new IllegalStateException("Employee creation requires explicit approval");
        }
    }
}
