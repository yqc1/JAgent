package dev.jagent.desktop;

import dev.jagent.core.MemorySessions;

import javax.imageio.ImageIO;
import javax.swing.*;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.nio.file.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

/** Deterministic, display-free demo for release checks. Never loads user settings or sessions. */
final class Snapshot {
    private Snapshot() {}

    static void capture(Path directory) throws Exception {
        Files.createDirectories(directory);
        var reference = new AtomicReference<Studio>();
        var done = new CompletableFuture<Void>();
        SwingUtilities.invokeAndWait(() -> {
            var panel = new Studio(Connection.demo(new MemorySessions()), () -> Connection.demo(new MemorySessions()));
            reference.set(panel);
            var phase = new int[]{0};
            var timer = new Timer(100, null);
            timer.addActionListener(event -> {
                try {
                    if (panel.running()) return;
                    if (phase[0] == 0) {
                        paint(panel, directory.resolve("start.png"), 1380, 850);
                        panel.business().submit("review");
                        phase[0]++;
                    } else if (phase[0] == 1) {
                        if (!panel.business().resultText().contains("处理建议")) throw new IllegalStateException("Review failed");
                        paint(panel, directory.resolve("business.png"), 1380, 850);
                        paint(panel, directory.resolve("business-small.png"), 1050, 670);
                        panel.switchTheme();
                        phase[0]++;
                    } else if (phase[0] == 2) {
                        paint(panel, directory.resolve("business-light.png"), 1380, 850);
                        panel.switchTheme();
                        panel.openPanel("inventory", null);
                        phase[0]++;
                    } else if (phase[0] == 3) {
                        findButton(panel.business(), "生成补货建议").doClick();
                        phase[0]++;
                    } else if (phase[0] == 4) {
                        if (!panel.business().resultText().contains("补货 94 件")) throw new IllegalStateException("Inventory failed");
                        paint(panel, directory.resolve("inventory.png"), 1380, 850);
                        paint(panel, directory.resolve("inventory-small.png"), 1030, 675);
                        panel.chat();
                        phase[0]++;
                    } else if (panel.transcript().isBlank()) {
                        paint(panel, directory.resolve("welcome.png"), 1350, 825);
                        paint(panel, directory.resolve("small.png"), 1030, 655);
                        panel.submit();
                    } else {
                        timer.stop();
                        paint(panel, directory.resolve("review.png"), 1350, 825);
                        ImageIO.write(Style.appIcon(256), "png", directory.resolve("icon.png").toFile());
                        if (!panel.transcript().contains("运行可靠性")) throw new IllegalStateException("Demo failed");
                        done.complete(null);
                    }
                } catch (Exception e) {
                    timer.stop();
                    done.completeExceptionally(e);
                }
            });
            timer.start();
        });
        try {
            done.get(15, TimeUnit.SECONDS);
        } finally {
            SwingUtilities.invokeAndWait(() -> reference.get().close());
        }
    }

    static JButton findButton(Container parent, String text) {
        for (var child : parent.getComponents()) {
            if (child instanceof JButton b && text.equals(b.getText())) return b;
            if (child instanceof Container c) {
                var found = findButton(c, text);
                if (found != null) return found;
            }
        }
        return null;
    }

    private static void layout(Container parent) {
        parent.doLayout();
        for (var child : parent.getComponents()) if (child instanceof Container c) layout(c);
    }

    private static void paint(Studio studio, Path path, int w, int h) throws Exception {
        studio.setSize(w, h);
        layout(studio);
        var image = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        studio.printAll(g);
        g.dispose();
        ImageIO.write(image, "png", path.toFile());
    }
}
