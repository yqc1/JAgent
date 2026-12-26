package dev.jagent.desktop;

import dev.jagent.core.*;
import javax.swing.*;
import java.awt.*;
import java.awt.event.*;
import java.nio.file.Path;
import java.util.List;

/** Desktop entry point. The embedded backend needs no local server or open port. */
public final class Desktop {
    private Desktop() {}

    public static void main(String[] args) throws Exception {
        Style.setup();
        if (args.length == 2 && args[0].equals("--snapshot")) {
            Snapshot.capture(Path.of(args[1]));
            return;
        }
        if (args.length != 0 && !(args.length == 2 && args[0].equals("--config"))) {
            throw new IllegalArgumentException("Usage: JAgent [--config file.json]");
        }
        try {
            var initial = args.length == 0 ? offline() : Connection.load(Path.of(args[1]));
            SwingUtilities.invokeLater(() -> show(initial));
        } catch (Exception e) {
            SwingUtilities.invokeLater(() -> JOptionPane.showMessageDialog(null,
                    "无法打开后端。请检查配置文件、环境变量和目录权限。", "JAgent", JOptionPane.ERROR_MESSAGE));
        }
    }

    private static Connection offline() throws Exception {
        var data = Path.of(System.getProperty("user.home"), ".jagent", "desktop", "demo");
        return Connection.demo(new FileSessions(data));
    }

    /** The supplied backend is closed when the window closes. Register at most one renderer per panel. */
    public static void launch(dev.jagent.server.Backend backend, String title, PanelRenderer... extensions) {
        var renderers = new java.util.LinkedHashMap<String, PanelRenderer>();
        for (var extension : extensions) {
            if (renderers.putIfAbsent(extension.panelId(), extension) != null) {
                throw new IllegalArgumentException("Duplicate renderer " + extension.panelId());
            }
        }
        SwingUtilities.invokeLater(() -> {
            Style.setup();
            show(new Connection(backend, title, false, backend::close), renderers, true);
        });
    }

    private static void show(Connection initial) { show(initial, java.util.Map.of(), false); }

    static java.util.Map<String, PanelRenderer> builtIns() {
        return java.util.Map.of("inventory", new InventoryRenderer());
    }

    private static void show(Connection initial, java.util.Map<String, PanelRenderer> renderers, boolean embedded) {
        var frame = new JFrame("JAgent");
        frame.setIconImages(List.of(Style.appIcon(16), Style.appIcon(32), Style.appIcon(64), Style.appIcon(256)));
        var studio = new Studio(initial, embedded ? null : Desktop::offline, renderers);
        frame.setContentPane(studio);
        frame.setDefaultCloseOperation(JFrame.DO_NOTHING_ON_CLOSE);
        frame.addWindowListener(new WindowAdapter() {
            @Override public void windowClosing(WindowEvent event) {
                if (studio.running() && JOptionPane.showConfirmDialog(frame, "任务仍在运行，确定停止并退出？",
                        "退出 JAgent", JOptionPane.OK_CANCEL_OPTION) != JOptionPane.OK_OPTION) return;
                studio.close();
                frame.dispose();
            }
        });
        Rectangle bounds = GraphicsEnvironment.getLocalGraphicsEnvironment().getMaximumWindowBounds();
        frame.setMinimumSize(new Dimension(Math.min(bounds.width, 1030), Math.min(bounds.height, 675)));
        frame.setSize(Math.min(bounds.width, 1380), Math.min(bounds.height, 890));
        if (bounds.width < 1040) studio.compact();
        frame.setLocationRelativeTo(null);
        frame.setVisible(true);
    }
}
