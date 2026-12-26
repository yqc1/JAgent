package dev.jagent.desktop;

import dev.jagent.business.OperationPanel;
import dev.jagent.core.Json;

import java.awt.*;
import java.util.List;
import java.util.Map;
import javax.swing.*;
import static dev.jagent.desktop.Style.*;

/** Example of a domain-specific UI. One instance per window. Services live in the server module. */
public final class InventoryRenderer implements PanelRenderer {
    private String sku;
    private int days = 14;

    @Override public String panelId() { return "inventory"; }

    private record Stock(String id, String name, int units, List<Integer> counts) {
        static Stock from(OperationPanel.Item item) {
            var orders = Json.parse(item.metadata().get("orders"));
            var counts = new java.util.ArrayList<Integer>();
            orders.forEach(value -> counts.add(value.intValue()));
            return new Stock(item.id(), item.title(), Integer.parseInt(item.metadata().get("units")), counts);
        }

        long weekly() { return counts.stream().mapToLong(Integer::longValue).sum(); }
    }

    @Override public JComponent render(OperationPanel.View view, Actions actions) {
        var data = view.items().stream().map(Stock::from).toList();
        if (data.isEmpty()) return label("暂无库存记录，请刷新后重试。", 14, MUTED, false);
        var selected = data.stream().filter(stock -> stock.id().equals(sku)).findFirst().orElse(data.getFirst());
        sku = selected.id();

        var root = panel(new BorderLayout(0, 20));
        var summary = panel(new GridLayout(1, 3, 10, 0));
        summary.setBorder(pad(6, 0, 8, 0));
        summary.add(metric("总在库量  /  件", data.stream().mapToLong(Stock::units).sum(), INK));
        summary.add(metric("近 7 天出库  /  件", data.stream().mapToLong(Stock::weekly).sum(), INK));
        summary.add(metric("库存不足 7 天  /  款", data.stream().filter(s -> s.weekly() > s.units()).count(), GOLD));
        root.add(summary, BorderLayout.NORTH);

        var plot = new Chart();
        var heading = label("", 14, INK, true);
        var units = label("", 13, MUTED, false);
        var labels = panel(new BorderLayout());
        labels.add(heading, BorderLayout.NORTH);
        labels.add(units, BorderLayout.SOUTH);
        var chart = panel(new BorderLayout(0, 8));
        chart.setBorder(pad(6, 10, 0, 0));
        chart.add(labels, BorderLayout.NORTH);
        chart.add(plot);
        java.util.function.Consumer<Stock> display = item -> {
            sku = item.id();
            heading.setText(item.name() + "   ·   " + item.id());
            units.setText("近 7 天出库 " + item.weekly() + " 件");
            plot.setStock(item);
        };
        var list = new JList<>(data.toArray(Stock[]::new));
        list.getAccessibleContext().setAccessibleName("商品库存");
        list.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
        list.setFixedCellHeight(59);
        list.setFixedCellWidth(200);
        list.setCellRenderer((component, stock, index, active, focus) -> {
            boolean low = stock.units() < stock.weekly();
            var row = new JPanel() {
                @Override protected void paintComponent(Graphics graphics) {
                    var g = smooth(graphics);
                    g.setColor(active ? TINT : SOFT);
                    g.fillRect(0, 0, getWidth(), getHeight());
                    if (active || focus) {
                        g.setColor(ACCENT);
                        g.fillRect(0, 0, 3, getHeight());
                    }
                    g.setColor(active ? ACCENT : INK);
                    g.setFont(font(14, true));
                    g.drawString(stock.name(), 14, 22);
                    g.setFont(font(12, false));
                    g.setColor(MUTED);
                    g.drawString(stock.units() + " 件在库", 14, 44);
                    g.setColor(low ? GOLD : GREEN);
                    g.drawString(low ? "需补货" : "已充足", getWidth()-53, 44);
                    g.dispose();
                }
            };
            row.getAccessibleContext().setAccessibleName(stock.name() + "，在库 " + stock.units() + " 件");
            return row;
        });
        list.setSelectedValue(selected, true);
        display.accept(selected);
        list.addListSelectionListener(e -> {
            if (e.getValueIsAdjusting() || list.getSelectedValue() == null) return;
            display.accept(list.getSelectedValue());
            actions.changed();
        });
        var scroll = scroll(list);
        scroll.setPreferredSize(new Dimension(202, 236));
        var main = panel(new BorderLayout(16, 0));
        main.add(scroll, BorderLayout.WEST);
        main.add(chart);
        root.add(main);

        var controls = panel(new BorderLayout(8, 0));
        var options = panel(new FlowLayout(FlowLayout.LEFT, 8, 0));
        var target = label("目标覆盖天数", 13, INK, true);
        var spinner = new JSpinner(new SpinnerNumberModel(days, 1, 90, 1));
        var field = ((JSpinner.DefaultEditor) spinner.getEditor()).getTextField();
        field.setColumns(3);
        field.setFont(font(14, true));
        spinner.setPreferredSize(new Dimension(84, 38));
        spinner.addChangeListener(e -> {
            days = ((Number) spinner.getValue()).intValue();
            actions.changed();
        });
        target.setLabelFor(spinner);
        options.add(target);
        options.add(spinner);
        options.add(label("天", 13, MUTED, false));
        controls.add(options, BorderLayout.WEST);
        var estimate = button("生成补货建议", "spark", true);
        estimate.addActionListener(e -> {
            try { spinner.commitEdit(); }
            catch (java.text.ParseException invalid) {
                field.requestFocusInWindow();
                field.selectAll();
                return;
            }
            actions.submit("estimate", Map.of("sku", sku, "days", Integer.toString(days)));
        });
        controls.add(estimate, BorderLayout.EAST);
        actions.onRunning(busy -> {
            estimate.setEnabled(!busy);
            spinner.setEnabled(!busy);
            list.setEnabled(!busy);
        });
        root.add(controls, BorderLayout.SOUTH);
        return root;
    }

    private static JPanel metric(String label, long value, Color color) {
        var box = panel(new BorderLayout(0, 5));
        box.add(label(label, 13, MUTED, false), BorderLayout.NORTH);
        box.add(label(Long.toString(value), 26, color, true));
        return box;
    }

    private static final class Chart extends JPanel {
        private Stock stock;

        Chart() {
            setOpaque(false);
            setPreferredSize(new Dimension(165, 178));
        }

        void setStock(Stock next) {
            stock = next;
            String description = "近 7 天出库件数 " + stock.counts();
            getAccessibleContext().setAccessibleName(description);
            setToolTipText(description);
            repaint();
        }

        @Override protected void paintComponent(Graphics graphics) {
            super.paintComponent(graphics);
            if (stock == null || stock.counts().isEmpty()) return;
            var g = smooth(graphics);
            int w = getWidth(), base = getHeight() - 27;
            var counts = stock.counts();
            int max = Math.max(1, counts.stream().mapToInt(Integer::intValue).max().orElse(0));
            double step = (double) w / counts.size();
            int bar = Math.max(4, Math.min(39, (int) (step * .58)));
            g.setColor(LINE);
            for (int i = 0; i < 4; i++) {
                int y = base - (base-24)*i/3;
                g.drawLine(0, y, w, y);
            }
            for (int i = 0; i < counts.size(); i++) {
                int count = counts.get(i);
                int x = (int) ((i + .5) * step);
                int h = (int) ((base-24) * (double) count / max);
                g.setColor(i == counts.size()-1 ? ACCENT : tone(0x77C6AB, 0x387D6B));
                g.fillRoundRect(x - bar/2, base-h, bar, h, 7, 7);
                g.setFont(font(12, true));
                g.setColor(INK);
                String text = Integer.toString(count);
                g.drawString(text, x-g.getFontMetrics().stringWidth(text)/2, base-h-7);
                g.setFont(font(11, false));
                g.setColor(MUTED);
                String day = i == counts.size()-1 ? "今日" : "-" + (counts.size() - i - 1) + "d";
                g.drawString(day, x-g.getFontMetrics().stringWidth(day)/2, base+19);
            }
            g.dispose();
        }
    }
}
