package dev.jagent.server;

import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.jagent.core.*;
import dev.jagent.team.board.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

@Timeout(15)
class CollaborationTest {
    private Application app;
    private BoardService service;
    private Board board;

    @BeforeEach void setup() throws Exception {
        app = Application.offline(new MemorySessions());
        service = app.backend().collaboration();
        board = service.create("demo", "华东仓", "retail").board();
    }

    @AfterEach void close() { app.close(); }

    private BoardService.Command command(String type, Object input) {
        return new BoardService.Command(UUID.randomUUID().toString(), board.version, type, Json.parse(Json.write(input)));
    }

    private void execute(String type, Object input) {
        board = service.execute(board.id, command(type, input)).board();
    }

    private void await(String id, String status) throws Exception {
        for (int i = 0; i < 40; i++) {
            board = service.get(board.id).board();
            if (board.task(id).is(status)) return;
            service.awaitVersion(board.id, board.version, 100);
        }
        fail("Expected " + status + " but got " + board.task(id).status + " " + board.task(id).summary);
    }

    private ObjectNode spec(String goal, String... deps) {
        var s = new Assignment("独立复核", goal, "iris", "offline", List.of("calc","policy"),
                List.of("review"), "目标 {{goal}} · {{warehouse}}", List.of(), List.of(deps), "team",
                List.of(), "me", "summary", 8, 3, "pause");
        return (ObjectNode) Json.parse(Json.write(s));
    }

    @Test void desktopExercisesAreScopedOfflineAndPreserveCompletedRounds() throws Exception {
        assertThrows(IllegalStateException.class, () -> execute("host.practice", Map.of()));
        for (var option : service.presets().get("blank")) {
            assertEquals(3, option.roles().size());
            board = service.create(option.id(), option.label(), "blank", option.id()).board();
            var plan = app.backend().plan(board.id, "开始协作", null, null);
            assertEquals(option.roles(), plan.steps().stream().map(s -> s.spec().agent()).toList());
            assertTrue(plan.steps().stream().allMatch(s -> "workflow".equals(s.spec().model())));
            execute("assignTeam", Map.of("steps",plan.steps(),"start",true));
            boolean stock = option.id().equals("stock-review");
            await("T-03", stock ? "review" : "waiting");
            assertFalse(board.task("T-01").summary.startsWith("{"));
            assertThrows(IllegalStateException.class, () -> execute("host.practice", Map.of()));
            if (!stock) {
                var question = board.task("T-03").pendingQuestion;
                execute("post", Map.of("kind","reply","to","T-03","quote",question.id(),"text",question.choices().getFirst()));
                await("T-03","review");
            }
            assertEquals(3, service.get(board.id).reworkable().size());
            execute("taskMemory", Map.of("task", "T-03", "revision", 1, "text", "本轮演练的提示"));
            assertNotNull(board.task("T-03").memory);
            assertNotNull(board.task("T-03").handoff);
            var first = board.task("T-03").output;
            execute("review",Map.of("task","T-03","verdict","pass","file",first));
            assertTrue(service.get(board.id).reworkable().isEmpty());
            execute("host.practice",Map.of());
            await("T-03",stock ? "review" : "waiting");
            assertEquals(2,board.task("T-03").revision);
            assertNull(board.task("T-03").decision);
            assertNull(board.task("T-03").memory, "a fresh practice round cannot retain the previous note");
            if (stock) {
                assertEquals(2, board.task("T-03").handoff.revision());
                assertNull(board.task("T-03").handoff.memoryId());
            } else assertNull(board.task("T-03").handoff, "a parked task has not run in this round");
            assertNotNull(board.file(first));
            assertThrows(IllegalStateException.class, () -> execute("review",Map.of("task","T-03","verdict","pass","file",first)));
        }
    }

    @Test void taskNoteIsUserDataAndLiveInboxCannotRecoverReassignedMessages() throws Exception {
        var requests = new java.util.concurrent.CopyOnWriteArrayList<Model.Request>();
        var sender = Agent.builder().model((req, out) -> {
            if (req.messages().getLast().role() == Message.Role.TOOL) return Model.Reply.text("已通知");
            return Model.Reply.call("send", "team_send", Json.write(Map.of("to", "T-02", "text", "旧指派库存")));
        }).build();
        var receiver = Agent.builder().model((req, out) -> {
            requests.add(req);
            if (req.messages().getLast().role() == Message.Role.TOOL) return Model.Reply.text("核验完成");
            return Model.Reply.call("read", "team_inbox", "{}");
        }).build();
        try (var host = new Backend(Map.of("stock", sender, "audit", receiver), new MemorySessions(), RunOptions.defaults())) {
            service = host.collaboration();
            board = service.create("live", "核验", "blank").board();
            var stock = new Assignment("库存", "通知复核员", "stock", "registered", List.of("team_send"),
                    List.of(), "{{goal}}", List.of(), List.of(), "team", List.of(), "none", "summary", 4, 3, "pause");
            var audit = new Assignment("复核", "核对库存", "audit", "registered", List.of("team_inbox"),
                    List.of(), "{{goal}}", List.of(), List.of(), "team", List.of(), "none", "summary", 4, 3, "pause");
            execute("assign", Map.of("spec", stock));
            execute("assign", Map.of("spec", audit));
            execute("accept", Map.of("task", "T-01"));
            await("T-01", "done");
            execute("assign", Map.of("task", "T-01", "spec", stock));
            assertTrue(board.inbox("T-02").stream().anyMatch(m -> m.text().contains("旧指派库存")));
            execute("post", Map.of("to", "T-02", "kind", "message", "text", "当前核对要求"));
            execute("taskMemory", Map.of("task", "T-02", "revision", 1, "text", "冻结件不可用"));
            execute("accept", Map.of("task", "T-02"));
            await("T-02", "done");

            assertEquals(2, requests.size());
            var first = requests.getFirst();
            assertFalse(first.system().contains("冻结件不可用"));
            assertEquals(Message.Role.USER, first.messages().getLast().role());
            assertTrue(first.messages().getLast().text().contains("冻结件不可用"));
            assertTrue(first.messages().getLast().text().contains("当前核对要求"));
            var inbox = requests.getLast().messages().getLast();
            assertEquals(Message.Role.TOOL, inbox.role());
            assertTrue(inbox.text().contains("当前核对要求"));
            assertFalse(inbox.text().contains("冻结件不可用"));
            assertFalse(Json.write(requests).contains("旧指派库存"));
            var task = board.task("T-02");
            assertEquals(task.memory.id(), task.handoff.memoryId());
            assertFalse(Json.write(task.handoff).contains("冻结件不可用"));
        }
    }

    @Test void editedSkillMustBeReconfirmedBeforeAStoredAssignmentCanRun(@TempDir Path root) throws Exception {
        var path = java.nio.file.Files.createDirectories(root.resolve("skills/audit")).resolve("SKILL.md");
        var store = BoardStore.directory(root.resolve("boards"));
        var assignment = new Assignment("费用核验", "核查发票", "finance", "registered", List.of("open_skill"),
                List.of("audit"), "{{goal}}", List.of(), List.of(), "team", List.of(), "none", "summary", 8, 3, "pause");
        var calls = new java.util.concurrent.atomic.AtomicInteger();
        for (String version : List.of("first", "changed")) {
            java.nio.file.Files.writeString(path, "---\ndescription: 核对报销单\n---\n" + version);
            var finance = Agent.builder().model((req, out) -> {
                calls.incrementAndGet();
                return Model.Reply.text("核对完成");
            }).plugin(dev.jagent.tools.Skills.from(root.resolve("skills"))).build();
            try (var host = new Backend(Map.of("finance", finance), new MemorySessions(), RunOptions.defaults())) {
                service = host.collaboration(store);
                board = service.create("claims", "财务", "blank").board();
                var skill = service.catalog().skill("audit");
                assertEquals("核对报销单", skill.description());
                if (version.equals("first")) {
                    execute("assign", Map.of("spec", assignment));
                    assertEquals(skill.version(), board.task("T-01").skillVersions.get("audit"));
                } else {
                    assertNotEquals(skill.version(), board.task("T-01").skillVersions.get("audit"));
                    execute("accept", Map.of("task", "T-01"));
                    await("T-01", "failed");
                    assertTrue(board.task("T-01").summary.contains("技能已更新"));
                    assertEquals(0, calls.get());
                    execute("assign", Map.of("task", "T-01", "spec", assignment));
                    execute("accept", Map.of("task", "T-01"));
                    await("T-01", "done");
                    assertEquals(1, calls.get());
                }
            }
        }
    }

    @Test void selectedRecordDrivesDecisionEvidenceTasksAndRestoredSnapshots(@TempDir Path dir) throws Exception {
        assertEquals(4, service.presets().get("retail").size());
        assertEquals("华东仓补货计划", service.presets().get("retail").getFirst().suggestedTitle());
        assertThrows(IllegalArgumentException.class, () -> service.create("bad", "未知", "retail", "unknown"));
        assertThrows(IllegalArgumentException.class, () -> service.create("wrong", "普通", "blank", "WH-318"));
        try (var host = Application.offline(new MemorySessions())) {
            service = host.backend().collaboration(BoardStore.directory(dir));
            var view = service.create("south", "华南补货", "retail", "WH-318");
            board = view.board();
            var plan = (RetailStock.Projection) view.projections().get("replenishment");
            assertEquals("WH-318", view.variables().get("sku"));
            assertEquals("华南仓", plan.warehouse());
            assertEquals(32, plan.units());
            assertEquals(84, plan.demand());
            assertEquals(40, plan.include());
            assertEquals(52, plan.exclude());
            assertEquals(List.of(4, 5, 8, 6, 4, 7, 8), plan.orders());
            assertTrue(board.message(board.data.get("question")).text().contains("PO-315"));
            assertThrows(IllegalStateException.class, () -> service.create("south", "华南补货", "retail", "WH-204"));
            execute("decide", Map.of("question", board.data.get("question"), "choice", "include", "quantity", 1));
            assertEquals("40", board.data.get("quantity"));
            assertTrue(board.file(board.task("T-04").output).text().contains("WH-318"));
            execute("assign", Map.of("spec", spec("查证", "T-04")));
            execute("accept", Map.of("task", "T-05"));
            await("T-05", "review");
            var evidence = board.file(board.task("T-05").output).text();
            assertTrue(evidence.contains("华南仓") && evidence.contains("84 件"));
            assertFalse(evidence.contains("WH-204") || evidence.contains("华东仓"));
        }
        try (var host = Application.offline(new MemorySessions())) {
            service = host.backend().collaboration(BoardStore.directory(dir));
            var restored = service.get("south");
            board = restored.board();
            var plan = (RetailStock.Projection) restored.projections().get("replenishment");
            assertEquals("WH-318", plan.sku());
            assertEquals("40", board.data.get("quantity"));
            execute("period", Map.of("days", 7));
            assertEquals("0", board.data.get("quantity"));
            assertTrue(board.task("T-05").is("paused"));
            assertThrows(IllegalStateException.class, () -> execute("request", Map.of()));
            assertFalse(board.data.containsKey("intent"));
        }
    }

    @Test void quantityIsAuthoritativeAndIntentsExpire() {
        var q = board.data.get("question");
        assertEquals(List.of("T-03"), board.task("T-04").waitingFor);
        var command = command("decide", Map.of("question", q, "choice", "exclude", "quantity", -1));
        board = service.execute(board.id, command).board();
        assertEquals("94", board.data.get("quantity"));
        assertEquals(board.version, service.execute(board.id, command).board().version);
        assertThrows(IllegalStateException.class, () -> execute("decide", Map.of("question", q, "choice", "include")));
        execute("request", Map.of("note", "明确本次申请"));
        var stale = board.data.get("intent");
        execute("period", Map.of("days", 7));
        assertEquals("38", board.data.get("quantity"));
        assertThrows(IllegalStateException.class, () -> execute("approve", Map.of("intent", stale)));
        execute("period", Map.of("days", 21));
        assertEquals("150", board.data.get("quantity"));
        execute("reopen", Map.of());
        assertNull(board.task("T-04").output);
        assertFalse(board.data.containsKey("quantity"));
        execute("decide", Map.of("question", board.data.get("question"), "choice", "include"));
        assertEquals("126", board.data.get("quantity"));
        execute("period", Map.of("days", 7));
        assertEquals("14", board.data.get("quantity"));
        execute("period", Map.of("days", 14));
        assertEquals("70", board.data.get("quantity"));
        execute("request", Map.of());
        var intent = board.data.get("intent");
        execute("approve", Map.of("intent", intent));
        assertThrows(IllegalStateException.class, () -> execute("approve", Map.of("intent", intent)));
        assertThrows(IllegalStateException.class, () -> execute("reopen", Map.of()));
    }

    @Test void configurationIsValidatedAtomically() {
        var original = board.version;
        var missing = spec("复核");
        missing.putArray("tools").add("policy");
        var denied = spec("复核");
        denied.withArray("tools").add("admin");
        var sensitive = spec("复核");
        sensitive.withArray("tools").add("notify");
        for (var s : List.of(missing, denied, sensitive, spec("复核").put("prompt", "{{unknown}}"), spec("错误", "T-05"))) {
            assertThrows(IllegalArgumentException.class, () -> execute("assign", Map.of("spec", s)));
        }
        assertEquals(original, service.get("demo").board().version);
        var a = spec("复核");
        execute("assign", Map.of("spec", a));
        execute("assign", Map.of("spec", spec("后续", "T-05")));
        assertThrows(IllegalArgumentException.class,
                () -> execute("assign", Map.of("task", "T-05", "spec", spec("循环", "T-06"))));
        assertEquals("目标 复核 · 华东仓", board.task("T-05").resolved);
        assertEquals(1, board.task("T-05").revision);
    }

    @Test void workerRunsAfterDependenciesAndReturnsForReview() throws Exception {
        execute("assign", Map.of("spec", spec("复核", "T-03")));
        execute("accept", Map.of("task", "T-05"));
        assertEquals("blocked", board.task("T-05").status);
        execute("decide", Map.of("choice", "include", "question", board.data.get("question")));
        await("T-05", "review");
        var first = board.task("T-05").output;
        assertTrue(board.file(first).text().contains("计入在途 24"));
        execute("review", Map.of("task", "T-05", "file", first, "verdict", "return", "feedback", "请补齐依据"));
        execute("resume", Map.of("task", "T-05"));
        await("T-05", "review");
        var second = board.task("T-05").output;
        assertTrue(board.file(second).text().contains("请补齐依据"));
        assertNotEquals(first, second);
        assertThrows(IllegalStateException.class, () -> execute("review", Map.of("task", "T-05", "file", first, "verdict", "pass")));
        execute("review", Map.of("task", "T-05", "file", second, "verdict", "pass"));
        assertEquals("done", board.task("T-05").status);
        execute("reopen", Map.of());
        assertEquals("paused", board.task("T-05").status);
        assertNull(board.task("T-05").output);
    }

    @Test void offlineHandoffDoesNotRepublishTaskMemoryOrPrivateMailToTheNextAssignee() throws Exception {
        execute("assign", Map.of("spec", spec("清点记录").put("reviewer","none")));
        execute("assign", Map.of("spec", spec("复核记录", "T-05")));
        execute("taskMemory", Map.of("task", "T-05", "revision", 1, "text", "仅发给清点员的提示"));
        execute("post", Map.of("to", "T-05", "kind", "message", "text", "清点员的收件内容"));
        execute("accept", Map.of("task", "T-06"));
        execute("accept", Map.of("task", "T-05"));
        await("T-06", "review");
        var original = board.task("T-05");
        var receiver = board.task("T-06");
        assertEquals(original.memory.id(), original.handoff.memoryId());
        assertEquals(1, original.handoff.messages().size());
        assertEquals(original.output, receiver.handoff.dependencies().getFirst().file());
        for (var task : List.of(original, receiver)) {
            var text = board.file(task.output).text();
            assertFalse(text.contains("仅发给清点员的提示"));
            assertFalse(text.contains("清点员的收件内容"));
            assertTrue(text.contains("清点记录"));
        }
    }

    @Test void questionAndReplyUnblockOnlyTheirBoundExecution() throws Exception {
        execute("assign", Map.of("spec", spec("/ask 这次允许计入吗？")));
        execute("accept", Map.of("task", "T-05"));
        await("T-05", "waiting");
        var question = board.messages.getLast();
        assertThrows(IllegalArgumentException.class, () -> execute("post",
                Map.of("from", "T-04", "to", "T-05", "kind", "message", "text", "伪造")));
        execute("post", Map.of("to", "T-05", "kind", "message", "text", "普通消息"));
        assertEquals("waiting", board.task("T-05").status);
        var answer = Map.of("to", "T-05", "kind", "reply", "quote", question.id(), "text", "按已确认数");
        execute("post", answer);
        await("T-05", "review");
        assertTrue(board.file(board.task("T-05").output).text().contains("按已确认数"));
        assertThrows(IllegalStateException.class, () -> execute("post", answer));
    }

    @Test void aRetryRetiresOnlyTheInterruptedQuestionEvenWithoutReassignment() throws Exception {
        execute("assign", Map.of("spec", spec("/ask 原单的项目归属？")));
        execute("accept", Map.of("task", "T-05"));
        await("T-05", "waiting");
        var old = board.messages.getLast();
        execute("pause", Map.of("task", "T-05"));
        execute("resume", Map.of("task", "T-05"));
        await("T-05", "waiting");
        var current = board.messages.getLast();
        assertEquals(old.from(), current.from());
        assertNotEquals(current.id(), old.id());
        var previous = board.version;
        assertThrows(IllegalStateException.class, () -> execute("post",
                Map.of("to","T-05","kind","reply","quote",old.id(),"text","过期选择")));
        assertEquals(previous, service.get(board.id).board().version);
        execute("post", Map.of("to","T-05","kind","reply","quote",current.id(),"text","当前决定"));
        await("T-05", "review");
        assertTrue(board.file(board.task("T-05").output).text().contains("当前决定"));
    }

    @Test void bothPeersMustAgreeAndNewAssigneeGetsNoOldMail() throws Exception {
        execute("assign", Map.of("spec", spec("不公开").put("channel", "lead")));
        execute("post", Map.of("to", "T-05", "kind", "message", "text", "私聊"));
        var quote = board.messages.getLast().id();
        execute("post", Map.of("to", "all", "kind", "broadcast", "text", "公开"));
        assertTrue(board.inbox("T-05").stream().noneMatch(m -> m.text().equals("公开")));
        assertThrows(IllegalArgumentException.class, () -> execute("post", Map.of("kind", "delivery",
                "file", board.task("T-01").output, "to", "T-05", "text", "受限")));
        execute("assign", Map.of("spec", spec("/send T-05 你好")));
        execute("accept", Map.of("task", "T-06"));
        await("T-06", "failed");
        execute("assign", Map.of("task", "T-05", "spec", spec("新任务")));
        assertTrue(board.inbox("T-05").stream().noneMatch(m -> m.text().equals("私聊")));
        assertThrows(IllegalArgumentException.class, () -> execute("post", Map.of("kind", "message",
                "text", "转达", "quote", quote, "to", "T-05")));
    }

    @Test void budgetsAndApprovalsAreEnforcedByRuntime() throws Exception {
        execute("assign", Map.of("spec", spec("预算").put("maxCalls", 1)));
        execute("accept", Map.of("task", "T-05"));
        await("T-05", "failed");
        var sensitive = spec("/write 新建申请");
        sensitive.withArray("tools").add("write");
        execute("assign", Map.of("spec", sensitive, "confirmed", true));
        execute("accept", Map.of("task", "T-06"));
        var run = app.backend().handle(board.task("T-06").run);
        for (int i = 0; i < 100 && run.approvals().isEmpty(); i++) Thread.sleep(10);
        var approval = run.approvals().getFirst();
        assertEquals("write", approval.tool());
        assertTrue(run.approve(approval.id(), false));
        await("T-06", "failed");
        assertFalse(run.approve(approval.id(), true));
    }

    @Test void peerQuestionHasOneBoundResponderAndNoOwnerShortcut() throws Exception {
        execute("assign", Map.of("spec", spec("/ask-peer T-06 请核算当期需求")));
        execute("assign", Map.of("spec", spec("核算")));
        execute("accept", Map.of("task", "T-05"));
        await("T-05", "waiting");
        var question = board.messages.getLast();
        assertEquals("T-06", question.to());
        assertThrows(IllegalArgumentException.class, () -> execute("post", Map.of(
                "to", "T-05", "kind", "reply", "quote", question.id(), "text", "代答")));
        execute("accept", Map.of("task", "T-06"));
        await("T-05", "review");
        await("T-06", "review");
        assertTrue(board.file(board.task("T-05").output).text().contains("任务回复"));
        assertTrue(board.messages.stream().anyMatch(m -> question.id().equals(m.quote())
                && m.from().id().equals("T-06") && m.to().equals("T-05")));
    }

    @Test void asksDoNotDeadlockOrFollowReassignedRecipients() throws Exception {
        execute("assign", Map.of("spec", spec("/ask-peer T-06 依赖"), "confirmed", false));
        execute("assign", Map.of("spec", spec("等 T-05", "T-05")));
        execute("accept", Map.of("task", "T-05"));
        await("T-05", "failed");
        assertTrue(board.task("T-05").summary.contains("等待当前任务"));
        execute("assign", Map.of("task", "T-06", "spec", spec("独立")));
        execute("retry", Map.of("task", "T-05"));
        await("T-05", "waiting");
        execute("assign", Map.of("task", "T-06", "spec", spec("改派")));
        await("T-05", "failed");
        assertTrue(board.inbox("T-06").stream().noneMatch(m -> m.kind().equals("question")));
    }

    @Test void snapshotsAndReceiptsSurviveRestartWithoutReplayingCalls(@TempDir Path dir) throws Exception {
        app.close();
        app = Application.offline(new MemorySessions());
        service = app.backend().collaboration(BoardStore.directory(dir));
        board = service.create("persist", "本地工作区", "blank").board();
        var assign = command("assign", Map.of("spec", spec("/ask 正在等待")));
        service.execute(board.id, assign);
        board = service.get("persist").board();
        execute("accept", Map.of("task", "T-01"));
        await("T-01", "waiting");
        app.close();
        app = Application.offline(new MemorySessions());
        service = app.backend().collaboration(BoardStore.directory(dir));
        var restored = service.execute("persist", assign).board();
        assertEquals(1, restored.tasks.size());
        assertEquals("paused", restored.task("T-01").status);
        assertTrue(app.backend().runs().isEmpty());
    }
}
