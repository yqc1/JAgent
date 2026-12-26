package dev.jagent.mcp;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.jagent.core.*;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

/** MCP stdio client for trusted local servers. Close the client when the owning application stops. */
public final class McpClient implements AutoCloseable, AgentPlugin {
    private static final List<String> VERSIONS = List.of("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05");
    private static final Set<String> ENV = Set.of("PATH", "HOME", "USERPROFILE", "JAVA_HOME", "SYSTEMROOT",
            "WINDIR", "COMSPEC", "TEMP", "TMP", "LANG", "PATHEXT");
    private final Process process;
    private final BufferedWriter writer;
    private final Duration timeout;
    private final AtomicLong counter = new AtomicLong();
    private final ConcurrentMap<Long, CompletableFuture<JsonNode>> replies = new ConcurrentHashMap<>();
    private final AtomicBoolean closed = new AtomicBoolean();
    private volatile IOException failure;
    private final String prefix;
    private volatile List<Tool> tools = List.of();

    public static McpClient start(String name, List<String> command, Path cwd) throws Exception {
        return start(name, command, cwd, Map.of(), Duration.ofSeconds(30));
    }

    public static McpClient start(String name, List<String> command, Path cwd,
                                  Map<String, String> variables, Duration timeout) throws Exception {
        Names.check(name);
        if (timeout.isZero() || timeout.isNegative()) throw new IllegalArgumentException("Invalid timeout");
        var builder = new ProcessBuilder(List.copyOf(command)).directory(cwd.toFile())
                .redirectError(ProcessBuilder.Redirect.DISCARD);
        builder.environment().keySet().removeIf(k -> !ENV.contains(k.toUpperCase(Locale.ROOT)));
        builder.environment().putAll(variables);
        var client = new McpClient(name, builder.start(), timeout);
        try {
            client.initialize();
            return client;
        } catch (Exception e) {
            client.close();
            throw e;
        }
    }

    private McpClient(String name, Process process, Duration timeout) {
        this.prefix = name + "_";
        this.process = process;
        this.timeout = timeout;
        this.writer = process.outputWriter(StandardCharsets.UTF_8);
        Thread.ofVirtual().name("mcp-" + name).start(this::read);
    }

    private void initialize() throws Exception {
        var params = Json.object().put("protocolVersion", VERSIONS.getFirst());
        params.putObject("clientInfo").put("name", "JAgent").put("version", "0.1.0");
        params.putObject("capabilities");
        var greeting = request("initialize", params);
        if (!VERSIONS.contains(greeting.path("protocolVersion").asText())) {
            throw new IOException("Unsupported MCP protocol version");
        }
        if (!greeting.path("capabilities").has("tools")) throw new IOException("MCP server has no tools capability");
        notifyServer("notifications/initialized", Json.object());
        refresh();
    }

    public synchronized void refresh() throws Exception {
        var all = new LinkedHashMap<String, Tool>();
        var params = Json.object();
        var seen = new HashSet<String>();
        while (true) {
            var page = request("tools/list", params);
            if (!page.path("tools").isArray()) throw new IOException("Invalid tools/list response");
            for (var entry : page.get("tools")) {
                String remote = entry.path("name").asText();
                if (remote.isBlank()) throw new IOException("Unnamed MCP tool");
                String key = Names.check(prefix + remote.replaceAll("[^A-Za-z0-9_-]", "_"));
                var schema = entry.path("inputSchema");
                var spec = new Tool.Spec(key, entry.path("description").asText(remote), schema, Tool.Risk.EXTERNAL);
                var tool = Tool.of(spec, (args, context) -> {
                    context.check();
                    var call = Json.object().put("name", remote);
                    call.set("arguments", args);
                    var result = request("tools/call", call);
                    if (result.path("isError").asBoolean()) throw new IOException("MCP tool reported an error");
                    if (result.has("structuredContent")) return Json.write(result.get("structuredContent"));
                    var text = new StringJoiner("\n");
                    for (var block : result.path("content")) {
                        if ("text".equals(block.path("type").asText())) text.add(block.path("text").asText());
                    }
                    return text.toString();
                });
                if (all.putIfAbsent(key, tool) != null) throw new IOException("Duplicate MCP tool: " + key);
            }
            String cursor = page.path("nextCursor").asText("");
            if (cursor.isEmpty()) break;
            if (seen.size() >= 100 || !seen.add(cursor)) throw new IOException("Invalid MCP pagination");
            params.put("cursor", cursor);
        }
        tools = List.copyOf(all.values());
    }

    public List<Tool> tools() { return tools; }

    @Override public void install(Agent.Builder builder) { builder.tools(tools); }

    private JsonNode request(String method, ObjectNode params) throws Exception {
        long id = counter.incrementAndGet();
        var future = new CompletableFuture<JsonNode>();
        replies.put(id, future);
        try {
            var message = Json.object().put("jsonrpc", "2.0").put("id", id).put("method", method);
            message.set("params", params);
            send(message);
            var response = future.get(timeout.toMillis(), TimeUnit.MILLISECONDS);
            if (response.has("error")) throw new IOException("MCP " + method + " failed with code "
                    + response.path("error").path("code").asInt());
            if (!response.has("result")) throw new IOException("Missing MCP result");
            return response.get("result");
        } catch (TimeoutException | InterruptedException e) {
            if (!method.equals("initialize")) {
                try {
                    notifyServer("notifications/cancelled", Json.object().put("requestId", id));
                } catch (IOException ignored) { }
            }
            throw e;
        } finally {
            replies.remove(id);
        }
    }

    private void notifyServer(String method, ObjectNode params) throws IOException {
        var message = Json.object().put("jsonrpc", "2.0").put("method", method);
        message.set("params", params);
        send(message);
    }

    private void send(ObjectNode message) throws IOException {
        synchronized (writer) {
            if (closed.get()) throw new IOException("MCP client closed");
            if (failure != null) throw failure;
            writer.write(Json.write(message));
            writer.write('\n');
            writer.flush();
        }
    }

    private void read() {
        try (var reader = process.inputReader(StandardCharsets.UTF_8)) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.isBlank()) continue;
                if (line.length() > 4_000_000) throw new IOException("Oversized MCP frame");
                var message = Json.parse(line);
                if (!"2.0".equals(message.path("jsonrpc").asText())) throw new IOException("Invalid JSON-RPC frame");
                if (message.has("method")) {
                    if (message.has("id")) respond(message);
                    continue;
                }
                if (!message.path("id").isIntegralNumber()) continue;
                var future = replies.get(message.path("id").longValue());
                if (future != null) future.complete(message);
            }
        } catch (Exception e) {
            failure = new IOException("MCP transport failed", e);
        } finally {
            if (failure == null) failure = new IOException("MCP server disconnected");
            replies.values().forEach(f -> f.completeExceptionally(failure));
        }
    }

    private void respond(JsonNode request) throws IOException {
        var response = Json.object().put("jsonrpc", "2.0");
        response.set("id", request.get("id"));
        if ("ping".equals(request.path("method").asText())) response.putObject("result");
        else response.putObject("error").put("code", -32601).put("message", "Unsupported method");
        send(response);
    }

    @Override public void close() {
        if (!closed.compareAndSet(false, true)) return;
        replies.values().forEach(f -> f.completeExceptionally(new IOException("MCP client closed")));
        try {
            writer.close();
            process.waitFor(1, TimeUnit.SECONDS);
        } catch (IOException ignored) {
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            process.descendants().forEach(ProcessHandle::destroyForcibly);
            if (process.isAlive()) process.destroyForcibly();
        }
    }
}
