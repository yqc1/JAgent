package dev.jagent.server;

import dev.jagent.business.AgentAction;
import dev.jagent.business.BusinessActions;
import dev.jagent.business.OperationPanel.FieldError;
import dev.jagent.business.annotation.Field;
import dev.jagent.core.RunContext;
import dev.jagent.core.Tool;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** In-memory sample. Every method exposed to tools and panels is explicitly annotated. */
public final class PurchaseRequests implements BusinessActions.Reviewer {
    private record Request(String product, int quantity, BigDecimal price, LocalDate date) {}
    private final Map<String, Request> requests = new HashMap<>();

    @AgentAction(name = "采购申请", label = "提交采购申请",
            description = "由 Java 方法生成。按申请编号防重复，仅创建待复核申请。")
    public synchronized String purchase(
            @Field(value = "申请编号", id = "reference", hint = "例如 PO-2048") String reference,
            @Field(value = "商品名称", id = "product", hint = "例如 无线键盘") String product,
            @Field(value = "采购数量", id = "quantity", hint = "1 至 10000") int quantity,
            @Field(value = "含税单价（元）", id = "unitPrice", hint = "保留两位小数") BigDecimal price,
            @Field(value = "期望到货日", id = "delivery", required = false) LocalDate date,
            Tool.Preview expected, RunContext context) {
        context.check();
        var request = new Request(product, quantity, price.setScale(2), date);
        if (requests.containsKey(reference)) {
            if (!requests.get(reference).equals(request)) throw new IllegalStateException("申请编号已被占用");
            return "已有采购申请 **" + reference + "**，未重复创建。";
        }
        if (!expected.revision().equals(reference + "/0")) throw new IllegalStateException("请重新核对申请");
        requests.put(reference, request);
        return "已创建采购申请 **" + reference + "**，等待复核。\n\n" + product + " · " + quantity
                + " 件 · 合计 ¥" + total(request);
    }

    @Override public synchronized Tool.Preview review(String action, Map<String, String> values) {
        String ref = values.get("reference");
        if (!ref.matches("[A-Za-z0-9_-]{1,40}")) throw new FieldError("reference", "编号请使用字母、数字、短横线或下划线");
        int quantity = Integer.parseInt(values.get("quantity"));
        if (quantity <= 0 || quantity > 10_000) throw new FieldError("quantity", "数量必须在 1 到 10000 之间");
        var price = new BigDecimal(values.get("unitPrice"));
        if (price.signum() <= 0 || price.scale() > 2) throw new FieldError("unitPrice", "单价必须大于零且最多两位小数");
        var date = values.containsKey("delivery") ? LocalDate.parse(values.get("delivery")) : null;
        var request = new Request(values.get("product"), quantity, price.setScale(2), date);
        var prior = requests.get(ref);
        if (prior != null && !request.equals(prior)) throw new FieldError("reference", "该编号已用于另一笔申请");
        return new Tool.Preview(prior == null ? "创建待复核申请，不会向供应商下单" : "已有同一申请，仅返回原记录",
                ref + (prior == null ? "/0" : "/1"),
                List.of(new Tool.Change("申请编号", null, ref), new Tool.Change("商品名称", null, request.product),
                        new Tool.Change("采购明细", null, quantity + " 件 × ¥" + request.price.toPlainString()),
                        new Tool.Change("期望到货日", null, date == null ? "未指定" : date.toString()),
                        new Tool.Change("含税合计", null, "¥" + total(request))),
                List.of(quantity + " 件 × ¥" + request.price.toPlainString()));
    }

    private static String total(Request request) {
        return request.price.multiply(BigDecimal.valueOf(request.quantity)).toPlainString();
    }
}
