package dev.jagent.examples;

import dev.jagent.server.samples.EvidenceReview;
import dev.jagent.server.samples.StockReview;

import dev.jagent.business.*;
import dev.jagent.core.*;
import dev.jagent.server.*;
import dev.jagent.team.board.BoardLibrary;
import dev.jagent.team.review.ReviewLibrary;
import dev.jagent.team.board.Board;
import dev.jagent.team.board.TeamPlan;

import java.util.*;
import java.io.IOException;
import java.nio.file.*;
import dev.jagent.team.board.BoardStore;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * A self-contained business application for the embedded Vue pages. All records are synthetic.
 * Ordinary Java workers demonstrate a deterministic workflow without configuring an LLM.
 */
public final class TravelDesk implements AgentModule, BoardLibrary {
    private record Claim(String id, String route, String team, int amount, String category, String memo) {}
    private static final List<Claim> CLAIMS = List.of(
            new Claim("BX-1042", "杭州 · 客户走访", "客户成功部", 368, "交通费", "城际往返高铁，已附电子发票。"),
            new Claim("BX-1043", "成都 · 季度培训", "产品体验部", 1260, "住宿费", "培训住宿两晚，待确认项目归属。"),
            new Claim("BX-1044", "上海 · 供应商评审", "供应链部", 520, "交通费", "往返高铁及市内交通。")
    );
    private static final Pattern NUMBER = Pattern.compile("(?i)BX-[0-9]{4}");
    private static final String LOOKUP = "lookup_claim";
    private static final String GUIDE = "expense_guide";
    private static final String RULE = "单笔费用超过 1000 元时，请选择归属项目。";
    private static final List<String> PROJECTS = List.of(EvidenceReview.TRIP, EvidenceReview.EVENT);
    private record Receipt(String memo, String project, String number) {}
    private final Map<String, Receipt> submitted = new ConcurrentHashMap<>();
    private Path receiptFile;

    /** Optional single-writer synthetic workspace. Do not use it as a multi-user gateway. */
    static Backend open(Path state) throws IOException {
        var host = new TravelDesk();
        host.receiptFile = state.resolve("travel-receipts.json");
        if (Files.exists(host.receiptFile, LinkOption.NOFOLLOW_LINKS)) {
            if (!Files.isRegularFile(host.receiptFile, LinkOption.NOFOLLOW_LINKS))
                throw new IOException("Invalid receipts file");
            var records = Json.parse(Files.readString(host.receiptFile));
            if (!records.isObject()) throw new IOException("Invalid receipts");
            for (var entry : records.properties()) {
                host.find(entry.getKey());
                host.submitted.put(entry.getKey(), Json.convert(entry.getValue(),Receipt.class));
            }
        }
        var directory = Files.createDirectories(state.resolve("boards"));
        if (Files.isSymbolicLink(directory)) throw new IOException("Invalid board directory");
        var backend = connect(host);
        try {
            backend.collaboration(BoardStore.directory(directory));
            return backend;
        } catch (IOException | RuntimeException e) {
            backend.close();
            throw e;
        }
    }

    private void persist(String id, Receipt receipt) {
        if (receiptFile == null) return;
        var changes = new TreeMap<>(submitted);
        changes.put(id, receipt);
        try {
            var tmp = Files.createTempFile(receiptFile.getParent(),"receipt-", ".tmp");
            try {
                Files.writeString(tmp,Json.write(changes));
                Files.move(tmp,receiptFile,StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } finally {
                Files.deleteIfExists(tmp);
            }
        } catch (IOException error) { throw new IllegalStateException("未能保存回执，请检查工作区",error); }
    }

    @Override public void command(Board board, String type, com.fasterxml.jackson.databind.JsonNode input) {
        if ("host.delay".equals(type)) StockReview.delay(board, input);
        else BoardLibrary.super.command(board, type, input);
    }

    private Claim find(String id) {
        return CLAIMS.stream().filter(c -> c.id.equals(id)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("单据不存在"));
    }

    private String status(Claim c) {
        return submitted.containsKey(c.id) ? "已送审" : "待处理";
    }

    private OperationPanel.Item item(Claim c) {
        var record = submitted.get(c.id);
        return new OperationPanel.Item(c.id, c.route, c.id + " · ¥ " + c.amount, status(c),
                Map.of("claimId", c.id, "amount", Integer.toString(c.amount),
                        "category", c.category, "project", record == null ? "" : record.project,
                        "memo", record == null ? c.memo : record.memo),
                Map.of("team", c.team, "currency", "CNY", "boardStorage", receiptFile == null ? "memory" : "directory", "projectRequired", Boolean.toString(c.amount > 1000),
                        "projectRule", RULE, "reviewPreset",
                        c.id.equals(EvidenceReview.CLAIM) && record == null ? EvidenceReview.PRESET : ""),
                submitted.containsKey(c.id) ? OperationPanel.Indicator.SUCCESS : OperationPanel.Indicator.NEUTRAL);
    }

    private String details(Claim c) {
        return "## " + c.route + "\n\n**" + c.id + "** · " + c.team + "\n\n"
                + "| 费用项目 | 金额 | 流程状态 |\n| --- | ---: | --- |\n"
                + "| " + c.category + " | " + c.amount + " 元 | " + status(c) + " |\n\n"
                + Optional.ofNullable(submitted.get(c.id)).map(r -> r.memo + "\n\n" + r.project + " · " + r.number).orElse(c.memo);
    }

    private String answer(String task, RunContext context) {
        var matcher = NUMBER.matcher(task);
        if (matcher.find()) {
            var id = matcher.group().toUpperCase(Locale.ROOT);
            return CLAIMS.stream().filter(c -> c.id.equals(id)).findFirst().map(this::details)
                    .orElse("未找到 " + id + "，请检查单号。");
        }
        if (task.contains("政策") || task.contains("规则")) return RULE;
        var text = new StringBuilder("## 差旅报销清单\n\n");
        for (var c : CLAIMS) {
            if (task.contains("待处理") && submitted.containsKey(c.id)) continue;
            text.append("- **").append(c.id).append("** · ").append(c.route).append(" · ")
                    .append(c.amount).append(" 元 · ").append(status(c)).append('\n');
        }
        return text.append("\n输入单号可查询详情，进入业务面板可提交复核。").toString();
    }

    private String forRecord(OperationPanel.Item item, String question, RunContext context) {
        var selected = find(item.id());
        var references = NUMBER.matcher(question);
        while (references.find()) {
            if (!references.group().equalsIgnoreCase(item.id())) return "当前仅核对 " + item.id() + "，请先切换单据。";
        }
        String advice;
        if (submitted.containsKey(item.id())) advice = "已送审，等待财务复核，无需重复提交。";
        else if (selected.amount > 1000) advice = "缺少项目编号。请在原单选择归属项目，再提交复核。";
        else advice = "金额和类型与原单一致，无需额外填写项目编号。";
        return details(selected) + "\n\n**" + advice + "**\n\n依据 · " + RULE;
    }

    private Tool.Preview review(Map<String, String> form) {
        Claim c = find(form.get("claimId"));
        if (c.amount != Long.parseLong(form.get("amount"))) {
            throw new OperationPanel.FieldError("amount", "金额与原单不符，请重新核对");
        }
        if (!c.category.equals(form.get("category"))) {
            throw new OperationPanel.FieldError("category", "费用类型与原单不符，请重新核对");
        }
        String project = form.getOrDefault("project", "");
        if (c.amount > 1000 && project.isEmpty()) {
            throw new OperationPanel.FieldError("project", "报销金额超过 1000 元，请先选择归属项目");
        }
        if (!project.isEmpty() && !PROJECTS.contains(project)) {
            throw new OperationPanel.FieldError("project", "项目不存在或不可用");
        }
        Receipt existing = submitted.get(c.id);
        if (existing != null) {
            return new Tool.Preview("该单已送审，仅查询已有回执", c.id + "/v2", List.of(),
                    List.of("送审回执 " + existing.number));
        }
        var changes = new ArrayList<Tool.Change>();
        if (!project.isEmpty()) changes.add(new Tool.Change("归属项目", "未指定", project));
        var memo = form.getOrDefault("memo", c.memo);
        if (!memo.equals(c.memo)) changes.add(new Tool.Change("补充说明", c.memo, memo));
        changes.add(new Tool.Change("单据状态", "待处理", "已送审"));
        return new Tool.Preview("仅送交财务复核，不会触发付款", c.id + "/v1", changes,
                List.of(c.id + " · " + c.route + " · " + c.amount + " 元", RULE));
    }

    private synchronized String submit(Map<String, String> form, Tool.Preview expected, RunContext context) {
        context.check();
        Claim c = find(form.get("claimId"));
        if (!review(form).equals(expected)) throw new IllegalStateException("单据已变化，请重新核对");
        Receipt previous = submitted.get(c.id);
        if (previous != null) return c.id + " 已在复核队列，未重复提交。回执 " + previous.number;
        var receipt = new Receipt(form.getOrDefault("memo", c.memo), form.getOrDefault("project", ""), "FS-" + c.id);
        persist(c.id, receipt);
        submitted.put(c.id, receipt);
        return c.id + " 已送审，财务可继续复核。\n\n送审回执 **" + receipt.number + "**";
    }

    @Override public void configure(Catalog.Builder catalog) {
        catalog.worker("finance", this::answer).actions(new PurchaseRequests());
        catalog.worker("stock", (question,ctx) -> "请在补货复核中核对库存和在途回执。").panel(StockReview.panel());
        catalog.panel(OperationPanel.builder("travel", "报销复核")
                .description("核对单据后送交财务，每次写入都需要你确认。")
                .field(OperationPanel.Field.text("claimId", "报销单号", "BX-1042"))
                .recordField("claimId")
                .field(new OperationPanel.Field("amount", "报销金额（元）", OperationPanel.Kind.INTEGER,
                        true, List.of(), "整数金额"))
                .field(OperationPanel.Field.choice("category", "费用类型", "交通费", "住宿费", "餐费"))
                .field(new OperationPanel.Field("project", "归属项目", OperationPanel.Kind.CHOICE,
                        false, PROJECTS, "单笔超过 1000 元时必填"))
                .field(new OperationPanel.Field("memo", "补充说明", OperationPanel.Kind.MULTILINE,
                        false, List.of(), "例如，项目归属或票据备注"))
                .assistant("finance", this::forRecord).lookup(id -> item(find(id)))
                .items(() -> CLAIMS.stream().map(this::item).toList())
                .action("check", "核对材料", Tool.Risk.READ, (form, context) -> {
                    Claim c = find(form.get("claimId"));
                    return details(c) + "\n\n" + (matches(c, form) ? "**金额与类型一致。**" : "**填写内容与原单不符，请核对。**")
                            + (c.amount > 1000 ? "\n\n" + RULE : "");
                })
                .reviewedAction("submit", "提交复核", Tool.Risk.WRITE, this::review, this::submit)
                .build());
    }

    private static boolean matches(Claim c, Map<String, String> form) {
        return c.amount == Long.parseLong(form.get("amount")) && c.category.equals(form.get("category"));
    }

    @Override public void plan(TeamPlan.Builder plan) {
        var input = NUMBER.matcher(plan.goal());
        String selected = plan.recordId();
        while (input.find()) {
            String id = input.group().toUpperCase(Locale.ROOT);
            if (selected == null) selected = id;
            else if (!selected.equals(id)) throw new IllegalArgumentException("请一次核对一张单据");
        }
        if (selected == null) throw new IllegalArgumentException("请关联单据或在目标中填写单号，例如 BX-1043");
        find(selected);
        var check = plan.add("audit", "核对单据 " + selected, "核对原单、适用规则并向负责人确认项目归属。",
                List.of(), true, "policy");
        plan.add("report", "整理财务复核意见", "仅使用已复核的核对结论，列出项目归属和下一步。",
                List.of(check), true);
    }

    @Override public Library catalog() {
        var tools = List.of(new Capability(LOOKUP, "查询报销单", "读取单据金额与送审状态", "READ"));
        var skills = List.of(new Skill(GUIDE, "差旅政策核对", "1.0", RULE, List.of(LOOKUP)));
        var query = new Role("audit", "单据核对员", "输入单号，例如 BX-1042", "lumen",
                List.of("workflow"), List.of(LOOKUP), List.of(GUIDE), List.of(LOOKUP), List.of(GUIDE),
                "核对差旅材料并向负责人确认项目归属。任务为 {{goal}}");
        var summary = new Role("report", "财务汇总员", "基于前置任务整理交付摘要", "nova",
                List.of("workflow"), List.of(LOOKUP), List.of(GUIDE), List.of(), List.of(),
                "汇总 {{workspace}} 中的核对结论。任务为 {{goal}}");
        return new Library(List.of(query, summary), tools, skills, Map.of("policy", RULE));
    }

    @Override public Worker worker(Work work, Mailbox mailbox) {
        return (task, context) -> {
            var spec = work.spec();
            var report = new StringBuilder("## ").append(spec.title()).append("\n\n");
            var match = NUMBER.matcher(spec.goal());
            if (spec.tools().contains(LOOKUP) && match.find()) {
                var id = match.group().toUpperCase(Locale.ROOT);
                var query = Tool.of(new Tool.Spec(LOOKUP, "查询报销单", Json.object().put("type", "object"), Tool.Risk.READ),
                        (args, ctx) -> details(find(args.path("id").asText())));
                report.append(context.call(query, Json.object().put("id", id))).append("\n\n");
                if (spec.skills().contains(GUIDE)) {
                    report.append(find(id).amount > 1000 ? RULE : "金额在 1000 元以内，按常规流程核对。").append("\n\n");
                }
            }
            if (spec.agent().equals("audit")) {
                String project = mailbox.askOwner("请确认这笔差旅归属哪个项目？");
                report.append("负责人确认的项目归属为 **").append(project).append("**。");
                mailbox.send("atlas", "已向负责人确认项目归属，等待复核。", null);
            } else {
                report.append("本次汇总使用 ").append(spec.deps().size()).append(" 项前置交付。");
                for (var key : spec.deps()) report.append("\n\n").append(work.context().get(key));
            }
            return report.toString();
        };
    }

    public static Backend open() {
        return connect(new TravelDesk());
    }

    private static Backend connect(TravelDesk host) {
        return new Backend(Catalog.builder().install(host).build(), new MemorySessions(),
                RunOptions.defaults().withPolicy(Policy.confirmChanges())).library(new ReviewLibrary(host,
                EvidenceReview.create(() -> host.submitted.containsKey(EvidenceReview.CLAIM)), StockReview.create()));
    }

    public static void main(String[] args) throws Exception {
        try (var backend = open(); var api = new LocalApi(backend, 0, System.getenv("JAGENT_TOKEN"))) {
            api.start();
            System.out.println("JAGENT_DESKTOP_PORT=" + api.port());
            System.in.read();
        }
    }
}
