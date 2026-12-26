package dev.jagent.mcp;

import dev.jagent.core.Json;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** Runs in a separate JVM. Validates startup ordering and sends its own ping between requests. */
public final class McpFixture {
    public static void main(String[] args) throws Exception {
        var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        boolean ready = false;
        boolean pinged = false;
        for (String line; (line = in.readLine()) != null;) {
            var request = Json.parse(line);
            if (request.has("result") && request.path("id").asInt() == 99) { pinged = true; continue; }
            var response = Json.object().put("jsonrpc", "2.0");
            response.set("id", request.path("id"));
            var result = response.putObject("result");
            switch (request.path("method").asText()) {
                case "initialize" -> {
                    result.put("protocolVersion", args[0].equals("bad") ? "unknown" : "2025-06-18");
                    result.putObject("capabilities").putObject("tools");
                }
                case "notifications/initialized" -> {
                    ready = true;
                    System.out.println("{\"jsonrpc\":\"2.0\",\"method\":\"ping\",\"id\":99}");
                    continue;
                }
                case "tools/list" -> {
                    if (!ready) throw new IOException();
                    var item = result.putArray("tools").addObject();
                    if (request.path("params").has("cursor")) item.put("name", "second");
                    else {
                        item.put("name", "dev.echo");
                        result.put("nextCursor", "page2");
                    }
                    item.putObject("inputSchema").put("type", "object");
                }
                case "tools/call" -> {
                    if (!pinged) throw new IOException();
                    if (request.at("/params/name").asText().equals("second")) result.put("isError", true);
                    result.putArray("content").addObject().put("type", "text").put("text",
                            request.at("/params/arguments/msg").asText());
                }
                default -> throw new IOException("unexpected call");
            }
            System.out.println(Json.write(response));
        }
    }
}
