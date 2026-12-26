package dev.jagent.desktop;

import javax.swing.*;
import javax.swing.event.*;
import java.awt.*;
import java.util.List;
import java.util.function.Consumer;
import static dev.jagent.desktop.Style.*;

final class Sidebar extends JPanel {
    record Session(String id, String title) {}

    final JButton create = button("新建会话", "plus", true);
    final JButton open = button("加载配置", "folder", false);
    final JButton configure = button("模型设置", "model", false);
    final JButton fork = button("", "branch", false);
    final JButton delete = button("", "trash", false);
    private final DefaultListModel<Session> model = new DefaultListModel<>();
    private final JList<Session> items = new JList<>(model);
    private final JTextField filter = new JTextField();
    private boolean updating;
    private List<Session> loaded = List.of();
    private String active;
    private final JPanel navigation = column();
    private final JPanel header = panel(new BorderLayout());
    private final JPanel bottom = column();
    private final JScrollPane center = scroll(items);
    private final List<JButton> panelButtons = new java.util.ArrayList<>();

    Sidebar(Consumer<String> select) {
        super(new BorderLayout());
        setBackground(SOFT);
        setPreferredSize(new Dimension(225, 0));
        setBorder(BorderFactory.createMatteBorder(0, 0, 0, 1, LINE));
        var upper = column();
        upper.setBorder(pad(22, 16, 9, 16));
        var title = label("JAgent", 23, INK, true);
        title.setIcon(icon("brand", ACCENT, 32));
        title.setIconTextGap(10);
        title.setBorder(pad(0, 5, 0, 0));
        upper.add(title);
        upper.add(Box.createVerticalStrut(24));
        navigation.setAlignmentX(LEFT_ALIGNMENT);
        upper.add(navigation);
        upper.add(Box.createVerticalStrut(13));
        create.setMaximumSize(new Dimension(300, 41));
        upper.add(create);
        upper.add(Box.createVerticalStrut(14));
        filter.putClientProperty("JTextField.placeholderText", "搜索会话");
        filter.putClientProperty("JTextField.leadingIcon", icon("search", MUTED, 15));
        filter.setAlignmentX(LEFT_ALIGNMENT);
        filter.setFont(font(13, false));
        filter.setMargin(new Insets(7, 8, 7, 8));
        filter.setMaximumSize(new Dimension(300, 36));
        filter.setBackground(RAISED);
        filter.getDocument().addDocumentListener(new DocumentListener() {
            public void insertUpdate(DocumentEvent e) { update(); }
            public void removeUpdate(DocumentEvent e) { update(); }
            public void changedUpdate(DocumentEvent e) { update(); }
        });
        upper.add(filter);
        upper.add(Box.createVerticalStrut(19));
        header.setAlignmentX(LEFT_ALIGNMENT);
        header.setBorder(pad(0, 6, 0, 0));
        header.add(label("最近会话", 12, MUTED, true), BorderLayout.WEST);
        var actions = panel(new FlowLayout(FlowLayout.RIGHT, 1, 0));
        fork.setPreferredSize(new Dimension(27, 26));
        delete.setPreferredSize(new Dimension(27, 26));
        fork.setToolTipText("从当前会话创建分支");
        delete.setToolTipText("删除当前会话");
        actions.add(fork);
        actions.add(delete);
        header.add(actions, BorderLayout.EAST);
        upper.add(header);
        add(upper, BorderLayout.NORTH);
        items.setBackground(SOFT);
        items.setFixedCellHeight(40);
        items.setFixedCellWidth(197);
        items.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
        items.setCellRenderer((list, value, index, selected, focus) -> {
            var label = label(value.title(), 13, selected ? ACCENT : INK, selected);
            label.setBorder(pad(1, 11, 1, 8));
            label.setIcon(icon("chat", selected ? ACCENT : MUTED, 16));
            label.setIconTextGap(9);
            label.setOpaque(true);
            label.setBackground(selected ? TINT : SOFT);
            return label;
        });
        items.addListSelectionListener(e -> {
            Session selected = items.getSelectedValue();
            if (!updating && !e.getValueIsAdjusting() && selected != null && !selected.id().equals(active)) {
                select.accept(selected.id());
            }
        });
        center.setBorder(pad(0, 13, 0, 13));
        add(center);

        bottom.setBorder(BorderFactory.createCompoundBorder(BorderFactory.createMatteBorder(1, 0, 0, 0, LINE),
                pad(12, 15, 12, 15)));
        for (var b : List.of(open, configure)) {
            b.setHorizontalAlignment(SwingConstants.LEFT);
            b.setMaximumSize(new Dimension(250, 42));
            bottom.add(b);
        }
        add(bottom, BorderLayout.SOUTH);
    }

    void allowConnections(boolean allowed) { bottom.setVisible(allowed); }

    void navigation(List<dev.jagent.business.OperationPanel.Spec> panels, boolean hasChat, String current,
                    java.util.Set<String> customIds, Consumer<String> selectPanel, Runnable chat) {
        navigation.removeAll();
        panelButtons.clear();
        if (!panels.isEmpty()) {
            var heading = label("工作空间", 12, MUTED, true);
            heading.setBorder(pad(0, 6, 8, 0));
            navigation.add(heading);
            for (var spec : panels) {
                navItem(spec.title(), customIds.contains(spec.id()) ? "grid" : "inbox", spec.id().equals(current), () -> selectPanel.accept(spec.id()));
            }
            if (hasChat) navItem("智能对话", "chat", current == null, chat);
            navigation.add(Box.createVerticalStrut(10));
            var rule = new JSeparator();
            rule.setMaximumSize(new Dimension(Integer.MAX_VALUE, 1));
            navigation.add(rule);
        }
        create.setVisible(hasChat);
        filter.setVisible(hasChat);
        header.setVisible(hasChat);
        center.setVisible(hasChat);
        navigation.revalidate();
        navigation.repaint();
    }

    private void navItem(String title, String symbol, boolean selected, Runnable action) {
        var b = button(title, symbol, false);
        b.setIcon(icon(symbol, selected ? ACCENT : MUTED, 17));
        b.setForeground(selected ? ACCENT : INK);
        b.setHorizontalAlignment(SwingConstants.LEFT);
        if (selected) {
            b.putClientProperty("JButton.buttonType", "borderless");
            b.setBackground(TINT);
            b.setFont(font(14, true));
            b.putClientProperty("FlatLaf.style", "borderWidth: 0; focusWidth: 0");
        }
        b.setMaximumSize(new Dimension(300, 40));
        b.addActionListener(e -> action.run());
        panelButtons.add(b);
        navigation.add(b);
        navigation.add(Box.createVerticalStrut(3));
    }

    void sessions(List<Session> sessions, String current) {
        active = current;
        loaded = List.copyOf(sessions);
        update();
    }

    void controls(boolean enabled, boolean saved) {
        panelButtons.forEach(b -> b.setEnabled(enabled));
        items.setEnabled(enabled);
        create.setEnabled(enabled);
        configure.setEnabled(enabled);
        open.setEnabled(enabled);
        fork.setEnabled(enabled && saved);
        delete.setEnabled(enabled && saved);
    }

    private void update() {
        updating = true;
        try {
            model.clear();
            String search = filter.getText().strip().toLowerCase(java.util.Locale.ROOT);
            for (var item : loaded) {
                if (!item.title().toLowerCase(java.util.Locale.ROOT).contains(search)) continue;
                model.addElement(item);
                if (item.id().equals(active)) items.setSelectedIndex(model.size() - 1);
            }
        } finally {
            updating = false;
        }
    }
}
