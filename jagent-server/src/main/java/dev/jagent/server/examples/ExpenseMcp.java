package dev.jagent.server.examples;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;
import java.io.*;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;

/** Standalone stdio server used by the local practice workspace. It only sums supplied amounts. */
public final class ExpenseMcp {
    private ExpenseMcp() {}
    private static final String VERSION = "2025-06-18";
    private static final JsonNode SCHEMA = Json.parse("""
            {"type":"object","additionalProperties":false,"required":["amounts"],
             "properties":{"amounts":{"type":"array","minItems":1,"maxItems":100,
               "items":{"type":"string"},"description":"逐笔金额，单位元，例如 12.50。每项为字符串。"}}}
            """);

    public static void main(String[] args) throws IOException {
        var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        var out = new PrintWriter(System.out, true, StandardCharsets.UTF_8);
        boolean initialized = false;
        boolean ready = false;
        for (String line; (line = in.readLine()) != null;) {
            if (line.length() > 65536) return;
            JsonNode message;
            try { message = Json.parse(line); }
            catch (IllegalArgumentException e) { continue; }
            if (!message.path("jsonrpc").asText().equals("2.0")) continue;
            String method = message.path("method").asText();
            if (!message.has("id")) {
                if ("notifications/initialized".equals(method)) ready = initialized;
                continue;
            }
            var response = Json.object().put("jsonrpc", "2.0");
            response.set("id", message.get("id"));
            if ("initialize".equals(method)) {
                initialized = true;
                ready = false;
                var result = response.putObject("result").put("protocolVersion", VERSION);
                result.putObject("serverInfo").put("name", "jagent-expense").put("version", "1.0");
                result.putObject("capabilities").putObject("tools");
            } else if ("ping".equals(method)) {
                response.putObject("result");
            } else if (ready && "tools/list".equals(method)) {
                response.putObject("result").putArray("tools").addObject().put("name", "total")
                        .put("description", "精确合计一组人民币金额，返回笔数与总额，不接收文件路径。")
                        .set("inputSchema", SCHEMA);
            } else if (ready && "tools/call".equals(method) && "total".equals(message.at("/params/name").asText())) {
                var result = response.putObject("result");
                try {
                    var total = calculate(message.at("/params/arguments/amounts"));
                    result.set("structuredContent", total);
                    result.putArray("content").addObject().put("type", "text").put("text", Json.write(total));
                } catch (IllegalArgumentException bad) {
                    result.put("isError", true).putArray("content").addObject()
                            .put("type", "text").put("text", "请提供 1 到 100 个非负金额，最多两位小数。");
                }
            } else {
                response.putObject("error").put("code", -32601).put("message", "Unsupported request");
            }
            out.println(Json.write(response));
            if (out.checkError()) return;
        }
    }

    static JsonNode calculate(JsonNode amounts) {
        if (!amounts.isArray() || amounts.isEmpty() || amounts.size() > 100) throw new IllegalArgumentException();
        BigDecimal sum = BigDecimal.ZERO;
        for (var amount : amounts) {
            if (!amount.isTextual() || !amount.textValue().matches("[0-9]{1,10}(?:\\.[0-9]{1,2})?"))
                throw new IllegalArgumentException();
            sum = sum.add(new BigDecimal(amount.textValue()));
        }
        return Json.object().put("currency", "CNY").put("count", amounts.size())
                .put("total", sum.setScale(2).toPlainString());
    }
}
