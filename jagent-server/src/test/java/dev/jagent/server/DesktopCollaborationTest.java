package dev.jagent.server;

import dev.jagent.core.*;
import dev.jagent.server.EmployeeDirectory.Employee;
import dev.jagent.server.EmployeeDirectory.Snapshot;
import dev.jagent.tools.Workspace;
import dev.jagent.tools.Terminal;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(20)
class DesktopCollaborationTest {
    @TempDir Path home;
    EmployeeDirectory directory;
    Path workspace;
    Employee first = role("研发", "根据版本记录提炼进展", true, true);
    Employee second = role("交付", "审查交付风险", true, true);
    Employee idle = role("离开", "负责客户项目", true, false);
    Employee named = role("财务", "准备票据", false, true);
    static final String PLAN = """
            {"tasks":[{"employee":1,"task":"核对变更"},{"employee":2,"task":"检查交付","after":[1]}]}
            """;
    static Employee role(String name, String duty, boolean automatic, boolean active) {
        return new Employee(UUID.randomUUID().toString(), name, duty, automatic, "独有要求-" + name, active);
    }
    @BeforeEach void prepare() throws IOException {
        workspace = Files.createDirectory(home.resolve("work"));
        directory = new EmployeeDirectory(home, workspace);
        directory.save(new Snapshot(0, List.of(first, second, idle, named)));
    }
    Agent assistant(Model model) throws Exception {
        return Agent.builder().name("assistant").model(model).tools(directory.tools())
                .tools(new Workspace(workspace).tools()).build();
    }
    DesktopCollaboration auto(Model model) throws Exception {
        return new DesktopCollaboration(assistant(model), directory, List.of(), List.of());
    }
    static boolean has(Model.Request r, String name) {
        return r.tools().stream().anyMatch(t -> t.name().equals(name));
    }
    static Model.Reply call(String plan) { return Model.Reply.call("id", "delegate_tasks", plan); }

    @Test void askingAboutADutyDoesNotForceDelegationOrAnotherModelCall() throws Exception {
        var store = new MemorySessions();
        var opts = RunOptions.defaults().withSession(store, "chat");
        var task = "根据版本记录提炼进展是什么意思？";
        var run = auto((r, out) -> {
            assertTrue(has(r, "delegate_tasks"));
            assertTrue(has(r, "create_employee"));
            String input = r.messages().getLast().text();
            assertEquals(task, Json.parse(input).path("request").asText());
            assertTrue(input.contains("研发"));
            for (String secret : List.of("离开", "财务", "独有要求", "triggers", first.id()))
                assertFalse(input.contains(secret));
            return Model.Reply.text("这是解释。");
        }).run(task, opts);
        assertEquals("这是解释。", run.requireText());
        assertEquals(1, run.usage().modelCalls());
        assertEquals(0, run.usage().toolCalls());
        assertEquals(List.of(Message.user(task), Message.assistant("这是解释。")), store.get("chat").messages());
    }

    @Test void mainSelectsSubsetAndSharesOnlyDeclaredDependencyReports() throws Exception {
        var store = new MemorySessions();
        var opts = RunOptions.defaults().withSession(store, "chat");
        assistant((r, out) -> Model.Reply.text("上次的回答")).run("私有历史", opts).requireText();
        var result = auto((r, out) -> {
            String input = r.messages().getLast().text();
            if (has(r, "delegate_tasks")) {
                if (r.messages().getLast().role() == Message.Role.TOOL) {
                    var reports = Json.parse(input).path("tasks");
                    assertEquals("登录已更新", reports.get(0).get("text").asText());
                    assertEquals("待确认", reports.get(1).get("text").asText());
                    return Model.Reply.text("汇总");
                }
                assertEquals("私有历史", r.messages().getFirst().text());
                return call(PLAN);
            }
            assertFalse(has(r, "create_employee") || has(r, "list_employees"));
            assertTrue(has(r, "read_file"));
            assertEquals(1, r.messages().size());
            assertFalse(input.contains("私有历史"));
            if (input.contains("核对变更")) {
                assertFalse(input.contains(second.rules()));
                return Model.Reply.text("登录已更新");
            }
            assertFalse(input.contains(first.rules()));
            assertTrue(input.contains("登录已更新"));
            return Model.Reply.text("待确认");
        }).start("接着昨天那份，把今天的改动和风险整理给老板。", opts);
        assertEquals("汇总", result.await().requireText());
        assertEquals(4, result.usage().modelCalls());
        var timeline = result.eventsAfter(0, Duration.ZERO);
        assertEquals(1, timeline.stream().filter(e -> e.type() == RunEvent.Type.TEAM_PLANNED).count());
        assertFalse(Json.write(timeline).contains("独有要求"));
        assertTrue(Json.write(store.get("chat")).contains("jagent.team.v1"));
    }

    @Test void invalidPlansAndChangedRosterFailBeforeAnEmployeeRuns() throws Exception {
        for (String invalid : List.of(PLAN.replace("\"employee\":2", "\"employee\":1"),
                PLAN.replace("[1]", "[2]"), PLAN.replace("\"employee\":1", "\"employee\":4"),
                PLAN.replace("\"task\":", "\"tools\":[],\"task\":"), "{\"tasks\":[]}")) {
            var result = auto((r, out) -> r.messages().size() == 1 ? call(invalid)
                    : Model.Reply.text(r.messages().getLast().text())).run("整理一下");
            assertTrue(result.requireText().startsWith("Tool failed"));
            assertEquals(1, result.outputs().size());
        }
        var revoked = auto((r, out) -> r.messages().size() == 1 ? call(PLAN)
                : Model.Reply.text(r.messages().getLast().text()));
        directory.save(new Snapshot(1, List.of()));
        assertTrue(revoked.run("给老板看看").requireText().contains("名册已变化"));
        assertEquals("无人可派", auto((r, out) -> {
            assertFalse(has(r, "delegate_tasks"));
            return Model.Reply.text("无人可派");
        }).run("开工").requireText());
    }

    @Test void cancellationStopsDependenciesAndRevokesOutstandingApprovals() throws Exception {
        var ready = new CompletableFuture<String>();
        var worker = auto((r, out) -> {
            if (has(r, "delegate_tasks")) return call(PLAN);
            return Model.Reply.call("w", "write_file", "{\"path\":\"work.txt\",\"content\":\"content\"}");
        });
        var handle = worker.start("修改", RunOptions.defaults().withPolicy(Policy.confirmChanges()).onEvent(e -> {
            if (e.type() == RunEvent.Type.APPROVAL_REQUESTED) ready.complete(e.path());
        }));
        assertEquals("assistant/auto/t1", ready.get(5, TimeUnit.SECONDS));
        String pending = handle.approvals().getFirst().id();
        assertTrue(handle.cancel());
        assertEquals(RunResult.Status.CANCELLED, handle.await().status());
        assertFalse(handle.approve(pending, true));
        assertFalse(Files.exists(workspace.resolve("work.txt")));
        assertFalse(handle.eventsAfter(0, Duration.ZERO).stream().anyMatch(e ->
                e.path().endsWith("/t2") && e.type() == RunEvent.Type.WORKER_STARTED));
    }

    @Test void selectedEmployeeCanOnlyRunOnceAndHonorsTheSameReadAndWriteLimits() throws Exception {
        for (var level : DesktopAccess.values()) {
            var calls = new AtomicInteger();
            var staffCalls = new AtomicInteger();
            var agent = assistant((r, out) -> {
                if (has(r, "delegate_tasks")) {
                    if (calls.incrementAndGet() < 3) return call("{\"tasks\":[{\"employee\":2,\"task\":\"保存\"}]}");
                    assertTrue(r.messages().getLast().text().startsWith("Tool failed"));
                    return Model.Reply.text("已处理");
                }
                if (staffCalls.incrementAndGet() > 1) return Model.Reply.text("完成");
                assertTrue(r.messages().getFirst().text().contains("交付"));
                if (level == DesktopAccess.READ) {
                    assertFalse(has(r,"write_file"));
                    return Model.Reply.text("没有写权限");
                }
                return Model.Reply.call("w", "write_file", Json.write(Map.of("path", level.name(), "content", "ok")));
            });
            var scoped = new DesktopCollaboration(level.scope(agent), directory, List.of(), List.of());
            var events = new CompletableFuture<String>();
            var handle = scoped.start("保存", RunOptions.defaults().withLimits(Limits.defaults().withTimeout(Duration.ofSeconds(4)))
                    .withPolicy(level.policy(Policy.confirmChanges())).onEvent(e -> {
                        if (e.type() == RunEvent.Type.APPROVAL_REQUESTED) events.complete(e.path());
                    }));
            if (level == DesktopAccess.ASK) {
                assertEquals("assistant/auto/t1", events.get(2, TimeUnit.SECONDS));
                assertTrue(handle.approve(handle.approvals().getFirst().id(), false));
            }
            assertEquals("已处理", handle.await().requireText());
            assertEquals(level == DesktopAccess.READ || level == DesktopAccess.ASK ? 1 : 2, staffCalls.get());
            assertEquals(level == DesktopAccess.ASK, events.isDone());
            assertEquals(level == DesktopAccess.FULL || level == DesktopAccess.WORKSPACE, Files.exists(workspace.resolve(level.name())));
        }
    }

    @Test void employeeDeniedOrRevokedDuringApprovalCannotReleaseDependentsOrRetry() throws Exception {
        var extra = role("资料整理", "独立准备资料", true, true);
        for (boolean revoke : List.of(false, true)) {
            var snapshot = directory.save(new Snapshot(directory.read().revision(), List.of(first, second, extra)));
            var requests = new AtomicInteger();
            var pending = new CompletableFuture<String>();
            var reports = new CompletableFuture<com.fasterxml.jackson.databind.JsonNode>();
            var model = auto((request, out) -> {
                if (has(request, "delegate_tasks")) {
                    if (request.messages().size() == 1) return call("""
                        {"tasks":[{"employee":1,"task":"写入研发报告"},
                                  {"employee":2,"task":"复核研发报告","after":[1]},
                                  {"employee":3,"task":"独立准备资料"}]}
                        """);
                    reports.complete(Json.parse(request.messages().getLast().text()).get("tasks"));
                    return Model.Reply.text("仅收到独立资料");
                }
                var input = request.messages().getFirst().text();
                if (input.contains("独立准备资料")) return Model.Reply.text("资料已备好");
                assertFalse(input.contains("复核研发报告"));
                assertEquals(1, requests.incrementAndGet(), "denied work must stop before another model call");
                return Model.Reply.call("write", "write_file", Json.write(Map.of("path","out.txt","content","test")));
            });
            var run = model.start("核实材料", RunOptions.defaults().withPolicy(Policy.confirmChanges())
                    .withLimits(Limits.defaults().withTimeout(Duration.ofSeconds(5))).onEvent(event -> {
                        if (event.type() == RunEvent.Type.APPROVAL_REQUESTED) pending.complete(event.path());
                    }));
            assertEquals("assistant/auto/t1", pending.get(3, TimeUnit.SECONDS));
            if (revoke) directory.save(new Snapshot(snapshot.revision(), List.of(second, extra)));
            assertTrue(run.approve(run.approvals().getFirst().id(), revoke));
            var result = run.await();
            assertEquals("仅收到独立资料", result.requireText());
            var rows = reports.get(1, TimeUnit.SECONDS);
            assertEquals(revoke ? "failed" : "denied", rows.get(0).path("status").asText());
            assertEquals("skipped", rows.get(1).path("status").asText());
            assertEquals("done", rows.get(2).path("status").asText());
            assertEquals("资料已备好", rows.get(2).path("text").asText());
            assertFalse(Files.exists(workspace.resolve("out.txt")));
            assertEquals(1, requests.get());
            assertFalse(result.outputs().stream().anyMatch(o -> o.path().endsWith("/t1") || o.path().endsWith("/t2")));
        }
    }

    // Allow both real shell invocations (main and assigned employee) to finish.
    @Timeout(160)
    @Test void onlyFullMayRunARealCommandForMainAndEmployeeWithoutAnotherPrompt() throws Exception {
        boolean windows = System.getProperty("os.name").startsWith("Windows");
        Path shell = windows ? Path.of(System.getenv("SystemRoot"),"System32","WindowsPowerShell","v1.0","powershell.exe")
                : Path.of("/bin/bash").toRealPath();
        // Windows CI can spend more than five seconds on its first PowerShell launch.
        // This checks the authorization matrix, not shell startup performance.
        var shellTimeout = Duration.ofSeconds(windows ? 60 : 5);
        var terminal = new Terminal(workspace, shell, windows ? Terminal.Shell.POWERSHELL : Terminal.Shell.BASH,
                shellTimeout);
        var command = Json.write(Map.of("command", windows ? "Write-Output 'grant-ok'" : "echo 'grant-ok'"));
        for (var level : List.of(DesktopAccess.FULL, DesktopAccess.ASK, DesktopAccess.READ, DesktopAccess.WORKSPACE)) {
            for (var employee : List.of(false,true)) {
                var commandCalls = new AtomicInteger();
                var dispatches = new AtomicInteger();
                var agent = Agent.builder().name("assistant").tools(terminal).model((r,out) -> {
                    if (employee && has(r,"delegate_tasks")) {
                        if (dispatches.getAndIncrement() == 0) return call("""
                            {"tasks":[{"employee":1,"task":"检查终端"}]}
                            """);
                        return Model.Reply.text("done");
                    }
                    if (level == DesktopAccess.READ) {
                        assertFalse(has(r, terminal.spec().name()));
                        return Model.Reply.text("done");
                    }
                    assertTrue(has(r,terminal.spec().name()));
                    if (commandCalls.getAndIncrement()==0) return Model.Reply.call("shell",terminal.spec().name(),command);
                    var result = r.messages().getLast().text();
                    if (level == DesktopAccess.FULL) {
                        assertTrue(result.startsWith("{"), "Expected a terminal result, received " + result);
                        var process = Json.parse(result);
                        assertEquals(0, process.path("exitCode").asInt(-1), result);
                        assertEquals("grant-ok", process.path("output").asText().strip(), result);
                    } else assertEquals("Tool denied by policy or user", result);
                    return Model.Reply.text("done");
                }).build();
                var worker = new DesktopCollaboration(level.scope(agent),directory,List.of(),List.of());
                var prompt = new CompletableFuture<String>();
                var run = worker.start("检查",RunOptions.defaults().withPolicy(level.policy(Policy.confirmChanges()))
                        .withLimits(Limits.defaults().withTimeout(shellTimeout.plusSeconds(10))).onEvent(e->{
                            if (e.type()==RunEvent.Type.APPROVAL_REQUESTED) prompt.complete(e.path());
                        }));
                boolean ask = level == DesktopAccess.ASK || level == DesktopAccess.WORKSPACE;
                if (ask) {
                    assertEquals(employee ? "assistant/auto/t1" : "assistant",prompt.get(3,TimeUnit.SECONDS));
                    assertTrue(run.approve(run.approvals().getFirst().id(),false));
                }
                assertEquals("done",run.await().requireText());
                assertEquals(ask,prompt.isDone());
                assertEquals(level==DesktopAccess.READ ? 0 : employee && ask ? 1 : 2,commandCalls.get());
            }
        }
        // A full turn must never change the tool shared by later conversations.
        assertTrue(terminal.prepare(Json.parse(command)).requireApproval());
    }

    @Test void fullDoesNotPreapproveHiringExternalToolsOrOverrideDeniedOperations() throws Exception {
        var scoped = DesktopAccess.FULL.policy(Policy.confirmChanges());
        for (var t : directory.tools()) if (t.spec().name().equals("create_employee"))
            assertEquals(Policy.Decision.ASK,scoped.decide("assistant",t.spec(),Json.object()));
        var external = new Tool.Spec("mcp_test", "external", Json.object(),Tool.Risk.EXTERNAL);
        assertEquals(Policy.Decision.ASK,scoped.decide("assistant",external,Json.object()));
        var file = new Tool.Spec("edit_file", "edit", Json.object(),Tool.Risk.WRITE);
        assertEquals(Policy.Decision.DENY, DesktopAccess.FULL.policy(Policy.readOnly())
                .decide("assistant",file,Json.object()));
    }

    @Test void managedGrantRequiresIndependentAuthorityAndAPersonalSession() throws Exception {
        var token = UUID.randomUUID().toString();
        var grant = UUID.randomUUID().toString();
        try (var backend = new Backend(Map.of("assistant", assistant((r,out) -> Model.Reply.text("ok"))),
                new MemorySessions(), RunOptions.defaults().withPolicy(Policy.confirmChanges())).directory(directory);
             var api = new LocalApi(backend, 0, token, grant); var client = HttpClient.newHttpClient()) {
            api.start();
            for (var key : List.of("", token, grant)) {
                var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + api.port() + "/v1/runs"))
                        .header("Authorization", "Bearer " + token).header("Content-Type", "application/json");
                if (!key.isEmpty()) request.header("X-JAgent-Desktop-Grant", key);
                var body = Map.of("desktopAccess","full","worker","assistant","task","hi","session","chat");
                var response = client.send(request.POST(HttpRequest.BodyPublishers.ofString(
                        Json.write(body))).build(), HttpResponse.BodyHandlers.ofString());
                assertEquals(key.equals(grant) ? 202 : 400, response.statusCode());
                assertFalse(response.body().contains(grant));
            }
            assertThrows(IllegalArgumentException.class, () -> backend.submit("assistant", "x", null, null,
                    null,false,List.of(),DesktopAccess.FULL,List.of()));
        }
    }

    @Test void webTaskIsALocalHandoffWithoutPageData() throws Exception {
        var recipe = new DesktopCollaboration.WebProfile(UUID.randomUUID().toString(), "订单录入", "将订单填到系统", "fill");
        var store = new MemorySessions();
        var opts = RunOptions.defaults().withSession(store, "web-chat");
        var worker = new DesktopCollaboration(DesktopAccess.ASK.scope(assistant((r, o) -> {
            assertFalse(Json.write(r.messages()).contains(recipe.id()));
            if (r.messages().size() == 1) {
                assertTrue(has(r, "request_web_task"));
                assertFalse(r.messages().getFirst().text().contains(recipe.id()));
                return Model.Reply.call("one","request_web_task","{\"employee\":1}");
            }
            return Model.Reply.text(r.messages().getLast().text());
        })),directory,List.of(),List.of(recipe));
        var report = Json.parse(worker.start("把刚才那条登记一下", opts).await().requireText());
        assertEquals("waiting_user", report.path("status").asText());
        assertFalse(report.has("id"));
        var verify = DesktopAccess.READ.scope(assistant((r, o) -> {
            assertFalse(Json.write(r.messages()).contains(recipe.id()));
            assertTrue(Json.write(r.messages()).contains("waiting_user"));
            return Model.Reply.text("未提交");
        }));
        assertEquals("未提交", verify.start("有提交吗", opts).await().requireText());
        for (String duty : List.of("crm.example.com/orders 录入", "内网192.168.0.1:8080", "localhost:8080", "portal．test",
                "访问财务.example 登记业务", "访问财务.公司/业务", "地址 portal.xn--55qx5d"))
            assertThrows(IllegalArgumentException.class, () -> new DesktopCollaboration.WebProfile(recipe.id(), recipe.name(), duty, "fill"));
        var invalid = Json.object();
        invalid.put("start","https://example.com");
        assertThrows(IllegalArgumentException.class, () -> DesktopCollaboration.WebProfile.parse(
                Json.parse(Json.write(List.of(invalid)))));
    }
}
