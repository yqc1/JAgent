package dev.jagent.desktop;

import dev.jagent.core.*;
import dev.jagent.server.Backend.WorkerInfo;

import javax.swing.*;
import java.awt.*;
import java.util.*;
import java.util.List;
import static dev.jagent.desktop.Style.*;

final class TracePane extends JPanel {
    private record Entry(String path, String action, String detail, Color color, long millis) {}
    private long started;

    private static final class Step extends JComponent {
        private final Entry entry;
        private final boolean selected;
        Step(Entry entry, boolean selected) {
            this.entry = entry;
            this.selected = selected;
        }

        @Override protected void paintComponent(Graphics graphics) {
            var g = smooth(graphics);
            int w = getWidth();
            g.setColor(selected ? TINT : SURFACE);
            g.fillRect(0, 0, w, getHeight());
            g.setColor(LINE);
            g.drawLine(25, 0, 25, 54);
            g.setColor(SURFACE);
            g.fillOval(18, 10, 14, 14);
            g.setColor(entry.color());
            g.fillOval(21, 13, 8, 8);
            g.setFont(font(13, true));
            g.setColor(INK);
            clipped(g, entry.action(), 43, 21, w-121);
            g.setFont(font(12, false));
            g.setColor(MUTED);
            clipped(g, entry.path(), 43, 40, w-61);
            String time = entry.millis() >= 1000 ? String.format(Locale.ROOT, "%.1f s", entry.millis()/1000.0)
                    : entry.millis() + " ms";
            g.drawString(time, w-17-g.getFontMetrics().stringWidth(time), 21);
            g.dispose();
        }

        private static void clipped(Graphics2D g, String text, int x, int y, int width) {
            var fm = g.getFontMetrics();
            if (fm.stringWidth(text) > width) {
                while (!text.isEmpty() && fm.stringWidth(text + "…") > width) text = text.substring(0, text.length()-1);
                text += "…";
            }
            g.drawString(text, x, y);
        }
    }

    private final JLabel state = label("就绪", 12, MUTED, false);
    private final JLabel elapsed = label("—", 17, INK, true);
    private final JLabel tokens = label("—", 17, INK, true);
    private final JLabel tools = label("—", 17, INK, true);
    private final DefaultListModel<Entry> rows = new DefaultListModel<>();
    private final JList<Entry> timeline = new JList<>(rows);
    private final JLabel empty = label("运行后可查看各步骤的状态", 13, MUTED, false);
    private final Diagram diagram = new Diagram();
    private final Map<String, String> results = new HashMap<>();

    TracePane() {
        super(new BorderLayout());
        setPreferredSize(new Dimension(302, 0));
        setBorder(BorderFactory.createMatteBorder(0, 1, 0, 0, LINE));
        var top = panel(new BorderLayout());
        top.setBorder(pad(0, 20, 0, 20));
        top.setPreferredSize(new Dimension(0, 65));
        top.add(label("执行详情", 16, INK, true), BorderLayout.WEST);
        top.add(state, BorderLayout.EAST);
        var stats = panel(new GridLayout(1, 3, 4, 0));
        stats.setBorder(pad(14, 20, 19, 16));
        stats.add(stat(elapsed, "耗时"));
        stats.add(stat(tokens, "Tokens"));
        stats.add(stat(tools, "工具调用"));
        var header = panel(new BorderLayout());
        header.add(top, BorderLayout.NORTH);
        header.add(stats);
        var flow = panel(new BorderLayout(0, 12));
        flow.setBorder(pad(7, 18, 16, 18));
        flow.add(label("协作流程", 14, INK, true), BorderLayout.NORTH);
        flow.add(diagram);
        header.add(flow, BorderLayout.SOUTH);
        add(header, BorderLayout.NORTH);

        timeline.setFixedCellHeight(54);
        timeline.setFixedCellWidth(282);
        timeline.setCellRenderer((list, value, index, selected, focus) -> new Step(value, selected));
        timeline.setToolTipText("双击步骤查看详情");
        timeline.addMouseListener(new java.awt.event.MouseAdapter() {
            @Override public void mouseClicked(java.awt.event.MouseEvent e) {
                var value = timeline.getSelectedValue();
                if (e.getClickCount() == 2 && value != null) {
                    var text = new JTextArea(value.detail() + "\n\n" + results.getOrDefault(value.path(), ""), 15, 46);
                    text.setEditable(false);
                    text.setLineWrap(true);
                    text.setWrapStyleWord(true);
                    text.setCaretPosition(0);
                    JOptionPane.showMessageDialog(TracePane.this, scroll(text), "步骤详情", JOptionPane.PLAIN_MESSAGE);
                }
            }
        });
        var log = panel(new BorderLayout());
        var caption = label("运行记录", 14, INK, true);
        caption.setBorder(pad(14, 20, 12, 20));
        var title = panel(new BorderLayout());
        title.add(caption, BorderLayout.NORTH);
        empty.setBorder(pad(5, 20, 10, 18));
        title.add(empty);
        log.add(title, BorderLayout.NORTH);
        log.add(scroll(timeline));
        add(log);
    }

    private JPanel stat(JLabel value, String name) {
        var item = panel(new GridLayout(2, 1, 0, 3));
        item.add(value);
        item.add(label(name, 12, MUTED, false));
        return item;
    }

    void reset(WorkerInfo worker) {
        reset(worker, Map.of("contract", "接口契约", "reliability", "可靠性", "report", "汇总报告", "lead", "任务委派"));
    }

    void reset(WorkerInfo worker, Map<String,String> labels) {
        rows.clear();
        results.clear();
        empty.setVisible(true);
        diagram.reset(worker, labels);
        state.setText("等待运行");
        state.setForeground(MUTED);
        elapsed.setText("—");
        tokens.setText("—");
        tools.setText("—");
    }

    void update(RunResult.Usage usage, long millis) {
        elapsed.setText(millis < 1000 ? millis + " ms" : String.format(Locale.ROOT, "%.1f s", millis / 1000.0));
        long total = usage.inputTokens() + usage.outputTokens();
        tokens.setText(total == 0 ? "—" : String.valueOf(total));
        tools.setText(Integer.toString(usage.toolCalls()));
    }

    void finish(RunResult result) {
        result.outputs().forEach(output -> results.put(output.path(), output.text()));
        update(result.usage(), result.elapsedMillis());
        boolean ok = result.status() == RunResult.Status.SUCCEEDED;
        state.setText(switch (result.status()) {
            case SUCCEEDED -> "已完成";
            case CANCELLED -> "已取消";
            case TIMED_OUT -> "已超时";
            case LIMIT_REACHED -> "达到上限";
            case FAILED -> "运行失败";
        });
        state.setForeground(ok ? GREEN : RED);
    }

    void accept(RunEvent e) {
        if (e.type() == RunEvent.Type.RUN_STARTED) started = e.timestamp();
        state.setText("运行中");
        state.setForeground(ACCENT);
        String path = e.path();
        String node = path.substring(path.lastIndexOf('/') + 1);
        String action = switch (e.type()) {
            case WORKER_STARTED -> "开始执行";
            case WORKER_FINISHED -> "执行完成";
            case WORKER_FAILED -> "执行失败";
            case TOOL_REQUESTED -> "调用 " + e.data().get("tool");
            case TOOL_FINISHED -> switch (String.valueOf(e.data().get("status"))) {
                case "ok" -> "工具调用完成";
                case "denied" -> "操作已拒绝";
                default -> "工具返回错误";
            };
            case APPROVAL_REQUESTED -> "等待审批";
            case APPROVAL_RESOLVED -> "审批结束";
            case CONTEXT_COMPACTED -> "已压缩上下文";
            case NODE_SKIPPED -> "跳过节点";
            case MODEL_FINISHED -> "模型已响应";
            default -> null;
        };
        if (action == null) return;
        Color color = switch (e.type()) {
            case WORKER_FINISHED -> GREEN;
            case WORKER_FAILED, NODE_SKIPPED -> RED;
            default -> ACCENT;
        };
        if (e.type().name().startsWith("WORKER_") || e.type() == RunEvent.Type.NODE_SKIPPED) diagram.mark(node, color);
        if (e.type() == RunEvent.Type.APPROVAL_REQUESTED) state.setText("等待审批");
        empty.setVisible(false);
        rows.add(0, new Entry(path, action, e.type() + "\n" + path + "\n" + Json.write(e.data()), color, Math.max(0, e.timestamp() - started)));
        if (rows.size() > 500) rows.remove(rows.size() - 1);
        timeline.ensureIndexIsVisible(0);
    }

    private static final class Diagram extends JComponent {
        private final Map<String, Color> colors = new HashMap<>();
        private WorkerInfo worker;
        private Map<String,String> labels;

        void reset(WorkerInfo worker, Map<String,String> labels) {
            this.labels = labels;
            this.worker = worker;
            colors.clear();
            int n = worker.graph().size();
            setPreferredSize(new Dimension(0, isPair() ? 164 : Math.max(88, Math.min(6, n) * 34 + 32)));
            revalidate();
            repaint();
        }

        boolean isPair() {
            return worker != null && worker.graph().size() == 3
                    && worker.graph().values().stream().filter(List::isEmpty).count() == 2
                    && worker.graph().values().stream().anyMatch(deps -> deps.size() == 2);
        }

        void mark(String key, Color color) { colors.put(key, color); repaint(); }

        @Override protected void paintComponent(Graphics graphics) {
            var g = smooth(graphics);
            int w = getWidth(), h = getHeight();
            g.setColor(SOFT);
            g.fillRoundRect(0, 0, w, h, 24, 24);
            g.setColor(LINE);
            for (int x = 9; x < w - 4; x += 12) for (int y = 9; y < h - 4; y += 12) g.fillOval(x, y, 1, 1);
            if (worker != null && isPair()) {
                var ids = worker.graph().values().stream().filter(deps -> deps.size() == 2).findFirst().orElseThrow();
                var last = worker.graph().keySet().stream().filter(k -> worker.graph().get(k).size() == 2).findFirst().orElseThrow();
                g.setStroke(new BasicStroke(1.5f));
                g.setColor(MUTED);
                line(g, w/4.0, 55, w/4.0, 81, w*0.75, 81, w*0.75, 55);
                line(g, w/2.0, 81, w/2.0, 106);
                g.setColor(ACCENT);
                g.fillOval(w/2-3, 78, 6, 6);
                box(g, ids.getFirst(), w/4, 38, w/2 - 18, worker.kind().equals("panel") ? "inbox" : "code");
                box(g, ids.getLast(), 3*w/4, 38, w/2 - 18, "shield");
                box(g, last, w/2, 122, 116, "list");
            } else if (worker != null) {
                var nodes = new ArrayList<>(worker.graph().keySet());
                if (nodes.isEmpty()) nodes.add(worker.name());
                for (int i = 0; i < Math.min(nodes.size(), 6); i++) {
                    box(g, nodes.get(i), w/2, (i+1)*h/(Math.min(6, nodes.size())+1), w-48, "model");
                }
                if (nodes.size() > 6) {
                    g.setColor(MUTED);
                    g.drawString("+" + (nodes.size()-6), w-23, h-4);
                }
            }
            g.dispose();
        }

        private void box(Graphics2D g, String id, int x, int y, int w, String icon) {
            var color = colors.getOrDefault(id, icon.equals("shield") ? GREEN : ACCENT);
            String title = labels.getOrDefault(id, id);
            g.setColor(RAISED);
            g.fillRoundRect(x-w/2, y-16, w, 32, 12, 12);
            g.setColor(colors.containsKey(id) ? color : LINE);
            g.setStroke(new BasicStroke(1f));
            g.drawRoundRect(x-w/2, y-16, w, 32, 12, 12);
            g.setFont(font(12, true));
            var fm = g.getFontMetrics();
            if (fm.stringWidth(title) > w-32) {
                while (!title.isEmpty() && fm.stringWidth(title + "…") > w-32) title = title.substring(0, title.length()-1);
                title += "…";
            }
            int left = x-(fm.stringWidth(title)+22)/2;
            icon(icon, color, 16).paintIcon(this, g, left, y-8);
            g.setColor(INK);
            g.drawString(title, left+22, y+(fm.getAscent()-fm.getDescent())/2);
        }
    }
}
