package dev.jagent.desktop;

import dev.jagent.core.*;
import dev.jagent.server.Backend;
import dev.jagent.business.OperationPanel;
import javax.swing.*;
import java.awt.*;
import java.io.IOException;
import java.util.*;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.function.Consumer;
import static dev.jagent.desktop.Style.*;

final class Studio extends JPanel implements AutoCloseable {
    private Sidebar sidebar;
    private Conversation conversation;
    private TracePane trace;
    private JComboBox<String> workers;
    private JLabel badge;
    private JLabel section;
    private JButton theme;
    private BusinessPane business;
    private JPanel deck;
    private String currentPanel;
    private OperationPanel.View view;
    private RunResult lastBusinessResult;
    private RunHandle lastBusinessRun;
    private final Map<String, PanelRenderer> renderers;
    private final Map<String, PanelRenderer> demoRenderers = Desktop.builtIns();
    private final Map<String, Backend.WorkerInfo> registry = new LinkedHashMap<>();
    private final Callable<Connection> offline;
    private Connection connection;
    private String session;
    private boolean saved;
    private boolean loading;
    private boolean closed;
    private RunHandle active;
    private int indexGeneration;

    Studio(Connection initial, Callable<Connection> offline) {
        this(initial, offline, Map.of());
    }

    Studio(Connection initial, Callable<Connection> offline, Map<String, PanelRenderer> renderers) {
        super(new BorderLayout());
        this.offline = offline;
        this.renderers = Map.copyOf(renderers);
        mount();
        attach(initial);
    }

    private void mount() {
        removeAll();
        setBackground(SURFACE);
        sidebar = new Sidebar(this::select);
        conversation = new Conversation(this::submit);
        trace = new TracePane();
        workers = new JComboBox<>();
        badge = label("", 12, MUTED, false);
        section = label("工作台", 14, INK, true);
        theme = button("", dark ? "sun" : "moon", false);
        theme.setToolTipText(dark ? "切换浅色主题" : "切换深色主题");
        theme.addActionListener(e -> switchTheme());
        business = new BusinessPane(new BusinessPane.Host() {
            public void act(String id, String action, Map<String,String> values) { runPanel(id, action, values); }
            public void refresh(String id) { openPanel(id, business.selectedId()); }
            public void cancel() { if (active != null) active.cancel(); }
            public void switched() {
                lastBusinessResult = null;
                lastBusinessRun = null;
                resetDiagram();
            }
        });
        if (connection != null) business.bind(connection.offline() ? demoRenderers : renderers);
        sidebar.allowConnections(offline != null);
        deck = panel(new CardLayout());
        deck.add(conversation, "chat");
        deck.add(business, "business");
        add(sidebar, BorderLayout.WEST);
        add(trace, BorderLayout.EAST);
        var center = panel(new BorderLayout());
        center.add(header(), BorderLayout.NORTH);
        center.add(deck);
        add(center);
        sidebar.create.addActionListener(e -> fresh());
        sidebar.open.addActionListener(e -> ConnectionDialog.file(this, file -> change(() -> Connection.load(file))));
        sidebar.configure.addActionListener(e -> ConnectionDialog.show(this,
                s -> change(() -> Connection.direct(s.provider(), s.model(), s.endpoint(), s.key(), new MemorySessions())),
                () -> change(offline)));
        sidebar.fork.addActionListener(e -> fork());
        sidebar.delete.addActionListener(e -> removeSession());
        getInputMap(WHEN_IN_FOCUSED_WINDOW).put(KeyStroke.getKeyStroke("control N"), "new-chat");
        getActionMap().put("new-chat", new AbstractAction() {
            public void actionPerformed(java.awt.event.ActionEvent e) {
                if (sidebar.create.isEnabled() && !registry.isEmpty()) fresh();
            }
        });
    }

    private JPanel header() {
        var bar = panel(new BorderLayout());
        bar.setPreferredSize(new Dimension(0, 65));
        bar.setBorder(BorderFactory.createCompoundBorder(BorderFactory.createMatteBorder(0,0,1,0,LINE), pad(0,14,0,14)));
        var left = panel(new FlowLayout(FlowLayout.LEFT, 4, 13));
        var toggle = button("", "side", false);
        toggle.setToolTipText("显示或隐藏会话");
        toggle.addActionListener(e -> sidebar.setVisible(!sidebar.isVisible()));
        left.add(toggle);
        workers.setPreferredSize(new Dimension(176, 36));
        workers.setFont(font(15, true));
        workers.putClientProperty("JComboBox.isTableCellEditor", false);
        workers.setRenderer((list, value, index, selected, focus) -> {
            String title = value == null ? "" : displayRole(value);
            var label = label(title, 14, selected ? ACCENT : INK, true);
            label.setBorder(pad(5, 5, 5, 5));
            label.setOpaque(true);
            label.setBackground(selected ? TINT : SURFACE);
            return label;
        });
        workers.addActionListener(e -> {
            if (workers.getSelectedItem() != null && connection != null) updateRole();
        });
        left.add(workers);
        left.add(section);
        bar.add(left, BorderLayout.WEST);
        var right = panel(new FlowLayout(FlowLayout.RIGHT, 7, 13));
        badge.setIconTextGap(2);
        right.add(badge);
        right.add(theme);
        var detail = button("", "panel", false);
        detail.setToolTipText("显示或隐藏执行详情");
        detail.addActionListener(e -> trace.setVisible(!trace.isVisible()));
        right.add(detail);
        bar.add(right, BorderLayout.EAST);
        return bar;
    }

    private String displayRole(String value) {
        if (connection == null || !connection.offline()) return value;
        return switch (value) {
            case "review" -> "多 Agent 审查";
            case "lead" -> "主 Agent 委派";
            case "assistant" -> "通用助手";
            default -> value;
        };
    }

    private void attach(Connection next) {
        if (connection != null) connection.close();
        connection = next;
        view = null;
        lastBusinessRun = null;
        lastBusinessResult = null;
        business.bind(next.offline() ? demoRenderers : renderers);
        registry.clear();
        connection.backend().workers().forEach(w -> registry.put(w.name(), w));
        workers.setModel(new DefaultComboBoxModel<>(registry.keySet().toArray(String[]::new)));
        String preferred = next.offline() ? "review" : "assistant";
        if (registry.containsKey(preferred)) workers.setSelectedItem(preferred);
        String title = connection.title();
        badge.setText(title.length() > 18 ? title.substring(0, 16) + "…" : title);
        badge.setIcon(icon("dot", connection.offline() ? new Color(0xD78D34) : GREEN, 15));
        fresh();
        var panels = next.backend().panels();
        if (!panels.isEmpty()) openPanel(panels.getFirst().id(), null);
    }

    private void navigate(String id) {
        currentPanel = id;
        sidebar.navigation(connection.backend().panels(), !registry.isEmpty(), id,
                (connection.offline() ? demoRenderers : renderers).keySet(),
                p -> openPanel(p, null), this::openChat);
        workers.setVisible(id == null);
        section.setVisible(id != null);
        ((CardLayout) deck.getLayout()).show(deck, id == null ? "chat" : "business");
    }

    private void openChat() {
        if (registry.isEmpty() || active != null || loading) return;
        navigate(null);
        updateRole();
        refresh();
        controls();
    }

    void openPanel(String id, String itemId) {
        if (active != null || loading) return;
        lastBusinessResult = null;
        lastBusinessRun = null;
        background(() -> connection.backend().panel(id), loaded -> {
            view = loaded;
            navigate(id);
            section.setText("业务工作台   /   " + view.spec().title());
            resetDiagram();
            business.display(view, itemId, true);
            refresh();
        });
    }

    private void resetDiagram() {
        var spec = view.spec();
        var labels = spec.flow().isEmpty() ? Map.of(spec.id(), spec.title()) : spec.nodeLabels();
        trace.reset(new Backend.WorkerInfo(spec.id(), "panel", List.of(), spec.flow()), labels);
    }

    void runPanel(String id, String action, Map<String, String> fields) {
        if (closed || loading || active != null || !Objects.equals(id, currentPanel)) return;
        try {
            active = connection.backend().act(id, action, fields, null);
            controls();
            resetDiagram();
            business.begin(action);
            lastBusinessRun = active;
            boolean mutation = view.spec().actions().stream().anyMatch(a -> a.id().equals(action) && a.risk() != Tool.Risk.READ);
            new RunPresenter(trace, business, active, chunk -> {}, result -> {
                active = null;
                if (closed) return;
                lastBusinessResult = result;
                business.end(result);
                controls();
                if (mutation && result.status() == RunResult.Status.SUCCEEDED) {
                    String selection = business.selectedId();
                    background(() -> connection.backend().panel(id), next -> {
                        view = next;
                        business.display(next, selection, false);
                    });
                }
            }).start();
        } catch (Exception e) { problem(e); }
    }

    void switchTheme() {
        if (active != null || loading) return;
        String role = workerName();
        String draft = conversation.task();
        String itemId = business.selectedId();
        var form = business.data();
        boolean showTrace = trace.isVisible();
        boolean showSidebar = sidebar.isVisible();
        Style.setup(!dark);
        mount();
        var window = SwingUtilities.getWindowAncestor(this);
        if (window != null) SwingUtilities.updateComponentTreeUI(window);
        workers.setModel(new DefaultComboBoxModel<>(registry.keySet().toArray(String[]::new)));
        workers.setSelectedItem(role);
        trace.setVisible(showTrace);
        sidebar.setVisible(showSidebar);
        String title = connection.title();
        badge.setText(title.length() > 18 ? title.substring(0,16) + "…" : title);
        badge.setIcon(icon("dot", connection.offline() ? GOLD : GREEN, 15));
        navigate(currentPanel);
        updateRole();
        conversation.history(List.of());
        if (currentPanel != null) {
            section.setText("业务工作台   /   " + view.spec().title());
            resetDiagram();
            business.display(view, itemId, false);
            business.restoreData(form);
            if (lastBusinessResult != null) {
                business.end(lastBusinessResult);
                if (lastBusinessRun != null) {
                    try {
                        lastBusinessRun.eventsAfter(0, java.time.Duration.ZERO).forEach(trace::accept);
                    } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                }
                trace.finish(lastBusinessResult);
            }
            else business.clearResult();
        }
        conversation.fill(draft);
        if (saved) background(() -> connection.backend().session(session), snapshot -> {
            conversation.history(snapshot.messages());
            conversation.fill(draft);
        });
        controls();
        refresh();
        revalidate();
        repaint();
    }

    private void updateRole() {
        var worker = registry.get(workerName());
        if (worker == null) return;
        trace.reset(worker);
        conversation.intro(connection.offline(), worker.name());
    }

    private String workerName() { return (String) workers.getSelectedItem(); }

    private void change(Callable<Connection> open) { background(open, this::attach); }

    private static String nextId() {
        return "s-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 6);
    }

    private void fresh() {
        if (active != null) return;
        navigate(null);
        session = nextId();
        saved = false;
        updateRole();
        conversation.history(List.of());
        controls();
        refresh();
    }

    private void refresh() {
        int request = ++indexGeneration;
        if (registry.isEmpty()) {
            sidebar.sessions(List.of(), null);
            return;
        }
        Backend backend = connection.backend();
        String current = session;
        boolean unsaved = !saved && currentPanel == null;
        boolean chatVisible = currentPanel == null;
        Thread.startVirtualThread(() -> {
            var summaries = new ArrayList<Sidebar.Session>();
            if (unsaved) summaries.add(new Sidebar.Session(current, "新会话"));
            try {
                for (var id : backend.sessions().reversed()) {
                    if (summaries.size() >= 250) break;
                    try {
                        var messages = backend.session(id).messages();
                        String title = messages.stream().filter(m -> m.role() == Message.Role.USER)
                                .map(m -> m.text().strip().lines().findFirst().orElse(id)).findFirst().orElse(id);
                        summaries.add(new Sidebar.Session(id, title.substring(0, Math.min(90, title.length()))));
                    } catch (IOException | NoSuchElementException ignored) {
                        // Deleted or damaged sessions do not prevent opening an independent one.
                    }
                }
            } catch (IOException e) {
                SwingUtilities.invokeLater(() -> problem(e));
            }
            SwingUtilities.invokeLater(() -> {
                if (!closed && indexGeneration == request) sidebar.sessions(summaries, chatVisible ? current : null);
            });
        });
    }

    private void select(String id) {
        if (loading || active != null || registry.isEmpty()) return;
        background(() -> connection.backend().session(id), snapshot -> {
            navigate(null);
            session = id;
            saved = true;
            updateRole();
            conversation.history(snapshot.messages());
            refresh();
        });
    }

    private void fork() {
        String id = nextId();
        background(() -> {
            connection.backend().fork(session, id);
            return connection.backend().session(id);
        }, snapshot -> {
            navigate(null);
            session = id;
            saved = true;
            updateRole();
            conversation.history(snapshot.messages());
            refresh();
        });
    }

    private void removeSession() {
        if (JOptionPane.showConfirmDialog(this, "确定删除这段会话的本地记录？", "删除会话",
                JOptionPane.OK_CANCEL_OPTION) != JOptionPane.OK_OPTION) return;
        background(() -> { connection.backend().delete(session); return true; }, ignored -> fresh());
    }

    private <T> void background(Callable<T> action, Consumer<T> done) {
        loading = true;
        controls();
        Thread.startVirtualThread(() -> {
            try {
                T value = action.call();
                SwingUtilities.invokeLater(() -> {
                    loading = false;
                    if (closed && value instanceof Connection c) c.close();
                    else if (!closed) done.accept(value);
                    controls();
                });
            } catch (Exception e) {
                SwingUtilities.invokeLater(() -> {
                    loading = false;
                    controls();
                    if (!closed) problem(e);
                });
            }
        });
    }

    private void controls() {
        boolean enabled = !loading && active == null;
        sidebar.controls(enabled, saved && currentPanel == null);
        theme.setEnabled(enabled);
        workers.setEnabled(enabled);
        setCursor(loading ? Cursor.getPredefinedCursor(Cursor.WAIT_CURSOR) : Cursor.getDefaultCursor());
    }

    void submit() {
        if (closed || loading || currentPanel != null || registry.isEmpty()) return;
        if (active != null) {
            active.cancel();
            return;
        }
        String task = conversation.task();
        if (task.isBlank()) { conversation.edit(); return; }
        try {
            active = connection.backend().submit(workerName(), task, session);
            controls();
            trace.reset(registry.get(workerName()));
            conversation.begin(task);
            new RunPresenter(trace, conversation, active, conversation::delta, result -> {
                active = null;
                if (closed) return;
                if (result.status() == RunResult.Status.SUCCEEDED) saved = true;
                conversation.end(result, task);
                controls();
                refresh();
            }).start();
        } catch (Exception error) {
            problem(error);
        }
    }

    private void problem(Exception error) {
        var content = new JTextArea(error.getMessage() == null ? "请检查配置和目录权限。" : error.getMessage(), 4, 40);
        content.setEditable(false);
        content.setLineWrap(true);
        JOptionPane.showMessageDialog(this, scroll(content), "JAgent", JOptionPane.ERROR_MESSAGE);
    }

    void compact() { trace.setVisible(false); }
    boolean running() { return active != null || loading; }
    String panelId() { return currentPanel; }
    BusinessPane business() { return business; }
    void chat() { openChat(); }
    String transcript() { return conversation.text(); }

    @Override public void close() {
        closed = true;
        connection.close();
    }
}
