package dev.jagent.team.review;

import dev.jagent.core.*;
import dev.jagent.team.board.*;
import dev.jagent.team.board.BoardLibrary.*;

import java.util.*;
import java.util.function.*;

/**
 * A host-owned, typed review. Each read-only source delivers one versioned fact. A final worker
 * proposes a draft patch. Source reads run outside the board lock. The revision/closed callbacks
 * must be cheap, read-only checks against host-owned state. External writes are separate actions.
 */
public final class ReviewFlow {
    public record Fact(String sourceId, String source, String value, String excerpt) {
        public Fact {
            sourceId = text(sourceId, 256);
            source = text(source, 160);
            value = text(value, 2000);
            excerpt = text(excerpt, 8000);
        }
    }

    @FunctionalInterface public interface Reader {
        Fact read(String revision) throws Exception;
    }

    public record Check(String role, String title, String instruction, String tool,
                        Function<Board, String> version, Reader reader) {
        public Check {
            role = Names.check(role);
            title = text(title, 80);
            instruction = text(instruction, 1000);
            tool = Names.check(tool);
            Names.check("cite_" + role);
            Objects.requireNonNull(version);
            Objects.requireNonNull(reader);
        }
    }

    /** The before value is the precondition for applying this change to a local draft. */
    public record Change(String field, String label, String before, String after, String unit) {
        public Change {
            field = Names.check(field);
            label = text(label, 160);
            if (Set.of("__proto__", "prototype", "constructor").contains(field)
                    || Objects.requireNonNull(before).length() > 16000 || Objects.requireNonNull(after).length() > 16000)
                throw new IllegalArgumentException("Invalid draft field");
            unit = Objects.requireNonNullElse(unit, "");
        }
        public Change(String field, String label, String before, String after) {
            this(field, label, before, after, "");
        }
    }

    public record Proposal(String note, List<Change> changes) {
        public Proposal {
            note = text(note, 2000);
            changes = List.copyOf(changes);
            if (changes.isEmpty() || changes.size() > 32 || changes.stream().map(Change::field).distinct().count() != changes.size())
                throw new IllegalArgumentException("A review needs unique draft fields");
        }
    }

    @FunctionalInterface public interface Summarizer {
        Proposal summarize(List<Fact> facts, String decision) throws Exception;
    }

    record Evidence(String recordId, String taskId, String revision, Fact fact) {}
    record Delivery(String recordId, String revision, Proposal proposal, String project) {}

    private final Preset preset;
    private final List<Check> checks;
    private final String lead;
    private final String title;
    private final String instruction;
    private final String question;
    private final String decisionField;
    private final Predicate<Board> closed;
    private final Summarizer summarize;

    private ReviewFlow(Builder builder, String lead, String title, String instruction, Summarizer summarize) {
        checks = List.copyOf(builder.checks);
        this.lead = Names.check(lead);
        var roles = new ArrayList<>(checks.stream().map(Check::role).toList());
        roles.add(lead);
        var choice = builder.preset;
        preset = new Preset(choice.id(), choice.label(), choice.suggestedTitle(), choice.binding(), roles);
        this.title = text(title, 80);
        this.instruction = text(instruction, 1000);
        question = builder.question;
        decisionField = builder.decisionField;
        closed = builder.closed;
        this.summarize = Objects.requireNonNull(summarize);
        if (checks.isEmpty() || checks.size() > 5 || checks.stream().map(Check::role).distinct().count() != checks.size()
                || checks.stream().anyMatch(c -> c.role().equals(lead)))
            throw new IllegalArgumentException("Provide 1–5 distinct source roles and a separate reviewer");
    }

    public static Builder forRecord(String preset, String title, String panel, String record) {
        var name = text(title, 80);
        return new Builder(new Preset(Names.check(preset), name, name, new Board.Binding(panel, record)));
    }

    public static final class Builder {
        private final Preset preset;
        private final List<Check> checks = new ArrayList<>();
        private String question;
        private String decisionField = "decision";
        private Predicate<Board> closed = board -> false;
        private Builder(Preset preset) { this.preset = preset; }

        public Builder check(Check source) { checks.add(Objects.requireNonNull(source)); return this; }
        public Builder whenValuesDisagree(String field, String question) {
            decisionField = Names.check(field);
            this.question = text(question, 8000);
            return this;
        }
        public Builder closedWhen(Predicate<Board> closed) { this.closed = Objects.requireNonNull(closed); return this; }
        public ReviewFlow summarize(String role, String title, String instruction, Summarizer worker) {
            return new ReviewFlow(this, role, title, instruction, worker);
        }
    }

    public Preset preset() { return preset; }
    public BoardLibrary library() { return new ReviewLibrary(this); }
    private static String text(String value, int limit) {
        if (value == null || value.isBlank() || value.length() > limit) throw new IllegalArgumentException("Invalid review text");
        return value.strip();
    }

    static String key(int index) { return TeamPlan.number(index + 1); }
    String finalId() { return key(checks.size()); }
    private String recordId() { return preset.binding().recordId(); }
    private String version(Board b, Check check) { return text(check.version().apply(b), 128); }
    private String revision(Board b) {
        return Json.write(checks.stream().map(c -> version(b, c)).toList());
    }
    private void requireOpen(Board board) {
        if (closed.test(board)) throw new IllegalStateException("当前单据已关闭，请刷新原单");
    }

    void register(List<Role> roles, List<Capability> tools, List<Skill> skills) {
        for (int i = 0; i < checks.size(); i++) {
            var source = checks.get(i);
            var grants = List.of(source.tool());
            var skill = "cite_" + source.role();
            tools.add(new Capability(source.tool(), "读取" + source.title() + "依据", source.instruction(), "READ"));
            skills.add(new Skill(skill, "引用" + source.title() + "来源", "1.0", "交接消息包含依据、引用值和凭证编号。", grants));
            roles.add(new Role(source.role(), source.title() + "员", source.title(), i % 2 == 0 ? "lumen" : "echo",
                    List.of("workflow"), grants, List.of(skill), grants, List.of(skill), source.instruction()));
        }
        roles.add(new Role(lead, title + "员", instruction, "nova", List.of("workflow"),
                List.of(), List.of(), List.of(), List.of(), instruction));
    }

    void plan(TeamPlan.Builder plan) {
        if (!recordId().equals(plan.recordId())) throw new IllegalArgumentException("请从对应的业务单据发起复核");
        var deps = new ArrayList<String>();
        for (var c : checks) deps.add(plan.add(c.role(), c.title(), c.instruction(), List.of(), false));
        plan.add(lead, title, instruction, deps, true);
    }

    /** Validate the actual assignment, including requests that bypass the UI. */
    void validate(Board board) {
        if (!preset.binding().equals(board.binding)) throw new IllegalArgumentException("业务记录与复核预设不匹配");
        if (board.tasks.isEmpty()) return;
        if (board.tasks.size() != checks.size() + 1) throw new IllegalArgumentException("复核需要完整的分工");
        if (question != null) {
            var value = selected(board);
            if (value.isEmpty()) board.data.remove(decisionField);
            else board.data.put(decisionField, value);
        }
        var all = board.tasks.stream().map(t -> t.id).toList();
        for (int i = 0; i <= checks.size(); i++) {
            var t = board.tasks.get(i);
            var spec = t.spec;
            boolean last = i == checks.size();
            var peers = new HashSet<>(all);
            peers.remove(t.id);
            if (!key(i).equals(t.id) || !(last ? lead : checks.get(i).role()).equals(spec.agent())
                    || !spec.channel().equals("limited") || !peers.equals(new HashSet<>(spec.recipients()))
                    || !spec.deps().equals(last ? all.subList(0, i) : List.of())
                    || !spec.reviewer().equals(last ? "me" : "none")
                    || !spec.tools().equals(last ? List.of() : List.of(checks.get(i).tool()))
                    || !spec.context().isEmpty() || !last && spec.maxCalls() == 0)
                throw new IllegalArgumentException("请保留来源授权、组内交接和最终人工复核");
        }
    }

    Evidence evidence(Board b, int i) {
        var t = b.task(key(i));
        return t.is("done") && t.output != null ? decode(b.file(t.output).text(), key(i)) : null;
    }
    private Evidence decode(String raw, String taskId) {
        var read = Json.convert(Json.parse(raw), Evidence.class);
        if (!recordId().equals(read.recordId()) || !taskId.equals(read.taskId()) || read.fact() == null)
            throw new IllegalArgumentException("交付来源与原单不匹配");
        return read;
    }

    List<String> stale(Board b) {
        if (b.tasks.isEmpty()) return List.of();
        var stale = new ArrayList<String>();
        for (int i = 0; i < checks.size(); i++) {
            var e = evidence(b, i);
            if (e != null && !e.revision().equals(version(b, checks.get(i)))) stale.add(key(i));
        }
        return List.copyOf(stale);
    }

    void validateApproval(Board board) {
        requireOpen(board);
        if (!stale(board).isEmpty()) throw new IllegalStateException("业务依据已变化，请先重新核对");
    }
    boolean pendingUpdate(Board board) {
        var leadTask = board.task(finalId());
        return leadTask.run == null && leadTask.output == null && leadTask.is("waiting","paused","failed")
                && !stale(board).isEmpty();
    }

    boolean repeatable(Board board) {
        return !closed.test(board) && (board.task(finalId()).is("review") || pendingUpdate(board));
    }

    OwnerGate gate(Board b, Board.Task task) {
        requireOpen(b);
        if (!task.id.equals(finalId())) return null;
        validateApproval(b);
        if (question == null) return null;
        var values = new LinkedHashSet<String>();
        for (int i = 0; i < checks.size(); i++) values.add(evidence(b, i).fact().value());
        return values.size() < 2 ? null : new OwnerGate(revision(b), question, List.copyOf(values));
    }

    String selected(Board b) {
        if (b.tasks.size() <= checks.size()) return "";
        var d = b.task(finalId()).decision;
        return d != null && revision(b).equals(d.revision()) ? d.value() : "";
    }

    Map<String, String> variables(Board b) {
        var values = new LinkedHashMap<String,String>();
        values.put("workspace", b.title);
        values.put("preset", preset.id());
        values.put("record", recordId());
        values.put("decision", selected(b));
        values.put("revision", revision(b));
        return Map.copyOf(values);
    }

    Worker worker(Work work, Mailbox mailbox) {
        var v = work.variables();
        if (!recordId().equals(v.get("record"))) throw new IllegalArgumentException("复核单据不匹配");
        var versions = Json.parse(v.get("revision"));
        if (work.id().equals(finalId())) return (task, ctx) -> {
            var facts = new ArrayList<Fact>();
            for (int i = 0; i < checks.size(); i++) {
                var e = decode(work.context().get(key(i)), key(i));
                if (!e.revision().equals(versions.get(i).asText())) throw new IllegalStateException("复核依据已变化");
                facts.add(e.fact());
            }
            var decision = v.get("decision");
            if (question != null && decision.isEmpty()) {
                if (facts.stream().map(Fact::value).distinct().count() > 1) throw new IllegalStateException("缺少有效答复");
                decision = facts.getFirst().value();
            }
            var result = summarize.summarize(List.copyOf(facts), decision);
            ctx.check();
            mailbox.send("atlas", "复核意见已整理，等待人工验收。", null);
            return Json.write(new Delivery(recordId(), v.get("revision"), result, project(result)));
        };
        int index = work.spec().deps().isEmpty() ? checks.stream().map(Check::role).toList().indexOf(work.spec().agent()) : -1;
        if (index < 0 || !key(index).equals(work.id())) throw new IllegalArgumentException("来源与任务不匹配");
        var check = checks.get(index);
        String revision = versions.get(index).asText();
        return (task, ctx) -> {
            var lookup = Tool.of(new Tool.Spec(check.tool(), check.title(), Json.object().put("type","object"), Tool.Risk.READ),
                    (args, scope) -> Json.write(new Evidence(recordId(), work.id(), revision, check.reader().read(revision))));
            var raw = ctx.call(lookup, Json.object().put("id",recordId()).put("revision",revision));
            var fact = decode(raw, work.id()).fact();
            if (!work.spec().skills().isEmpty())
                mailbox.send(finalId(), fact.source() + "指向 " + fact.value() + " · " + fact.sourceId(), null);
            return raw;
        };
    }

    // Kept for Vue clients using the original trip-review contract.
    static String project(Proposal proposal) {
        if (proposal == null) return "";
        return proposal.changes().stream().filter(c -> c.field().equals("project")).map(Change::after).findFirst().orElse("");
    }

    Map<String, ?> projection(Board board) {
        return ReviewProjection.from(this, board, checks.size(), closed.test(board), revision(board));
    }
}
