package dev.jagent.examples;

import dev.jagent.core.Json;
import dev.jagent.core.Tool;
import dev.jagent.core.Worker;
import dev.jagent.team.board.*;
import dev.jagent.team.board.BoardLibrary.*;
import java.util.*;
import java.util.function.BooleanSupplier;

/**
 * A synthetic, deterministic three-worker workflow. The evidence is immutable for the life
 * of the demo. A real host must read its source versions and permissions in its own transaction.
 */
final class EvidenceReview {
    static final String CLAIM = "BX-1043";
    static final String PRESET = "evidence-review";
    private static final String REVISION = "CX-308@1/PX-076@1/BX-1043@1";
    private static final List<String> AGENTS = List.of("itinerary", "expense", "synthesis");
    private final BooleanSupplier submitted;

    record Evidence(String recordId, String sourceId, String source, String project, String excerpt) {}
    record Result(String recordId, String project, String revision, List<String> sources) {}

    private static final List<Evidence> SOURCES = List.of(
            new Evidence(CLAIM, "CX-308", "出差申请", "P-204 · 青岚交付", "成都季度培训，差旅预算归属青岚交付（P-204）。"),
            new Evidence(CLAIM, "PX-076", "培训通知", "P-317 · 云帆培训", "本期培训由云帆培训项目（P-317）组织，住宿费用据实报销。"));

    EvidenceReview(BooleanSupplier submitted) { this.submitted = submitted; }

    Map<String, List<Preset>> presets() {
        if (submitted.getAsBoolean()) return Map.of();
        return Map.of("blank", List.of(new Preset(PRESET, "差旅凭证交叉核对", "成都差旅复核")));
    }

    static boolean active(Board b) { return PRESET.equals(b.preset); }
    static boolean supports(String role) { return AGENTS.contains(role); }

    void plan(TeamPlan.Builder plan) {
        if (!CLAIM.equals(plan.recordId()) || submitted.getAsBoolean())
            throw new IllegalArgumentException("请从未送审的成都单据发起复核");
        String route = plan.add("itinerary", "行程核对", "查询出差申请上的预算项目和原文。", List.of(), false);
        String cost = plan.add("expense", "费用复核", "核对培训通知里的费用项目和原文。", List.of(), false);
        plan.add("synthesis", "财务汇总", "对照两份凭证，有分歧时只向负责人问一次。", List.of(route, cost), true);
    }

    static Library extend(Library base) {
        var tools = new ArrayList<>(base.tools());
        var roles = new ArrayList<>(base.roles());
        var skills = new ArrayList<>(base.skills());
        for (int i = 0; i < 2; i++) {
            String tool = i == 0 ? "read_application" : "read_notice";
            String title = SOURCES.get(i).source();
            String skill = "cite_" + AGENTS.get(i);
            tools.add(new Capability(tool, "读取" + title, "读取已授权的示例单据和原文", "READ"));
            skills.add(new Skill(skill, "核对" + title + "来源", "1.0", "校验凭证编号、归属和原文。", List.of(tool)));
            roles.add(new Role(AGENTS.get(i), i == 0 ? "行程核对员" : "费用复核员", title, i == 0 ? "lumen" : "echo",
                    List.of("workflow"), List.of(tool), List.of(skill), List.of(tool), List.of(skill),
                    "读取" + title + "，按原始凭证交付，不推测项目。"));
        }
        roles.add(new Role("synthesis", "财务汇总员", "合并交付并处理分歧", "nova", List.of("workflow"),
                List.of(), List.of(), List.of(), List.of(), "逐项交叉核对。项目不一致时等待负责人答复。"));
        return new Library(List.copyOf(roles), List.copyOf(tools), List.copyOf(skills), base.contexts());
    }

    /** Pin the three roles, channels, and the human approval gate even for direct API requests. */
    void validate(Board board) {
        if (!active(board)) {
            if (board.tasks.stream().anyMatch(t -> supports(t.spec.agent())))
                throw new IllegalArgumentException("凭证复核角色需要对应的业务预设");
            return;
        }
        if (board.tasks.isEmpty()) return;
        if (board.tasks.size() != 3) throw new IllegalArgumentException("复核需要完整的三项分工");
        for (int i = 0; i < 3; i++) {
            var task = board.tasks.get(i);
            var spec = task.spec;
            Set<String> peers = new HashSet<>(List.of("T-01", "T-02", "T-03"));
            peers.remove(task.id);
            if (!AGENTS.get(i).equals(spec.agent()) || !spec.channel().equals("limited")
                    || !peers.equals(new HashSet<>(spec.recipients()))
                    || !spec.deps().equals(i == 2 ? List.of("T-01", "T-02") : List.of())
                    || !spec.reviewer().equals(i == 2 ? "me" : "none")
                    || i < 2 && (spec.tools().size() != 1 || spec.maxCalls() == 0)) {
                throw new IllegalArgumentException("请保留凭证授权、组内交接和最终人工复核");
            }
        }
        if (board.messages.isEmpty()) return;
        var reply = board.messages.getLast();
        if (!reply.from().id().equals("me") || !"reply".equals(reply.kind()) || !"T-03".equals(reply.to())) return;
        var question = board.message(reply.quote());
        if (!"question".equals(question.kind()) || !question.from().equals(board.address("T-03"))) return;
        if (SOURCES.stream().noneMatch(e -> e.project().equals(reply.text())) || submitted.getAsBoolean())
            throw new IllegalArgumentException("请从本次复核的有效项目中选择");
        board.data.put("project", reply.text());
        board.data.put("evidenceRevision", REVISION);
    }

    private static String selected(Board board) {
        return REVISION.equals(board.data.get("evidenceRevision")) ? board.data.getOrDefault("project", "") : "";
    }

    Map<String, String> variables(Board board) {
        return Map.of("workspace", board.title, "claim", CLAIM, "decision", selected(board));
    }

    Map<String, ?> projection(Board board) {
        if (!active(board)) return Map.of();
        var sources = new ArrayList<Evidence>();
        for (var task : board.tasks) {
            int i = AGENTS.indexOf(task.spec.agent());
            if (i >= 0 && i < 2 && task.is("done") && task.output != null) sources.add(SOURCES.get(i));
        }
        return Map.of("review", Map.of("panelId", "travel", "recordId", CLAIM, "revision", REVISION, "sources", sources,
                "project", selected(board), "submitted", submitted.getAsBoolean()));
    }

    boolean repeatable(Board board) {
        return active(board) && !submitted.getAsBoolean() && board.task("T-03").is("review")
                && !selected(board).isEmpty();
    }

    Worker worker(Work work, Mailbox mailbox) {
        int index = AGENTS.indexOf(work.spec().agent());
        if (!CLAIM.equals(work.variables().get("claim")) || index == -1)
            throw new IllegalArgumentException("单据与指派角色不匹配");
        if (index < 2) return (task, context) -> {
            if (submitted.getAsBoolean()) throw new IllegalStateException("单据已送审");
            Evidence evidence = SOURCES.get(index);
            String name = work.spec().tools().getFirst();
            Tool lookup = Tool.of(new Tool.Spec(name, evidence.source(), Json.object().put("type", "object"), Tool.Risk.READ),
                    (args, scope) -> Json.write(evidence));
            String raw = context.call(lookup, Json.object().put("id", evidence.sourceId()));
            if (!work.spec().skills().isEmpty()) verify(raw, index);
            mailbox.send("T-03", evidence.source() + "指向 " + evidence.project() + " · " + evidence.sourceId(), null);
            return raw;
        };
        return (task, context) -> {
            var a = verify(work.context().get("T-01"), 0);
            var b = verify(work.context().get("T-02"), 1);
            String choice = work.variables().get("decision");
            if (choice.isEmpty()) {
                choice = a.project().equals(b.project()) ? a.project() :
                        mailbox.askOwner("出差申请和培训通知指向不同的项目，这笔住宿费应归到哪个项目？");
            }
            context.check();
            if (submitted.getAsBoolean() || !List.of(a.project(), b.project()).contains(choice))
                throw new IllegalStateException("请重新核对当前单据");
            mailbox.send("atlas", "已核对负责人意见，等待人工验收。", null);
            return Json.write(new Result(CLAIM, choice, REVISION, List.of(a.sourceId(), b.sourceId())));
        };
    }

    private static Evidence verify(String raw, int index) {
        if (raw == null) throw new IllegalArgumentException("缺少前置凭证");
        var result = Json.convert(Json.parse(raw), Evidence.class);
        if (!SOURCES.get(index).equals(result)) throw new IllegalArgumentException("凭证或来源已变化");
        return result;
    }
}
