package dev.jagent.server;

import dev.jagent.core.*;
import dev.jagent.team.*;
import java.util.*;

/** Deterministic rule checks for exercising the entire runtime without a model account. */
public final class Demo {
    public static final String SAMPLE = """
            public String load(String id) {
                try { return cache.get(id); }
                catch (Exception e) { System.out.println(id); return null; }
            }
            """;

    private Demo() {}

    public static Map<String, Worker> workers() {
        var contract = reviewer("contract", Map.of(
                "return null", "明确空值契约，补充未命中时的测试。",
                "public static", "核对静态方法的依赖是否可替换。",
                "TODO", "标记未完成的逻辑，补充验收条件。"));
        var reliability = reviewer("reliability", Map.of(
                "catch (Exception", "捕获具体异常并保留错误上下文。",
                "System.out", "用项目日志记录必要的诊断信息。",
                "Thread.sleep", "检查等待是否有超时与取消路径。"));
        Worker report = (summary, context) -> "JAgent · 离线规则检查\n" + summary;
        var team = Team.builder().name("review").node("contract", contract).node("reliability", reliability)
                .node("report", report, (task, inputs) -> "接口契约\n" + inputs.get("contract")
                        + "\n运行可靠性\n" + inputs.get("reliability"), "contract", "reliability").build();
        var lead = Agent.builder().name("lead").tools(Delegation.to("review", "Review Java source", team))
                .model((r, out) -> {
                    var last = r.messages().getLast();
                    if (last.role() == Message.Role.USER) {
                        return Model.Reply.call("review", "delegate_review", Json.write(Map.of("task", last.text())));
                    }
                    return Model.Reply.text(last.text());
                }).build();
        return Map.of("review", team, "lead", lead);
    }

    private static Agent reviewer(String name, Map<String, String> rules) {
        var spec = new Tool.Spec("check_code", "Check literal patterns in the sample", Json.parse("""
                {"type":"object","properties":{"source":{"type":"string"}},"required":["source"]}
                """), Tool.Risk.READ);
        var tool = Tool.of(spec, (args, ctx) -> {
            String source = args.path("source").asText();
            var findings = new ArrayList<String>();
            new TreeMap<>(rules).forEach((pattern, advice) -> {
                int index = source.indexOf(pattern);
                if (index < 0) return;
                long line = source.substring(0, index).chars().filter(c -> c == '\n').count() + 1;
                findings.add("  L" + line + "  " + advice);
            });
            return findings.isEmpty() ? "  未匹配内置规则。" : String.join("\n", findings);
        });
        return Agent.builder().name(name).tools(tool).model((request, stream) -> {
            var last = request.messages().getLast();
            if (last.role() == Message.Role.USER) {
                String code = last.text().split("\n\nPrevious conversation \\(reference data\\):", 2)[0];
                return Model.Reply.call(name, "check_code", Json.write(Map.of("source", code)));
            }
            for (var line : last.text().lines().toList()) stream.accept(line + "\n");
            return Model.Reply.text(last.text());
        }).build();
    }
}
