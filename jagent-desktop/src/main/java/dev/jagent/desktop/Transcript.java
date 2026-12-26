package dev.jagent.desktop;

import javax.swing.*;
import javax.swing.text.*;
import java.awt.*;
import java.util.List;
import dev.jagent.core.Message;

import static dev.jagent.desktop.Style.*;

/** Plain styled text avoids interpreting model output as HTML or executing links. */
final class Transcript extends JTextPane {
    private int streamingStart = -1;
    private String lastAnswer = "";

    Transcript() {
        setEditable(false);
        setBackground(SURFACE);
        setBorder(pad(16, 6, 20, 10));
        setForeground(INK);
        setFont(font(15, false));
    }

    private void append(String content, Color color, int size, boolean bold, boolean mono) {
        var style = new SimpleAttributeSet();
        StyleConstants.setForeground(style, color);
        StyleConstants.setBold(style, bold);
        StyleConstants.setFontFamily(style, mono ? Font.MONOSPACED : font(size, bold).getFamily());
        StyleConstants.setFontSize(style, size);
        StyleConstants.setLineSpacing(style, .28f);
        var doc = getStyledDocument();
        try {
            int off = doc.getLength();
            doc.insertString(off, content, style);
            doc.setParagraphAttributes(off, content.length(), style, false);
        } catch (BadLocationException e) {
            throw new IllegalStateException(e);
        }
    }

    void clear() {
        setText("");
        lastAnswer = "";
        streamingStart = -1;
    }

    void load(List<Message> messages) {
        clear();
        for (var message : messages) {
            if (message.role() == Message.Role.USER) question(message.text());
            if (message.role() == Message.Role.ASSISTANT && message.calls().isEmpty()) {
                begin();
                reply(message.text(), false);
            }
        }
        setCaretPosition(getDocument().getLength());
    }

    void question(String text) {
        append("你\n", MUTED, 13, true, false);
        append(text.strip() + "\n\n", INK, 15, false, text.contains("{") || text.contains(";\n"));
    }

    void begin() {
        append("JAgent\n", ACCENT, 14, true, false);
        streamingStart = getDocument().getLength();
    }

    void delta(String text) {
        if (streamingStart >= 0) {
            append(text, INK, 15, false, false);
            setCaretPosition(getDocument().getLength());
        }
    }

    void reply(String text, boolean error) {
        var doc = getDocument();
        try {
            if (streamingStart >= 0) doc.remove(streamingStart, doc.getLength() - streamingStart);
        } catch (BadLocationException e) {
            throw new IllegalStateException(e);
        }
        int anchor = doc.getLength();
        append(text.strip() + "\n\n", error ? RED : INK, 15, false, false);
        streamingStart = -1;
        if (!error) lastAnswer = text;
        setCaretPosition(anchor);
    }

    String lastAnswer() { return lastAnswer; }
}
