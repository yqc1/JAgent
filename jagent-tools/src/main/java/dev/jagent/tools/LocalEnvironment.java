package dev.jagent.tools;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.*;
import java.io.IOException;
import java.nio.file.*;
import java.time.*;
import java.util.*;

/** Host-selected local binaries. The read operations never accept command text, paths or revision expressions. */
public final class LocalEnvironment {
    public static final Set<String> SHARED = Set.of("list_files", "search_files", "read_file", "write_file",
            "edit_file", "workspace_info", "git_log", "bash", "powershell");
    private final Path root;
    private final LocalPath folder;
    private final LocalPath git;
    private final Clock clock;
    private final List<Tool> terminals;

    public LocalEnvironment(Path workspace, Path git, Path bash, Path powershell) throws IOException {
        this(workspace, git, bash, powershell, Clock.systemDefaultZone());
    }

    LocalEnvironment(Path workspace, Path git, Path bash, Path powershell, Clock clock) throws IOException {
        folder = LocalPath.directory(workspace);
        root = folder.path();
        this.clock = Objects.requireNonNull(clock);
        this.git = git == null ? null : LocalPath.executable(git, root);
        var shells = new ArrayList<Tool>();
        var timeout = Duration.ofSeconds(60);
        if (bash != null) shells.add(new Terminal(root, bash, Terminal.Shell.BASH, timeout));
        if (powershell != null) shells.add(new Terminal(root, powershell, Terminal.Shell.POWERSHELL, timeout));
        terminals = List.copyOf(shells);
    }

    public List<Tool> tools() {
        var tools = new ArrayList<>(terminals);
        tools.add(Tool.of(new Tool.Spec("workspace_info",
                "Inspect current directory, OS, local date/time, repository availability and installed terminals. No environment secrets.",
                Json.parse("""
                {"type":"object","properties":{},"additionalProperties":false}
                """), Tool.Risk.READ), (args, ctx) -> Json.write(Map.of(
                "directory", root.toString(), "os", System.getProperty("os.name"),
                "localTime", ZonedDateTime.now(clock).toOffsetDateTime().toString(),
                "gitAvailable", git != null, "repository", repository(),
                "shells", terminals.stream().map(t -> t.spec().name()).toList()))));
        if (git != null) tools.add(Tool.of(new Tool.Spec("git_log",
                "Read the selected repository's HEAD history, newest first. Returns local commit dates, short hashes, authors and subjects. "
                + "Use today for a daily report. No remotes, emails or file contents.",
                Json.parse("""
                {"type":"object","additionalProperties":false,"properties":{
                  "period":{"type":"string","enum":["today","yesterday","week","recent"],"description":"Local calendar, week starts Monday. Default today."},
                  "limit":{"type":"integer","minimum":1,"maximum":50,"description":"Default 25."}}}
                """), Tool.Risk.READ), this::history));
        return List.copyOf(tools);
    }

    private boolean repository() throws IOException {
        folder.check();
        var dir = root.resolve(".git");
        // Never discover a parent repository, follow a gitfile to an unrelated folder or use an alternate store.
        if (!Files.isDirectory(dir, LinkOption.NOFOLLOW_LINKS) || !dir.equals(dir.toRealPath())) return false;
        for (String file : List.of("commondir", "objects/info/alternates", "objects/info/http-alternates"))
            if (Files.exists(dir.resolve(file), LinkOption.NOFOLLOW_LINKS)) return false;
        for (String file : List.of("HEAD", "config", "objects", "refs", "packed-refs")) {
            Path location = dir.resolve(file);
            if (Files.exists(location, LinkOption.NOFOLLOW_LINKS) && !location.equals(location.toRealPath())) return false;
        }
        return Files.isRegularFile(dir.resolve("HEAD"), LinkOption.NOFOLLOW_LINKS);
    }

    private String history(JsonNode args, RunContext ctx) throws Exception {
        var period = args.path("period").asText("today");
        int limit = args.path("limit").asInt(25);
        if (limit < 1 || limit > 50 || (args.has("limit") && !args.path("limit").canConvertToInt()))
            throw new IllegalArgumentException("Choose 1–50 commits");
        if (!repository()) throw new IOException("当前目录不是独立 Git 仓库。请用户点击工作目录，选择包含 .git 目录的项目根目录。不要向上搜索。");
        LocalDate today = LocalDate.now(clock);
        LocalDate start = switch (period) {
            case "today" -> today;
            case "yesterday" -> today.minusDays(1);
            case "week" -> today.with(DayOfWeek.MONDAY);
            case "recent" -> null;
            default -> throw new IllegalArgumentException("Unknown history period");
        };
        var end = "yesterday".equals(period) ? today : today.plusDays(1);
        git.check();
        var argv = new ArrayList<>(List.of(git.path().toString(), "--no-pager", "--no-optional-locks", "--no-replace-objects",
                "--git-dir=.git", "--work-tree=.", "-c", "core.fsmonitor=false", "-c", "log.showSignature=false",
                "-c", "log.mailmap=false", "-c", "core.hooksPath=/dev/null", "-c", "log.showRoot=false", "-c", "color.ui=false", "-c", "maintenance.auto=false", "-c", "gc.auto=0",
                "log", "--no-notes", "--no-decorate", "--no-patch", "--encoding=UTF-8", "-z",
                "--format=%h%x00%ct%x00%an%x00%s", "--max-count=" + (limit + 1)));
        if (start != null) {
            argv.add("--since-as-filter=@" + start.atStartOfDay(clock.getZone()).toEpochSecond());
            argv.add("--until=@" + (end.atStartOfDay(clock.getZone()).toEpochSecond() - 1));
        }
        argv.add("HEAD");
        argv.add("--");
        var settings = Map.of("GIT_CONFIG_NOSYSTEM", "1", "GIT_CONFIG_GLOBAL", "/dev/null",
                "GIT_ALLOW_PROTOCOL", "", "GIT_NO_LAZY_FETCH", "1", "GIT_ATTR_NOSYSTEM", "1");
        var result = LocalProcess.run(root, argv, "", settings, Duration.ofSeconds(15), 131072, ctx);
        if (result.exitCode() != 0)
            throw new IOException("无法读取本地 HEAD，请核对仓库权限、Git 版本及是否已有提交。不要修改 Git 安全设置。");
        var response = Json.object().put("period", period).put("localDate", today.toString())
                .put("zone", clock.getZone().getId()).put("truncated", result.truncated());
        var rows = response.putArray("commits");
        String[] fields = result.output().split("\0", -1);
        for (int i = 0; i + 4 < fields.length; i += 4) {
            if (rows.size() == limit) { response.put("truncated", true); break; }
            if (!fields[i].matches("[0-9a-f]{4,64}")) throw new IOException("Unexpected Git response");
            var date = Instant.ofEpochSecond(Long.parseLong(fields[i + 1])).atZone(clock.getZone());
            rows.addObject().put("id", fields[i]).put("date", date.toOffsetDateTime().toString())
                    .put("author", clean(fields[i + 2], 80)).put("subject", clean(fields[i + 3], 240));
            if (response.toString().length() > ctx.limits().toolResultChars()) {
                rows.remove(rows.size() - 1);
                response.put("truncated", true);
                break;
            }
        }
        return response.toString();
    }

    private static String clean(String s, int max) {
        var plain = s.replaceAll("[\\p{Cc}\\p{Cf}]", " ");
        return plain.codePointCount(0, plain.length()) <= max ? plain : plain.substring(0, plain.offsetByCodePoints(0, max)) + "…";
    }
}
