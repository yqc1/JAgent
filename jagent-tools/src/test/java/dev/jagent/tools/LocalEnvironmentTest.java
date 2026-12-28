package dev.jagent.tools;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class LocalEnvironmentTest {
    @TempDir Path folder;
    static final boolean WINDOWS = System.getProperty("os.name").startsWith("Windows");

    private static Path find(String name) {
        for (String entry : System.getenv("PATH").split(java.io.File.pathSeparator)) {
            Path dir = Path.of(entry.replace("\"", ""));
            Path file = dir.resolve(name + (WINDOWS ? ".exe" : ""));
            if (dir.isAbsolute() && Files.isRegularFile(file) && Files.isExecutable(file)) return file;
        }
        return null;
    }

    private static Agent caller(List<Tool> tools, String name, String args) {
        return Agent.builder().tools(tools).model((r, out) -> r.messages().size() == 1
                ? Model.Reply.call("operation", name, args) : Model.Reply.text(r.messages().getLast().text())).build();
    }

    private static void git(Path bin, Path root, String date, String... args) throws Exception {
        var cmd = new ArrayList<>(List.of(bin.toString(), "-c", "user.name=Local Test", "-c",
                "user.email=offline@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=disabled"));
        cmd.addAll(List.of(args));
        var builder = new ProcessBuilder(cmd).directory(root.toFile()).redirectErrorStream(true);
        builder.environment().putAll(Map.of("GIT_AUTHOR_DATE", date, "GIT_COMMITTER_DATE", date,
                "GIT_CONFIG_NOSYSTEM", "1", "GIT_CONFIG_GLOBAL", "/dev/null"));
        builder.environment().keySet().removeIf(k -> Set.of("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE").contains(k));
        var p = builder.start();
        assertTrue(p.waitFor(10, TimeUnit.SECONDS));
        assertEquals(0, p.exitValue(), new String(p.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
    }

    @Test void localGitDaysStayInsideChosenFolderAndExposeOnlySummaries() throws Exception {
        var bin = find("git");
        assumeTrue(bin != null);
        var root = Files.createDirectory(folder.resolve("报告 项目"));
        var clock = Clock.fixed(Instant.parse("2026-04-03T01:00:00Z"), ZoneId.of("Asia/Shanghai"));
        var tools = new LocalEnvironment(root, bin, null, null, clock).tools();
        assertTrue(caller(tools, "git_log", "{}").run("log").requireText().contains("Git 仓库"));
        String before = "2026-04-02T23:59:59+08:00";
        git(bin, root, before, "init");
        git(bin, root, before, "commit", "--allow-empty", "-m", "昨天");
        git(bin, root, "2026-04-03T00:00:00+08:00", "commit", "--allow-empty", "-m", "今天", "-m", "private-body");
        var today = caller(tools, "git_log", "{}").run("show").requireText();
        assertEquals("今天", Json.parse(today).at("/commits/0/subject").asText(), today);
        assertFalse(today.contains("昨天") || today.contains("private-body") || today.contains("example.invalid"));
        String yesterday = caller(tools, "git_log", "{\"period\":\"yesterday\"}").run("show").requireText();
        assertEquals("昨天", Json.parse(yesterday).at("/commits/0/subject").asText(), yesterday);
        assertFalse(yesterday.contains("今天"));
        String recent = caller(tools, "git_log", "{\"period\":\"recent\",\"limit\":1}").run("show").requireText();
        assertTrue(Json.parse(recent).get("truncated").booleanValue());
        var sub = new LocalEnvironment(Files.createDirectory(root.resolve("child")), bin, null, null).tools();
        assertTrue(caller(sub, "git_log", "{}").run("show").requireText().contains("Git 仓库"));
        assertTrue(caller(tools, "git_log", "{\"limit\":-1}").run("no").requireText().startsWith("Tool failed"));
        assertTrue(caller(tools, "git_log", "{\"path\":\"..\"}").run("no").requireText().startsWith("Tool failed"));
    }

    private String terminal(Tool tool, String command, boolean yes) throws Exception {
        var args = Json.write(Map.of("command", command));
        var agent = caller(List.of(tool), tool.spec().name(), args);
        var ready = new CountDownLatch(1);
        var h = agent.start("do", RunOptions.defaults().withPolicy((p,t,a) -> Policy.Decision.ALLOW)
                .onEvent(e -> { if (e.type() == RunEvent.Type.APPROVAL_REQUESTED) ready.countDown(); }));
        assertTrue(ready.await(5, TimeUnit.SECONDS));
        var approval = h.approvals().getFirst();
        assertEquals(command, Json.parse(approval.arguments()).get("command").asText());
        assertEquals(folder.toRealPath().toString(), approval.preview().changes().getFirst().after());
        assertFalse(Files.exists(folder.resolve("approved.txt")));
        assertTrue(h.approve(approval.id(), yes));
        assertFalse(h.approve(approval.id(), true));
        return h.await().requireText();
    }

    private static JsonNode completed(String result) {
        var json = assertDoesNotThrow(() -> Json.parse(result), result);
        assertEquals(0, json.path("exitCode").asInt(-1), result);
        return json;
    }

    @Test void bashOnlyRunsApprovedTextAndHandlesUnicodeTimeoutAndOutput() throws Exception {
        var git = find("git");
        Path bash = WINDOWS && git != null ? git.getParent().resolve("../bin/bash.exe").normalize() : find("bash");
        assumeTrue(bash != null && Files.isRegularFile(bash) && (!WINDOWS || git != null));
        var tool = new LocalEnvironment(folder, null, bash, null).tools().stream()
                .filter(t -> t.spec().name().equals("bash")).findFirst().orElseThrow();
        String write = "printf '%s' '测试 一' > approved.txt\ncat approved.txt";
        assertTrue(terminal(tool, write, false).contains("denied"));
        var shortLived = new Terminal(folder, bash, Terminal.Shell.BASH, Duration.ofMillis(300));
        assertTrue(terminal(shortLived, "sleep 5", true).contains("timed out"));
        var many = terminal(tool, "printf '%050000d' 1", true);
        assertTrue(completed(many).path("truncated").asBoolean());
        String response = terminal(tool, write, true);
        assertEquals("测试 一", completed(response).path("output").asText(), response);
        assertEquals("测试 一", Files.readString(folder.resolve("approved.txt")));
    }

    @Test void powershellIsNonInteractiveAndAcceptsExactUnicode() throws Exception {
        assumeTrue(WINDOWS);
        var ps = find("powershell");
        assumeTrue(ps != null);
        // Cold startup on a hosted Windows runner must use the same deadline as a desktop session.
        var tool = new LocalEnvironment(folder, null, null, ps).tools().stream()
                .filter(t -> t.spec().name().equals("powershell")).findFirst().orElseThrow();
        var result = terminal(tool, "Write-Output '中文 空格'", true);
        assertEquals("中文 空格", completed(result).path("output").asText().strip(), result);
    }

    @Test void aNewDirectoryAtTheSamePathCannotUseAnOldGrantOrApproval() throws Exception {
        var root = Files.createDirectory(folder.resolve("selected"));
        var files = new Workspace(root).tools();
        var env = new LocalEnvironment(root, null, null, null).tools();
        var configured = RunOptions.defaults().withPolicy(Policy.confirmChanges());
        var ready = new CountDownLatch(1);
        var run = caller(files, "write_file", "{\"path\":\"result.txt\",\"content\":\"old grant\"}")
                .start("change", configured.onEvent(e -> {
                    if (e.type() == RunEvent.Type.APPROVAL_REQUESTED) ready.countDown();
                }));
        assertTrue(ready.await(5, TimeUnit.SECONDS));
        var request = run.approvals().getFirst();
        Files.move(root, folder.resolve("previous"));
        Files.createDirectory(root);
        Files.writeString(root.resolve("another.txt"), "Private");
        assertTrue(run.approve(request.id(), true));
        assertTrue(run.await().requireText().startsWith("Tool failed"));
        assertFalse(Files.exists(root.resolve("result.txt")));
        assertTrue(caller(files, "list_files", "{\"path\":\".\"}").run("list").requireText().startsWith("Tool failed"));
        assertTrue(caller(env, "workspace_info", "{}").run("inspect").requireText().startsWith("Tool failed"));
    }

    @Test void terminalRejectsInvisibleControlCharactersAndReadOnlyPolicyCannotExecute() throws Exception {
        Path executable = Path.of(System.getProperty("java.home"), "bin", WINDOWS ? "java.exe" : "java");
        var t = new Terminal(folder, executable, Terminal.Shell.BASH, Duration.ofSeconds(1));
        for (String command : List.of("", "echo\u202E x", "a\rhidden", "a\u001btest", "x".repeat(8200)))
            assertThrows(IllegalArgumentException.class, () -> t.prepare(Json.object().put("command", command)));
        var result = caller(List.of(t), "bash", "{\"command\":\"pwd\"}").run("go").requireText();
        assertTrue(result.contains("denied"));
    }
}
