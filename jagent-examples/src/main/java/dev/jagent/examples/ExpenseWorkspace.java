package dev.jagent.examples;

import dev.jagent.business.*;
import dev.jagent.core.*;
import dev.jagent.server.*;
import dev.jagent.tools.*;

import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/** A business-owned process. The desktop discovers its agent and panel over the loopback API. */
public final class ExpenseWorkspace implements AgentModule {
    private static final String NUMBER = "BX-1042";
    private static final Pattern CLAIM = Pattern.compile("\\bBX-\\d{4}\\b");
    private final AtomicBoolean submitted = new AtomicBoolean();

    // This is the only method exported to the model. Real services must check the caller's access.
    @Action(name = "lookup_claim", value = "按单号查询报销材料", risk = Tool.Risk.READ)
    public String lookup(@Arg("claimId") String id) {
        if (!NUMBER.equals(id)) return "没有找到这笔报销。";
        return id + " · 交通费 368 元，已附发票。" + (submitted.get() ? "已提交复核。" : "待提交。");
    }

    @Override public void configure(Catalog.Builder catalog) {
        var reviewer = Agent.builder().name("finance").tools(Actions.from(this))
                .instructions("只根据查询返回的材料答复。")
                .model(ExpenseWorkspace::offline).build();
        catalog.worker("finance", reviewer);
        catalog.panel(OperationPanel.builder("expense", "费用复核")
                .description("查询报销材料，确认无误后送交复核。示例数据仅保留在本进程内。")
                .field(OperationPanel.Field.text("claimId", "报销单号", NUMBER))
                .recordField("claimId")
                .items(() -> List.of(new OperationPanel.Item(NUMBER, "差旅交通费", "368 元",
                        submitted.get() ? "已提交" : "待提交", Map.of("claimId", NUMBER))))
                .agent("check", "核对材料", reviewer)
                .action("submit", "提交复核", Tool.Risk.WRITE, (fields, context) -> {
                    context.check();
                    if (!NUMBER.equals(fields.get("claimId"))) throw new IllegalArgumentException("未知报销单");
                    // Keep the side effect behind the host's approval. Use a durable idempotency key in production.
                    return submitted.compareAndSet(false, true)
                            ? NUMBER + " 已提交复核。" : NUMBER + " 已在复核队列中。";
                }).build());
    }

    // Replace this deterministic model with a ChatModel without changing the service or the client.
    private static Model.Reply offline(Model.Request request, java.util.function.Consumer<String> stream) {
        var last = request.messages().getLast();
        if (last.role() == Message.Role.TOOL) return Model.Reply.text(last.text());
        var match = CLAIM.matcher(last.text());
        if (!match.find()) return Model.Reply.text("请输入报销单号，例如 " + NUMBER + "。");
        if (request.tools().stream().noneMatch(t -> t.name().equals("lookup_claim"))) {
            return Model.Reply.text("当前任务没有查询报销材料的权限。");
        }
        return Model.Reply.call(UUID.randomUUID().toString(), "lookup_claim",
                Json.write(Map.of("claimId", match.group())));
    }

    public static Backend open() {
        var catalog = Catalog.builder().install(new ExpenseWorkspace()).build();
        return new Backend(catalog, new MemorySessions(), RunOptions.defaults().withPolicy(Policy.confirmChanges()));
    }

    public static void main(String[] args) throws Exception {
        int port = args.length == 0 ? 7071 : Integer.parseInt(args[0]);
        try (var backend = open(); var api = new LocalApi(backend, port, System.getenv("JAGENT_TOKEN"))) {
            api.start();
            System.out.println("JAGENT_DESKTOP_PORT=" + api.port());
            System.out.println("Press Enter to stop the example service.");
            System.in.read();
        }
    }
}
