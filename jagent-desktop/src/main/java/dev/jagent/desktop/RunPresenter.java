package dev.jagent.desktop;

import dev.jagent.core.*;
import javax.swing.*;
import java.awt.*;
import java.time.Duration;
import java.util.List;
import java.util.function.Consumer;
import static dev.jagent.desktop.Style.*;

/** Event cursors are consumed outside the Swing event thread. All UI changes are serialized on it. */
final class RunPresenter {
    private final TracePane trace;
    private final JComponent parent;
    private final Consumer<String> onDelta;
    private final Consumer<RunResult> finished;
    private final RunHandle handle;
    private final long started = System.nanoTime();
    private final Timer clock;

    RunPresenter(TracePane trace, JComponent parent, RunHandle handle, Consumer<String> onDelta, Consumer<RunResult> finished) {
        this.trace = trace;
        this.parent = parent;
        this.onDelta = onDelta;
        this.finished = finished;
        this.handle = handle;
        clock = new Timer(200, e -> trace.update(handle.usage(), (System.nanoTime() - started) / 1_000_000));
    }

    void start() {
        clock.start();
        Thread.startVirtualThread(() -> {
            long cursor = 0;
            try {
                while (true) {
                    var batch = handle.eventsAfter(cursor, Duration.ofMillis(300));
                    if (!batch.isEmpty()) {
                        cursor = batch.getLast().sequence();
                        SwingUtilities.invokeLater(() -> render(batch));
                        if (batch.getLast().type() == RunEvent.Type.RUN_FINISHED) break;
                    } else if (handle.done()) break;
                }
            } catch (InterruptedException e) {
                handle.cancel();
            }
            var result = handle.await();
            SwingUtilities.invokeLater(() -> {
                clock.stop();
                trace.finish(result);
                finished.accept(result);
            });
        });
    }

    private void render(List<RunEvent> events) {
        var delta = new StringBuilder();
        for (var e : events) {
            if (e.type() == RunEvent.Type.TEXT_DELTA) {
                if (!e.path().contains("/")) delta.append(e.data().get("text"));
            } else {
                trace.accept(e);
            }
            if (e.type() == RunEvent.Type.APPROVAL_REQUESTED && !handle.done()) {
                approve((RunHandle.Approval) e.data().get("approval"));
            }
        }
        if (!delta.isEmpty()) onDelta.accept(delta.toString());
    }

    private void approve(RunHandle.Approval request) {
        var text = new JTextArea(request.arguments(), 10, 42);
        text.setLineWrap(true);
        text.setEditable(false);
        text.setFont(new Font(Font.MONOSPACED, Font.PLAIN, 13));
        var options = new Object[]{"拒绝", "仅允许一次"};
        var pane = new JOptionPane(new Object[]{"角色  " + request.path(), "工具  " + request.tool()
                + "  ·  " + request.risk(), scroll(text)}, JOptionPane.WARNING_MESSAGE, JOptionPane.YES_NO_OPTION,
                null, options, options[0]);
        var dialog = pane.createDialog(parent, "确认工具权限");
        handle.completion().thenRun(() -> SwingUtilities.invokeLater(dialog::dispose));
        dialog.setVisible(true);
        dialog.dispose();
        handle.approve(request.id(), options[1].equals(pane.getValue()));
    }
}
