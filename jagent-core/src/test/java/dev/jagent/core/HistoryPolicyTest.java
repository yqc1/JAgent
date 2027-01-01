package dev.jagent.core;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class HistoryPolicyTest {
    @Test void recentToolsShouldNotCrowdOutAnEarlierDecision() throws Exception {
        var result = "x".repeat(21_000);
        assertTrue(result.length() <= Limits.defaults().toolResultChars());
        var history = List.of(Message.user("只准备草稿，等我确认。" + "条目".repeat(600)), Message.assistant("好的"),
                Message.user("核查库存"), Model.Reply.call("a", "stock", "{}").message(), Message.tool("a", result),
                Model.Reply.call("b", "frozen", "{}").message(), Message.tool("b", result),
                Model.Reply.call("c", "orders", "{}").message(), Message.tool("c", result), Message.assistant("可用 18 件"));
        assertTrue(Json.write(history.subList(2, history.size())).length() < 64_000);
        assertTrue(Json.write(history).length() > 64_000);
        var selected = HistoryPolicy.compact(64_000).select(history);
        assertEquals(4, selected.size());
        assertEquals(List.of(history.get(0), history.get(1), history.get(2), history.getLast()), selected);
        var store = new MemorySessions();
        try (var lease = store.acquire("stock")) { lease.save(history); }
        var agent = Agent.builder().model((request, stream) -> Model.Reply.text("ok")).build();
        agent.run("continue", RunOptions.defaults().withSession(store, "stock")).requireText();
        assertEquals(new SessionStore.HistoryReduction(2, 2, 3, false),
                store.get("stock").receipts().getLast().historyReduction());
    }

    @Test void restoreTheNewestToolExchangesAsAUnitInProviderOrder() {
        var calls = List.of(new Message.Call("first", "read", "{}"), new Message.Call("second", "read", "{}"));
        var history = List.of(Message.user("old"), Model.Reply.call("other", "read", "{}").message(),
                Message.tool("other", "x".repeat(900)), Message.assistant("old answer"), Message.user("new"),
                new Message(Message.Role.ASSISTANT, "", calls, null, null),
                Message.tool("first", "one"), Message.tool("second", "two"), Message.assistant("new answer"));
        var expected = new ArrayList<>(List.of(history.get(0), history.get(3)));
        expected.addAll(history.subList(4, 9));
        assertEquals(expected, HistoryPolicy.compact(Json.write(expected).length()).select(history));
        var pairs = List.of(history.get(0), history.get(3), history.get(4), history.get(8));
        assertEquals(pairs, HistoryPolicy.compact(Json.write(pairs).length() + 100).select(history));
        assertEquals(history, HistoryPolicy.compact(Json.write(history).length()).select(history));
    }

    @Test void countJsonSeparatorsAndKeepOnlyConsecutiveTurns() {
        var history = List.of(Message.user("draft"), Message.assistant("ok"), Message.user("cancel"),
                Message.assistant("x".repeat(900)), Message.user("now"), Message.assistant("done"));
        int exact = Json.write(history).length();
        assertEquals(history, HistoryPolicy.compact(exact).select(history));
        assertEquals(history.subList(2, 6), HistoryPolicy.compact(exact - 1).select(history));
        assertEquals(history.subList(4, 6), HistoryPolicy.compact(600).select(history));
        var imported = List.of(Message.user("draft"), Message.assistant("correction".repeat(100)),
                Message.assistant("done"));
        assertTrue(HistoryPolicy.compact(400).select(imported).isEmpty());
    }

    @Test void oversizedAnswerKeepsBothEndsWithoutRewritingTheSessionOrResendingPrivateData() throws Exception {
        var store = new MemorySessions();
        var refs = List.of("local-source");
        var host = RunContext.HOST_CALL + "1";
        var question = Message.user("复核补货建议");
        var answer = Message.assistant("华东仓" + "😃\n\"\\\t".repeat(12_000) + "最终建议 94 件");
        var history = List.of(new Message(Message.Role.USER, "private", List.of(), null, null, refs),
                new Message(Message.Role.ASSISTANT, "secret", List.of(), null, null, refs),
                question, Model.Reply.call(host, "inspect", "{}").message(), Message.tool(host, "hidden"), answer);
        try (var lease = store.acquire("stock")) { lease.save(history); }
        var events = new ArrayList<RunEvent>();
        var request = new AtomicReference<List<Message>>();
        var agent = Agent.builder().model((r, out) -> {
            request.set(r.messages());
            return Model.Reply.text("ok");
        }).build();
        String current = "x".repeat(65_000);
        var options = RunOptions.defaults().withSession(store, "stock").onEvent(events::add);
        assertEquals("ok", agent.run(current, options).requireText());
        var sent = request.get();
        assertEquals(3, sent.size());
        assertEquals(question, sent.getFirst());
        assertEquals(Message.user(current), sent.getLast());
        var excerpt = sent.get(1);
        assertEquals(Message.Role.ASSISTANT, excerpt.role());
        assertTrue(excerpt.text().startsWith("华东仓") && excerpt.text().endsWith("最终建议 94 件"));
        assertTrue(excerpt.text().contains("[middle omitted]"));
        assertTrue(StandardCharsets.UTF_8.newEncoder().canEncode(excerpt.text()));
        assertTrue(Json.write(sent.subList(0, 2)).length() <= 64_000);
        assertEquals(history, store.get("stock").messages().subList(0, history.size()));
        var reduction = store.get("stock").receipts().getLast().historyReduction();
        var cut = reduction.answerCut();
        assertNotNull(cut);
        assertEquals(new SessionStore.HistoryReduction(1, 1, 0, true, cut), reduction);
        assertEquals(answer.text().length(), cut.originalChars());
        assertEquals(excerpt.text(), answer.text().substring(0, cut.prefixEnd()) + cut.marker()
                + answer.text().substring(cut.suffixStart()));
        assertFalse(Json.write(reduction).contains("华东仓"));
        assertFalse(Json.write(reduction).contains("secret"));
        var event = events.stream().filter(e -> e.type() == RunEvent.Type.CONTEXT_COMPACTED).findFirst().orElseThrow();
        assertEquals(Map.of("before", 2, "after", 2,
                "beforeContentChars", (long) question.text().length() + answer.text().length(),
                "afterContentChars", (long) question.text().length() + excerpt.text().length()), event.data());
    }

    @Test void storedAnswerRangePreservesLiteralMarkersAndIsNotSharedAcrossSessions(
            @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var store = new FileSessions(directory);
        var marker = "\n...[middle omitted]...\n";
        String answer = "开始" + marker + "先核对版本。😄".repeat(800) + marker + "原文结束";
        var request = new AtomicReference<List<Message>>();
        var policy = HistoryPolicy.compact(1_000);
        var agent = Agent.builder().model((r, stream) -> {
            request.set(r.messages());
            return Model.Reply.text("ok");
        }).history(policy).build();
        try (var lease = store.acquire("long")) {
            lease.save(List.of(Message.user("准备报告"), Message.assistant(answer)));
        }
        agent.run("核对", RunOptions.defaults().withSession(store, "long")).requireText();
        var selected = request.get().get(1).text();
        var snapshot = new FileSessions(directory).get("long");
        var cut = snapshot.receipts().getLast().historyReduction().answerCut();
        assertEquals(answer, snapshot.messages().get(1).text());
        assertEquals(marker, cut.marker());
        assertEquals(selected, answer.substring(0, cut.prefixEnd()) + marker + answer.substring(cut.suffixStart()));
        assertEquals(3, selected.split(java.util.regex.Pattern.quote(marker), -1).length - 1);
        assertTrue(cut.prefixEnd() < cut.suffixStart());
        assertTrue(StandardCharsets.UTF_8.newEncoder().canEncode(selected));
        assertFalse(Json.write(request.get()).contains("answerCut"));

        var other = RunOptions.defaults().withSession(store, "short");
        agent.run("x".repeat(1_024), other).requireText();
        agent.run("继续", other).requireText();
        var dropped = store.get("short").receipts().getLast().historyReduction();
        assertFalse(dropped.lastAnswerExcerpt());
        assertNull(dropped.answerCut());
        assertFalse(Json.write(dropped).contains("answerCut"));
    }

    @Test void receiptsDescribeOnlyEligibleHistoryAndSurviveReload(
            @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var store = new FileSessions(directory);
        var options = RunOptions.defaults().withSession(store, "report");
        var inputs = new ArrayList<List<Message>>();
        Model model = (request, stream) -> {
            inputs.add(request.messages());
            return Model.Reply.text("ok");
        };
        var agent = Agent.builder().model(model).history(HistoryPolicy.compact(500)).build();
        var privateAgent = Agent.builder().model(model).localReferences(List.of("source")).build();
        agent.run("x".repeat(600), options).requireText();
        privateAgent.run("private question", options).requireText();
        assertEquals(List.of(Message.user("private question")), inputs.getLast());
        agent.run("new", options).requireText();
        assertEquals(List.of(Message.user("new")), inputs.getLast());
        agent.run("check", options).requireText();
        assertEquals(List.of(Message.user("new"), Message.assistant("ok"), Message.user("check")), inputs.getLast());
        var receipts = new FileSessions(directory).get("report").receipts();
        assertNull(receipts.getFirst().historyReduction());
        assertFalse(Json.write(receipts.getFirst()).contains("historyReduction"));
        assertNull(receipts.get(1).historyReduction());
        assertEquals(new SessionStore.HistoryReduction(1, 0, 0, false), receipts.get(2).historyReduction());
        assertEquals(new SessionStore.HistoryReduction(2, 1, 0, false), receipts.getLast().historyReduction());
        assertFalse(Json.write(receipts).contains("private question"));
        assertFalse(Json.write(inputs).contains("historyReduction"));
        assertFalse(Json.write(store.summaries()).contains("historyReduction"));
    }

    @Test void importedTurnWithOnlyOneMarkedMessageIsEntirelyPrivate() throws Exception {
        var source = List.of("only-once");
        var history = List.of(
                Message.user("visible"), Message.assistant("ok"),
                Message.user("private question"),
                new Message(Message.Role.ASSISTANT, "private answer", List.of(), null, null, source),
                Message.user("private tool question"), Model.Reply.call("id", "read", "{}").message(),
                new Message(Message.Role.TOOL, "private result", List.of(), "id", null, source),
                Message.assistant("private summary"),
                new Message(Message.Role.USER, "private ask", List.of(), null, null, source),
                Message.assistant("private reply"),
                Message.user("visible again"), Message.assistant("ok"));
        var store = new MemorySessions();
        try (var lease = store.acquire("report")) { lease.save(history); }
        var actual = new AtomicReference<List<Message>>();
        var agent = Agent.builder().model((request, stream) -> {
            actual.set(request.messages());
            return Model.Reply.text("ok");
        }).build();
        agent.run("continue", RunOptions.defaults().withSession(store, "report")).requireText();
        assertEquals(List.of(Message.user("visible"), Message.assistant("ok"),
                Message.user("visible again"), Message.assistant("ok"), Message.user("continue")), actual.get());
        assertEquals(history, store.get("report").messages().subList(0, history.size()));
    }

    @Test void customHistoryAndChildWorkDoNotClaimToKeepASuffix() throws Exception {
        var store = new MemorySessions();
        var options = RunOptions.defaults().withSession(store, "report");
        Model model = (request, stream) -> Model.Reply.text("ok");
        var recent = Agent.builder().model(model).history(HistoryPolicy.recent(1)).build();
        recent.run("first", options).requireText();
        recent.run("second", options).requireText();
        assertEquals(new SessionStore.HistoryReduction(1, 0, 0, false),
                store.get("report").receipts().getLast().historyReduction());
        var custom = Agent.builder().model(model).history(h -> h.subList(0, 2)).build();
        custom.run("custom", options).requireText();
        assertNull(store.get("report").receipts().getLast().historyReduction());
        Worker delegate = (task, context) -> context.child("child", recent, task);
        delegate.run("child", options).requireText();
        assertNull(store.get("report").receipts().getLast().historyReduction());
    }

    @Test void neverInventAReplyOrTruncateUserInstructionsAndStructuredData() {
        var question = Message.user("question");
        String large = "x".repeat(1_000);
        var policy = HistoryPolicy.compact(400);
        assertThrows(IllegalArgumentException.class, () -> HistoryPolicy.compact(0));
        assertTrue(HistoryPolicy.compact(1).select(List.of(question, Message.assistant(large))).isEmpty());
        assertTrue(policy.select(List.of(Message.user(large), Message.assistant("ok"))).isEmpty());
        for (var structured : List.of("  " + Json.write(Map.of("data", large)), Json.write(List.of(large)), Json.write(large),
                "<data>" + large + "</data>", "Output:\n```\n" + large + "\n```")) {
            assertTrue(policy.select(List.of(question, Message.assistant(structured))).isEmpty());
        }
        assertTrue(policy.select(List.of(question, new Message(Message.Role.ASSISTANT,
                large, List.of(), null, null, List.of("local")))).isEmpty());
        var incomplete = List.of(question, Model.Reply.call("id", "read", "{}").message(), Message.tool("id", large));
        assertTrue(policy.select(incomplete).isEmpty());
        assertEquals(incomplete, HistoryPolicy.compact(2_000).select(incomplete));
    }
}
