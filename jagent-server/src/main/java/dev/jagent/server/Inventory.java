package dev.jagent.server;

import dev.jagent.business.*;
import dev.jagent.core.*;
import dev.jagent.team.Team;
import java.util.*;
import java.util.function.Supplier;
import static dev.jagent.business.OperationPanel.*;

/** Second business integration. The server owns the calculation and never trusts UI stock totals. */
public final class Inventory implements AgentModule {
    public record Stock(String sku, String name, int units, List<Integer> dailyOrders) {
        public Stock {
            Names.check(sku);
            dailyOrders = List.copyOf(dailyOrders);
            if (units < 0 || dailyOrders.size() != 7 || dailyOrders.stream().anyMatch(v -> v < 0)) {
                throw new IllegalArgumentException("Expected nonnegative stock and seven daily counts");
            }
        }
        public long weekly() { return dailyOrders.stream().mapToLong(Integer::longValue).sum(); }
        public long demand(int days) {
            if (days < 1 || days > 90) throw new IllegalArgumentException("目标天数需在 1 到 90 之间");
            return Math.ceilDiv(weekly() * days, 7L);
        }
    }

    private final Supplier<List<Stock>> source;

    public Inventory(Supplier<List<Stock>> source) { this.source = Objects.requireNonNull(source); }

    public Inventory() { this(Inventory::samples); }

    static List<Stock> samples() {
        return List.of(
                new Stock("WH-204", "无线降噪耳机", 18, List.of(6, 8, 4, 9, 8, 12, 9)),
                new Stock("WH-318", "便携蓝牙音箱", 32, List.of(4, 5, 8, 6, 4, 7, 8)),
                new Stock("WH-426", "机械键盘", 87, List.of(5, 2, 5, 8, 9, 8, 5)),
                new Stock("WH-510", "桌面充电座", 126, List.of(3, 6, 4, 5, 2, 3, 5)));
    }

    @Override public void configure(Catalog.Builder catalog) {
        catalog.panel(OperationPanel.builder("inventory", "库存补货")
                .description("查看近 7 天的出库变化，按目标覆盖天数估算补货量。")
                .items(() -> source.get().stream().map(s -> new Item(s.sku(), s.name(),
                        "库存 " + s.units() + " 件", s.units() < s.weekly() ? "需补货" : "已充足",
                        Map.of("sku", s.sku(), "days", "14"), Map.of("units", Integer.toString(s.units()),
                        "orders", Json.write(s.dailyOrders())), s.units() < s.weekly() ? Indicator.ATTENTION : Indicator.SUCCESS)).toList())
                .field(Field.text("sku", "商品编码", "SKU"))
                .recordField("sku")
                .field(new Field("days", "目标天数", Kind.INTEGER, true, List.of(), "1–90"))
                .flow(Map.of("stock", List.of(), "demand", List.of(), "plan", List.of("stock","demand")))
                .nodeLabels(Map.of("stock", "库存核对", "demand", "需求预测", "plan", "补货建议"))
                .action("estimate", "生成补货建议", Tool.Risk.READ, this::estimate)
                .build());
    }

    private String estimate(Map<String, String> form, RunContext ctx) throws Exception {
        int days = Integer.parseInt(form.get("days"));
        if (days < 1 || days > 90) throw new IllegalArgumentException("目标天数需在 1 到 90 之间");
        var stock = source.get().stream().filter(s -> s.sku().equals(form.get("sku"))).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("未找到该商品"));
        var team = Team.builder().name("planning")
                .node("stock", (task, context) -> String.valueOf(stock.units()))
                .node("demand", (task, context) -> String.valueOf(stock.demand(days)))
                .node("plan", (task, context) -> task, (task, answers) -> {
                    long target = Long.parseLong(answers.get("demand"));
                    long gap = Math.max(0L, target - Long.parseLong(answers.get("stock")));
                    return stock.name() + "  ·  建议补货 " + gap + " 件\n\n近 7 天共出库 " + stock.weekly()
                            + " 件。按当前速度，" + days + " 天预计需要 " + target + " 件，现有 " + stock.units()
                            + " 件。估算未计入在途库存。";
                }, "stock", "demand").build();
        return ctx.child("planning", team, stock.sku());
    }
}
