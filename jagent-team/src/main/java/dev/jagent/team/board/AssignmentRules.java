package dev.jagent.team.board;

import dev.jagent.core.Json;
import java.util.*;
import java.util.regex.*;
import java.util.stream.Collectors;

/** Shared validation for assignment, re-assignment and resumed dispatch. */
final class AssignmentRules {
    private static final Pattern PLACEHOLDER = Pattern.compile("\\{\\{\\s*([a-zA-Z]+)\\s*}}");
    private final BoardLibrary library;

    AssignmentRules(BoardLibrary library) { this.library = library; }

    static void validateGraph(Board board) {
        for (var task : board.tasks) {
            var spec = task.spec;
            for (var peer : spec.recipients()) {
                if (board.task(peer) == task) throw new IllegalArgumentException("不能向自己开放私聊");
            }
            var reviewer = spec.reviewer();
            if (!reviewer.equals("none") && !Routing.connects(board, task.id, reviewer)) {
                throw new IllegalArgumentException("复核人超出通信范围");
            }
            for (var dep : spec.deps()) {
                if (reaches(board, dep, task.id, new HashSet<>())) throw new IllegalArgumentException("存在循环依赖");
                if (!Routing.connects(board, dep, task.id)) throw new IllegalArgumentException("前置任务未开放通信");
            }
        }
    }

    static boolean reaches(Board board, String id, String target, Set<String> visited) {
        return target.equals(id) || visited.add(id) && board.task(id).spec.deps().stream()
                .anyMatch(dep -> reaches(board, dep, target, visited));
    }

    boolean sensitive(Assignment spec) {
        return spec.tools().stream().anyMatch(id -> library.catalog().tool(id).sensitive());
    }

    void validate(Assignment spec, boolean confirmed) {
        var catalog = library.catalog();
        var role = catalog.role(spec.agent());
        if (!role.models().contains(spec.model()) || !role.tools().containsAll(spec.tools())
                || !role.skills().containsAll(spec.skills()) || !catalog.contexts().keySet().containsAll(spec.context())) {
            throw new IllegalArgumentException("模型、资料、工具或技能不在授权范围内");
        }
        for (var id : spec.tools()) {
            var tool = catalog.tool(id);
            if ("DENY".equals(tool.risk()) || tool.sensitive() && !confirmed) {
                throw new IllegalArgumentException("工具不可用或缺少确认");
            }
        }
        if (role.skills().size() > 0 && spec.tools().contains("open_skill") && spec.skills().isEmpty()) {
            throw new IllegalArgumentException("启用技能工具需要至少选择一个技能");
        }
        for (var id : spec.skills()) {
            if (!spec.tools().containsAll(catalog.skill(id).requires())) {
                throw new IllegalArgumentException("请补齐技能需要的工具");
            }
        }
    }

    Map<String, String> versions(Assignment spec) {
        return spec.skills().stream().collect(Collectors.toMap(id -> id, id -> library.catalog().skill(id).version()));
    }

    String resolve(Board board, Assignment spec) {
        var variables = new HashMap<>(library.variables(board));
        variables.put("goal", spec.goal());
        var template = spec.prompt();
        var residue = PLACEHOLDER.matcher(template).replaceAll("");
        if (residue.contains("{{") || residue.contains("}}")) throw new IllegalArgumentException("变量格式无效");
        return PLACEHOLDER.matcher(template).replaceAll(match -> {
            var value = variables.get(match.group(1));
            if (value == null) throw new IllegalArgumentException("未知提示词变量");
            return Matcher.quoteReplacement(value);
        });
    }

    record Dispatch(BoardLibrary.Work work, Board.Handoff handoff) {}

    Dispatch work(Board b, Board.Task t) {
        validate(t.spec, true);
        if (!versions(t.spec).equals(t.skillVersions)) throw new IllegalStateException("技能已更新，请重新指派");
        var context = new LinkedHashMap<String, String>();
        for (var id : t.spec.context()) context.put(id, library.context(b, id));
        var files = new ArrayList<Board.Artifact>();
        for (var dep : t.spec.deps()) {
            var prior = b.task(dep);
            if (!prior.is("done") || !Routing.connects(b, dep, t.id)) throw new IllegalStateException("依赖未就绪");
            var file = b.file(prior.output);
            if (!file.by().equals(b.address(dep))) throw new IllegalStateException("交付版本不匹配");
            files.add(file);
            put(context, dep, file.text());
        }
        if (!t.feedback.isEmpty()) put(context, "feedback", t.feedback);
        var mailbox = HandoffInput.mailbox(b, t);
        if (!mailbox.isEmpty()) {
            int start = Math.max(0, mailbox.size() - HandoffInput.RECENT);
            put(context, "inbox", Json.write(mailbox.subList(start, mailbox.size())));
        }
        var input = HandoffInput.prepare(t, context, files, mailbox);
        var peers = b.tasks.stream().filter(other -> Routing.connects(b, t.id, other.id)).map(other -> other.id).toList();
        var work = new BoardLibrary.Work(t.id, t.spec, t.resolved, input.text(), peers, library.variables(b), context);
        return new Dispatch(work, input.receipt());
    }

    private static void put(Map<String, String> context, String key, String value) {
        if (context.putIfAbsent(key, value) != null) throw new IllegalArgumentException("参考资料标识冲突");
    }
}
