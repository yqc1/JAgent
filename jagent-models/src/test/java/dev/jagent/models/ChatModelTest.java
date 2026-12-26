package dev.jagent.models;

import com.sun.net.httpserver.HttpServer;
import dev.jagent.core.*;
import org.junit.jupiter.api.*;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

@Timeout(12)
class ChatModelTest {
    private record Response(int status, String type, String body) {}
    private final Queue<Response> responses = new java.util.concurrent.ConcurrentLinkedQueue<>();
    private final List<String> bodies = new CopyOnWriteArrayList<>();
    private final List<String> auth = new CopyOnWriteArrayList<>();
    private HttpServer server;
    private String url;

    @BeforeEach void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            try (exchange) {
                bodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                var headers = exchange.getRequestHeaders();
                auth.add(headers.getFirst("x-api-key") + ":" + headers.getFirst("Authorization"));
                var response = responses.remove();
                exchange.getResponseHeaders().set("Content-Type", response.type());
                exchange.getResponseHeaders().set("Retry-After", "0");
                exchange.sendResponseHeaders(response.status(), 0);
                exchange.getResponseBody().write(response.body().getBytes(StandardCharsets.UTF_8));
            }
        });
        server.start();
        url = "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @AfterEach void stop() { server.stop(0); }

    private void sse(String frames) {
        responses.add(new Response(200, "text/event-stream; charset=utf-8", frames));
    }

    @Test void generationControlsReachTheChosenProtocol() throws Exception {
        var request = new Model.Request("system", List.of(Message.user("hello")), List.of());
        for (var provider : List.of("openai", "deepseek", "compatible", "anthropic")) {
            boolean reasoning = provider.equals("deepseek");
            var body = provider.equals("anthropic")
                    ? "{\"type\":\"message\",\"content\":[{\"type\":\"text\",\"text\":\"yes\"}],\"stop_reason\":\"end_turn\"}"
                    : "{\"choices\":[{\"message\":{\"content\":\"yes\"},\"finish_reason\":\"stop\"}]}";
            responses.add(new Response(200, "application/json", body));
            var model = Models.create(provider, "demo", url, "local-test", false, 0.3, 240, reasoning ? true : null);
            assertEquals("yes", model.complete(request, text -> {}).message().text());
            var json = Json.parse(bodies.getLast());
            assertEquals(0.3, json.path("temperature").doubleValue());
            assertEquals(240, json.path(provider.equals("openai") ? "max_completion_tokens" : "max_tokens").asInt());
            assertEquals(reasoning, json.has("thinking"));
            if (reasoning) assertEquals("enabled", json.at("/thinking/type").asText());
        }
    }

    @Test void invalidGenerationControlsAreRejectedLocally() {
        assertThrows(IllegalArgumentException.class, () -> Models.create("openai","m",url,null,true,Double.NaN,null,null));
        assertThrows(IllegalArgumentException.class, () -> Models.create("anthropic","m",url,null,true,1.1,null,null));
        assertThrows(IllegalArgumentException.class, () -> Models.create("compatible","m",url,null,true,null,0,null));
        assertThrows(IllegalArgumentException.class, () -> Models.create("compatible","m",url,null,true,null,null,true));
        assertTrue(bodies.isEmpty());
    }

    private static Tool lookup() {
        return Tool.of(new Tool.Spec("lookup", "weather", Json.parse("{\"type\":\"object\"}"), Tool.Risk.READ),
                (args, c) -> "weather " + args.path("city").asText());
    }

    @Test void streamsSplitToolArgsAndUsageAndPreservesTransientFields() throws Exception {
        sse("""
                : ping

                data: {"choices":[{"delta":{"reasoning_content":"private","tool_calls":[{"index":0,"id":"id1","function":{"name":"lookup","arguments":"{\\\"city\\\":"}}]}}]}

                data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\\"杭州\\\"}"}}]},"finish_reason":"tool_calls"}]}

                data: {"choices":[],"usage":{"prompt_tokens":9,"completion_tokens":5}}

                data: [DONE]

                """);
        sse("""
                data: {"choices":[{"delta":{"content":"天"}}]}

                data: {"choices":[{"delta":{"content":"晴"},"finish_reason":"stop"}],"usage":{"prompt_tokens":15,"completion_tokens":2}}

                data: [DONE]

                """);
        var model = ChatModel.deepSeek("sample").endpoint(url).apiKey("test").build();
        var store = new MemorySessions();
        var result = Agent.builder().model(model).tools(lookup()).build()
                .run("weather", RunOptions.defaults().withSession(store, "a"));
        assertEquals("天晴", result.requireText());
        assertEquals("null:Bearer test", auth.getFirst());
        assertEquals(new RunResult.Usage(2, 1, 24, 7), result.usage());
        var request = Json.parse(bodies.getLast());
        assertEquals("private", request.at("/messages/1/reasoning_content").asText());
        assertEquals("weather 杭州", request.at("/messages/2/content").asText());
        assertFalse(Json.write(store.get("a")).contains("private"));
    }

    @Test void anthropicStreamingToolRoundTrip() {
        sse("""
                data: {"type":"message_start","message":{"usage":{"input_tokens":8}}}

                data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"A","name":"lookup","input":{}}}

                data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\\"city\\\":\\\"Paris\\\"}"}}

                data: {"type":"message_delta","usage":{"output_tokens":3},"delta":{"stop_reason":"tool_use"}}

                data: {"type":"message_stop"}

                """);
        sse("""
                data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"cloudy"}}

                data: {"type":"message_stop"}

                """);
        var agent = Agent.builder().model(ChatModel.anthropic("sample").endpoint(url).apiKey("key").build())
                .instructions("system").tools(lookup()).build();
        var result = agent.run("weather");
        assertEquals("cloudy", result.requireText());
        assertEquals(8, result.usage().inputTokens());
        assertEquals("key:null", auth.getFirst());
        assertEquals("weather Paris", Json.parse(bodies.getLast()).at("/messages/2/content/0/content").asText());
    }

    @Test void neverExecutesIncompleteToolOrRetriesAfterPartialResponse() {
        sse("""
                data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"z","function":{"name":"lookup","arguments":"{}"}}]}}]}

                """);
        var model = ChatModel.openAI("sample").endpoint(url).build();
        var result = Agent.builder().model(model).tools(lookup()).build().run("weather");
        assertEquals(RunResult.Status.FAILED, result.status());
        assertEquals(0, result.usage().toolCalls());
        assertEquals(1, bodies.size());
    }

    @Test void retriesThrottledRequestAndHandlesNonStreaming() {
        responses.add(new Response(429, "application/json", "{}"));
        responses.add(new Response(200, "application/json",
                "{\"choices\":[{\"message\":{\"content\":\"ok\"},\"finish_reason\":\"stop\"}]}"));
        var model = ChatModel.openAI("sample").endpoint(url).stream(false).build();
        assertEquals("ok", Agent.builder().model(model).build().run("hi").requireText());
        assertEquals(2, bodies.size());
        assertFalse(Json.parse(bodies.getFirst()).path("stream").asBoolean());
    }

    @Test void redactsErrorsAndRejectsRemotePlaintext() {
        responses.add(new Response(401, "application/json", "secret-key"));
        var model = ChatModel.openAI("sample").endpoint(url).apiKey("secret-key").build();
        assertEquals("Model HTTP 401", Agent.builder().model(model).build().run("hi").error());
        assertThrows(IllegalArgumentException.class, () -> ChatModel.openAI("sample").endpoint("http://example.com").build());
    }
}
