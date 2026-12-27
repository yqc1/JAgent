package dev.jagent.team.review;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Worker;
import dev.jagent.team.board.*;

import java.util.*;
import java.util.function.Function;

/** Compose review presets with an optional host library. One instance belongs to one authorization scope. */
public final class ReviewLibrary implements BoardLibrary {
    private final BoardLibrary base;
    private final Map<String, ReviewFlow> flows = new LinkedHashMap<>();
    private final Set<String> reserved = new HashSet<>();

    public ReviewLibrary(ReviewFlow... supplied) { this(null, supplied); }

    public ReviewLibrary(BoardLibrary host, ReviewFlow... supplied) {
        base = host;
        for (var flow : supplied) {
            if (flows.putIfAbsent(flow.preset().id(), flow) != null)
                throw new IllegalArgumentException("Duplicate review preset");
        }
        if (flows.isEmpty()) throw new IllegalArgumentException("No reviews");
        var roles = new ArrayList<Role>();
        for (var flow : flows.values()) flow.register(roles, new ArrayList<>(), new ArrayList<>());
        roles.forEach(r -> reserved.add(r.id()));
        if (base != null && (base.catalog().roles().stream().anyMatch(r -> reserved.contains(r.id()))
                || base.presets().getOrDefault("blank",List.of()).stream().anyMatch(p -> flows.containsKey(p.id()))))
            throw new IllegalArgumentException("Review role or preset conflicts with the host");
        catalog();
    }
    private static <T> List<T> unique(List<T> all, Function<T,String> id) {
        var values = new LinkedHashMap<String,T>();
        for (var item : all) {
            var existing = values.putIfAbsent(id.apply(item), item);
            if (existing != null && !existing.equals(item)) throw new IllegalArgumentException("Conflicting definition " + id.apply(item));
        }
        return List.copyOf(values.values());
    }

    @Override public Library catalog() {
        var initial = base == null ? new Library(List.of(),List.of(),List.of(),Map.of()) : base.catalog();
        var roles = new ArrayList<>(initial.roles());
        var tools = new ArrayList<>(initial.tools());
        var skills = new ArrayList<>(initial.skills());
        for (var flow : flows.values()) flow.register(roles, tools, skills);
        return new Library(unique(roles, Role::id), unique(tools, Capability::id), unique(skills, Skill::id), initial.contexts());
    }

    @Override public Map<String, List<Preset>> presets() {
        var entries = new LinkedHashMap<String,List<Preset>>();
        if (base != null) entries.putAll(base.presets());
        var blank = new ArrayList<>(entries.getOrDefault("blank",List.of()));
        for (var flow : flows.values()) blank.add(flow.preset());
        entries.put("blank", List.copyOf(blank));
        return Map.copyOf(entries);
    }

    @Override public void initialize(Board b) {
        if (!flows.containsKey(b.preset) && base != null) base.initialize(b);
        else BoardLibrary.super.initialize(b);
    }

    @Override public void plan(TeamPlan.Builder plan) {
        var flow = flows.get(plan.preset());
        if (flow != null) flow.plan(plan);
        else if (base != null) base.plan(plan);
        else throw new IllegalArgumentException("请指定业务复核预设");
    }

    @Override public void afterChange(Board b) {
        var flow = flows.get(b.preset);
        if (flow == null) {
            if (b.tasks.stream().anyMatch(t -> reserved.contains(t.spec.agent())))
                throw new IllegalArgumentException("复核角色需要对应的业务预设");
            if (base != null) base.afterChange(b);
        } else flow.validate(b);
    }

    @Override public Map<String, String> variables(Board b) {
        var flow = flows.get(b.preset);
        if (flow != null) return flow.variables(b);
        return base == null ? BoardLibrary.super.variables(b) : base.variables(b);
    }

    @Override public String context(Board b, String key) {
        return base == null ? BoardLibrary.super.context(b, key) : base.context(b,key);
    }

    @Override public Worker worker(Work work, Mailbox mailbox) {
        if (!reserved.contains(work.spec().agent()) && base != null) return base.worker(work, mailbox);
        var flow = flows.get(work.variables().get("preset"));
        if (flow == null) throw new IllegalArgumentException("Unknown review preset");
        return flow.worker(work, mailbox);
    }

    @Override public String deliverySummary(Board board, Board.Task task, String text) {
        if (flows.containsKey(board.preset)) {
            var fact = dev.jagent.core.Json.convert(dev.jagent.core.Json.parse(text), ReviewFlow.Evidence.class).fact();
            return fact.source() + " · " + fact.value();
        }
        return base == null ? text : base.deliverySummary(board, task, text);
    }

    @Override public Map<String, ?> projections(Board b) {
        var flow = flows.get(b.preset);
        if (flow != null) return flow.projection(b);
        return base == null ? Map.of() : base.projections(b);
    }

    @Override public OwnerGate ownerGate(Board b, Board.Task t) {
        var flow = flows.get(b.preset);
        if (flow != null) return flow.gate(b,t);
        return base == null ? null : base.ownerGate(b,t);
    }

    @Override public java.time.Duration ownerWaitTimeout() {
        return base == null ? BoardLibrary.super.ownerWaitTimeout() : base.ownerWaitTimeout();
    }

    @Override public boolean allowsRework(Board b, Board.Task t) {
        var flow = flows.get(b.preset);
        return flow != null ? flow.repeatable(b) : base != null && base.allowsRework(b,t);
    }

    @Override public List<String> additionalReworkRoots(Board b, String root) {
        var flow = flows.get(b.preset);
        if (flow == null) return base == null ? List.of() : base.additionalReworkRoots(b, root);
        var stale = flow.stale(b);
        return stale.contains(root) ? stale : List.of();
    }

    @Override public boolean reopensCheckpoint(Board b, Board.Task t) {
        var flow = flows.get(b.preset);
        if (flow == null) return base != null && base.reopensCheckpoint(b,t);
        return flow.finalId().equals(t.id) && flow.pendingUpdate(b);
    }

    @Override public void validateRework(Board b, ReworkPlan plan) {
        var flow = flows.get(b.preset);
        if (flow != null) {
            var stale = flow.stale(b);
            if (plan.retained().stream().anyMatch(d -> stale.contains(d.task())))
                throw new IllegalStateException("沿用的依据已变化，请选择发生变化的来源");
        } else if (base != null) base.validateRework(b,plan);
    }

    @Override public void validateApproval(Board b, Board.Task t) {
        var flow = flows.get(b.preset);
        if (flow != null) flow.validateApproval(b);
        else if (base != null) base.validateApproval(b,t);
    }

    @Override public void command(Board b, String type, JsonNode input) {
        if (base != null) base.command(b,type,input);
        else BoardLibrary.super.command(b,type,input);
    }
}
