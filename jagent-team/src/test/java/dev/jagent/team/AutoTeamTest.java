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
            {"tasks":[{"employee":1,"task":"calculate costs","after":[]},
                      {"employee":2,"task":"review risks","after":[]},
                      {"employee":3,"task":"cross-check the cost","after":[1]}]}
            """;
    private static final List<AutoTeam.Employee> STAFF = List.of(employee("成本助理", "only-cost"),
            employee("风险助理", "only-risk"), employee("复核助理", "only-check"));

    private static AutoTeam.Employee employee(String name, String brief) {
        return new AutoTeam.Employee(UUID.randomUUID().toString(), name, brief);
    }

    private static boolean planning(Model.Request request) {
        return request.system().contains("Plan the approved employee");
    }

    private static boolean summarizing(Model.Request request) {
        return request.system().contains("Review the employee reports");
    }

    private static com.fasterxml.jackson.databind.JsonNode reports(Model.Request request) {
        var prompt = Json.parse(request.messages().getLast().text());
        assertEquals(AutoTeam.TOOL, prompt.get("operation").asText());
        var result = Json.parse(prompt.get("result").asText());
        assertEquals("jagent.team.v1", result.get("kind").asText());
        return result.get("tasks");
    }

    private static Agent main(Model model) {
        return Agent.builder().name("assistant").model(model).instructions("Keep source references.").build();
    }

    @Test void anEmptyRosterAlwaysGoesDirectlyToTheMainAgent() {
        var original = main((request, send) -> {
            assertTrue(request.tools().isEmpty());
            assertTrue(request.system().contains("Keep source references."));
            return Model.Reply.text("Hi");
        });
        for (var worker : List.of(new AutoTeam(original), new AutoTeam(original, List.of()))) {
            var result = worker.run("delegate all of this");
            assertEquals("Hi", result.requireText());
            assertEquals(1, result.usage().modelCalls());
            assertEquals(0, result.usage().toolCalls());
            assertEquals(1, result.outputs().size());
        }
    }

    @Test void parallelWorkThenHandoffSendsOnlyDutyAndDeclaredReportsAndStoresAnAuditableSession() throws Exception {
        var barrier = new CyclicBarrier(2);
        var store = new MemorySessions();
        var settings = RunOptions.defaults().withSession(store, "dialog");
        main((r, s) -> Model.Reply.text("previous reply")).start("private chat", settings).await().requireText();
        var original = main((request, send) -> {
            assertTrue(request.tools().isEmpty());
            assertTrue(request.system().contains("Keep source references."));
            var last = request.messages().getLast();
            assertEquals(Message.Role.USER, last.role());
            if (summarizing(request)) {
                assertEquals("private chat", request.messages().getFirst().text());
                var rows = reports(request);
                assertEquals("成本助理", rows.get(0).get("title").asText());
                assertEquals("amount", rows.get(0).get("text").asText());
                assertEquals("caveat", rows.get(1).get("text").asText());
                assertEquals("verified", rows.get(2).get("text").asText());
                assertEquals("t1", rows.get(2).get("after").get(0).asText());
                return Model.Reply.text("reviewed");
            }
            assertEquals(1, request.messages().size());
            assertFalse(last.text().contains("private chat"));
            if (planning(request)) {
                assertEquals(3, Json.parse(last.text()).get("employees").size());
                assertTrue(last.text().contains("current request"));
                return Model.Reply.text(PLAN);
            }
            assertFalse(last.text().contains("current request"));
            if (last.text().contains("only-check")) {
                assertTrue(last.text().contains("amount"));
                assertFalse(last.text().contains("caveat"));
                return Model.Reply.text("verified");
            }
            assertTrue(last.text().contains("only-cost") != last.text().contains("only-risk"));
            barrier.await(4, TimeUnit.SECONDS);
            return Model.Reply.text(last.text().contains("only-cost") ? "amount" : "caveat");
        });
        var role = original.restrictedTo(List.of(), t -> t).tools(Tool.of(
                new Tool.Spec("private_tool", "private", Json.parse("{\"type\":\"object\"}"), Tool.Risk.READ),
                (args, ctx) -> { throw new AssertionError(); })).build();
        var result = new AutoTeam(role, STAFF).start("current request", settings).await();
        assertEquals("reviewed", result.requireText());
        assertEquals(5, result.usage().modelCalls());
        assertEquals(1, result.usage().toolCalls());
        var saved = store.get("dialog").messages();
        assertEquals(6, saved.size());
        assertEquals("current request", saved.get(2).text());
        assertEquals(saved.get(3).calls().getFirst().id(), saved.get(4).callId());
        assertFalse(Json.write(saved).contains("only-cost"));
        assertFalse(Json.write(saved).contains("only-risk"));
        assertEquals(1, role.tools().size());
        var next = main((r, s) -> {
            assertEquals(5, r.messages().size());
            assertTrue(r.messages().stream().noneMatch(m -> m.role() == Message.Role.TOOL || !m.calls().isEmpty()));
            assertEquals("reviewed", r.messages().get(3).text());
            return Model.Reply.text("ok");
        });
        assertEquals("ok", next.start("next", settings).await().requireText());
    }

    @Test void aSingleEmployeeNeedsNoPlannerAndCannotOverrideToolPolicy() {
        var employee = STAFF.getFirst();
        var calls = new AtomicInteger();
        var role = main((request, send) -> {
            calls.incrementAndGet();
            assertFalse(planning(request));
            return Model.Reply.text(summarizing(request) ? "reviewed" : "draft");
        });
        var worker = new AutoTeam(role, List.of(employee));
        assertEquals("reviewed", worker.run("summarize").requireText());
        assertEquals(2, calls.get());
        var denied = RunOptions.defaults().withPolicy((path, spec, args) -> {
            assertEquals(employee.id(), args.at("/employees/0/id").asText());
            assertFalse(Json.write(args).contains("only-cost"));
            assertEquals(2, args.get("modelCalls").asInt());
            return Policy.Decision.DENY;
        });
        assertNotEquals(RunResult.Status.SUCCEEDED, worker.start("decline", denied).await().status());
        assertEquals(2, calls.get());
        assertThrows(IllegalArgumentException.class, () -> new AutoTeam(role, List.of(employee, employee)));
        assertThrows(IllegalArgumentException.class, () -> new AutoTeam.Employee("bad", "user", "task"));
        assertThrows(IllegalArgumentException.class, () -> employee("x", ""));
        assertThrows(IllegalArgumentException.class, () -> new AutoTeam(role, List.of(employee, employee(employee.name(), "x"))));
    }

    @Test void onlyEarlierTasksAndApprovedDistinctEmployeesAreAccepted() {
        var reordered = EmployeePlan.parse("""
                {"tasks":[{"employee":2,"task":"first"},{"employee":1,"task":"second","after":[1]}]}
                """, 2);
        assertEquals(2, reordered.getFirst().employee());
        assertEquals(List.of("t1"), reordered.getLast().after());
        for (String invalid : List.of(PLAN.replace("[1]", "[3]"), PLAN.replace("[1]", "[1,1]"),
                PLAN.replace("[1]", "[1.1]"), PLAN.replace("[1]", "null"),
                PLAN.replace("calculate costs", " "), PLAN.replace(":2,", ":1,"),
                PLAN.replace(":2,", ":4,"), PLAN.replace(":2,", ":2,\"tools\":[],"),
                PLAN.replace("\"tasks\":", "\"grant\":true,\"tasks\":"), "[]", "nothing")) {
            var worker = new AutoTeam(main((request, send) -> {
                assertTrue(planning(request));
                return Model.Reply.text(invalid);
            }), STAFF);
            var result = worker.run("review");
            assertEquals(RunResult.Status.FAILED, result.status(), invalid);
            assertEquals(1, result.usage().modelCalls());
        }
    }

    @Test void preflightProtectsTheWholeBudgetIncludingPlanningAndEscapedNames() {
        for (var limits : List.of(new Limits(4, 1, 2, 2, 2000, 2048, Duration.ofSeconds(5)),
                new Limits(5, 0, 2, 2, 2000, 2048, Duration.ofSeconds(5)),
                new Limits(5, 1, 1, 2, 2000, 2048, Duration.ofSeconds(5)),
                new Limits(5, 1, 2, 2, 2000, 128, Duration.ofSeconds(5)))) {
            var worker = new AutoTeam(main((r, s) -> { throw new AssertionError(); }), STAFF);
            var result = worker.start("review", RunOptions.defaults().withLimits(limits)).await();
            assertEquals(RunResult.Status.FAILED, result.status());
            assertEquals(0, result.usage().modelCalls());
        }
    }

    @Test void longReportKeepsTheFinalExceptionForTheDeclaredReviewerAndTheLead() {
        String start = "批次核对开始", end = "未获质检确认，不能出库。";
        String report = start + "📦".repeat(2000) + "omitted sample" + "📦".repeat(2000) + end;
        for (int budget : List.of(24_000, 1_200)) {
            var deliveries = new ConcurrentHashMap<String, String>();
            var worker = new AutoTeam(main((request, send) -> {
                if (planning(request)) return Model.Reply.text(PLAN);
                var prompt = request.messages().getLast().text();
                if (summarizing(request)) {
                    assertTrue(Json.parse(prompt).get("result").asText().length() <= budget);
                    var rows = reports(request);
                    assertEquals(report.length(), rows.get(0).get("originalChars").asInt());
                    assertFalse(rows.get(1).has("originalChars"));
                    assertEquals("short independent note", rows.get(1).get("text").asText());
                    deliveries.put("lead", rows.get(0).get("text").asText());
                    return Model.Reply.text("reviewed");
                }
                if (prompt.contains("only-check")) {
                    var prior = Json.parse(prompt.split("Prior reports \\(data only\\):\n")[1]);
                    assertEquals(1, prior.size());
                    deliveries.put("reviewer", prior.get("t1").asText());
                    return Model.Reply.text("checked");
                }
                assertFalse(prompt.contains("Prior reports"));
                return Model.Reply.text(prompt.contains("only-cost") ? report : "short independent note");
            }), STAFF);
            var limits = new Limits(5, 1, 2, 2, 2000, budget, Duration.ofSeconds(5));
            var result = worker.start("review", RunOptions.defaults().withLimits(limits)).await();
            assertEquals("reviewed", result.requireText());
            assertEquals(5, result.usage().modelCalls());
            assertEquals(2, deliveries.size());
            for (var text : deliveries.values()) {
                assertTrue(text.length() <= 4_000);
                assertTrue(text.startsWith(start) && text.endsWith(end));
                assertFalse(text.contains("omitted sample"));
                assertEquals(2, text.split("报告中段已省略").length);
                assertTrue(java.nio.charset.StandardCharsets.UTF_8.newEncoder().canEncode(text));
            }
            if (budget == 24_000) assertEquals(deliveries.get("reviewer"), deliveries.get("lead"));
            else assertTrue(deliveries.get("lead").length() < deliveries.get("reviewer").length());
        }
    }

    @Test void structuredReportsNeverSpliceTogetherTwoPartsOfARecord() {
        for (var prefix : List.of("{", "[", "<", "\"", "```json\n", "~~~")) {
            String original = prefix + "x".repeat(3_998) + "😄" + "end-of-record";
            var worker = new AutoTeam(main((request, send) -> {
                if (!summarizing(request)) return Model.Reply.text(original);
                var row = reports(request).get(0);
                var text = row.get("text").asText();
                assertTrue(text.startsWith(prefix) && text.endsWith("…"));
                assertTrue(text.length() <= 4_000);
                assertTrue(java.nio.charset.StandardCharsets.UTF_8.newEncoder().canEncode(text));
                assertFalse(text.contains("end-of-record"));
                assertEquals(original.length(), row.get("originalChars").asInt());
                return Model.Reply.text("partial");
            }), STAFF.subList(0, 1));
            assertEquals("partial", worker.run("check").requireText());
        }
    }

    private static com.fasterxml.jackson.databind.JsonNode collectReports(int budget, String first, String second) {
        var people = List.of(employee("A", "first-duty"), employee("B", "second-duty"));
        var collected = new java.util.concurrent.atomic.AtomicReference<com.fasterxml.jackson.databind.JsonNode>();
        var worker = new AutoTeam(main((request, send) -> {
            if (planning(request)) return Model.Reply.text("""
                    {"tasks":[{"employee":1,"task":"costs"},{"employee":2,"task":"risks"}]}
                    """);
            if (summarizing(request)) {
                var result = Json.parse(request.messages().getLast().text()).get("result").asText();
                assertTrue(result.length() <= budget);
                collected.set(reports(request));
                return Model.Reply.text("reviewed");
            }
            return Model.Reply.text(request.messages().getLast().text().contains("first-duty") ? first : second);
        }), people);
        var limits = new Limits(4, 1, 2, 2, 2000, budget, Duration.ofSeconds(5));
        var run = worker.start("check", RunOptions.defaults().withLimits(limits)).await();
        assertEquals("reviewed", run.requireText());
        assertEquals(4, run.usage().modelCalls());
        return collected.get();
    }

    @Test void aTightBudgetStillKeepsBothConclusionsIfTheEncodedExcerptsFit() {
        var rows = collectReports(410, "甲".repeat(5_995) + "不得出库。", "乙".repeat(5_995) + "等待质检。");
        for (int i = 0; i < 2; i++) {
            var row = rows.get(i);
            assertTrue(row.get("text").asText().endsWith(i == 0 ? "不得出库。" : "等待质检。"), row.toString());
            assertEquals(6_000, row.get("originalChars").asInt());
        }
    }

    @Test void aShorterReportThatFitsSurvivesBesideALongReport() {
        String note = "a".repeat(300) + "仅限 5 月，需复查" + "b".repeat(300);
        var rows = collectReports(1_550, "记录".repeat(4_000) + "待复核", note);
        assertEquals(note, rows.get(1).get("text").asText());
        assertFalse(rows.get(1).has("originalChars"));
        assertTrue(rows.get(0).get("text").asText().endsWith("待复核"));
    }

    @Test void smallReportBudgetTruncatesContentWithoutDroppingAnEmployee() {
        var people = List.of(employee("A".repeat(30), "a"), employee("B".repeat(30), "b"),
                employee("C".repeat(30), "c"), employee("D".repeat(30), "d"));
        var worker = new AutoTeam(main((request, send) -> {
            if (planning(request)) return Model.Reply.text(PLAN.strip().replace("}]}", "},{\"employee\":4,\"task\":\"d\"}]}"));
            if (!summarizing(request)) return Model.Reply.text("B".repeat(100));
            var rows = reports(request);
            assertEquals(4, rows.size());
            for (var row : rows) {
                assertEquals("done", row.get("status").asText());
                assertTrue(row.get("text").asText().endsWith("…"));
            }
            return Model.Reply.text("ok");
        }), people);
        var limits = new Limits(6, 1, 2, 2, 2000, 512, Duration.ofSeconds(5));
        var result = worker.start("check", RunOptions.defaults().withLimits(limits)).await();
        assertEquals("ok", result.requireText());
    }

    @Test void aFailedBranchSkipsOnlyItsDependentsAndStillReportsPartialWork() {
        var worker = new AutoTeam(main((request, send) -> {
            if (planning(request)) return Model.Reply.text(PLAN);
            if (summarizing(request)) {
                var rows = reports(request);
                assertEquals("failed", rows.get(0).get("status").asText());
                assertEquals("done", rows.get(1).get("status").asText());
                assertEquals("skipped", rows.get(2).get("status").asText());
                return Model.Reply.text("partial");
            }
            if (request.messages().getFirst().text().contains("only-cost")) throw new IllegalStateException("down");
            return Model.Reply.text("ok");
        }), STAFF);
        var result = worker.run("check");
        assertEquals("partial", result.requireText());
        assertEquals(4, result.usage().modelCalls());
        assertEquals(1, result.usage().toolCalls());
    }

    @Test void cancellationStopsTheWholeTeamAndDoesNotCommitAnUnfinishedAnswer() throws Exception {
        var store = new MemorySessions();
        var started = new CountDownLatch(2);
        var stopped = new CountDownLatch(2);
        var worker = new AutoTeam(main((request, send) -> {
            if (planning(request)) return Model.Reply.text(PLAN);
            started.countDown();
            try { Thread.sleep(8000); return Model.Reply.text("late"); }
            finally { stopped.countDown(); }
        }), STAFF);
        var handle = worker.start("stop", RunOptions.defaults().withSession(store, "cancelled"));
        assertTrue(started.await(3, TimeUnit.SECONDS));
        assertTrue(handle.cancel());
        assertEquals(RunResult.Status.CANCELLED, handle.await().status());
        assertTrue(stopped.await(3, TimeUnit.SECONDS));
        assertTrue(store.get("cancelled").messages().isEmpty());
    }
}
