package dev.jagent.desktop;

import javax.swing.*;
import java.awt.*;
import java.awt.geom.*;
import static dev.jagent.desktop.Style.*;

/** Resolution-independent three-layer illustration for the empty conversation. */
final class WelcomeArt extends JComponent {
    WelcomeArt() { setPreferredSize(new Dimension(380, 142)); }

    @Override protected void paintComponent(Graphics graphics) {
        var g = smooth(graphics);
        g.translate(getWidth() / 2.0, getHeight() / 2.0);
        double scale = Math.min(1, getHeight() / 140.0);
        g.scale(scale, scale);
        for (int x = -172; x <= 172; x += 12) {
            for (int y = -60; y <= 66; y += 12) {
                double d = Math.hypot(x / 182.0, y / 77.0);
                if (d >= 1) continue;
                g.setColor(new Color(102, 85, 210, (int) (86 * (1 - d))));
                g.fill(new Ellipse2D.Double(x, y, 2, 2));
            }
        }
        g.setPaint(new RadialGradientPaint(0f, 26f, 70f, new float[]{0,1},
                new Color[]{new Color(97,77,225,48), new Color(255,255,255,0)}));
        g.fillOval(-90, -50, 180, 120);
        g.setStroke(new BasicStroke(1.5f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND, 10, new float[]{4,5}, 0));
        g.setColor(MUTED);
        g.draw(new CubicCurve2D.Double(-107,14, -80,14,-87,-21,-42,-21));
        g.draw(new CubicCurve2D.Double(40,19, 87,19,79,-20,109,-20));
        tile(g, 27, new Color(0xEAF5F0), new Color(0xB8E2D5), new Color(0x9BC7B9));
        tile(g, 9, new Color(0xB1DCCB), new Color(0x78BCAB), new Color(0x508B80));
        tile(g, -10, new Color(0x81EDC1), new Color(0x3BB892), new Color(0x248269));
        g.setColor(new Color(0x164F40));
        g.setStroke(new BasicStroke(4f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        line(g, -13,-19, -3,-13, -13,-7);
        line(g, 3,-7, 15,-7);
        satellite(g, -114, 14, "code", ACCENT);
        satellite(g, 116, -20, "shield", GREEN);
        icon("spark", new Color(0xF29A45), 17).paintIcon(this, g, 59, -47);
        icon("spark", BLUE, 13).paintIcon(this, g, -78, 34);
        g.dispose();
    }

    private void satellite(Graphics2D g, int x, int y, String name, Color fg) {
        g.setColor(new Color(47,42,120,14));
        g.fillRoundRect(x-20,y-17,40,40,14,14);
        g.setColor(SURFACE);
        g.fillRoundRect(x-20,y-20,40,40,14,14);
        g.setColor(LINE);
        g.setStroke(new BasicStroke(1f));
        g.drawRoundRect(x-20,y-20,40,40,14,14);
        icon(name, fg, 22).paintIcon(this, g, x-11, y-11);
    }

    private static void tile(Graphics2D g, int y, Color a, Color b, Color side) {
        var base = g.getTransform();
        g.translate(0, y);
        g.scale(1, 0.58);
        g.rotate(Math.PI / 4);
        g.setColor(side);
        for (int d = 10; d > 0; d--) g.fillRoundRect(-42+d, -42+d, 84, 84, 18, 18);
        g.setPaint(new GradientPaint(-45, -20, a, 51, 21, b));
        g.fillRoundRect(-42,-42,84,84,18,18);
        g.setTransform(base);
    }
}
