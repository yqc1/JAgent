package dev.jagent.desktop;

import javax.swing.*;
import javax.swing.filechooser.FileNameExtensionFilter;
import java.awt.*;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.function.Consumer;
import static dev.jagent.desktop.Style.*;

final class ConnectionDialog {
    record Settings(String provider, String model, String endpoint, String key) {
        @Override public String toString() { return provider + "/" + model; }
    }

    private ConnectionDialog() {}

    static void file(Component parent, Consumer<Path> open) {
        var chooser = new JFileChooser();
        chooser.setDialogTitle("选择可信的 JAgent 配置");
        chooser.setFileFilter(new FileNameExtensionFilter("JAgent 配置文件 (*.json)", "json"));
        if (chooser.showOpenDialog(parent) != JFileChooser.APPROVE_OPTION) return;
        var file = chooser.getSelectedFile().toPath();
        if (JOptionPane.showConfirmDialog(parent,
                "配置可以启动 MCP 程序、指定工作区并访问模型服务。\n请确认文件来自可信来源。\n\n" + file,
                "加载配置", JOptionPane.OK_CANCEL_OPTION, JOptionPane.WARNING_MESSAGE) == JOptionPane.OK_OPTION) {
            open.accept(file);
        }
    }

    static void show(Component parent, Consumer<Settings> apply, Runnable demo) {
        var body = column();
        var protocol = new JComboBox<>(new String[]{"DeepSeek", "OpenAI", "Anthropic", "OpenAI 兼容 / 本地"});
        var model = new JTextField("deepseek-flash", 30);
        var endpoint = new JTextField(30);
        var key = new JPasswordField(30);
        endpoint.putClientProperty("JTextField.placeholderText", "留空使用供应商默认接口");
        key.putClientProperty("JTextField.placeholderText", "只在本次连接中使用");
        protocol.addActionListener(e -> {
            int idx = protocol.getSelectedIndex();
            model.setText(idx == 0 ? "deepseek-flash" : idx == 3 ? "local" : "");
            endpoint.setText(idx == 3 ? "http://127.0.0.1:8080/v1/chat/completions" : "");
            key.setText("");
        });
        row(body, "供应商", protocol);
        row(body, "模型 ID", model);
        row(body, "完整接口地址", endpoint);
        row(body, "API 密钥", key);
        body.add(label("首次运行时请求模型。手动连接的会话只保留在内存中。", 12, MUTED, false));
        var choices = new Object[]{"使用此模型", "切换离线演示", "取消"};
        for (;;) {
            int result = JOptionPane.showOptionDialog(parent, body, "模型设置", JOptionPane.DEFAULT_OPTION,
                    JOptionPane.PLAIN_MESSAGE, null, choices, choices[0]);
            if (result == 1) demo.run();
            if (result != 0) return;
            if (model.getText().isBlank()) {
                JOptionPane.showMessageDialog(parent, "请填写模型 ID。");
                continue;
            }
            var providers = new String[]{"deepseek", "openai", "anthropic", "compatible"};
            char[] chars = key.getPassword();
            var values = new Settings(providers[protocol.getSelectedIndex()], model.getText().strip(),
                    endpoint.getText().strip(), new String(chars).strip());
            Arrays.fill(chars, '\0');
            key.setText("");
            apply.accept(values);
            return;
        }
    }

    private static void row(JPanel panel, String name, JComponent value) {
        panel.add(label(name, 13, INK, true));
        panel.add(Box.createVerticalStrut(5));
        value.setAlignmentX(Component.LEFT_ALIGNMENT);
        value.setPreferredSize(new Dimension(370, 35));
        panel.add(value);
        panel.add(Box.createVerticalStrut(13));
    }
}
