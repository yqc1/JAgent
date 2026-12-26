package dev.jagent.server;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.team.board.*;
import java.util.*;

/** Authoritative sample domain. Quantities, stock references and approval versions come from Java. */
final class Replenishment {
    private final BoardLibrary.Library library;

    private final RetailStock source;
    private final Inventory.Stock stock;

    Replenishment(BoardLibrary.Library library, RetailStock source) {
        this.library = library;
        this.source = source;
        this.stock = source.stock();
    }

    void initialize(Board b) {
        b.data.put("days", "14");
        b.data.put("approval", "draft");
        var lookup = task(b, "T-01", "库存核对", "lumen", "读取" + source.warehouse() + " " + stock.sku()
                + " 的可用库存，排除冻结和已锁定的商品。");
        task(b, "T-02", "需求预测", "echo", "根据最近 7 天的出库明细估算覆盖期需求，按整件向上取整。");
        task(b, "T-03", "在途核查", "vega", "核对" + stock.name() + "的采购单 " + source.orderId() + " 的到仓日期，确认这批货能否满足本期需求。");
        task(b, "T-04", "补货方案", "nova", "扣除可用库存和已确认的在途量，生成一份补货草稿。", "T-01","T-02","T-03");
        b.deliver("atlas", "all", "broadcast", "按 14 天覆盖期测算。只生成草稿，先不要提交采购。", null, null);
        b.event("atlas", "分派库存、销量和在途核查任务", "assign");
        lookup.status = "done";
        lookup.summary = "在库 " + stock.units() + " 件";
        b.publish(lookup, source.warehouse() + "库存.csv", "商品,仓库,可售库存,冻结库存\n"
                + stock.sku() + "," + source.warehouse() + "," + stock.units() + ",0");
        b.deliver(lookup.id, "T-04", "delivery", "可售库存 " + stock.units() + " 件，冻结库存为 0。", null, lookup.output);
        b.event("lumen", "已交付库存明细 · " + stock.units() + " 件", "done");
        forecast(b);
        question(b);
    }

    private Board.Task task(Board b, String id, String title, String agent, String goal, String... deps) {
        var role = library.role(agent);
        var t = new Board.Task();
        t.id = id;
        t.revision = 1;
        t.accepted = t.managed = true;
        t.spec = new Assignment(title, goal, agent, "offline", role.defaultTools(), role.defaultSkills(), role.prompt(),
                List.of("policy","order"), List.of(deps), "team", List.of(), "none", "summary", 8, 5, "pause");
        t.resolved = role.prompt();
        t.skillVersions = new TreeMap<>();
        for (var skill : t.spec.skills()) t.skillVersions.put(skill, library.skill(skill).version());
        b.tasks.add(t);
        return t;
    }

    private void question(Board b) {
        var incoming = b.task("T-03");
        incoming.status = "waiting";
        incoming.summary = source.inbound() + " 件待确认";
        b.publish(incoming, "采购单 " + source.orderId(), source.warehouse() + " · " + stock.name() + " "
                + stock.sku() + "\n在途 " + source.inbound() + " 件，数量已确认，到仓日期尚未确认。");
        b.deliver("T-03", "me", "question", source.orderId() + " 到仓时间未定，这 " + source.inbound()
                + " 件要计入在途吗？", null, incoming.output);
        b.data.put("question", b.messages.getLast().id());
        b.event("vega", "提交待确认问题 · " + source.orderId(), "question");
        var plan = b.task("T-04");
        plan.status = "blocked";
        plan.output = null;
        plan.summary = "等待在途核查";
        b.data.remove("choice");
        b.data.remove("quantity");
    }

    private long demand(Board b) { return stock.demand(Integer.parseInt(b.data.get("days"))); }

    private void forecast(Board b) {
        var t = b.task("T-02");
        t.status = "done";
        t.summary = "预计 " + demand(b) + " 件";
        var text = source.history() + "\n日均 " + source.average() + " 件，"
                + b.data.get("days") + " 天" + t.summary + "。";
        b.publish(t, "需求预测.md", text);
        b.deliver("T-02", "T-04", "delivery", text, null, t.output);
        b.event("echo", "已交付需求预测 · " + demand(b) + " 件", "done");
    }

    private void calculate(Board b) {
        if (!b.data.containsKey("choice")) return;
        var plan = b.task("T-04");
        boolean include = "include".equals(b.data.get("choice"));
        int counted = include ? source.inbound() : 0;
        long quantity = source.quantity(Integer.parseInt(b.data.get("days")), include);
        b.data.put("quantity", Long.toString(quantity));
        plan.status = "done";
        plan.summary = "建议补货 " + quantity + " 件";
        b.publish(plan, "补货草稿.md", source.warehouse() + " · " + stock.sku() + " · " + b.data.get("days") + " 天\n"
                + demand(b) + " 件需求，" + stock.units() + " 件可售，计入 " + counted + " 件在途。\n"
                + (quantity == 0 ? "已覆盖本期需求，无需补货。" : "建议补货 " + quantity + " 件。尚未提交，需负责人单独核准。"));
        b.deliver(plan.id, "atlas", "delivery", plan.summary, null, plan.output);
        b.event("nova", "已生成补货草稿 · " + quantity + " 件", "done");
    }

    void change(Board b, String type, JsonNode in) {
        var data = b.data;
        if ("approved".equals(data.get("approval"))) throw new IllegalStateException("模拟申请已提交，不能改写");
        switch (type) {
            case "decide" -> {
                var choice = in.path("choice").asText();
                if (!Set.of("include", "exclude").contains(choice) || data.containsKey("choice")
                        || !data.get("question").equals(in.path("question").asText())) throw new IllegalStateException("决定已失效");
                data.put("choice", choice);
                var t = b.task("T-03");
                t.status = "done";
                t.summary = choice.equals("include") ? "计入在途 " + source.inbound() + " 件" : "暂不计入在途";
                b.deliver("me", t.id, "decision", t.summary, data.get("question"), null);
                b.publish(t, "在途决定.md", source.orderId() + " 共 " + source.inbound() + " 件，到仓日期未定。\n负责人决定 · " + t.summary);
                b.deliver(t.id, "T-04", "delivery", t.summary, null, t.output);
                b.event("me", source.orderId() + " · " + t.summary, "decision");
                calculate(b);
            }
            case "reopen" -> {
                if (!data.containsKey("choice")) throw new IllegalStateException("尚无决定");
                b.invalidateDownstream("T-03");
                reset(b);
                question(b);
            }
            case "period" -> {
                var days = in.path("days").asText();
                if (RetailStock.PERIODS.stream().noneMatch(day -> day.toString().equals(days)) || data.get("days").equals(days)) {
                    throw new IllegalArgumentException("请选择其他覆盖周期");
                }
                b.invalidateDownstream("T-02");
                data.put("days", days);
                reset(b);
                forecast(b);
                calculate(b);
            }
            case "request" -> {
                if (!data.containsKey("quantity") || data.containsKey("intent")) throw new IllegalStateException("申请状态已变化");
                if (Long.parseLong(data.get("quantity")) <= 0) throw new IllegalStateException("已覆盖需求，无需创建申请");
                var note = in.path("note").asText("").strip();
                if (note.length() > 1000) throw new IllegalArgumentException("备注过长");
                data.put("note", note);
                data.put("intent", UUID.randomUUID().toString());
                data.put("approval", "pending");
                b.event("me", "申请待确认 · " + data.get("quantity") + " 件", "review");
            }
            case "approve", "reject" -> {
                if (!data.containsKey("intent") || !data.get("intent").equals(in.path("intent").asText())) {
                    throw new IllegalStateException("该申请已失效");
                }
                data.remove("intent");
                if (type.equals("approve")) {
                    data.put("approval", "approved");
                    data.put("receipt", "SIM-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT));
                    b.event("me", "已确认模拟补货申请 · " + data.get("receipt"), "done");
                } else {
                    data.put("approval", "rejected");
                    b.event("me", "已拒绝本次申请", "return");
                }
            }
            default -> throw new IllegalArgumentException("未知补货操作");
        }
    }

    private static void reset(Board b) {
        b.data.remove("intent");
        b.data.put("approval", "draft");
        b.event("me", "测算条件已变更，旧草稿与待审批申请失效", "pause");
    }
}
