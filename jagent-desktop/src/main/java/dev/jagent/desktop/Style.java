package dev.jagent.desktop;

import com.formdev.flatlaf.FlatLightLaf;
import javax.swing.*;
import javax.swing.border.*;
import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.util.Arrays;

final class Style {
    static Color INK, MUTED, SOFT, LINE, ACCENT, TINT, GREEN, RED, SURFACE, RAISED, ON_ACCENT, GOLD, BLUE;
    static boolean dark;

    static Font mono(int size) { return new Font(Font.MONOSPACED, Font.PLAIN, size); }

    static Color tone(int light, int night) { return new Color(dark ? night : light); }

    private static final String FAMILY = Arrays.asList(GraphicsEnvironment.getLocalGraphicsEnvironment()
            .getAvailableFontFamilyNames()).contains("Microsoft YaHei UI") ? "Microsoft YaHei UI" : Font.SANS_SERIF;

    private Style() {}

    static void setup() { setup(true); }

    static void setup(boolean night) {
        dark = night;
        if (night) com.formdev.flatlaf.FlatDarkLaf.setup();
        else FlatLightLaf.setup();
        SURFACE = tone(0xFEFEFC, 0x191B1E);
        RAISED = tone(0xFFFFFF, 0x222529);
        SOFT = tone(0xF4F4F0, 0x131518);
        LINE = tone(0xE3E5E0, 0x323539);
        INK = tone(0x242B29, 0xECEEEC);
        MUTED = tone(0x656F6D, 0xA0A7AC);
        ACCENT = tone(0x087759, 0x6DDEB6);
        ON_ACCENT = tone(0xFFFFFF, 0x0D2D23);
        TINT = tone(0xE0F3EA, 0x1E3731);
        GREEN = tone(0x157959, 0x72DDB4);
        RED = tone(0xBD4945, 0xFD8687);
        BLUE = tone(0x4868B5, 0x98B8FF);
        GOLD = tone(0x976101, 0xE8B766);
        UIManager.put("Label.foreground", INK);
        UIManager.put("TextArea.foreground", INK);
        UIManager.put("TextArea.background", RAISED);
        UIManager.put("TextField.foreground", INK);
        UIManager.put("TextField.background", RAISED);
        UIManager.put("TextField.caretForeground", INK);
        UIManager.put("ComboBox.background", RAISED);
        UIManager.put("ComboBox.foreground", INK);
        UIManager.put("Component.borderColor", LINE);
        UIManager.put("Component.focusedBorderColor", ACCENT);
        UIManager.put("TextComponent.selectionBackground", TINT);
        UIManager.put("List.background", SURFACE);
        UIManager.put("Separator.foreground", LINE);
        UIManager.put(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        UIManager.put("defaultFont", font(14, false));
        UIManager.put("Component.arc", 12);
        UIManager.put("Button.arc", 12);
        UIManager.put("Component.focusWidth", 1);
        UIManager.put("ScrollBar.width", 8);
        UIManager.put("ScrollBar.thumbArc", 12);
        UIManager.put("ScrollBar.thumb", LINE);
        UIManager.put("ScrollBar.track", SURFACE);
        UIManager.put("Component.focusColor", TINT);
        UIManager.put("TextComponent.arc", 12);
        UIManager.put("Panel.background", SURFACE);
    }

    static Font font(int size, boolean bold) { return new Font(FAMILY, bold ? Font.BOLD : Font.PLAIN, size); }
    static Border pad(int top, int left, int bottom, int right) { return new EmptyBorder(top, left, bottom, right); }

    static JPanel panel(LayoutManager layout) {
        var p = new JPanel(layout);
        p.setOpaque(false);
        return p;
    }

    static JPanel column() {
        var p = panel(null);
        p.setLayout(new BoxLayout(p, BoxLayout.Y_AXIS));
        return p;
    }

    static JLabel label(String text, int size, Color color, boolean bold) {
        var l = new JLabel();
        l.putClientProperty("html.disable", Boolean.TRUE);
        l.setText(text);
        l.setForeground(color);
        l.setFont(font(size, bold));
        l.setAlignmentX(Component.LEFT_ALIGNMENT);
        return l;
    }

    static JButton button(String text, String icon, boolean primary) {
        var b = new JButton();
        b.putClientProperty("html.disable", Boolean.TRUE);
        b.setText(text);
        Color fg = primary ? ON_ACCENT : INK;
        b.setIcon(icon == null ? null : icon(icon, fg, 17));
        b.setForeground(fg);
        b.setFont(font(14, primary));
        b.setFocusPainted(false);
        b.setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
        b.setIconTextGap(8);
        b.setMargin(new Insets(8, 12, 8, 12));
        b.setAlignmentX(Component.LEFT_ALIGNMENT);
        if (primary) {
            b.setBackground(ACCENT);
            b.putClientProperty("JButton.buttonType", "borderless");
        } else {
            b.putClientProperty("JButton.buttonType", "toolBarButton");
        }
        return b;
    }

    static JScrollPane scroll(Component content) {
        var pane = new JScrollPane(content, JScrollPane.VERTICAL_SCROLLBAR_AS_NEEDED, JScrollPane.HORIZONTAL_SCROLLBAR_NEVER);
        pane.setBorder(null);
        pane.setOpaque(false);
        pane.getViewport().setOpaque(false);
        pane.getVerticalScrollBar().setUnitIncrement(18);
        return pane;
    }

    static Graphics2D smooth(Graphics graphics) {
        var g = (Graphics2D) graphics.create();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        return g;
    }

    static void line(Graphics2D g, double... points) {
        var p = new Path2D.Double();
        p.moveTo(points[0], points[1]);
        for (int i = 2; i < points.length; i += 2) p.lineTo(points[i], points[i + 1]);
        g.draw(p);
    }

    static Icon icon(String kind, Color color, int size) {
        return new Icon() {
            public int getIconWidth() { return size; }
            public int getIconHeight() { return size; }
            public void paintIcon(Component c, Graphics graphics, int x, int y) {
                var g = smooth(graphics);
                g.translate(x, y);
                g.scale(size / 24.0, size / 24.0);
                g.setColor(color);
                g.setStroke(new BasicStroke(1.8f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
                switch (kind) {
                    case "brand" -> {
                        g.setColor(new Color(0x65DFB5));
                        g.fillRoundRect(0, 0, 24, 24, 7, 7);
                        g.setColor(new Color(0x14372C));
                        g.setStroke(new BasicStroke(2.0f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
                        line(g, 6.5, 15.5, 12, 6.5, 17.5, 15.5, 6.5, 15.5);
                        for (var point : new double[][]{{6.5,15.5},{12,6.5},{17.5,15.5}}) {
                            g.setColor(new Color(0x65DFB5));
                            g.fill(new Ellipse2D.Double(point[0]-3.5,point[1]-3.5,7,7));
                            g.setColor(new Color(0x14372C));
                            g.fill(new Ellipse2D.Double(point[0]-2.65,point[1]-2.65,5.3,5.3));
                        }
                    }
                    case "sun" -> {
                        g.drawOval(7,7,10,10);
                        for (int i = 0; i < 8; i++) {
                            line(g,12,1,12,3);
                            g.rotate(Math.PI / 4,12,12);
                        }
                    }
                    case "moon" -> {
                        var crescent = new Area(new Ellipse2D.Double(3,3,18,18));
                        crescent.subtract(new Area(new Ellipse2D.Double(9,-1,17,17)));
                        g.draw(crescent);
                    }
                    case "inbox" -> {
                        line(g, 2,13, 6,4, 18,4, 22,13, 22,20, 2,20, 2,13, 8,13, 10,16, 14,16, 16,13, 22,13);
                    }
                    case "refresh" -> {
                        g.drawArc(3,3,18,18,45,275);
                        line(g, 12,6, 19,6, 19,1);
                    }
                    case "grid" -> {
                        for (int u : new int[]{3,14}) for (int v : new int[]{3,14}) g.drawRoundRect(u,v,7,7,2,2);
                    }
                    case "bolt" -> line(g,13,2, 4,14,11,14,10,22,20,9,13,9,13,2);
                    case "plus" -> { line(g, 12, 4, 12, 20); line(g, 4, 12, 20, 12); }
                    case "send" -> { line(g, 5, 12, 12, 5, 19, 12); line(g, 12, 5, 12, 20); }
                    case "stop" -> g.fillRoundRect(5, 5, 14, 14, 4, 4);
                    case "code" -> { line(g, 7, 6, 2, 12, 7, 18); line(g, 17, 6, 22, 12, 17, 18); line(g, 14, 4, 10, 20); }
                    case "chat" -> line(g, 4, 4, 20, 4, 20, 17, 10, 17, 5, 21, 5, 17, 4, 17, 4, 4);
                    case "panel", "side" -> {
                        g.drawRoundRect(2, 4, 20, 16, 4, 4);
                        int p = kind.equals("panel") ? 15 : 9;
                        line(g, p, 4, p, 20);
                    }
                    case "model" -> {
                        line(g, 12, 2, 21, 7, 21, 17, 12, 22, 3, 17, 3, 7, 12, 2);
                        line(g, 3, 7, 12, 12, 21, 7); line(g, 12, 12, 12, 22);
                    }
                    case "folder" -> line(g, 2, 5, 10, 5, 12, 8, 22, 8, 22, 19, 2, 19, 2, 5);
                    case "copy" -> { g.drawRoundRect(3, 3, 12, 13, 3, 3); g.drawRoundRect(9, 9, 12, 12, 3, 3); }
                    case "check" -> line(g, 4, 12, 10, 18, 20, 6);
                    case "trash" -> {
                        line(g, 3, 6, 21, 6); line(g, 6, 6, 7, 21, 17, 21, 18, 6);
                        line(g, 9, 6, 9, 3, 15, 3, 15, 6); line(g, 10, 10, 10, 17); line(g, 14, 10, 14, 17);
                    }
                    case "branch" -> {
                        g.drawOval(3, 2, 5, 5); g.drawOval(16, 4, 5, 5); g.drawOval(3, 17, 5, 5);
                        line(g, 5.5, 7, 5.5, 17); line(g, 5.5, 15, 18.5, 12, 18.5, 9);
                    }
                    case "clock" -> { g.drawOval(3, 3, 18, 18); line(g, 12, 7, 12, 12, 16, 14); }
                    case "search" -> { g.drawOval(3, 3, 13, 13); line(g, 14, 14, 21, 21); }
                    case "shield" -> { line(g, 12, 2, 20, 6, 19, 15, 12, 22, 5, 15, 4, 6, 12, 2);
                        line(g, 8, 11, 11, 14, 16, 9); }
                    case "list" -> { for (int row : new int[]{5,12,19}) { line(g, 8, row, 21, row); g.fillOval(2, row-1, 3, 3); } }
                    case "spark" -> line(g, 12, 2, 14.6, 9.4, 22, 12, 14.6, 14.6, 12, 22, 9.4, 14.6, 2, 12, 9.4, 9.4, 12, 2);
                    default -> g.fillOval(7, 7, 10, 10);
                }
                g.dispose();
            }
        };
    }

    static BufferedImage appIcon(int size) {
        var image = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
        var graphics = image.createGraphics();
        icon("brand", ACCENT, size).paintIcon(null, graphics, 0, 0);
        graphics.dispose();
        return image;
    }
}
