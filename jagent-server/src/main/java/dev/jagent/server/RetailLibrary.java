package dev.jagent.server;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.*;
import dev.jagent.server.samples.StockReview;
import dev.jagent.server.samples.EvidenceReview;
import dev.jagent.team.board.*;
import java.util.*;

/** Offline, reproducible example. Reads fixture facts through tools and never contacts a supplier. */
final class RetailLibrary implements BoardLibrary {
    private final AfterSales support;
    RetailLibrary(AfterSales support) { this.support = Objects.requireNonNull(support); }

    private static final List<Capability> TOOLS = List.of(
            new Capability("stock", "查询实时库存", "从 ERP 读取可售库存与冻结数量", "READ"),
            new Capability("out", "读取出库明细", "按 SKU 读取最近 7 天的出库记录", "READ"),
            new Capability("inbound", "查询在途采购", "读取采购单、在途量与到仓日期", "READ"),
            new Capability("calc", "数据计算", "在本地执行数值计算，不访问网络", "READ"),
            new Capability("policy", "查阅业务规则", "读取当前工作空间的业务规则", "READ"),
            new Capability("docs", "生成草稿", "将结果保存在会话交付物中", "DRAFT"),
            new Capability("write", "创建补货申请", "在离线样例中新增一张申请单", "WRITE"),
            new Capability("notify", "通知供应商", "将已确认的信息发给供应商", "EXTERNAL"),
            new Capability("admin", "修改库存", "仅仓库管理员可以使用", "DENY"));
    private static final List<Skill> SKILLS = List.of(
            new Skill("audit", "库存核验", "1.2", "对齐 SKU、可用量和冻结量。", List.of("stock")),
            new Skill("forecast", "需求预测", "2.1", "按出库记录估算覆盖周期内的需求。", List.of("out", "calc")),
            new Skill("receipt", "在途对账", "1.4", "识别待确认的采购单，避免重复计算。", List.of("inbound")),
            new Skill("policy", "业务合规检查", "1.0", "核对规则并标注仍缺少的证据。", List.of("policy")),
            new Skill("planning", "补货测算", "2.0", "按需求、在库和在途量生成缺口明细。", List.of("calc", "docs")),
            new Skill("review", "交叉复核", "1.3", "逐项比对上下游结果，标记冲突。", List.of("calc")),
            new Skill("brief", "撰写摘要", "1.1", "输出结论、证据和风险说明。", List.of("docs")));
    private static final List<String> ALL_TOOLS = TOOLS.stream().map(Capability::id).toList();
    private static final List<String> ALL_SKILLS = SKILLS.stream().map(Skill::id).toList();
    private static final List<Role> ROLES = List.of(
            new Role("lumen", "Lumen", "库存专员", "lumen", List.of("offline"),
                    ALL_TOOLS, ALL_SKILLS, List.of("stock", "calc"), List.of("audit"), "只读取当前仓库和指定商品的可售数量，单列冻结库存。"),
            new Role("echo", "Echo", "需求分析师", "echo", List.of("offline"),
                    ALL_TOOLS, ALL_SKILLS, List.of("out", "calc"), List.of("forecast"), "用最近 7 天的完整记录推算需求，解释异常及假设。"),
            new Role("vega", "Vega", "采购专员", "vega", List.of("offline"),
                    ALL_TOOLS, ALL_SKILLS, List.of("inbound", "policy"), List.of("receipt", "policy"), "核对未关闭的采购单。未确认到仓时间时，先向负责人询问。"),
            new Role("nova", "Nova", "计划专员", "nova", List.of("offline"),
                    ALL_TOOLS, ALL_SKILLS, List.of("calc", "docs"), List.of("planning"), "仅使用已经核实的数据，生成补货草稿并列出计算过程。"),
            new Role("iris", "Iris", "复核专员", "iris", List.of("offline"),
                    ALL_TOOLS, ALL_SKILLS, List.of("calc", "policy"), List.of("review", "policy"), "独立复核计算和政策依据，发现冲突时停止提交并提问。"),
            new Role("flux", "Flux", "运营分析师", "flux", List.of("offline"),
                    ALL_TOOLS, ALL_SKILLS, List.of("docs", "out", "calc"), List.of("forecast", "brief"), "整理销量趋势和异常记录，写一份运营摘要。"),
            new Role("orion", "Orion", "业务助理", "orion", List.of("offline"),
                    ALL_TOOLS, ALL_SKILLS, List.of("policy", "docs"), List.of("brief"), "汇总可核实的信息，列出待解决的问题，不替用户做业务承诺。"));
    private static final List<Role> SUPPORT_ROLES = List.of(
            new Role("care", "售后核对员", "核对售后订单与适用规则", "lumen", List.of("offline"),
                    List.of("support_order"), List.of(), List.of("support_order"), List.of(), "核对订单和适用的售后规则。"),
            new Role("triage", "售后复核员", "汇总处理建议，交给负责人复核", "iris", List.of("offline"),
                    List.of(), List.of(), List.of(), List.of(), "根据前置核对结果整理跟进事项，不承诺退款或换货。"));
    private final Library library = new Library(
            java.util.stream.Stream.concat(ROLES.stream(), SUPPORT_ROLES.stream()).toList(),
            java.util.stream.Stream.concat(TOOLS.stream(), java.util.stream.Stream.of(
                    new Capability("support_order", "查询售后订单", "核对签收时间与售后规则", "READ"))).toList(),
            SKILLS, Map.of(
            "order", "当前商品与采购单", "policy", "业务规则摘要", "summary", "工作区目标"));

    public Library catalog() { return library; }

    @Override public void plan(TeamPlan.Builder plan) {
        var goal = plan.goal();
        String order = plan.recordId();
        var ids = AfterSales.ORDER_ID.matcher(goal);
        while (ids.find()) {
            String id = ids.group().toUpperCase(Locale.ROOT);
            if (order != null && !order.equals(id)) throw new IllegalArgumentException("请一次核对一张售后订单");
            order = id;
        }
        if (order != null) {
            support.checkOrder(order);
            var check = plan.add("care", "核对售后订单 " + order, "查询签收时间、售后状态和适用规则。", List.of(), false);
            plan.add("triage", "汇总售后处理建议", "列出待补材料与跟进事项，交给负责人复核。", List.of(check), true);
            return;
        }
        if (goal.matches("(?s).*(售后|换货|退货|工单).*")) throw new IllegalArgumentException("请关联订单或填写订单号，例如 JA-1048");
        var inputs = new ArrayList<String>();
        boolean replenishment = goal.matches("(?s).*(补货|备货|缺货|采购|供应|库存计划).*");
        if (replenishment || goal.contains("库存") || goal.contains("仓")) {
            inputs.add(plan.add("lumen", "核对现有库存", "检查可售量和冻结量。", List.of(), false, "order"));
        }
        if (replenishment || goal.matches("(?s).*(销量|销售|需求|预测|出库).*")) {
            inputs.add(plan.add("echo", "估算近期需求", "根据最近七天出库量计算覆盖期需求。", List.of(), false, "summary"));
        }
        if (replenishment || goal.matches("(?s).*(在途|到货|到仓).*")) {
            inputs.add(plan.add("vega", "核实在途采购", "列明在途数量和到货的不确定性。", List.of(), false, "order", "policy"));
        }
        if (inputs.isEmpty()) {
            inputs.add(plan.add("flux", "整理运营数据", "整理商品销量、趋势和异常。", List.of(), false, "summary"));
        }
        if (replenishment) {
            var proposal = plan.add("nova", "形成补货建议", "列出计入和排除在途的两种方案，不发起采购。", inputs, false);
            plan.add("iris", "复核补货依据", "复核计算与不确定项并请负责人确认。", List.of(proposal), true, "policy");
        } else {
            plan.add("orion", "整理核对结论", "汇总前置数据并列出待确认的问题。", inputs, true);
        }
    }

    @Override public Map<String, List<Preset>> presets() {
        return Map.of("retail", RetailStock.presets());
    }

    @Override public Map<String, ?> projections(Board board) {
        if (!"retail".equals(board.template)) return Map.of();
        return Map.of("replenishment", RetailStock.forBoard(board).project(board));
    }

    @Override public Map<String, String> variables(Board b) {
        var record = RetailStock.forBoard(b);
        return Map.of("workspace", b.title, "warehouse", record.warehouse(), "sku", record.stock().sku(),
                "period", b.data.getOrDefault("days", "14") + " 天");
    }

    @Override public String context(Board b, String id) {
        var record = RetailStock.forBoard(b);
        return switch (id) {
            case "order" -> record.stock().sku() + " " + record.stock().name() + " · "
                    + record.warehouse() + " · " + record.orderId();
            case "policy" -> "日期未确认的采购单由负责人决定是否计入，不自动提交采购。";
            case "summary" -> b.title;
            default -> throw new IllegalArgumentException("资料不可用");
        };
    }

    @Override public void initialize(Board b) {
        if (b.template.equals("retail")) new Replenishment(library, RetailStock.forBoard(b)).initialize(b);
        else BoardLibrary.super.initialize(b);
    }

    @Override public boolean allowsRework(Board b, Board.Task task) {
        // Slash commands can open an owner question or send a message outside the affected branch.
        return !task.managed && !task.spec.goal().stripLeading().startsWith("/");
    }

    @Override public void command(Board b, String type, JsonNode input) {
        if ("host.practice".equals(type)) {
            if (!Set.of(StockReview.PRESET, EvidenceReview.PRESET).contains(b.preset)
                    || !input.isEmpty() || b.tasks.size() != 3
                    || b.tasks.stream().anyMatch(t -> !t.is("done") || !"workflow".equals(t.spec.model())))
                throw new IllegalStateException("仅可再次练习已完成的离线演练");
            // Retain every message and file. Rotate all three addresses to isolate the new round.
            b.data.remove("arrival");
            for (var t : b.tasks) {
                t.decision = null;
                t.memory = null;
                t.memoryVersion = 0;
                t.handoff = null;
                t.run = t.output = null;
                t.feedback = "";
                t.attempts = 0;
                t.status = "blocked";
                t.summary = "新一轮演练";
                b.history.add(new Board.Revision(t.id, ++t.revision, t.spec, t.resolved, t.skillVersions,
                        System.currentTimeMillis()));
            }
            b.event("me", "再次演练，保留之前的交付记录", "practice");
            return;
        }
        if ("host.delay".equals(type)) {
            StockReview.delay(b, input);
            return;
        }
        if (b.template.equals("retail")) new Replenishment(library, RetailStock.forBoard(b)).change(b, type, input);
        else BoardLibrary.super.command(b, type, input);
    }

    public Worker worker(Work work, Mailbox mailbox) {
        if (work.spec().agent().equals("care")) return (task, ctx) -> {
            if (!work.spec().tools().contains("support_order")) return "未授权查询售后订单，无法核对订单信息。";
            var match = AfterSales.ORDER_ID.matcher(work.spec().goal());
            if (!match.find()) throw new IllegalArgumentException("请填写售后订单号");
            var tool = Tool.of(new Tool.Spec("support_order", "查询售后订单", Json.object().put("type", "object"), Tool.Risk.READ),
                    (args, context) -> support.checkOrder(args.path("orderId").asText()));
            return ctx.call(tool, Json.object().put("orderId", match.group().toUpperCase(Locale.ROOT)));
        };
        if (work.spec().agent().equals("triage")) return (task, ctx) -> {
            var output = new StringBuilder("## 售后处理建议\n");
            if (work.spec().deps().isEmpty()) output.append("\n缺少订单核对结果，请补充前置任务。");
            for (var id : work.spec().deps()) output.append("\n").append(work.context().get(id));
            return output.append("\n\n请负责人复核，需要登记时请返回售后面板创建工单。").toString();
        };
        return (task, ctx) -> {
            var spec = work.spec();
            var results = new LinkedHashMap<String, String>();
            var goal = spec.goal();
            if (goal.startsWith("/ask ")) results.put("负责人回复", mailbox.askOwner(goal.substring(5)));
            if (goal.startsWith("/ask-peer ")) {
                var pair = goal.substring(10).split(" ", 2);
                if (pair.length < 2) throw new IllegalArgumentException("请填写收件任务和问题");
                results.put("任务回复", mailbox.askPeer(pair[0], pair[1]));
            }
            if (goal.startsWith("/send ")) {
                var pair = goal.substring(6).split(" ", 2);
                if (pair.length < 2) throw new IllegalArgumentException("请填写任务和消息");
                mailbox.send(pair[0], pair[1], null);
                results.put("已发送", pair[0]);
            }
            for (var id : spec.tools()) {
                var capability = library.tool(id);
                if (capability.sensitive() && !goal.startsWith("/" + id + " ")) continue;
                var risk = capability.sensitive() ? Tool.Risk.valueOf(capability.risk()) : Tool.Risk.READ;
                var tool = Tool.of(new Tool.Spec(id, capability.label(), Json.object().put("type", "object"), risk),
                        (args, c) -> fact(id, work));
                var args = Json.object().put("sku", work.variables().get("sku")).put("period", work.variables().get("period"));
                if (capability.sensitive()) args.put("intent", goal).put("simulation", true);
                results.put(capability.label(), ctx.call(tool, args));
            }
            var received = mailbox.receive();
            for (var message : received) {
                if (message.kind().equals("question") && message.to().equals(work.id())
                        && received.stream().noneMatch(m -> message.id().equals(m.quote()))) {
                    mailbox.send(message.from().id(), results.isEmpty() ? "已收到。此任务未启用数据工具。" : String.join("；", results.values()),
                            message.id());
                }
            }
            var source = RetailStock.get(work.variables().get("sku"));
            for (var skill : spec.skills()) {
                var item = library.skill(skill);
                results.put(item.label() + " v" + item.version(), switch (skill) {
                    case "forecast" -> fact("calc", work);
                    case "receipt" -> source.orderId() + " 缺少到仓日期，需人工确认。";
                    case "audit" -> fact("stock", work);
                    case "review" -> "按最近七天 " + source.stock().weekly() + " 件复核，日均 " + source.average()
                            + " 件。未将待确认采购自动计入。";
                    case "planning" -> "可用库存与已确认在途量应分别扣减，草稿不等于申请。";
                    default -> item.description();
                });
            }
            if (results.isEmpty()) results.put("状态", "未选择数据工具，仅整理任务说明。");
            results.put("任务", goal);
            results.put("执行要求", work.resolved());
            // Publish business evidence, never a copy of the worker's prompt, inbox or private note.
            for (var key : spec.context()) results.put(library.contexts().get(key), work.context().get(key));
            if (work.context().containsKey("feedback")) results.put("复核反馈", work.context().get("feedback"));
            for (var dep : spec.deps()) {
                var evidence = work.context().get(dep);
                // Don't recursively copy an entire chain of dependencies into every new delivery.
                if (evidence.codePointCount(0, evidence.length()) > 512) {
                    evidence = evidence.substring(0, evidence.offsetByCodePoints(0, 512)) + "…（完整内容见上游交付）";
                }
                results.put("依据 " + dep, evidence);
            }
            return switch (spec.format()) {
                case "json" -> Json.write(results);
                case "table" -> {
                    var csv = new StringBuilder("项目,结果\n");
                    results.forEach((key, value) -> csv.append(cell(key)).append(',').append(cell(value)).append('\n'));
                    yield csv.toString();
                }
                default -> {
                    var out = new StringBuilder();
                    if (spec.format().equals("markdown")) out.append("## ").append(spec.title()).append("\n\n");
                    results.forEach((key, value) -> out.append(key).append(" · ").append(value).append('\n'));
                    yield out.toString();
                }
            };
        };
    }

    private static String cell(String data) {
        if (data.stripLeading().matches("(?s)^[=+@-].*")) data = "'" + data;
        return "\"" + data.replace("\"", "\"\"") + "\"";
    }

    private static String fact(String id, Work work) {
        int days = Integer.parseInt(work.variables().get("period").split(" ")[0]);
        var source = RetailStock.get(work.variables().get("sku"));
        var stock = source.stock();
        return switch (id) {
            case "stock" -> source.warehouse() + " " + stock.sku() + " 可售 " + stock.units() + " 件，冻结 0 件。";
            case "out" -> source.history();
            case "inbound" -> source.orderId() + " 在途 " + source.inbound() + " 件，尚未确认到仓时间。";
            case "calc" -> days + " 天需求 " + stock.demand(days) + " 件，未计入在途时缺口 " + source.quantity(days, false) + " 件。";
            case "policy" -> "只扣除已确认的在途量，采购需单独确认。";
            case "docs" -> "当前输出将保存在工作区，供后续任务引用。";
            case "write", "notify" -> "已确认本次模拟调用。未连接外部系统。";
            default -> throw new IllegalArgumentException("工具未启用");
        };
    }
}
