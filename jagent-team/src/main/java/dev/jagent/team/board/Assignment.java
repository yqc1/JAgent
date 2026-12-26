package dev.jagent.team.board;

import java.util.*;

/** An immutable request. The library validates every capability again at dispatch time. */
public record Assignment(String title, String goal, String agent, String model, List<String> tools,
                         List<String> skills, String prompt, List<String> context, List<String> deps,
                         String channel, List<String> recipients, String reviewer, String format,
                         int maxCalls, int deadline, String onError) {
    public Assignment {
        title = text(title, 80);
        goal = text(goal, 8000);
        prompt = text(prompt, 16000);
        agent = text(agent, 64);
        model = text(model, 80);
        tools = list(tools);
        skills = list(skills);
        context = list(context);
        deps = list(deps);
        recipients = list(recipients);
        reviewer = text(reviewer, 64);
        channel = option(channel, "team", "lead", "limited");
        if (channel.equals("limited") == recipients.isEmpty()) throw new IllegalArgumentException("通信范围不完整");
        format = option(format, "summary", "table", "markdown", "json");
        onError = option(onError, "pause", "retry", "notify");
        if (maxCalls < 0 || maxCalls > 256 || deadline < 1 || deadline > 120) {
            throw new IllegalArgumentException("执行预算超出范围");
        }
    }

    private static String option(String value, String... options) {
        if (!Arrays.asList(options).contains(value)) throw new IllegalArgumentException("选项无效");
        return value;
    }

    static String text(String value, int max) {
        if (value == null || value.isBlank() || value.length() > max) throw new IllegalArgumentException("文本为空或过长");
        return value.strip();
    }

    private static List<String> list(List<String> input) {
        if (input == null || input.size() > 128 || new HashSet<>(input).size() != input.size()) {
            throw new IllegalArgumentException("列表参数无效");
        }
        return input.stream().map(v -> text(v, 128)).toList();
    }
}
