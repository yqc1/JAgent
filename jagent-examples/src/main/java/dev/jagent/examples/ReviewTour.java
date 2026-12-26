package dev.jagent.examples;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;
import dev.jagent.team.board.*;

import java.util.*;

/**
 * An executable, key-free collaboration example. Generates the static tour from actual Java
 * snapshots. This entry point constructs its own synthetic workspace and never loads user data.
 */
public final class ReviewTour {
    private ReviewTour() {}
    public static final String BOARD = "trip";
    public static final String GOAL = "核对成都差旅的凭证和项目归属，汇总复核意见。";

    public static BoardService.Command command(String key, long version, String action, Object input) {
        return new BoardService.Command(key, version, action, Json.parse(Json.write(input)));
    }

    public static BoardService.View waitFor(BoardService service, String state) throws InterruptedException {
        for (int pass = 0; pass < 100; pass++) {
            var view = service.get(BOARD);
            for (var task : view.board().tasks) {
                if (task.is("failed", "paused", "stopped"))
                    throw new IllegalStateException(task.id + " " + task.summary);
            }
            if (view.board().task("T-03").is(state)) return view;
            service.awaitVersion(BOARD, view.board().version, 150);
        }
        throw new IllegalStateException("Review timed out");
    }

    public static BoardService.View start(BoardService service) throws Exception {
        var ready = service.create(BOARD, "成都差旅复核", "blank", EvidenceReview.PRESET);
        var draft = service.plan(BOARD, GOAL, EvidenceReview.CLAIM);
        service.execute(BOARD, command("begin", ready.board().version, "assignTeam",
                Map.of("steps", draft.steps(), "start", true)));
        return waitFor(service, "waiting");
    }

    public static BoardService.View decide(BoardService service, String project) throws Exception {
        var board = service.get(BOARD).board();
        var question = board.messages.stream().filter(m -> m.kind().equals("question") && m.to().equals("me"))
                .findFirst().orElseThrow();
        service.execute(BOARD, command("select", board.version, "post",
                Map.of("to", question.from().id(), "kind", "reply", "quote", question.id(), "text", project)));
        return waitFor(service, "review");
    }

    public static BoardService.Command retry(ReworkPlan plan) {
        return command("retry", plan.expectedVersion(), "rework", Map.of("task", plan.root(),
                "feedback", "请再次核对该步骤的依据。", "rerun", plan.rerun()));
    }

    public static BoardService.View accept(BoardService service, BoardService.View reviewed) {
        var task = reviewed.board().task("T-03");
        return service.execute(BOARD, command("approve", reviewed.board().version, "review",
                Map.of("task", task.id, "file", task.output, "verdict", "pass")));
    }

    public static Map<String, Object> capture(int choice, String root) throws Exception {
        try (var backend = TravelDesk.open()) {
            var service = backend.collaboration();
            var waiting = start(service);
            JsonNode review = Json.parse(Json.write(waiting.projections().get("review")));
            String selected = review.path("sources").get(choice).path("project").asText();
            var decided = decide(service, selected);
            if (root == null) {
                return Map.of("waiting", waiting, "report", decided, "approved", accept(service, decided),
                        "runs", backend.runs().size());
            }
            var impact = service.impact(BOARD, root);
            service.execute(BOARD, retry(impact));
            var rerun = waitFor(service, "review");
            var approved = accept(service, rerun);
            int calls = backend.runs().stream().mapToInt(r -> r.usage().modelCalls()).sum();
            long submitted = backend.panel("travel").items().stream().filter(i -> i.id().equals(EvidenceReview.CLAIM))
                    .filter(i -> !"待处理".equals(i.status())).count();
            return Map.of("waiting", waiting, "report", decided, "impact", impact, "rerun", rerun,
                    "approved", approved, "runs", backend.runs().size(), "modelCalls", calls, "submissions", submitted);
        }
    }

    public record Proof(String claim, List<String> recomputed, List<String> retained, int executions,
                        int modelCalls, long businessSubmissions, long questions, String status, String project) {}

    /** Throws on a broken invariant so the exact same command can gate a smoke test in CI. */
    public static Proof proof() throws Exception {
        var trace = capture(0, "T-02");
        var impact = (ReworkPlan) trace.get("impact");
        var initial = ((BoardService.View) trace.get("report")).board();
        var end = ((BoardService.View) trace.get("approved")).board();
        var result = new Proof(EvidenceReview.CLAIM, impact.rerun().stream().map(ReworkPlan.Delivery::task).toList(),
                impact.retained().stream().map(ReworkPlan.Delivery::task).toList(), (int)trace.get("runs"),
                (int)trace.get("modelCalls"), (long)trace.get("submissions"),
                end.messages.stream().filter(m -> m.kind().equals("question") && m.to().equals("me")).count(),
                end.task("T-03").status, end.data.get("project"));
        if (!result.recomputed().equals(List.of("T-02", "T-03")) || !result.retained().equals(List.of("T-01"))
                || result.executions() != 5 || result.modelCalls() != 0 || result.businessSubmissions() != 0
                || result.questions() != 1 || !result.status().equals("done") || !result.project().startsWith("P-204"))
            throw new IllegalStateException("Review invariants changed: " + result);
        for (String id : result.retained()) {
            var before = initial.task(id);
            var after = end.task(id);
            if (!Objects.equals(before.output, after.output) || !Objects.equals(before.run, after.run))
                throw new IllegalStateException("Retained output changed for " + id);
        }
        for (String id : result.recomputed()) {
            if (Objects.equals(initial.task(id).run, end.task(id).run) || end.file(end.task(id).output).version()!=2)
                throw new IllegalStateException("Missing replacement for " + id);
        }
        return result;
    }

    public static void main(String[] args) throws Exception {
        if (args.length == 1 && args[0].equals("--json")) {
            var tours = new LinkedHashMap<String, Object>();
            for (int i = 0; i < 2; i++) {
                tours.put(i + "-direct", capture(i, null));
                for (var root : List.of("T-01", "T-02", "T-03")) tours.put(i + "-" + root, capture(i, root));
            }
            System.out.println(Json.write(tours));
            return;
        }
        var result = proof();
        System.out.println("JAgent | Offline review | " + result.claim());
        System.out.println("T-01 + T-02 -> T-03 | owner questions: " + result.questions());
        System.out.println("Recomputed " + result.recomputed());
        System.out.println("Retained   " + result.retained());
        System.out.println("Role executions: " + result.executions() + " | model calls: " + result.modelCalls()
                + " | business submissions: " + result.businessSubmissions());
        System.out.println("Review " + result.status() + " | " + result.project());
    }
}
