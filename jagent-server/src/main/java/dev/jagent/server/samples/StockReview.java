package dev.jagent.server.samples;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.business.OperationPanel;
import dev.jagent.core.Tool;
import dev.jagent.team.board.Board;
import dev.jagent.team.review.ReviewFlow;
import dev.jagent.team.review.ReviewFlow.*;

import java.util.*;

/** A second domain using exactly the same Java review contract and Vue review component. */
public final class StockReview {
    public static final String RECORD = "SKU-221";
    public static final String PRESET = "stock-review";
    private static final String FIRST = "PO-208@1";
    private static final String DELAYED = "PO-208@2";
    private static final int DEMAND = 112;
    private static final int ON_HAND = 18;
    private static final int INBOUND = 24;
    private static final String ORIGINAL = Integer.toString(DEMAND - ON_HAND - INBOUND);

    public static ReviewFlow create() {
        return ReviewFlow.forRecord(PRESET, "华东仓补货复核", "stock", RECORD)
                .check(new Check("inventory", "库存核对", "核对华东仓可用库存，排除冻结库存。", "read_inventory",
                        b -> "WH-18@1", version -> new Fact("WH-18", "库存快照", Integer.toString(ON_HAND),
                                "华东仓现有 20 件，冻结 2 件，实际可用 18 件。")))
                .check(new Check("inbound", "在途核查", "仅计入未来 14 天内到仓的货物。", "read_inbound",
                        b -> b.data.getOrDefault("arrival", FIRST), version -> switch (version) {
                            case FIRST -> new Fact("PO-208","采购回执",Integer.toString(INBOUND),
                                    "供应商确认 24 件将在第 3 天到仓，计入本期可用量。");
                            case DELAYED -> new Fact("PO-208","延期通知","0",
                                    "同一批 24 件改为第 18 天到仓，超出本期 14 天，计入 0 件。");
                            default -> throw new IllegalArgumentException("未知回执版本");
                        }))
                .summarize("restock", "补货建议", "根据两份来源扣减现货和本期可用在途量，生成补货草稿。",
                        (facts, ignored) -> {
                            int stock = Integer.parseInt(facts.get(0).value());
                            int inbound = Integer.parseInt(facts.get(1).value());
                            int quantity = Math.max(0, DEMAND - stock - inbound);
                            String explanation = "需求 " + DEMAND + " − 现货 " + stock + " − 本期在途 " + inbound
                                    + " = " + quantity + " 件。";
                            String note = inbound == 0 ? "到货晚于本期结束日，建议多补 " + (quantity - Integer.parseInt(ORIGINAL)) + " 件。" :
                                    "原回执显示在第 3 天到货，当前草稿数量合适。";
                            return new Proposal(note, List.of(
                                    new Change("quantity", "建议补货", ORIGINAL, Integer.toString(quantity), "件"),
                                    new Change("reason", "测算依据", "", explanation)));
                        });
    }

    // The demo host owns this simulated upstream event. No arbitrary client-supplied date or quantity.
    public static void delay(Board board, JsonNode input) {
        if (!PRESET.equals(board.preset) || !input.isEmpty() || board.tasks.size() != 3
                || !board.task("T-03").is("review") || board.data.containsKey("arrival"))
            throw new IllegalStateException("请在首次验收前模拟延期");
        board.data.put("arrival", DELAYED);
        board.event("atlas", "PO-208 交期从第 3 天延至第 18 天，请重新核对在途量。", "source");
    }

    public static OperationPanel panel() {
        var item = new OperationPanel.Item(RECORD, "华东仓 · 无线键盘", "到货周期 14 天", "草稿",
                Map.of("quantity", ORIGINAL, "reason", ""));
        return OperationPanel.builder("stock", "补货草稿")
                .description("可先修改字段，再校验格式。此示例不连接供应商。")
                .field(new OperationPanel.Field("quantity","补货数量（件）",OperationPanel.Kind.INTEGER,
                        true,List.of(),""))
                .field(new OperationPanel.Field("reason","测算依据",OperationPanel.Kind.MULTILINE,
                        false,List.of(),"可选"))
                .items(() -> List.of(item))
                .lookup(id -> RECORD.equals(id) ? item : null)
                .assistant("stock", (record,question,ctx) -> "未来 14 天需求 112 件，请核对库存和到仓日期。")
                .action("validate", "校验草稿", Tool.Risk.READ, (fields,ctx) -> {
                    long quantity = Long.parseLong(fields.get("quantity"));
                    if (quantity < 0 || quantity > 10000) throw new IllegalArgumentException("补货数量应为 0 到 10000");
                    return "数量格式有效，共 " + quantity + " 件。仅核对草稿，未下单。";
                }).build();
    }
}
