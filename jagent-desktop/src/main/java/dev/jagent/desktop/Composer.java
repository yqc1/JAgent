package dev.jagent.desktop;

import javax.swing.*;
import org.fife.ui.rsyntaxtextarea.*;
import org.fife.ui.rtextarea.RTextScrollPane;
import java.awt.*;
import java.awt.event.*;

import static dev.jagent.desktop.Style.*;

final class Composer extends JPanel {
    private final RSyntaxTextArea text = new RSyntaxTextArea(4, 10) {
        @Override public Graphics getGraphics() {
            var canvas = super.getGraphics();
            // RSTA asks for font metrics from the component even during off-screen printing.
            if (canvas == null && !isShowing()) {
                return new java.awt.image.BufferedImage(1, 1, java.awt.image.BufferedImage.TYPE_INT_RGB).createGraphics();
            }
            return canvas;
        }
    };
    private final RTextScrollPane editor = new RTextScrollPane(text);
    private final JButton submit = button("运行", "send", true);
    private final JLabel hint = label("Ctrl + Enter 运行", 12, MUTED, false);
    private final JLabel type = label("JAVA", 12, MUTED, true);

    Composer(Runnable onSubmit) {
        super(new BorderLayout(0, 8));
        setOpaque(false);
        setBorder(pad(17, 19, 13, 13));
        text.setMargin(new Insets(0, 0, 0, 0));
        text.setBorder(null);
        text.setLineWrap(true);
        text.setWrapStyleWord(true);
        text.setTabSize(4);
        text.setForeground(INK);
        text.setBackground(SURFACE);
        text.setCaretColor(ACCENT);
        text.setSelectionColor(TINT);
        text.getAccessibleContext().setAccessibleName("任务输入");
        text.addFocusListener(new FocusAdapter() {
            public void focusGained(FocusEvent e) { repaint(); }
            public void focusLost(FocusEvent e) { repaint(); }
        });
        editor.setBorder(null);
        editor.setPreferredSize(new Dimension(0, 119));
        editor.getGutter().setBackground(SURFACE);
        editor.getGutter().setLineNumberColor(MUTED);
        editor.getGutter().setCurrentLineNumberColor(ACCENT);
        editor.getGutter().setLineNumberFont(mono(13));
        editor.getGutter().setBorderColor(LINE);
        text.setHighlightCurrentLine(false);
        text.setAntiAliasingEnabled(true);
        text.setMatchedBracketBGColor(TINT);
        text.setMatchedBracketBorderColor(ACCENT);
        add(editor);
        var bottom = panel(new BorderLayout());
        var actions = panel(new FlowLayout(FlowLayout.RIGHT, 0, 0));
        actions.add(hint);
        actions.add(Box.createHorizontalStrut(14));
        submit.addActionListener(e -> onSubmit.run());
        submit.setPreferredSize(new Dimension(91, 37));
        actions.add(submit);
        bottom.add(actions, BorderLayout.EAST);
        type.setIcon(icon("code", MUTED, 16));
        bottom.add(type, BorderLayout.WEST);
        add(bottom, BorderLayout.SOUTH);
        text.getInputMap().put(KeyStroke.getKeyStroke(KeyEvent.VK_ENTER, InputEvent.CTRL_DOWN_MASK), "submit");
        text.getActionMap().put("submit", new AbstractAction() {
            public void actionPerformed(ActionEvent e) { if (text.isEditable()) onSubmit.run(); }
        });
    }

    void mode(boolean demo) {
        text.setSyntaxEditingStyle(demo ? SyntaxConstants.SYNTAX_STYLE_JAVA : SyntaxConstants.SYNTAX_STYLE_NONE);
        editor.setLineNumbersEnabled(demo);
        text.setFont(demo ? mono(15) : font(15, false));
        var scheme = new SyntaxScheme(text.getFont());
        for (var token : scheme.getStyles()) {
            if (token == null) continue;
            token.foreground = INK;
            token.font = null;
        }
        for (int id : new int[]{Token.RESERVED_WORD, Token.RESERVED_WORD_2, Token.DATA_TYPE}) {
            scheme.getStyle(id).foreground = BLUE;
        }
        scheme.getStyle(Token.LITERAL_STRING_DOUBLE_QUOTE).foreground = GREEN;
        scheme.getStyle(Token.COMMENT_EOL).foreground = MUTED;
        scheme.getStyle(Token.LITERAL_NUMBER_DECIMAL_INT).foreground = GOLD;
        scheme.getStyle(Token.FUNCTION).foreground = ACCENT;
        text.setSyntaxScheme(scheme);
        type.setText(demo ? "JAVA" : "文本");
        type.setIcon(icon(demo ? "code" : "chat", MUTED, 16));
        text.setToolTipText(demo ? "粘贴 Java 示例代码" : "输入问题或任务");
    }

    void running(boolean value) {
        submit.setText(value ? "停止" : "运行");
        submit.setIcon(icon(value ? "stop" : "send", ON_ACCENT, 17));
        submit.setBackground(value ? RED : ACCENT);
        text.setEditable(!value);
        hint.setText(value ? "正在执行…" : "Ctrl + Enter 运行");
    }

    void put(String content) { text.setText(content); text.setCaretPosition(0); }
    String value() { return text.getText(); }
    void edit() { text.requestFocusInWindow(); }

    @Override protected void paintComponent(Graphics graphics) {
        var g = smooth(graphics);
        int w = getWidth() - 5, h = getHeight() - 6;
        g.setColor(new Color(33, 29, 86, 12));
        g.fillRoundRect(2, 5, w, h, 28, 28);
        g.setColor(SURFACE);
        g.fillRoundRect(2, 2, w, h, 28, 28);
        g.setColor(text.hasFocus() ? ACCENT : LINE);
        g.setStroke(new BasicStroke(1.35f));
        g.drawRoundRect(2, 2, w, h, 28, 28);
        g.dispose();
    }
}
