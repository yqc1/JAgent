package dev.jagent.team.board;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;
import java.util.*;

/** Pure command handling over a detached candidate. Scheduling and persistence live in BoardRoom. */
final class BoardCommands {
    private final BoardLibrary library;
    private final AssignmentRules rules;

    BoardCommands(BoardLibrary library) {
        this.library = library;
        rules = new AssignmentRules(library);
    }

    void apply(Board board, String type, JsonNode in) {
        switch (type) {
            case "assign" -> assign(board, in, false);
            case "assignTeam" -> assignTeam(board, in);
            case "taskMemory" -> taskMemory(board, in);
            case "rework" -> ReworkPlan.inspect(board, required(in, "task"), library).apply(board, in);
            case "post" -> post(board, in);
            case "review" -> review(board, in);
            case "accept", "pause", "resume", "retry", "stop" -> transition(board, type, board.task(required(in, "task")));
            default -> library.command(board, type, in);
        }
    }

    private static String required(JsonNode input, String name) {
        if (!input.path(name).isTextual()) throw new IllegalArgumentException("缺少 " + name);
        return input.path(name).textValue();
    }

    /** All steps are applied to one detached candidate. A rejected step cannot publish a partial team. */
    private void assignTeam(Board board, JsonNode in) {
        var steps = in.path("steps");
        if (!steps.isArray() || steps.size() < 2 || steps.size() > 6 || !in.path("start").isBoolean()) {
            throw new IllegalArgumentException("需要 2 至 6 个任务及明确的启动选择");
        }
        var ids = new LinkedHashSet<String>();
        int first = board.tasks.size();
        for (int i = 0; i < steps.size(); i++) ids.add(TeamPlan.number(first + i + 1));
        var previous = new HashSet<String>();
        for (var step : steps) {
            if (!required(step, "id").equals(TeamPlan.number(board.tasks.size() + 1))
                    || step.has("task") || step.has("confirmed")) {
                throw new IllegalArgumentException("只能创建本轮新任务");
            }
            assign(board, step, true);
            var t = board.tasks.getLast();
            var peers = new LinkedHashSet<>(ids);
            peers.remove(t.id);
            if (!"limited".equals(t.spec.channel()) || !peers.equals(new HashSet<>(t.spec.recipients()))
                    || !previous.containsAll(t.spec.deps()) || !Set.of("me", "none").contains(t.spec.reviewer())
                    || t.spec.tools().stream().anyMatch(k -> !Set.of("READ", "DRAFT").contains(library.catalog().tool(k).risk()))) {
                throw new IllegalArgumentException("组队仅允许组内依赖、受限通信与只读或草稿工具");
            }
            if (!Json.parse(Json.write(t.skillVersions)).equals(step.path("skillVersions"))) {
                throw new IllegalStateException("技能版本已更改，请重新规划");
            }
            previous.add(t.id);
        }
        AssignmentRules.validateGraph(board);
        if (in.get("start").booleanValue()) {
            for (int i = first; i < board.tasks.size(); i++) transition(board, "accept", board.tasks.get(i));
        }
    }

    private void assign(Board board, JsonNode in, boolean batch) {
        if (!in.path("spec").isObject()) throw new IllegalArgumentException("缺少任务配置");
        var spec = Json.convert(in.get("spec"), Assignment.class);
        rules.validate(spec, in.path("confirmed").isBoolean() && in.get("confirmed").booleanValue());
        Board.Task t;
        if (in.hasNonNull("task")) {
            t = board.task(required(in, "task"));
            editable(t);
            if (t.is("active", "waiting")) throw new IllegalStateException("请先暂停任务再改派");
            invalidateChildren(board, t.id);
        } else {
            if (board.tasks.size() >= 80) throw new IllegalStateException("工作区任务已达上限");
            t = new Board.Task();
            t.id = TeamPlan.number(board.tasks.size() + 1);
            board.tasks.add(t);
        }
        t.decision = null;
        t.memory = null;
        t.memoryVersion = 0;
        t.handoff = null;
        t.spec = spec;
        t.resolved = rules.resolve(board, spec);
        t.skillVersions = rules.versions(spec);
        t.revision++;
        t.attempts = 0;
        t.output = t.run = null;
        t.feedback = "";
        t.status = "queued";
        t.summary = "等待接收指派";
        t.accepted = false;
        if (!batch) AssignmentRules.validateGraph(board);
        board.history.add(new Board.Revision(t.id, t.revision, spec, t.resolved, t.skillVersions, System.currentTimeMillis()));
        board.deliver("atlas", t.id, "handoff", "指派 " + t.id + " · " + t.spec.title() + " · v" + t.revision, null, null);
        board.event("atlas", "已指派 " + t.id + " 给 " + library.catalog().role(spec.agent()).label(), "assign");
    }

    static void invalidateChildren(Board b, String id) {
        var visited = new HashSet<String>();
        var pending = new ArrayDeque<String>();
        pending.add(id);
        while (!pending.isEmpty()) {
            var source = pending.removeFirst();
            for (var task : b.tasks) {
                if (!task.spec.deps().contains(source) || !visited.add(task.id)) continue;
                pending.add(task.id);
                task.handoff = null;
                if (task.is("blocked", "queued", "stopped")) continue;
                task.decision = null;
                task.output = task.run = null;
                task.status = "paused";
                task.summary = "上游指派已变化，确认后重新运行";
                task.feedback = "";
                task.attempts = 0;
                b.event(task.spec.agent(), task.id + " 的上游已变更，旧交付失效", "pause");
            }
        }
    }

    private static void post(Board board, JsonNode in) {
        if (in.has("from") || in.has("sender")) throw new IllegalArgumentException("不可指定发件人");
        var kind = required(in, "kind");
        if (!Set.of("message", "broadcast", "question", "reply", "delivery").contains(kind)) {
            throw new IllegalArgumentException("消息类型无效");
        }
        var to = required(in, "to");
        String quote = in.path("quote").textValue();
        board.deliver("me", to, kind, required(in, "text"), quote, in.path("file").textValue());
        board.event("me", "已发给 " + ("all".equals(to) ? "全体开放成员" : to), "message");
    }

    private static void editable(Board.Task t) {
        if (t.managed) throw new IllegalStateException("该任务由业务流程管理");
    }

    private static void taskMemory(Board board, JsonNode in) {
        var t = board.task(required(in, "task"));
        editable(t);
        var revision = in.path("revision");
        if (!revision.isIntegralNumber() || !revision.canConvertToInt() || revision.intValue() != t.revision)
            throw new IllegalStateException("指派已变化，请重新打开任务");
        if (t.is("active", "waiting")) throw new IllegalStateException("请先暂停任务再修改记忆");
        var text = required(in, "text").strip();
        if (text.length() > 320 || !java.nio.charset.StandardCharsets.UTF_8.newEncoder().canEncode(text))
            throw new IllegalArgumentException("任务记忆须为不超过 320 个字符的有效文本");
        // Each command commits one new board version. A receipt stores just this board-local ID.
        t.memoryVersion = board.version + 1;
        t.memory = text.isEmpty() ? null :
                new Board.TaskMemory("N-" + t.memoryVersion, text, t.revision, System.currentTimeMillis());
        board.event("me", t.id + (text.isEmpty() ? " 已清除任务记忆" : " 已更新任务记忆"), "taskMemory");
    }

    private static void transition(Board b, String type, Board.Task t) {
        editable(t);
        var text = switch (type) {
            case "accept", "resume", "retry" -> {
                var allowed = switch (type) {
                    case "accept" -> t.is("queued");
                    case "resume" -> t.is("paused");
                    default -> t.is("failed", "stopped");
                };
                if (!allowed) throw new IllegalStateException("当前状态无法执行此操作");
                t.accepted = true;
                t.handoff = null;
                t.status = "blocked";
                t.run = null;
                t.output = null;
                t.attempts = 0;
                yield "已进入调度队列";
            }
            case "pause", "stop" -> {
                if (t.is("done", "stopped") || type.equals("pause") && !t.is("active","blocked","waiting")) {
                    throw new IllegalStateException("当前状态无法暂停或停止");
                }
                t.run = null;
                t.output = null;
                if (type.equals("stop")) t.decision = null;
                t.status = type.equals("pause") ? "paused" : "stopped";
                yield t.is("paused") ? "已暂停，恢复时从本次任务开头执行" : "已停止";
            }
            default -> throw new IllegalArgumentException("未知操作");
        };
        t.summary = text;
        b.event("me", t.id + " " + text, type);
    }

    private void review(Board board, JsonNode in) {
        var task = board.task(required(in, "task"));
        editable(task);
        if (!task.is("review") || !Objects.equals(task.output, required(in, "file"))) {
            throw new IllegalStateException("待复核版本已变化");
        }
        var verdict = required(in, "verdict");
        if ("pass".equals(verdict)) {
            library.validateApproval(board, task);
            task.status = "done";
            task.summary = "复核通过 · " + board.file(task.output).title();
            board.deliver("me", task.id, "pass", "已通过复核", null, task.output);
            BoardRoom.deliverDependencies(board, task.id);
        } else if ("return".equals(verdict)) {
            task.feedback = Assignment.text(required(in, "feedback"), 2000);
            board.deliver("me", task.id, "return", task.feedback, null, task.output);
            task.status = "paused";
            task.summary = "退回修改 · " + task.feedback;
            task.output = null;
        } else throw new IllegalArgumentException("未知复核动作");
        board.event("me", task.id + " " + task.summary, verdict);
    }
}
