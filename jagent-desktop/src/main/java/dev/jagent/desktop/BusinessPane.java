package dev.jagent.desktop;

import dev.jagent.business.OperationPanel.*;
import dev.jagent.core.*;
import javax.swing.*;
import java.awt.*;
import java.util.*;
import java.util.List;
import java.util.function.Supplier;
import static dev.jagent.desktop.Style.*;

/** A reusable form, inbox and result panel. No service or order-specific logic lives here. */
final class BusinessPane extends JPanel {
    private final Host host;
    private Map<String, PanelRenderer> custom = Map.of();
    private int renderId;
    private final List<java.util.function.Consumer<Boolean>> listeners = new ArrayList<>();
    private final JPanel body = column();
    private final JLabel title = label("", 23, INK, true);
    private final JLabel caption = label("", 13, MUTED, false);
    private final JLabel resultLabel = label("处理结果", 14, INK, true);
    private final JLabel resultState = label("", 12, MUTED, false);
    private final JTextArea result = new JTextArea(5, 12);
    private final JPanel resultBox = panel(new BorderLayout(0, 10));
    private final JButton reload = button("刷新", "refresh", false);
    private final JButton stop = button("停止", "stop", false);
    private final JScrollPane scroll;
    private final ArrayList<AbstractButton> buttons = new ArrayList<>();
    private final Map<String, JComponent> inputs = new LinkedHashMap<>();
    private final Map<String, Supplier<String>> values = new LinkedHashMap<>();
    private final List<WorkRow> records = new ArrayList<>();
    private View current;
    private String selected;
    private String pendingAction;
    private boolean busy;

    interface Host {
        void act(String panel, String action, Map<String, String> fields);
        void refresh(String id);
        void cancel();
        void switched();
    }

    BusinessPane(Host host) {
        super(new BorderLayout());
        this.host = host;
        body.setBorder(pad(20, 28, 22, 28));
        scroll = scroll(body);
        add(scroll);
        reload.addActionListener(e -> host.refresh(current.spec().id()));
        stop.addActionListener(e -> host.cancel());
        stop.setForeground(RED);
        var heading = panel(new BorderLayout());
        heading.add(resultLabel, BorderLayout.WEST);
        heading.add(resultState, BorderLayout.EAST);
        resultBox.add(heading, BorderLayout.NORTH);
        result.setLineWrap(true);
        result.setMargin(new Insets(0,0,0,0));
        result.setWrapStyleWord(true);
        result.setEditable(false);
        result.setOpaque(false);
        result.setBorder(null);
        result.setFont(font(14, false));
        result.setForeground(INK);
        var output = scroll(result);
        output.setPreferredSize(new Dimension(100, 126));
        resultBox.add(output);
        resultBox.setBorder(pad(0, 0, 0, 0));
    }

    void bind(Map<String, PanelRenderer> renderers) {
        custom = renderers;
        current = null;
        selected = null;
        renderId++;
        listeners.clear();
        body.removeAll();
    }

    String currentId() { return current == null ? null : current.spec().id(); }
    String selectedId() { return selected; }
    String resultText() { return result.getText(); }

    void display(View view, String item, boolean clear) {
        current = view;
        int generation = ++renderId;
        listeners.clear();
        selected = null;
        var spec = view.spec();
        inputs.clear();
        values.clear();
        buttons.clear();
        records.clear();
        body.removeAll();
        title.setText(spec.title());
        caption.setText(spec.description());
        var header = panel(new BorderLayout(10, 4));
        header.add(title);
        header.add(caption, BorderLayout.SOUTH);
        var tools = panel(new FlowLayout(FlowLayout.RIGHT, 2, 0));
        tools.add(stop);
        tools.add(reload);
        header.add(tools, BorderLayout.EAST);
        append(header, 18);
        var renderer = custom.get(spec.id());
        if (renderer != null) {
            append(renderer.render(view, new PanelRenderer.Actions() {
                public void submit(String actionId, Map<String, String> fields) {
                    if (!busy && renderId == generation) host.act(spec.id(), actionId, Map.copyOf(fields));
                }
                public void refresh() { if (!busy && renderId == generation) host.refresh(spec.id()); }
                public void onRunning(java.util.function.Consumer<Boolean> listener) {
                    if (renderId == generation) listeners.add(Objects.requireNonNull(listener));
                }
                public void changed() {
                    if (!busy && renderId == generation) { clearResult(); host.switched(); }
                }
            }), 16);
        } else {
            if (!view.items().isEmpty()) append(inbox(view.items()), 20);
            append(form(spec), 18);
            var initial = view.items().stream().filter(i -> i.id().equals(item)).findFirst()
                    .orElse(view.items().isEmpty() ? null : view.items().getFirst());
            if (initial != null) select(initial, clear);
        }
        var rule = new JSeparator();
        rule.setMaximumSize(new Dimension(Integer.MAX_VALUE, 1));
        append(rule, 14);
        if (clear) clearResult();
        append(resultBox, 0);
        body.add(Box.createVerticalGlue());
        running(false);
        body.revalidate();
        body.repaint();
        if (clear) scroll.getVerticalScrollBar().setValue(0);
    }

    private void append(JComponent component, int after) {
        component.setAlignmentX(LEFT_ALIGNMENT);
        component.setMaximumSize(new Dimension(Integer.MAX_VALUE, component.getPreferredSize().height));
        body.add(component);
        if (after > 0) body.add(Box.createVerticalStrut(after));
    }

    private JComponent inbox(List<Item> items) {
        var table = column();
        var header = new WorkRow(null);
        table.add(header);
        for (var item : items) {
            var row = new WorkRow(item);
            records.add(row);
            row.addActionListener(e -> { select(item, true); host.switched(); });
            table.add(row);
        }
        if (items.size() <= 4) return table;
        var pane = scroll(table);
        pane.setPreferredSize(new Dimension(0, 208));
        return pane;
    }

    private void select(Item item, boolean clear) {
        selected = item.id();
        records.forEach(r -> { r.setSelected(r.item.id().equals(selected)); r.repaint(); });
        inputs.forEach((name, component) -> {
            String value = item.values().get(name);
            if (component instanceof javax.swing.text.JTextComponent text) text.setText(value == null ? "" : value);
            else if (component instanceof JComboBox<?> combo) {
                if (value == null) combo.setSelectedIndex(0); else combo.setSelectedItem(value);
            }
        });
        if (clear) clearResult();
    }

    private JPanel form(Spec spec) {
        var layout = new GridBagLayout();
        var form = panel(layout);
        int cell = 0;
        for (var field : spec.fields()) {
            var box = panel(new BorderLayout(0, 7));
            var label = label(field.label() + (field.required() ? "  *" : ""), 13, INK, true);
            box.add(label, BorderLayout.NORTH);
            boolean wide = field.kind() == Kind.MULTILINE;
            if (wide && cell % 2 != 0) cell++;
            JComponent editor;
            if (field.kind() == Kind.CHOICE) {
                var choices = new ArrayList<>(field.choices());
                if (!field.required()) choices.addFirst("");
                var combo = new JComboBox<>(choices.toArray(String[]::new));
                values.put(field.id(), () -> Objects.toString(combo.getSelectedItem(), ""));
                inputs.put(field.id(), combo);
                editor = combo;
            } else {
                var text = wide ? new JTextArea(2, 10) : new JTextField(10);
                text.setFont(font(14, false));
                text.setForeground(INK);
                text.setBackground(RAISED);
                text.setCaretColor(ACCENT);
                text.putClientProperty("JTextField.placeholderText", field.hint());
                inputs.put(field.id(), text);
                values.put(field.id(), text::getText);
                if (text instanceof JTextArea area) {
                    area.setLineWrap(true);
                    area.setWrapStyleWord(true);
                    area.setBorder(pad(8, 10, 8, 10));
                    var wrapper = scroll(area);
                    wrapper.setBorder(BorderFactory.createLineBorder(LINE));
                    editor = wrapper;
                } else editor = text;
            }
            label.setLabelFor(editor);
            editor.setPreferredSize(new Dimension(100, wide ? 60 : 37));
            editor.setMinimumSize(new Dimension(40, wide ? 60 : 37));
            box.add(editor);
            var c = new GridBagConstraints();
            c.gridx = cell % 2;
            c.gridy = cell / 2;
            c.gridwidth = wide ? 2 : 1;
            c.weightx = 1;
            c.fill = GridBagConstraints.HORIZONTAL;
            c.insets = new Insets(0, c.gridx == 1 ? 7 : 0, 13, c.gridx == 0 && !wide ? 7 : 0);
            form.add(box, c);
            cell += wide ? 2 : 1;
        }
        var row = panel(new GridLayout(0, Math.max(1, Math.min(3, spec.actions().size())), 10, 8));
        for (var action : spec.actions()) {
            boolean safe = action.risk() == Tool.Risk.READ;
            var b = button(action.label(), safe ? "spark" : "shield", safe && buttons.isEmpty());
            b.setPreferredSize(new Dimension(135, 38));
            if (!safe) {
                b.putClientProperty("JButton.buttonType", "borderless");
                b.putClientProperty("FlatLaf.style", "arc: 10");
                b.setBackground(RAISED);
                b.setToolTipText("此操作受后端权限策略控制");
            }
            b.addActionListener(e -> submit(action.id()));
            buttons.add(b);
            row.add(b);
        }
        var bottom = panel(new BorderLayout());
        bottom.add(row, BorderLayout.WEST);
        var c = new GridBagConstraints();
        c.gridx = 0;
        c.gridwidth = 2;
        c.gridy = (cell + 1)/2;
        c.fill = GridBagConstraints.HORIZONTAL;
        c.weightx = 1;
        form.add(bottom, c);
        return form;
    }

    Map<String, String> data() {
        var fields = new LinkedHashMap<String, String>();
        values.forEach((name, value) -> fields.put(name, value.get()));
        return fields;
    }

    void restoreData(Map<String, String> form) {
        form.forEach((name, value) -> {
            var component = inputs.get(name);
            if (component instanceof javax.swing.text.JTextComponent text) text.setText(value);
            else if (component instanceof JComboBox<?> combo) combo.setSelectedItem(value);
        });
    }

    void submit(String action) {
        if (!busy && current != null) host.act(currentId(), action, data());
    }

    void running(boolean value) {
        busy = value;
        listeners.forEach(listener -> listener.accept(value));
        buttons.forEach(b -> b.setEnabled(!value));
        records.forEach(b -> b.setEnabled(!value));
        inputs.values().forEach(c -> c.setEnabled(!value));
        reload.setVisible(!value);
        stop.setVisible(value);
    }

    void begin(String actionId) {
        running(true);
        pendingAction = current.spec().actions().stream().filter(a -> a.id().equals(actionId))
                .findFirst().map(a -> a.label()).orElse(actionId);
        result.setText("正在执行…");
        result.setForeground(MUTED);
        resultState.setText(pendingAction);
        resultState.setForeground(ACCENT);
    }

    void clearResult() {
        result.setText("选择一条记录或填写表单，执行结果会显示在这里。");
        result.setForeground(MUTED);
        resultState.setText("");
    }

    void end(RunResult outcome) {
        running(false);
        boolean ok = outcome.status() == RunResult.Status.SUCCEEDED;
        String message = ok ? outcome.text() : switch (outcome.status()) {
            case CANCELLED -> "操作已取消。";
            case TIMED_OUT -> "操作超时。";
            default -> outcome.error().contains("denied") ? "本次操作未获授权。" : outcome.error();
        };
        result.setText(message);
        result.setForeground(ok ? INK : RED);
        resultState.setText(ok ? "已完成" : "未完成");
        resultState.setForeground(ok ? GREEN : RED);
        result.setCaretPosition(0);
        resultBox.setMaximumSize(new Dimension(Integer.MAX_VALUE, Math.max(142, resultBox.getPreferredSize().height)));
        body.revalidate();
        body.repaint();
    }

    private final class WorkRow extends JButton {
        private final Item item;

        WorkRow(Item item) {
            this.item = item;
            setPreferredSize(new Dimension(180, item == null ? 30 : 43));
            setMaximumSize(new Dimension(Integer.MAX_VALUE, getPreferredSize().height));
            setMinimumSize(getPreferredSize());
            setBorder(null);
            setContentAreaFilled(false);
            setAlignmentX(LEFT_ALIGNMENT);
            setRolloverEnabled(true);
            setFocusable(item != null);
            if (item != null) {
                setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
                getAccessibleContext().setAccessibleName(item.title() + " " + item.status());
                setToolTipText(item.id() + "  " + item.title() + "  " + item.subtitle());
            }
        }

        @Override protected void paintComponent(Graphics graphics) {
            var g = smooth(graphics);
            int w = getWidth(), h = getHeight();
            g.setColor(isSelected() ? TINT : item == null ? SOFT : getModel().isRollover() ? RAISED : SURFACE);
            g.fillRect(0, 0, w, h);
            g.setColor(LINE);
            g.drawLine(0, h-1, w, h-1);
            if (isSelected() || hasFocus()) {
                g.setColor(ACCENT);
                g.fillRect(0, 0, 3, h);
            }
            int col2 = Math.max(98, w/5);
            int col3 = Math.max(col2 + 112, (int)(w * .47));
            int col4 = w - 95;
            if (item == null) {
                cell(g, "编号", 15, col2, MUTED, font(12, false));
                cell(g, "名称", col2, col3, MUTED, font(12, false));
                cell(g, "详情", col3, col4, MUTED, font(12, false));
                cell(g, "状态", col4, w, MUTED, font(12, false));
            } else {
                cell(g, item.id(), 15, col2, isSelected() ? ACCENT : MUTED, mono(13));
                cell(g, item.title(), col2, col3, INK, font(14, isSelected()));
                cell(g, item.subtitle(), col3, col4, MUTED, font(13, false));
                var status = switch (item.indicator()) {
                    case SUCCESS -> GREEN;
                    case ATTENTION -> GOLD;
                    case ERROR -> RED;
                    case NEUTRAL -> MUTED;
                };
                g.setColor(status);
                g.fillOval(col4, h/2-3, 6, 6);
                cell(g, item.status(), col4+13, w, status, font(12, false));
            }
            g.dispose();
        }

        private void cell(Graphics2D g, String value, int x, int end, Color color, Font font) {
            g.setFont(font);
            g.setColor(color);
            var fm = g.getFontMetrics();
            int width = end-x-6;
            if (fm.stringWidth(value) > width) {
                while (!value.isEmpty() && fm.stringWidth(value + "…") > width) value = value.substring(0, value.length()-1);
                value += "…";
            }
            g.drawString(value, x, (getHeight() + fm.getAscent() - fm.getDescent())/2);
        }
    }
}
