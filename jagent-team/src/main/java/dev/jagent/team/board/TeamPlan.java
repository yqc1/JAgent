package dev.jagent.team.board;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;
import java.util.*;

/**
 * Read-only proposal. Only host defaults determine permissions. A planner (including a
 * model) may supply a division of work, but cannot grant tools, models or review rights.
 */
public record TeamPlan(String boardId, long expectedVersion, String goal, String engine, List<Step> steps) {
    public record Step(String id, Assignment spec, Map<String, String> skillVersions) {}
    public TeamPlan { steps = List.copyOf(steps); }

    // Only explicit task counts are binding. A number of receipts, days or people is not a step count.
    private static final java.util.regex.Pattern COUNT = java.util.regex.Pattern.compile(
            "(?i)(?:拆分[成为]?|分[成为]?|拆[成为]|严格|只要|共计|总共)\\s*([零一二两三四五六七八九十]|\\d{1,3})\\s*(?:步|[个项]任务)"
            + "|\\b(?:exactly|split into|divide into)\\s+(\\d{1,3})\\s+(?:steps?|tasks?)\\b");

    /** Returns zero for an unspecified size, or an explicit valid request. */
    public static int requestedSteps(String goal) {
        var matcher = COUNT.matcher(goal);
        int count = 0;
        while (matcher.find()) {
            String token = matcher.group(1) == null ? matcher.group(2) : matcher.group(1);
            int value = "零一二三四五六七八九十".indexOf(token.replace('两', '二'));
            if (value < 0) value = Integer.parseInt(token);
            if (value < 2 || value > 6) throw new IllegalArgumentException("每次组队支持 2 至 6 个任务");
            if (count > 0 && count != value) throw new IllegalArgumentException("目标中的任务数量不一致，请指定一个数量");
            count = value;
        }
        return count;
    }

    public static final class StepCountMismatch extends IllegalArgumentException {
        StepCountMismatch(int actual, int required) {
            super("本次规划生成了 " + actual + " 步，目标要求 " + required + " 步。请调整目标或重新规划");
        }
    }

    public static final class Builder {
        private final BoardLibrary.Library catalog;
        private final Board board;
        private final String goal;
        private final String record;
        private final List<Part> parts = new ArrayList<>();
        private record Part(String id, BoardLibrary.Role role, String title, String focus, List<String> deps,
                            boolean review, List<String> context) {}

        Builder(BoardLibrary.Library catalog, Board board, String goal, String record) {
            this.catalog = catalog;
            this.board = board;
            this.goal = Assignment.text(goal, 2000);
            this.record = record;
        }
        public String goal() { return goal; }
        public String recordId() { return record; }
        public String template() { return board.template; }
        public String preset() { return board.preset; }
        public String add(String role, String title, String focus, List<String> deps, boolean review, String... context) {
            if (parts.size() >= 6 || board.tasks.size() + parts.size() >= 80) {
                throw new IllegalArgumentException("本次至多 6 项任务，工作区至多 80 项");
            }
            if (!parts.stream().map(Part::id).toList().containsAll(deps)) {
                throw new IllegalArgumentException("前置任务必须来自本次计划的更早步骤");
            }
            String id = number(board.tasks.size() + parts.size() + 1);
            parts.add(new Part(id, catalog.role(role), Assignment.text(title, 80),
                    Assignment.text(focus, 1000), List.copyOf(deps), review, List.of(context)));
            return id;
        }

        /** Sensible defaults for arbitrary Java agents without an installed domain planner. */
        public void recommend() {
            var roles = catalog.roles().stream().filter(r -> !r.models().isEmpty()).toList();
            if (roles.isEmpty()) throw new IllegalArgumentException("当前工作区没有可用角色");
            var preferred = roles.stream().max(Comparator.comparingInt(r -> score(r, goal))).orElseThrow();
            var inputs = new ArrayList<String>();
            inputs.add(add(preferred.id(), "梳理依据", "收集与目标直接有关的事实，列明来源和信息缺口。", List.of(), false));
            var remaining = new ArrayList<>(roles);
            remaining.remove(preferred);
            var writer = remaining.stream().filter(r -> (r.id() + r.specialty()).toLowerCase(Locale.ROOT)
                    .matches(".*(writer|report|summary|lead|汇总|写作|撰写|主笔).*")).findFirst()
                    .orElse(remaining.isEmpty() ? preferred : remaining.getLast());
            remaining.remove(writer);
            int requested = requestedSteps(goal);
            int extra = requested > 0 ? requested - 2 : (remaining.isEmpty() ? 0 : 1);
            var checks = List.of(
                    List.of("独立复核", "独立检查风险、边界与反例，指出尚需人工确认的事项。"),
                    List.of("比较方案", "按统一标准比较可用方案，说明各自的限制。"),
                    List.of("核对资源", "核对执行所需资源、依赖与时间约束，标明未知项。"),
                    List.of("设计验收", "提出可复现的验收方式和完成条件。"));
            for (int i = 0; i < extra; i++) {
                var other = remaining.stream().max(Comparator.comparingInt(r -> score(r, goal))).orElse(preferred);
                remaining.remove(other);
                inputs.add(add(other.id(), checks.get(i).getFirst(), checks.get(i).getLast(), List.of(), false));
            }
            add(writer.id(), "汇总结论", "根据前置交付回答目标，分别列出证据、分歧和行动建议。", inputs, true);
        }

        private static int score(BoardLibrary.Role role, String text) {
            String query = text.toLowerCase(Locale.ROOT);
            String desc = (role.id() + " " + role.label() + " " + role.specialty()).toLowerCase(Locale.ROOT);
            int value = query.contains(role.id().toLowerCase(Locale.ROOT)) ? 20 : 0;
            for (int i = 0; i + 2 <= desc.length(); i++) {
                if (query.contains(desc.substring(i, i + 2))) value++;
            }
            return value;
        }

        void outline(String text) {
            if (text == null || text.length() > 24000) throw new IllegalArgumentException("规划结果过长");
            String data = text.strip().replaceFirst("^```(?:json)?\\s*", "").replaceFirst("\\s*```$", "");
            var result = Json.parse(data);
            var steps = result.path("steps");
            if (!steps.isArray() || steps.size() < 2 || steps.size() > 6 || result.size() != 1) {
                throw new IllegalArgumentException("需要 2 到 6 项任务");
            }
            var ancestors = new HashMap<String, Set<String>>();
            for (var row : steps) {
                if (!row.isObject() || row.size() != 4 || !row.path("after").isArray()) {
                    throw new IllegalArgumentException("分工格式无效");
                }
                List<String> deps = new ArrayList<>();
                var seen = new HashSet<String>();
                for (var prior : row.get("after")) {
                    if (!prior.isInt() || prior.intValue() < 1 || prior.intValue() > parts.size()) {
                        throw new IllegalArgumentException("无效的任务依赖");
                    }
                    String dependency = parts.get(prior.intValue()-1).id();
                    deps.add(dependency);
                    seen.add(dependency);
                    seen.addAll(ancestors.get(dependency));
                }
                String id = add(string(row, "role"), string(row, "title"), string(row, "focus"),
                        deps, parts.size() + 1 == steps.size());
                ancestors.put(id, seen);
            }
            if (ancestors.get(parts.getLast().id()).size() != parts.size()-1) {
                throw new IllegalArgumentException("最后一项应汇总所有前置交付");
            }
        }

        private static String string(JsonNode entry, String key) {
            if (!entry.path(key).isTextual()) throw new IllegalArgumentException("缺少 " + key);
            return entry.path(key).textValue();
        }

        private Step bind(Part p, AssignmentRules rules) {
            var role = p.role();
            var tools = new ArrayList<>(role.defaultTools().stream().filter(role.tools()::contains)
                    .filter(k -> Set.of("READ", "DRAFT").contains(catalog.tool(k).risk())).distinct().toList());
            var skills = role.defaultSkills().stream().filter(role.skills()::contains)
                    .filter(k -> tools.containsAll(catalog.skill(k).requires())).distinct().toList();
            if (skills.isEmpty() && !role.skills().isEmpty()) tools.remove("open_skill");
            var recipients = parts.stream().map(Part::id).filter(id -> !id.equals(p.id())).toList();
            String input = (record == null ? "" : "当前单据 " + record + "\n") + goal + "\n本项工作 · " + p.focus();
            var assignment = new Assignment(p.title(), input, role.id(), role.models().getFirst(), tools,
                    skills, role.prompt(), p.context(), p.deps(), "limited", recipients, p.review() ? "me" : "none",
                    "markdown", 8, 5, "pause");
            rules.validate(assignment, false);
            return new Step(p.id(), assignment, rules.versions(assignment));
        }

        TeamPlan build(String boardId, String engine, AssignmentRules rules) {
            int required = requestedSteps(goal);
            if (required > 0 && parts.size() != required) throw new StepCountMismatch(parts.size(), required);
            if (parts.size() < 2) throw new IllegalArgumentException("至少需要两项任务");
            return new TeamPlan(boardId, board.version, goal, engine, parts.stream().map(p -> bind(p, rules)).toList());
        }
    }

    public static String number(int index) {
        if (index < 1) throw new IllegalArgumentException("Task numbers start at 1");
        return String.format(Locale.ROOT, "T-%02d", index);
    }
}
