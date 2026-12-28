package dev.jagent.server;

import dev.jagent.core.*;
import dev.jagent.tools.Terminal;
import java.util.*;

/**
 * One immutable turn grant. Only the managed desktop host may supply it.
 * It can narrow the existing capability list, never install a new tool.
 */
enum DesktopAccess {
    READ, ASK, WORKSPACE, FULL;

    static DesktopAccess parse(String name) {
        return switch (name) {
            case "read" -> READ;
            case "ask" -> ASK;
            case "workspace" -> WORKSPACE;
            case "full" -> FULL;
            default -> throw new IllegalArgumentException("Unknown desktop access");
        };
    }

    Agent scope(Agent main) {
        var tools = main.tools().stream().filter(s -> this != READ || s.risk() == Tool.Risk.READ)
                .map(Tool.Spec::name).toList();
        var instruction = switch (this) {
            case READ -> "仅可读取已授权的项目资料，不得修改文件、运行命令、调用外部服务或创建员工。";
            case ASK -> "修改文件和运行命令时提交具体操作，由用户逐次确认。";
            case WORKSPACE -> "当前工作目录内的文件工具可以直接写入。终端命令需用户逐次确认。";
            case FULL -> "本次用户已批准本地文件和终端操作。仅执行完成用户明确目标所需的操作。";
        };
        return main.restrictedTo(tools, tool -> this == FULL && tool instanceof Terminal terminal
                ? terminal.forApprovedTurn() : tool)
                .decorateModel(DesktopAccess::modelView).appendInstructions(instruction).build();
    }

    // The application needs the local recipe ID to invalidate stale handoffs. A provider never
    // needs that ID, including on future turns where web tools are disabled or access has changed.
    private static Model modelView(Model delegate) {
        return (request, onText) -> {
            var calls = new HashSet<String>();
            var messages = new ArrayList<Message>(request.messages().size());
            for (var message : request.messages()) {
                if (message.role() != Message.Role.TOOL) {
                    calls.clear();
                    for (var call : message.calls())
                        if (call.name().equals("request_web_task")) calls.add(call.id());
                } else if (calls.remove(message.callId())) {
                    message = Message.tool(message.callId(), webReceipt(message.text()));
                }
                messages.add(message);
            }
            return delegate.complete(new Model.Request(request.system(), messages, request.tools()), onText);
        };
    }

    private static String webReceipt(String value) {
        try {
            var data = Json.parse(value);
            if ("jagent.web.v1".equals(data.path("kind").asText()) && "waiting_user".equals(data.path("status").asText()))
                return Json.write(Map.of("kind", "jagent.web.v1", "status", "waiting_user",
                        "mode", data.path("mode").asText(), "name", data.path("name").asText()));
        } catch (IllegalArgumentException ignored) {
            // A rejected or truncated receipt never authorizes any follow-up.
        }
        return "Web handoff unavailable";
    }

    Policy policy(Policy base) {
        return (path, tool, args) -> {
            var original = base.decide(path, tool, args);
            if (original == Policy.Decision.DENY) return original;
            if (this == READ && tool.risk() != Tool.Risk.READ) return Policy.Decision.DENY;
            // External tools, hiring, and tools added by integrations retain their original policy.
            if (this == WORKSPACE || this == FULL) {
                if (tool.risk() == Tool.Risk.WRITE && (tool.name().equals("write_file") || tool.name().equals("edit_file")))
                    return Policy.Decision.ALLOW;
                if (this == FULL && tool.risk() == Tool.Risk.EXECUTE
                        && (tool.name().equals("bash") || tool.name().equals("powershell")))
                    return Policy.Decision.ALLOW;
            }
            return original;
        };
    }
}
