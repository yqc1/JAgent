package dev.jagent.server;

import dev.jagent.team.board.Board;
import dev.jagent.team.board.BoardLibrary;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import java.util.stream.Collectors;

/** The same approved records feed stock estimates, task inputs and the board's read model. */
record RetailStock(Inventory.Stock stock, String warehouse, String orderId, int inbound) {
    private static final Map<String, RetailStock> RECORDS = samples();
    static final List<Integer> PERIODS = List.of(7, 14, 21);

    private static Map<String, RetailStock> samples() {
        var rows = new LinkedHashMap<String, RetailStock>();
        for (var stock : Inventory.samples()) {
            var entry = switch (stock.sku()) {
                case "WH-204" -> new RetailStock(stock, "华东仓", "PO-208", 24);
                case "WH-318" -> new RetailStock(stock, "华南仓", "PO-315", 12);
                case "WH-426" -> new RetailStock(stock, "华北仓", "PO-421", 10);
                case "WH-510" -> new RetailStock(stock, "华中仓", "PO-512", 16);
                default -> throw new IllegalStateException("Missing inbound sample for " + stock.sku());
            };
            rows.put(stock.sku(), entry);
        }
        return Collections.unmodifiableMap(rows);
    }

    static List<BoardLibrary.Preset> presets() {
        return RECORDS.values().stream().map(item -> new BoardLibrary.Preset(item.stock.sku(),
                item.warehouse + " · " + item.stock.name() + " · " + item.stock.sku(),
                item.warehouse + "补货计划")).toList();
    }

    static RetailStock forBoard(Board board) {
        return get(board.preset == null || board.preset.isBlank() ? "WH-204" : board.preset);
    }

    static RetailStock get(String sku) {
        var row = RECORDS.get(sku);
        if (row == null) throw new IllegalArgumentException("未找到商品记录");
        return row;
    }

    String history() {
        var values = stock.dailyOrders().stream().map(String::valueOf).collect(Collectors.joining("、"));
        return "近 7 天出库 " + values + " 件，合计 " + stock.weekly() + " 件。";
    }

    String average() {
        return BigDecimal.valueOf(stock.weekly()).divide(BigDecimal.valueOf(7), 2, RoundingMode.HALF_UP)
                .stripTrailingZeros().toPlainString();
    }

    long quantity(int days, boolean include) {
        return Math.max(0L, stock.demand(days) - stock.units() - (include ? inbound : 0));
    }

    record Sources(String inventory, String forecast, String purchase, String proposal) {}
    record Projection(String warehouse, String sku, String product, String orderId, int units, int inbound,
                      List<Integer> orders, String dailyAverage, long demand, long include, long exclude,
                      List<Integer> periods, Sources sources) {}

    Projection project(Board board) {
        int days = Integer.parseInt(board.data.get("days"));
        return new Projection(warehouse, stock.sku(), stock.name(), orderId, stock.units(), inbound,
                stock.dailyOrders(), average(), stock.demand(days), quantity(days, true), quantity(days, false),
                PERIODS, new Sources("T-01", "T-02", "T-03", "T-04"));
    }
}
