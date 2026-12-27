package dev.jagent.team;

import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(12)
class AutoTeamTest {
    private static final String PLAN = """
            {"tasks":[{"title":"成本","task":"calculate costs","after":[]},
                      {"title":"风险","task":"review risks","after":[]},
                      {"title":"复核","task":"cross-check the cost","after":[1]}]}
            """;

    private static Agent main(Model model) {
        return Agent.builder().name("assistant").model(model).instructions("Keep source references.").build();
    }

    @Test void aDirectAnswerNeedsNoPlanningCallAndDoesNotModifyTheOriginalAgent() {
        var original = main((request, send) -> {
            assertEquals(List.of(AutoTeam.TOOL), request.tools().stream().map(Tool.Spec::name).toList());
            assertTrue(request.system().contains("Keep source references."));
            return Model.Reply.text("Hi");
        });
        var result = new AutoTeam(original).run("hello");
        assertEquals("Hi", result.requireText());
        assertEquals(1, result.usage().modelCalls());
        assertEquals(0, result.usage().toolCalls());
        assertEquals(1, result.outputs().size());
        assertTrue(original.tools().isEmpty());
    }

    @Test void independentTasksRunInParallelAndOnlyDeclaredReportsFlowToChildren() throws Exception {
        var barrier = new CyclicBarrier(2);
        var store = new MemorySessions();
        var settings = RunOptions.defaults().withSession(store, "dialog");
        var main = main((request, send) -> {
            var last = request.messages().getLast();
            if (request.tools().isEmpty()) {
                assertEquals(1, request.messages().size());
                assertFalse(last.text().contains("private chat"));
                if (last.text().startsWith("cross-check")) {
                    assertTrue(last.text().contains("cost result"));
                    assertFalse(last.text().contains("risk result"));
                    return Model.Reply.text("checked");
                }
                barrier.await(4, TimeUnit.SECONDS);
                return Model.Reply.text(last.text().startsWith("calculate") ? "cost result" : "risk result");
            }
            if (last.role() == Message.Role.USER) return Model.Reply.call("team1", AutoTeam.TOOL, PLAN);
            var reports = Json.parse(last.text()).get("tasks");
            assertEquals(3, reports.size());
            assertEquals("checked", reports.get(2).path("text").asText());
            assertEquals("risk result", reports.get(1).path("text").asText());
            return Model.Reply.text("Combined answer");
        });
        var restricted = main.restrictedTo(List.of(), t -> t).tools(Tool.of(
                new Tool.Spec("private_tool", "parent only", Json.parse("{}"), Tool.Risk.WRITE),
                (args, ctx) -> { throw new AssertionError(); })).build();
        var worker = new AutoTeam(restricted);
        for (int turn = 1; turn <= 2; turn++) {
            var handle = worker.start("private chat " + turn, settings);
            var result = handle.await();
            assertEquals("Combined answer", result.requireText());
            assertEquals(5, result.usage().modelCalls());
            assertEquals(1, result.usage().toolCalls());
            var plan = handle.eventsAfter(0, Duration.ZERO).stream()
                    .filter(e -> e.type() == RunEvent.Type.TEAM_PLANNED).findFirst().orElseThrow();
            assertEquals("assistant/auto", plan.path());
            assertFalse(Json.write(plan.data()).contains("calculate costs"));
            assertTrue(result.outputs().stream().anyMatch(o -> o.path().equals("assistant/auto/t3")));
            var session = store.get("dialog");
            assertEquals(turn, session.revision());
            assertEquals(turn * 4, session.messages().size());
            assertEquals("Combined answer", session.messages().getLast().text());
        }
    }

    @Test void independentWorkCanOmitDependencies() {
        var worker = new AutoTeam(main((request, send) -> {
            if (request.tools().isEmpty()) return Model.Reply.text("ok");
            var last = request.messages().getLast();
            if (last.role() == Message.Role.USER)
                return Model.Reply.call("plan", AutoTeam.TOOL, PLAN.replace(",\"after\":[]", ""));
            var rows = Json.parse(last.text()).get("tasks");
            assertTrue(rows.get(0).path("after").isEmpty());
            assertTrue(rows.get(1).path("after").isEmpty());
            assertEquals("t1", rows.get(2).path("after").get(0).textValue());
            return Model.Reply.text("verified");
        }));
        assertEquals("verified", worker.run("check").requireText());
    }

    @Test void insufficientBudgetKeepsTheDirectPathAndAccountsForEarlierToolCalls() {
        var direct = new AutoTeam(main((request, send) -> {
            assertTrue(request.tools().isEmpty());
            return Model.Reply.text("direct");
        }));
        for (var limits : List.of(new Limits(3, 1, 2, 2, 2000, 2048, Duration.ofSeconds(5)),
                new Limits(5, 0, 2, 2, 2000, 2048, Duration.ofSeconds(5)),
                new Limits(5, 1, 1, 2, 2000, 2048, Duration.ofSeconds(5)))) {
            assertEquals("direct", direct.start("test", RunOptions.defaults().withLimits(limits)).await().requireText());
        }
        var calls = new AtomicInteger();
        var agent = main((request, send) -> switch (calls.getAndIncrement()) {
            case 0 -> Model.Reply.call("read", "gather", "{}");
            case 1 -> Model.Reply.call("plan", AutoTeam.TOOL, PLAN);
            default -> {
                assertTrue(request.messages().getLast().text().contains("Insufficient budget"));
                yield Model.Reply.text("direct recovery");
            }
        }).restrictedTo(List.of(), t -> t)
                .tools(Tool.of(new Tool.Spec("gather", "read", Json.parse("{}"), Tool.Risk.READ), (args, ctx) -> "ok"))
                .build();
        var budget = new Limits(5, 3, 2, 2, 2000, 2048, Duration.ofSeconds(5));
        var result = new AutoTeam(agent).start("test", RunOptions.defaults().withLimits(budget)).await();
        assertEquals("direct recovery", result.requireText());
        assertEquals(3, result.usage().modelCalls());
        assertEquals(1, result.outputs().size());
    }

    @Test void invalidGraphsAndExtraGrantsAreRejectedBeforeAnyAnalystStarts() {
        for (String invalid : List.of(PLAN.replace("[1]", "[3]"), PLAN.replace("[1]", "[1,1]"),
                PLAN.replace("[1]", "[4294967297]"), PLAN.replace("review risks", "calculate costs"),
                PLAN.replace("\"成本\"", "\"成本\",\"model\":\"unauthorized\""),
                "{\"tasks\":[]}", "{\"tasks\":[{\"title\":\"only\",\"task\":\"test\",\"after\":[]}]}")) {
            var agent = new AutoTeam(main((request, send) -> {
                var last = request.messages().getLast();
                if (last.role() == Message.Role.USER) return Model.Reply.call("x", AutoTeam.TOOL, invalid);
                assertTrue(last.text().startsWith("Tool failed:"));
                return Model.Reply.text("Direct recovery");
            }));
            var result = agent.run("check");
            assertEquals("Direct recovery", result.requireText());
            assertEquals(2, result.usage().modelCalls());
            assertEquals(1, result.outputs().size());
        }
    }

    @Test void aFailedBranchSkipsOnlyItsDependentsAndTheSameTurnCannotDispatchTwice() {
        var calls = new AtomicInteger();
        var agent = new AutoTeam(main((request, send) -> {
            var last = request.messages().getLast();
            if (request.tools().isEmpty()) {
                if (last.text().startsWith("calculate")) throw new IllegalStateException("model failure");
                assertEquals("review risks", last.text());
                return Model.Reply.text("risk report");
            }
            return switch (calls.incrementAndGet()) {
                case 1 -> Model.Reply.call("one", AutoTeam.TOOL, PLAN);
                case 2 -> {
                    var tasks = Json.parse(last.text()).get("tasks");
                    assertEquals("failed", tasks.get(0).get("status").textValue());
                    assertEquals("done", tasks.get(1).get("status").textValue());
                    assertEquals("skipped", tasks.get(2).get("status").textValue());
                    yield Model.Reply.call("two", AutoTeam.TOOL, PLAN);
                }
                default -> {
                    assertTrue(last.text().contains("Already delegated"));
                    yield Model.Reply.text("Incomplete");
                }
            };
        }));
        var result = agent.run("test");
        assertEquals("Incomplete", result.requireText());
        assertEquals(5, result.usage().modelCalls());
        assertEquals(2, result.usage().toolCalls());
    }

    @Test void cancellationStopsTheWholeTeamAndDoesNotCommitAnUnfinishedAnswer() throws Exception {
        var store = new MemorySessions();
        var started = new CountDownLatch(2);
        var stopped = new CountDownLatch(2);
        var worker = new AutoTeam(main((request, send) -> {
            if (!request.tools().isEmpty()) return Model.Reply.call("plan", AutoTeam.TOOL, PLAN);
            started.countDown();
            try { Thread.sleep(8000); return Model.Reply.text("late"); }
            finally { stopped.countDown(); }
        }));
        var handle = worker.start("stop", RunOptions.defaults().withSession(store, "cancelled"));
        assertTrue(started.await(3, TimeUnit.SECONDS));
        assertTrue(handle.cancel());
        assertEquals(RunResult.Status.CANCELLED, handle.await().status());
        assertTrue(stopped.await(3, TimeUnit.SECONDS));
        assertTrue(store.get("cancelled").messages().isEmpty());
    }
}
