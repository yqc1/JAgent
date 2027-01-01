package dev.jagent.server;

import dev.jagent.core.*;
import org.junit.jupiter.api.*;
import java.net.URI;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(15)
class ApiTest {
    private final String token = UUID.randomUUID().toString();
    private final HttpClient client = HttpClient.newHttpClient();
    private final AtomicBoolean changed = new AtomicBoolean();
    private LocalApi api;
    private Backend backend;
    private String url;

    @BeforeEach void setup() throws Exception {
        var workers = new LinkedHashMap<>(Demo.workers());
        var tool = Tool.of(new Tool.Spec("change", "edit", Json.object(), Tool.Risk.WRITE), (args, c) -> {
            changed.set(true);
            return "edited";
        });
        workers.put("editor", Agent.builder().tools(tool).model((r, s) -> r.messages().getLast().role() == Message.Role.USER
                ? Model.Reply.call("1", "change", "{}") : Model.Reply.text(r.messages().getLast().text())).build());
        var catalog = dev.jagent.business.Catalog.builder().workers(workers).install(new AfterSales()).install(new Inventory())
                .actions(new PurchaseRequests()).build();
        backend = new Backend(catalog, new MemorySessions(), RunOptions.defaults().withPolicy(Policy.confirmChanges()));
        api = new LocalApi(backend, 0, token);
        api.start();
        url = "http://127.0.0.1:" + api.port() + "/v1";
    }

    @AfterEach void close() {
        api.close();
        backend.close();
        client.close();
    }

    private HttpRequest.Builder req(String path) {
        return HttpRequest.newBuilder(URI.create(url + path)).header("Authorization", "Bearer " + token);
    }

    private HttpResponse<String> send(HttpRequest.Builder builder) throws Exception {
        return client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> post(String path, Object value) throws Exception {
        return send(req(path).POST(HttpRequest.BodyPublishers.ofString(Json.write(value))));
    }

    private String run(String worker) throws Exception {
        var response = post("/runs", Map.of("task", Demo.SAMPLE, "session", "s", "worker", worker));
        assertEquals(202, response.statusCode());
        return Json.parse(response.body()).path("id").asText();
    }

    @Test void offlineDemoAndResumableEventStream() throws Exception {
        assertEquals(401, send(HttpRequest.newBuilder(URI.create(url + "/health"))).statusCode());
        assertEquals(200, send(req("/health")).statusCode());
        assertEquals(3, Json.parse(send(req("/workers")).body()).size());
        String id = run("lead");
        String path = "/runs/" + id;
        var events = send(req(path + "/events")).body();
        assertTrue(events.contains("id: 1\n"));
        assertTrue(events.contains("lead/review/reliability"));
        assertTrue(events.contains("event: RUN_FINISHED"));
        var replay = send(req(path + "/events").header("Last-Event-ID", "5")).body();
        assertTrue(replay.startsWith("id: 6\n"));
        assertTrue(backend.handle(id).await().requireText().contains("空值"));
        var view = Json.parse(send(req(path)).body());
        var result = view.get("result");
        assertEquals(result.path("status"), view.at("/run/status"));
        assertEquals(result.path("usage"), view.at("/run/usage"));
        assertEquals(id, view.at("/run/id").asText());
        assertTrue(view.at("/run/approvals").isEmpty());
        assertEquals("SUCCEEDED", result.get("status").asText());
        assertEquals(3, result.at("/usage/toolCalls").asInt());
        assertEquals(201, post("/sessions/s/fork", Map.of("destination", "copy")).statusCode());
        assertEquals(409, post("/sessions/s/fork", Map.of("destination", "copy")).statusCode());
        assertEquals(2, Json.parse(send(req("/sessions")).body()).size());
        var summaries = Json.parse(send(req("/session-summaries")).body());
        assertEquals(2, summaries.size());
        assertFalse(summaries.get(0).has("messages"));
        assertFalse(summaries.at("/0/title").asText().isBlank());
        assertEquals(1, summaries.at("/0/turns").asInt());
        assertEquals(200, send(req("/sessions/s").DELETE()).statusCode());
        assertEquals(404, send(req("/sessions/s")).statusCode());
        assertEquals(200, send(req("/sessions/copy")).statusCode());
    }

    private String approval(String id) throws Exception {
        for (int i = 0; i < 50; i++) {
            var status = Json.parse(send(req("/runs/" + id)).body());
            if (!status.at("/run/approvals").isEmpty()) return status.at("/run/approvals/0/id").asText();
            Thread.sleep(10);
        }
        throw new AssertionError("No pending approval");
    }

    @Test void approvalCanOnlyResolveItsOwnRequestOnce() throws Exception {
        String id = run("editor");
        String authorization = "/runs/" + id + "/approvals/" + approval(id);
        assertFalse(changed.get());
        assertEquals(409, post("/runs", Map.of("worker", "lead", "session", "s", "task", "x")).statusCode());
        assertEquals(409, send(req("/sessions/s").DELETE()).statusCode());
        assertEquals(400, post(authorization, Map.of("allow", "yes")).statusCode());
        assertEquals(200, post(authorization, Map.of("allow", true)).statusCode());
        assertEquals("edited", backend.handle(id).await().requireText());
        assertTrue(changed.get());
        assertEquals(409, post(authorization, Map.of("allow", true)).statusCode());
    }

    @Test void cancellationDuringApprovalNeverCommits() throws Exception {
        String id = run("editor");
        String request = approval(id);
        var waiting = Json.parse(send(req("/runs/" + id)).body());
        assertEquals("WAITING_APPROVAL", waiting.at("/run/status").asText());
        assertTrue(waiting.path("result").isNull());
        assertEquals(202, post("/runs/" + id + "/cancel", Map.of()).statusCode());
        assertEquals(RunResult.Status.CANCELLED, backend.handle(id).await().status());
        var cancelled = Json.parse(send(req("/runs/" + id)).body());
        assertEquals("CANCELLED", cancelled.at("/run/status").asText());
        assertEquals(cancelled.at("/result/status"), cancelled.at("/run/status"));
        assertTrue(cancelled.at("/run/approvals").isEmpty());
        assertFalse(changed.get());
        assertEquals(409, post("/runs/" + id + "/approvals/" + request, Map.of("allow", true)).statusCode());
        assertTrue(backend.sessions().isEmpty());
    }

    @Test void orderQuestionsIgnoreClientFieldsAndNeverJoinAGeneralSession() throws Exception {
        var ref = Map.of("panelId", "support", "recordId", "JA-1047", "note", "FORGED");
        var response = post("/runs", Map.of("worker", "review", "task", "客户反馈是什么", "record", ref));
        assertEquals(202, response.statusCode());
        var result = backend.handle(Json.parse(response.body()).path("id").asText()).await().requireText();
        assertTrue(result.contains("数据线"));
        assertFalse(result.contains("FORGED"));
        assertEquals(400, post("/runs", Map.of("worker", "review", "task", "当前单据",
                "session", "unrelated", "record", ref)).statusCode());
        assertEquals(400, post("/runs", Map.of("worker", "lead", "task", "当前单据", "record", ref)).statusCode());
        var id = Json.parse(post("/runs", Map.of("worker", "review", "task", "查询 JA-1046", "record", ref))
                .body()).path("id").asText();
        var denied = backend.handle(id).await().requireText();
        assertTrue(denied.contains("请先切换订单"));
        assertFalse(denied.contains("蓝牙音箱"));
    }

    @Test void theSelectedOrderAndSubmittedFieldsMustAgreeBeforeARequestCanStart() throws Exception {
        String path = "/panels/support/actions/open_ticket";
        var spec = Json.parse(send(req("/panels/support")).body()).get("spec");
        assertEquals("orderId",spec.path("recordField").asText());
        var record = Map.of("panelId","support","recordId","JA-1047");
        var wrong = Map.of("orderId","JA-1046","reason","缺少配件","note","来自另一张单的反馈");
        var rejected = post(path, Map.of("record",record,"fields",wrong));
        assertEquals(422,rejected.statusCode());
        assertEquals("orderId",Json.parse(rejected.body()).path("field").asText());
        assertFalse(rejected.body().contains("来自另一张单的反馈"));
        assertEquals(400,post(path, Map.of("record",Map.of("panelId","inventory","recordId","JA-1046"),
                "fields",wrong)).statusCode());
        assertTrue(Json.parse(send(req("/runs")).body()).isEmpty());
        var fields = Map.of("orderId","JA-1047","reason","缺少配件");
        var accepted = post("/panels/support/actions/review",Map.of("record",record,"fields",fields));
        assertEquals(202,accepted.statusCode());
        var result = backend.handle(Json.parse(accepted.body()).path("id").asText()).await();
        assertTrue(result.requireText().contains("机械键盘"));
    }

    @Test void businessPanelValidatesInputApprovesAndRefreshesIdempotently() throws Exception {
        var panels = Json.parse(send(req("/panels")).body());
        assertEquals(3, panels.size());
        assertEquals("purchase", panels.get(2).path("id").asText());
        String panel = "/panels/support";
        var item = Json.parse(send(req(panel)).body()).at("/items/0");
        assertEquals("待处理", item.get("status").asText());
        var input = Map.of("fields", item.get("values"));
        String review = Json.parse(post(panel + "/actions/review", input).body()).get("id").asText();
        var result = backend.handle(review).await();
        assertTrue(result.requireText().contains("签收 2 天"));
        assertEquals(4, result.usage().modelCalls());
        String write = panel + "/actions/open_ticket";
        assertEquals(400, post(write, Map.of("fields", Map.of("orderId", "x"))).statusCode());
        assertEquals(400, post(write, Map.of("fields", Map.of("orderId", "x", "reason", "注入"))).statusCode());
        assertEquals(400, post(write, Map.of("fields", Map.of("orderId", "x", "reason", "退换申请", "role", "admin"))).statusCode());
        String first = null;
        for (boolean allow : List.of(false, true, true)) {
            var response = post(write, input);
            assertEquals(202, response.statusCode());
            String id = Json.parse(response.body()).get("id").asText();
            var a = approval(id);
            assertEquals(200, post("/runs/" + id + "/approvals/" + a, Map.of("allow", allow)).statusCode());
            var done = backend.handle(id).await();
            if (!allow) assertEquals(RunResult.Status.FAILED, done.status());
            else if (first == null) first = done.requireText();
            else assertEquals(first, done.requireText());
            String status = Json.parse(send(req(panel)).body()).at("/items/0/status").asText();
            assertEquals(allow ? "已登记" : "待处理", status);
        }
    }

    @Test void committedPanelReceiptUsesThePublicRunName() throws Exception {
        var values = Json.parse(send(req("/panels/inventory")).body()).at("/items/0/values");
        var response = post("/panels/inventory/actions/estimate", Map.of("fields", values, "session", "check"));
        assertEquals(202, response.statusCode());
        String id = Json.parse(response.body()).get("id").asText();
        assertTrue(backend.handle(id).await().requireText().contains("补货 94 件"));
        var receipt = Json.parse(send(req("/sessions/check")).body()).at("/receipts/0");
        assertEquals(id, receipt.path("runId").asText());
        assertEquals("inventory/estimate", receipt.path("worker").asText());
        assertEquals(backend.info(id).worker(), receipt.path("worker").asText());
    }

    @Test void aliasedWorkersKeepTheirPublicNameAfterRunEviction() throws Exception {
        Worker worker = (t, c) -> "ok";
        try (var service = new Backend(Map.of("review", worker), new MemorySessions(), RunOptions.defaults(), 1, 1)) {
            var original = service.submit("review", "same", "test").await();
            assertEquals("ok", original.requireText());
            assertEquals("review", service.info(original.id()).worker());
            assertEquals("ok", service.submit("review","same","test").await().requireText());
            assertThrows(NoSuchElementException.class, () -> service.info(original.id()));
            var receipts = service.session("test").receipts();
            assertEquals(2, receipts.size());
            assertEquals(original.id(), receipts.getFirst().runId());
            assertTrue(receipts.stream().allMatch(r -> r.worker().equals("review")));
        }
    }

    @Test void inventoryOnlyAcceptsSkuAndDaysAndComputesFromBackendState() throws Exception {
        String panel = "/panels/inventory";
        String estimate = panel + "/actions/estimate";
        var current = Json.parse(send(req(panel)).body()).at("/items/0");
        assertEquals("18", current.at("/metadata/units").asText());
        assertEquals(7, Json.parse(current.at("/metadata/orders").asText()).size());
        for (var invalid : List.of(Map.of("sku", "WH-204", "days", "14", "units", "9000"),
                Map.of("sku", "WH-204", "days", 14), Map.of("sku", "WH-204", "days", "many"))) {
            assertEquals(400, post(estimate, Map.of("fields", invalid)).statusCode());
        }
        var data = Map.of("fields", current.get("values"));
        assertEquals(404, post(panel + "/actions/refill", data).statusCode());
        String id = Json.parse(post(estimate, data).body()).get("id").asText();
        assertTrue(backend.handle(id).await().requireText().contains("补货 94 件"));
        assertEquals("inventory/estimate", backend.info(id).worker());
        assertTrue(backend.sessions().isEmpty());
        for (String days : List.of("0", "-1", "91", "4294967297")) {
            var r = backend.act("inventory", "estimate", Map.of("sku", "WH-204", "days", days), null).await();
            assertEquals(RunResult.Status.FAILED, r.status());
        }
        var unknown = backend.act("support", "review", Map.of("orderId", "missing", "reason", "商品破损"), null);
        assertEquals(RunResult.Status.FAILED, unknown.await().status());
    }

    @Test void malformedInputsAndUnknownWorkersAreRejected() throws Exception {
        assertEquals(404, send(req("/runs/other")).statusCode());
        assertEquals(400, post("/runs", Map.of("worker", "no", "task", "task")).statusCode());
        assertEquals(400, post("/runs", Map.of("worker", "lead", "task", 123)).statusCode());
        assertEquals(400, post("/runs", Map.of("worker", "lead", "task", "x".repeat(530_000))).statusCode());
        assertEquals(400, send(req("/runs").POST(HttpRequest.BodyPublishers.ofString("{bad"))).statusCode());
    }

    @Test void healthAndPresetViewsComeFromTheIndependentJavaService() throws Exception {
        var health = Json.parse(send(req("/health")).body());
        assertEquals("embedded", health.at("/backend/mode").asText());
        assertEquals(400, post("/runs", Map.of("worker", "review", "task", "test", "model", "arbitrary")).statusCode());
        assertEquals(400, post("/runs", Map.of("worker", "review", "task", "test", "model", 42)).statusCode());
        assertEquals(api.port(), health.path("port").asInt());
        assertEquals(Runtime.version().feature(), health.path("java").asInt());
        assertEquals(400, post("/boards", Map.of("id", "bad", "title", "Test", "template", "blank",
                "preset", "private")).statusCode());
        assertEquals(400, post("/boards", Map.of("id", "bad", "title", "Test", "template", "blank",
                "preset", 4)).statusCode());
        var normal = post("/boards", Map.of("id", "regular", "title", "One", "template", "blank"));
        assertTrue(Json.parse(normal.body()).path("projections").isEmpty());
    }

    @Test void boardSnapshotsCommandsAndReconnectUseTheSameVersion() throws Exception {
        assertEquals(401, send(HttpRequest.newBuilder(URI.create(url + "/boards"))).statusCode());
        var init = post("/boards", Map.of("id","one", "title","First", "template","blank"));
        assertEquals(201, init.statusCode());
        assertEquals(1, Json.parse(init.body()).at("/board/version").asInt());
        var envelope = Map.of("type","post", "commandId","first", "expectedVersion",1,
                "input",Map.of("to","atlas","kind","message","text","test"));
        String endpoint = "/boards/one/commands";
        var submitted = post(endpoint, envelope);
        assertEquals(200, submitted.statusCode());
        assertEquals(2, Json.parse(submitted.body()).at("/board/version").asInt());
        assertEquals(1, Json.parse(post(endpoint, envelope).body()).at("/board/messages").size());
        assertEquals(409, post(endpoint, Map.of("type","post","commandId","stale","expectedVersion",1,
                "input",envelope.get("input"))).statusCode());
        assertEquals(409, post(endpoint, Map.of("type","post","commandId","first","expectedVersion",2,
                "input",envelope.get("input"))).statusCode());
        assertEquals(400, post(endpoint, Map.of("type","post","commandId","spoof","expectedVersion",2,
                "input",Map.of("to","atlas","kind","message","text","bad","from","other"))).statusCode());
        var stream = client.send(req("/boards/one/events").header("Last-Event-ID", "1").build(),
                HttpResponse.BodyHandlers.ofInputStream());
        try (var lines = new java.io.BufferedReader(new java.io.InputStreamReader(stream.body()))) {
            assertEquals("id: 2", lines.readLine());
            assertEquals("event: board", lines.readLine());
            assertEquals("data: {\"version\":2}", lines.readLine());
        }
        assertEquals(404, send(req("/boards/missing")).statusCode());
    }

    @Test void historyRetentionDoesNotEvictActiveRuns() {
        try (var limited = new Backend(Demo.workers(), new MemorySessions(), RunOptions.defaults(), 1, 1)) {
            String first = limited.submit("review", "first", null).await().id();
            var next = limited.submit("review", "second", null).await();
            assertThrows(NoSuchElementException.class, () -> limited.handle(first));
            assertEquals(next.id(), limited.runs().getFirst().id());
        }
    }
}
