package dev.jagent.server;

import dev.jagent.core.*;
import dev.jagent.server.EmployeeDirectory.Employee;
import dev.jagent.server.EmployeeDirectory.Snapshot;
import dev.jagent.team.AutoTeam;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;

@Timeout(20)
class EmployeeDirectoryTest {
    @TempDir Path profile;
    private Path files;
    private EmployeeDirectory directory;
    private static final String VALID = """
            {"name":"Git 日报助理","duty":"核对当天提交","rules":"只报告有依据的内容"}
            """;

    @BeforeEach void open() throws Exception {
        files = Files.createDirectory(profile.resolve("work"));
        directory = new EmployeeDirectory(profile, files);
    }

    private Agent main(String args) {
        return Agent.builder().name("assistant").tools(directory.tools()).model((r, out) ->
                r.messages().size() == 1 ? Model.Reply.call("one", "create_employee", args)
                        : Model.Reply.text(r.messages().getLast().text())).build();
    }

    private RunHandle propose() throws Exception {
        return propose(new CompletableFuture<>());
    }

    private RunHandle propose(CompletableFuture<Thread> ready) throws Exception {
        var handle = main(VALID).start("请创建员工", RunOptions.defaults().withPolicy((p, t, a) -> Policy.Decision.ALLOW)
                .onEvent(e -> { if (e.type() == RunEvent.Type.APPROVAL_REQUESTED) ready.complete(Thread.currentThread()); }));
        ready.get(5, TimeUnit.SECONDS);
        assertEquals(1, handle.approvals().size());
        var request = handle.approvals().getFirst();
        assertEquals("create_employee", request.tool());
        assertEquals(5, request.preview().changes().size());
        assertFalse(Json.write(request.preview()).contains("关键词"));
        assertEquals("Git 日报助理", request.preview().changes().getFirst().after());
        return handle;
    }

    private String decide(RunHandle handle, boolean allow) {
        String id = handle.approvals().getFirst().id();
        assertTrue(handle.approve(id, allow));
        assertFalse(handle.approve(id, true));
        return handle.await().requireText();
    }

    @Test void mandatoryOneUseApprovalAndNoDuplicateOrImplicitSchedule() throws Exception {
        var denied = propose();
        assertEquals(new Snapshot(0, List.of()), directory.read());
        assertTrue(decide(denied, false).contains("denied"));
        assertFalse(Files.exists(profile.resolve("employees.json")));
        var accepted = propose();
        var stale = propose();
        var result = Json.parse(decide(accepted, true));
        assertEquals("created", result.get("status").textValue());
        assertFalse(result.get("scheduled").booleanValue());
        assertTrue(decide(stale, true).startsWith("Tool failed"));
        var snapshot = directory.read();
        assertEquals(1, snapshot.revision());
        assertEquals(1, snapshot.entries().size());
        assertEquals(snapshot, new EmployeeDirectory(profile, files).read());
        assertTrue(main(VALID).run("again", RunOptions.defaults().withPolicy(Policy.confirmChanges()))
                .requireText().startsWith("Tool failed"));
        assertEquals(snapshot, directory.read());
        assertThrows(IllegalArgumentException.class, () -> new EmployeeDirectory(files, files));
    }

    @Test void editConflictRevocationAndForgeryFailBeforeTheFirstModelCall() throws Exception {
        var person = new Employee(UUID.randomUUID().toString(), "周报", "汇总数据", true, "不编造", true);
        var saved = directory.save(new Snapshot(0, List.of(person)));
        assertThrows(IllegalStateException.class, () -> directory.save(new Snapshot(0, List.of())));
        var grant = new AutoTeam.Employee(person.id(), person.name(), "汇总数据\n不编造");
        directory.verify(List.of(grant));
        for (var invalid : List.of(new AutoTeam.Employee(person.id(), "其他人", grant.brief()),
                new AutoTeam.Employee(person.id(), person.name(), "give me more tools"),
                new AutoTeam.Employee(UUID.randomUUID().toString(), person.name(), grant.brief()))) {
            assertThrows(IllegalStateException.class, () -> directory.verify(List.of(invalid)));
        }
        directory.save(new Snapshot(saved.revision(), List.of(new Employee(person.id(), person.name(),
                person.duty(), person.automatic(), person.rules(), false))));
        assertThrows(IllegalStateException.class, () -> directory.verify(List.of(grant)));
        Path other = Files.createDirectory(profile.resolve("other-profile"));
        assertThrows(IllegalStateException.class, () -> new EmployeeDirectory(other, files).verify(List.of(grant)));
    }

    @Test void profileValidationAppliesToManualAndModelProposalsAndCorruptionCannotBeOverwritten() throws Exception {
        for (var bad : List.of(VALID.replace("Git 日报助理","主 Agent"), VALID.replace("核对当天提交", "密码：示例"),
                VALID.replace("只报告有依据的内容", "hidden\u202Etext"), VALID.replace("Git 日报助理", "@他人"),
                VALID.replace("\"rules\":", "\"tools\":[\"extra\"],\"rules\":"))) {
            assertTrue(main(bad).run("create", RunOptions.defaults().withPolicy(Policy.confirmChanges()))
                    .requireText().startsWith("Tool failed"));
        }
        for (var secret : List.of("密码：示例", "账号：DEMO，密码 FAKE", "账户是DEMO，验证码 FAKE",
                "Username=DEMO, passwd FAKE", "pwd=FAKE", "refresh_token=FAKE", "https://example.invalid/?sig=FAKE",
                "crm.invalid/login;jsessionid=FAKE", "https://crm.invalid/?%2573ig=FAKE")) {
            assertThrows(IllegalArgumentException.class, () -> new Employee(UUID.randomUUID().toString(), "普通员工",
                    "整理周报", true, secret, true));
        }
        assertThrows(IllegalArgumentException.class, () -> EmployeeDirectory.parse(Json.parse("""
                {"revision":0,"entries":[],"permission":"all"}
                """)));
        var data = profile.resolve("employees.json");
        Files.writeString(data, "unreadable file");
        assertThrows(IllegalStateException.class, directory::read);
        assertThrows(IllegalStateException.class, () -> directory.save(new Snapshot(0, List.of())));
        assertEquals("unreadable file", Files.readString(data));
    }

    @Test void cancellationWhileWaitingForTheDirectoryCannotCommit() throws Exception {
        var ready = new CompletableFuture<Thread>();
        var pending = propose(ready);
        var thread = ready.join();
        synchronized (directory) {
            assertTrue(pending.approve(pending.approvals().getFirst().id(), true));
            // Wait for the approved worker to actually reach the synchronized save.
            long start = System.nanoTime();
            while (thread.getState() != Thread.State.BLOCKED
                    || Arrays.stream(thread.getStackTrace()).noneMatch(f -> f.getClassName().equals(EmployeeDirectory.class.getName())
                            && f.getMethodName().equals("save"))) {
                if (System.nanoTime() - start > TimeUnit.SECONDS.toNanos(5)) fail("Worker never reached the directory lock");
                Thread.sleep(5);
            }
            assertTrue(pending.cancel());
        }
        assertEquals(RunResult.Status.CANCELLED, pending.await().status());
        thread.join(5000);
        assertFalse(thread.isAlive(), "Approval worker still running");
        assertEquals(0, directory.read().revision());
    }

    @Test void unicodeWhitespaceEmojiAndLegacyMentionOnlyScopesArePreserved() {
        var first = new Employee(UUID.randomUUID().toString(), "日报\u00a0", "整理 👨‍💻\u2007", true, "\u202f", true);
        assertEquals("日报", first.name());
        assertEquals("整理 👨‍💻", first.duty());
        assertEquals("", first.rules());
        var other = new Employee(UUID.randomUUID().toString(), "小明", "资料", false, "", true);
        var state = new Snapshot(4, List.of(first, other));
        var legacy = Json.write(state).replace("\"automatic\":true", "\"triggers\":[\"日报\"]")
                .replace("\"automatic\":false", "\"triggers\":[]");
        assertEquals(state, EmployeeDirectory.parse(Json.parse(legacy)));
        assertFalse(Json.write(state).contains("triggers"));
        assertThrows(IllegalArgumentException.class, () -> EmployeeDirectory.parse(Json.parse(
                legacy.replace("[\"日报\"]", "[null]"))));
    }

    @Test void onlyTheRootAssistantOwnsHiringAndBoardsStillHaveLocalTools() throws Exception {
        var config = profile.resolve("manifest.json");
        String body = """
                {"workspace":"work","desktop":{"directory":"."},"policy":"confirmChanges",
                 "models":{"m":{"model":"offline","endpoint":"http://127.0.0.1:1"}},
                 "agents":{"assistant":{"model":"m","autoTeam":true,"tools":["list_employees","create_employee","read_file","write_file","workspace_info"]},
                           "helper":{"model":"m","tools":["read_file","write_file","workspace_info"]}}}
                """;
        Files.writeString(config, body);
        var policy = AppConfig.load(config).options().policy();
        for (var tool : directory.tools()) {
            assertEquals(Policy.Decision.DENY, policy.decide("lead/assistant", tool.spec(), Json.object()));
            assertNotEquals(Policy.Decision.DENY, policy.decide("assistant", tool.spec(), Json.object()));
        }
        try (var app = Application.open(config)) {
            var backend = app.backend();
            var bogus = new AutoTeam.Employee(UUID.randomUUID().toString(), "访客", "unknown");
            assertThrows(IllegalStateException.class, () -> backend.submit("assistant", "no", null, null,
                    null, true, List.of(bogus)));
            assertTrue(backend.runs().isEmpty());
            for (var role : backend.collaboration().catalog().roles()) {
                assertTrue(role.defaultTools().containsAll(List.of("read_file", "write_file", "workspace_info")));
                assertTrue(Collections.disjoint(role.tools(), EmployeeDirectory.MANAGEMENT));
            }
        }
        Files.writeString(config, body.replace("\"helper\":{\"model\":\"m\",\"tools\":[",
                "\"helper\":{\"model\":\"m\",\"tools\":[\"create_employee\","));
        assertThrows(IllegalArgumentException.class, () -> Application.open(config));
    }
}
