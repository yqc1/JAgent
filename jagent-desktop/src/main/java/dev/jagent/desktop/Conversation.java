package dev.jagent.desktop;

import dev.jagent.core.*;
import dev.jagent.server.*;
import javax.swing.*;
import java.awt.*;
import java.awt.datatransfer.StringSelection;
import java.util.List;
import static dev.jagent.desktop.Style.*;

final class Conversation extends JPanel {
    private final JPanel cards = panel(new CardLayout());
    private final Transcript transcript = new Transcript();
    private final JButton copy = button("复制回答", "copy", false);
    private final JLabel footer = label("", 12, MUTED, false);
    private final Composer composer;
    private final JPanel bottom = panel(new BorderLayout(0, 9));
    private final JLabel heading = label("", 25, INK, true);
    private final JLabel note = label("", 14, MUTED, false);
    private final JPanel examples = panel(new FlowLayout(FlowLayout.CENTER, 8, 0));
    private final JButton sample = button("填入示例", "code", false);
    private boolean demo;

    Conversation(Runnable submit) {
        super(new BorderLayout());
        setBorder(pad(0, 32, 17, 32));
        composer = new Composer(submit);
        var hero = panel(new GridBagLayout());
        var c = new GridBagConstraints();
        c.gridx = 0;
        c.gridy = 0;
        c.fill = GridBagConstraints.HORIZONTAL;
        c.weightx = 1;
        hero.add(new WelcomeArt(), c);
        c.gridy++;
        c.insets = new Insets(10, 0, 9, 0);
        heading.setHorizontalAlignment(SwingConstants.CENTER);
        hero.add(heading, c);
        c.gridy++;
        c.insets = new Insets(0, 0, 20, 0);
        note.setHorizontalAlignment(SwingConstants.CENTER);
        hero.add(note, c);
        addExample("空值与异常", Demo.SAMPLE);
        addExample("线程等待", "public void poll() throws InterruptedException {\n    Thread.sleep(3000);\n    refresh();\n}");
        addExample("未完成逻辑", "public static int size() {\n    // TODO handle empty input\n    return 0;\n}");
        c.gridy++;
        hero.add(examples, c);
        cards.add(hero, "welcome");
        cards.add(scroll(transcript), "transcript");
        add(cards);

        var options = panel(new BorderLayout());
        sample.addActionListener(e -> fill(Demo.SAMPLE));
        options.add(sample, BorderLayout.WEST);
        copy.addActionListener(e -> {
            Toolkit.getDefaultToolkit().getSystemClipboard().setContents(new StringSelection(transcript.lastAnswer()), null);
            copy.setText("已复制");
            var timer = new Timer(1400, ignored -> copy.setText("复制回答"));
            timer.setRepeats(false);
            timer.start();
        });
        options.add(copy, BorderLayout.EAST);
        bottom.add(options, BorderLayout.NORTH);
        bottom.add(composer);
        footer.setHorizontalAlignment(SwingConstants.CENTER);
        bottom.add(footer, BorderLayout.SOUTH);
        add(bottom, BorderLayout.SOUTH);
    }

    private void addExample(String label, String source) {
        var b = button(label, null, false);
        b.setFont(font(13, false));
        b.setForeground(ACCENT);
        b.setBackground(TINT);
        b.putClientProperty("JButton.buttonType", "roundRect");
        b.putClientProperty("JComponent.outline", TINT);
        b.putClientProperty("FlatLaf.style", "borderWidth: 0; focusWidth: 0");
        b.setMargin(new Insets(5, 12, 5, 12));
        b.addActionListener(e -> fill(source));
        examples.add(b);
    }

    void intro(boolean offline, String worker) {
        demo = offline;
        boolean lead = worker.equals("lead");
        heading.setText(demo ? lead ? "试试让主 Agent 分派任务" : "从一次代码审查开始" : "准备好开始协作了");
        note.setText(demo ? "运行下方的 Java 示例，或替换成自己的代码。" : "输入任务后，所选角色将通过当前模型处理。");
        examples.setVisible(demo);
        composer.mode(demo);
        footer.setText(demo ? "离线演示使用本地规则，不会调用云端模型。" : "仅提交可以分享给当前模型的内容。");
    }

    void history(List<Message> messages) {
        transcript.load(messages);
        boolean empty = messages.isEmpty();
        ((CardLayout) cards.getLayout()).show(cards, empty ? "welcome" : "transcript");
        composer.put(empty && demo ? Demo.SAMPLE : "");
        sample.setVisible(!empty && demo);
        copy.setVisible(!empty && !transcript.lastAnswer().isEmpty());
    }

    void fill(String text) { composer.put(text); composer.edit(); }
    void edit() { composer.edit(); }
    String task() { return composer.value(); }

    void begin(String task) {
        ((CardLayout) cards.getLayout()).show(cards, "transcript");
        composer.running(true);
        composer.put("");
        sample.setVisible(false);
        copy.setVisible(false);
        transcript.question(task);
        transcript.begin();
    }

    void delta(String text) { transcript.delta(text); }

    void end(RunResult result, String original) {
        boolean success = result.status() == RunResult.Status.SUCCEEDED;
        String message = switch (result.status()) {
            case SUCCEEDED -> result.text();
            case CANCELLED -> "本次任务已取消。";
            case TIMED_OUT -> "任务超时，已停止。";
            case LIMIT_REACHED -> "本次任务达到用量限制。";
            case FAILED -> "未能完成任务。 " + result.error();
        };
        transcript.reply(message, !success);
        if (!success) composer.put(original);
        composer.running(false);
        copy.setVisible(success);
        sample.setVisible(demo);
    }

    String text() { return transcript.getText(); }
}
