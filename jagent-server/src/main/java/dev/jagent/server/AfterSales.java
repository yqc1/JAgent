package dev.jagent.server;

import dev.jagent.business.*;
import dev.jagent.core.*;
import dev.jagent.team.Team;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import static dev.jagent.business.OperationPanel.*;

/** Offline business example. Replace Orders with your application's repository or service. */
public final class AfterSales implements AgentModule {
    public record Order(String id, String product, String channel, String request, int days, String ticket, String note) {
        public Order(String id, String product, String channel, String request, int days, String ticket) {
            this(id, product, channel, request, days, ticket, "");
        }
    }

    public interface Orders {
        List<Order> list();
        Order find(String id);
        Order open(String id, String reason, String note);
    }

    static final java.util.regex.Pattern ORDER_ID = java.util.regex.Pattern.compile("(?i)JA-\\d+");
    private final Orders orders;

    public AfterSales() { this(new DemoOrders()); }
    public AfterSales(Orders orders) { this.orders = Objects.requireNonNull(orders); }

    @Override public void configure(Catalog.Builder catalog) {
        var lookup = reader("order", form -> {
            var order = orders.find(form.get("orderId"));
            return order.product() + " · " + order.channel() + " · 签收 " + order.days() + " 天";
        });
        var rule = reader("policy", form -> advice(orders.find(form.get("orderId")), form.get("reason")));
        var review = Team.builder().name("review")
                .node("order", lookup).node("policy", rule)
                .node("advice", (prompt, context) -> prompt,
                        (task, answers) -> "订单核对\n" + answers.get("order") + "\n\n处理建议\n" + answers.get("policy"),
                        "order", "policy").build();

        catalog.panel(OperationPanel.builder("support", "订单售后")
                .description("核对订单和售后规则，审批后创建处理工单。")
                .flow(review.graph()).nodeLabels(Map.of("order", "订单核对", "policy", "规则检查", "advice", "处理建议"))
                .field(Field.text("orderId", "订单编号", "输入订单编号"))
                .recordField("orderId")
                .field(Field.choice("reason", "售后类型", "商品破损", "缺少配件", "退换申请"))
                .field(new Field("note", "客户反馈", Kind.MULTILINE, false, List.of(), "补充客户反馈或跟进说明"))
                .items(() -> orders.list().stream().map(this::item).toList())
                .lookup(id -> item(orders.find(id)))
                .assistant("review", (item, question, context) -> {
                    var references = ORDER_ID.matcher(question);
                    while (references.find()) {
                        if (!references.group().equalsIgnoreCase(item.id())) {
                            return "当前关联 " + item.id() + "，请先切换订单再查询其他单据。";
                        }
                    }
                    var heading = "## " + item.title() + " · " + item.id() + "\n\n";
                    if (question.contains("反馈") || question.contains("备注")) {
                        return heading + "客户反馈 · " + item.values().getOrDefault("note", "暂无");
                    }
                    if (question.contains("状态") || question.contains("工单号")) {
                        return heading + "处理状态 · " + item.status() + "\n\n" + item.subtitle();
                    }
                    return heading + context.child("check", review, Json.write(item.values()));
                })
                .agent("review", "协同分析", review)
                .reviewedAction("open_ticket", "创建工单", Tool.Risk.WRITE, this::ticketPreview, this::openTicket)
                .build());
    }

    private static String advice(Order order, String reason) {
        if (order.ticket() != null) return "已有工单 " + order.ticket() + "，请继续跟进原工单。";
        if (order.days() > 7) return "已超过示例的 7 天窗口，建议创建人工复核工单。";
        return switch (reason) {
            case "商品破损" -> "处于示例售后期内。请收集外包装及损坏处照片，并创建售后工单。";
            case "缺少配件" -> "请先核对装箱清单，再登记缺少的配件与数量。";
            default -> "请先确认包装和使用情况，再转交售后专员。";
        };
    }

    private Tool.Preview ticketPreview(Map<String, String> form) {
        var order = orders.find(form.get("orderId"));
        var existing = order.ticket() != null;
        var changes = existing ? List.of(new Tool.Change("工单编号", order.ticket(), order.ticket()))
                : List.of(new Tool.Change("售后状态", "待处理", "已登记"),
                        new Tool.Change("售后类型", order.request(), form.get("reason")),
                        new Tool.Change("客户反馈", order.note(), form.getOrDefault("note", "")));
        return new Tool.Preview(existing ? "已有工单，返回原编号" : "登记售后工单，不执行退款或换货",
                order.id() + "/" + (existing ? order.ticket() : "new"), changes,
                List.of(order.id() + " · " + order.product() + " · 签收 " + order.days() + " 天",
                        advice(order, form.get("reason"))));
    }

    private synchronized String openTicket(Map<String, String> form, Tool.Preview approved, RunContext context) {
        context.check();
        if (!approved.equals(ticketPreview(form))) throw new IllegalStateException("订单已变化，请重新核对");
        var result = orders.open(form.get("orderId"), form.get("reason"), form.getOrDefault("note", ""));
        return "工单已登记\n" + result.ticket() + " · " + result.product() + "\n请在售后工作区跟进。";
    }

    String checkOrder(String id) {
        var order = orders.find(id);
        return order.id() + " · " + order.product() + " · " + order.request()
                + " · 签收 " + order.days() + " 天\n\n" + advice(order, order.request());
    }

    private Item item(Order order) {
        return new Item(order.id(), order.product(), order.channel() + "  ·  " + (order.ticket() == null ? order.request() : order.ticket()),
                order.ticket() == null ? "待处理" : "已登记",
                Map.of("orderId", order.id(), "reason", order.request(), "note", order.note()), Map.of(),
                order.ticket() == null ? Indicator.ATTENTION : Indicator.SUCCESS);
    }

    private static Agent reader(String name, java.util.function.Function<Map<String, String>, String> service) {
        var spec = new Tool.Spec("read_" + name, "Read demo business data", Json.object().put("type", "object"), Tool.Risk.READ);
        var tool = Tool.of(spec, (arguments, c) -> service.apply(Map.of(
                "orderId", arguments.path("orderId").asText(), "reason", arguments.path("reason").asText())));
        // Offline model requests a tool, then relays the verified service response.
        return Agent.builder().name(name).tools(tool).model((request, stream) -> {
            var message = request.messages().getLast();
            if (message.role() == Message.Role.TOOL && (message.text().startsWith("Tool failed:")
                    || message.text().startsWith("Tool denied"))) throw new IllegalStateException(message.text());
            return message.role() == Message.Role.TOOL ? Model.Reply.text(message.text())
                    : Model.Reply.call(name, spec.name(), message.text());
        }).build();
    }

    private static final class DemoOrders implements Orders {
        private final Map<String, Order> records = new ConcurrentHashMap<>();
        private final AtomicInteger sequence = new AtomicInteger(1024);

        DemoOrders() {
            add(new Order("JA-1048", "无线降噪耳机", "线上商城", "商品破损", 2, null,
                    "收到时外包装有压痕，耳机充电盒出现裂纹，想申请换货。"));
            add(new Order("JA-1047", "机械键盘", "品牌门店", "缺少配件", 4, null, "包装内没有找到随附的数据线。"));
            add(new Order("JA-1046", "便携蓝牙音箱", "线上商城", "退换申请", 9, null, "希望确认能否更换其他颜色。"));
            add(new Order("JA-1045", "桌面充电座", "品牌门店", "缺少配件", 3, "TK-1024", "充电连接线缺失，已联系售后。"));
        }

        private void add(Order value) { records.put(value.id(), value); }

        @Override public List<Order> list() {
            return records.values().stream().sorted(Comparator.comparing(Order::id).reversed()).toList();
        }

        @Override public Order find(String id) {
            Order result = records.get(id);
            if (result == null) throw new IllegalArgumentException("未找到对应订单");
            return result;
        }

        @Override public Order open(String id, String reason, String note) {
            return records.compute(id, (key, order) -> {
                if (order == null) throw new IllegalArgumentException("未找到对应订单");
                if (order.ticket() != null) return order;
                return new Order(id, order.product(), order.channel(), reason, order.days(), "TK-" + sequence.incrementAndGet(), note);
            });
        }
    }
}
