package dev.jagent.team.board;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;
import java.util.*;

/**
 * A read-only preview of a branch rerun. Only declared dependencies carry data dependencies.
 * A host must explicitly opt in and check whether its external inputs can still be reused.
 */
public record ReworkPlan(String boardId, long expectedVersion, String root,
                         List<Delivery> rerun, List<Delivery> retained) {
    /** A checkpoint with no prior output uses file=null and version=0. */
    public record Delivery(String task, String file, int version, String title) {}

    public ReworkPlan {
        rerun = List.copyOf(rerun);
        retained = List.copyOf(retained);
    }

    /** Candidates for preview only. The full branch, permissions and current inputs are checked by inspect. */
    static List<String> candidates(Board b, BoardLibrary library) {
        var permitted = new HashSet<String>();
        for (var tool : library.catalog().tools()) {
            if (Set.of("READ", "DRAFT").contains(tool.risk())) permitted.add(tool.id());
        }
        return b.tasks.stream().filter(t -> !t.managed && t.accepted && t.output != null && t.is("done", "review")
                        && permitted.containsAll(t.spec.tools()) && library.allowsRework(b, t))
                .map(t -> t.id).toList();
    }

    static ReworkPlan inspect(Board b, String id, BoardLibrary library) {
        var root = b.task(id);
        var rules = new AssignmentRules(library);
        AssignmentRules.validateGraph(b);
        var changed = new ArrayList<Delivery>();
        var kept = new ArrayList<Delivery>();
        // A sibling may be shared by several branches. Count each task and its current file once.
        var affected = new LinkedHashSet<String>();
        var frontier = new ArrayDeque<String>();
        frontier.add(root.id);
        for (var other : library.additionalReworkRoots(b, id)) frontier.add(b.task(other).id);
        while (!frontier.isEmpty()) {
            String current = frontier.removeFirst();
            if (!affected.add(current)) continue;
            for (var task : b.tasks) if (task.spec.deps().contains(current)) frontier.addLast(task.id);
        }
        for (var task : b.tasks) {
            boolean included = affected.contains(task.id);
            if (included) {
                boolean checkpoint = task.output == null && task.run == null && task.is("waiting","failed","paused")
                        && library.reopensCheckpoint(b, task);
                if (task.managed || !task.accepted || !checkpoint && (task.output == null || !task.is("done", "review")))
                    throw new IllegalStateException("相关工作尚在执行或不支持重做");
                if (!library.allowsRework(b, task))
                    throw new IllegalStateException("业务系统尚未允许该步骤重做");
                for (String name : task.spec.tools()) {
                    if (!Set.of("READ", "DRAFT").contains(library.catalog().tool(name).risk()))
                        throw new IllegalStateException("重做不能包含写入、执行命令或外部调用");
                }
                rules.validate(task.spec, false);
                if (!rules.versions(task.spec).equals(task.skillVersions))
                    throw new IllegalStateException("技能版本已更新，请重新指派");
                if (checkpoint) changed.add(new Delivery(task.id, null, 0, task.spec.title()));
                for (var dep : task.spec.deps()) {
                    if (!affected.contains(dep) && !b.task(dep).is("done"))
                        throw new IllegalStateException("需要沿用的前置任务尚未交付");
                }
            }
            if (task.output == null || !task.is("done", "review")) continue;
            var file = b.file(task.output);
            if (!file.by().equals(b.address(task.id))) throw new IllegalStateException("交付版本不匹配");
            (included ? changed : kept).add(new Delivery(task.id, file.id(), file.version(), task.spec.title()));
        }
        var plan = new ReworkPlan(b.id, b.version, root.id, changed, kept);
        library.validateRework(b, plan);
        return plan;
    }

    /** Recompute under the board lock. No worker runs until the full change has been committed. */
    void apply(Board b, JsonNode request) {
        var expected = Json.parse(Json.write(rerun));
        if (!expected.equals(request.path("rerun")))
            throw new IllegalStateException("受影响的交付已变化，请重新查看重做范围");
        var feedback = Assignment.text(request.path("feedback").textValue(), 2000);
        for (var file : rerun) {
            var t = b.task(file.task());
            // Rotate the address to prevent late replies and old attachments reaching the new run.
            var note = t.memory;
            t.memory = note != null && note.revision() == t.revision
                    ? new Board.TaskMemory(note.id(), note.text(), t.revision + 1, note.at()) : null;
            t.handoff = null;
            t.revision++;
            t.run = t.output = null;
            t.status = "blocked";
            t.feedback = root.equals(t.id) ? feedback : "";
            t.attempts = 0;
            t.summary = root.equals(t.id) ? "等待重做" : "等待上游重新交付";
            b.history.add(new Board.Revision(t.id, t.revision, t.spec, t.resolved, t.skillVersions,
                    System.currentTimeMillis()));
        }
        b.deliver("me", root, "return", feedback, null, null);
        b.event("me", "重做 " + String.join("、", rerun.stream().map(Delivery::task).toList())
                + "，保留 " + retained.size() + " 项现有交付", "rework");
    }
}
