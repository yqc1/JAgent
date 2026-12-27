package dev.jagent.team.review;

import dev.jagent.core.Json;
import dev.jagent.team.board.Board;
import java.util.*;
import static dev.jagent.team.review.ReviewFlow.*;

/** Only business evidence and proposed fields are rendered. No raw model or tool transcript is needed. */
public record ReviewProjection(String panelId, String recordId, String revision, List<Source> sources,
                               String project, boolean submitted, String note, List<Delta> changes,
                               List<String> staleTasks, List<String> recomputed, List<String> retained) {
    public record Source(String recordId, String taskId, String sourceId, String source, String value,
                         String excerpt, String revision, String project) {}
    public record Delta(String field, String label, String before, String after, String unit, String previous) {}

    private static Proposal report(Board.Artifact file) {
        return Json.convert(Json.parse(file.text()), Delivery.class).proposal();
    }

    static Map<String, ?> from(ReviewFlow flow, Board b, int count, boolean closed, String revision) {
        var sources = new ArrayList<Source>();
        var changes = new ArrayList<Delta>();
        var rerun = new ArrayList<String>();
        var kept = new ArrayList<String>();
        Proposal current = null;
        if (!b.tasks.isEmpty()) {
            for (int i = 0; i < count; i++) {
                var e = flow.evidence(b, i);
                if (e == null) continue;
                var f = e.fact();
                sources.add(new Source(e.recordId(), e.taskId(), f.sourceId(), f.source(), f.value(),
                        f.excerpt(), e.revision(), f.value()));
            }
            var last = b.task(flow.finalId());
            if (last.output != null && last.is("review", "done")) {
                var file = b.file(last.output);
                current = report(file);
                var previous = new HashMap<String,String>();
                var old = b.files.reversed().stream().filter(f -> f.by().id().equals(last.id)
                        && f.version() < file.version()).findFirst();
                if (old.isPresent()) {
                    for (var delta : report(old.get()).changes()) previous.put(delta.field(), delta.after());
                    // Compare to the immediately preceding report, not just to v1.
                    int boundary = b.files.indexOf(old.get());
                    for (var t : b.tasks) {
                        if (t.output == null) continue;
                        (b.files.indexOf(b.file(t.output)) > boundary ? rerun : kept).add(t.id);
                    }
                }
                for (var c : current.changes()) changes.add(new Delta(c.field(), c.label(), c.before(), c.after(),
                        c.unit(), previous.get(c.field())));
            }
        }
        var ref = flow.preset().binding();
        return Map.of("review", new ReviewProjection(ref.panelId(), ref.recordId(), revision, List.copyOf(sources),
                current == null ? flow.selected(b) : ReviewFlow.project(current), closed,
                current == null ? "" : current.note(), List.copyOf(changes), flow.stale(b),
                List.copyOf(rerun), List.copyOf(kept)));
    }
}
