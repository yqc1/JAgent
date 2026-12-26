package dev.jagent.models;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.jagent.core.Json;
import dev.jagent.core.Model;

import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.function.Consumer;

/** HTTP chat adapter. HTTP errors never include request headers or upstream response bodies. */
public final class ChatModel implements Model {
    public enum Protocol { OPENAI, ANTHROPIC }
    private static final int RESPONSE_LIMIT = 8 * 1024 * 1024;
    private static final HttpClient CLIENT = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NEVER).build();

    private final Protocol protocol;
    private final URI endpoint;
    private final String apiKey;
    private final String model;
    private final boolean stream;
    private final int retries;
    private final Duration timeout;
    private final ObjectNode options;

    private ChatModel(Builder b) {
        protocol = b.protocol;
        endpoint = b.endpoint;
        String host = endpoint.getHost();
        if (host == null || endpoint.getUserInfo() != null || endpoint.getFragment() != null
                || !("https".equalsIgnoreCase(endpoint.getScheme()) || ("http".equalsIgnoreCase(endpoint.getScheme())
                && Set.of("127.0.0.1", "localhost", "[::1]").contains(host)))) {
            throw new IllegalArgumentException("Use HTTPS or a loopback HTTP endpoint");
        }
        model = b.model;
        apiKey = b.key;
        stream = b.stream;
        retries = b.retries;
        timeout = b.timeout;
        options = b.options.deepCopy();
    }

    public static Builder openAI(String model) { return new Builder(Protocol.OPENAI, model); }
    public static Builder anthropic(String model) { return new Builder(Protocol.ANTHROPIC, model); }

    public static Builder deepSeek(String model) {
        return openAI(model).endpoint("https://api.deepseek.com/chat/completions")
                .option("thinking", Map.of("type", "disabled"));
    }

    @Override public Reply complete(Request request, Consumer<String> onText) throws Exception {
        ObjectNode json = protocol == Protocol.OPENAI ? OpenAiCodec.encode(request) : AnthropicCodec.encode(request);
        json.put("model", model).put("stream", stream);
        if (stream && protocol == Protocol.OPENAI) json.putObject("stream_options").put("include_usage", true);
        json.setAll(options);
        var builder = HttpRequest.newBuilder(endpoint).timeout(timeout)
                .header("Content-Type", "application/json")
                .header("Accept", stream ? "text/event-stream" : "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(Json.write(json)));
        if (protocol == Protocol.ANTHROPIC) {
            builder.header("anthropic-version", "2023-06-01").header("x-api-key", apiKey);
        } else if (!apiKey.isBlank()) {
            builder.header("Authorization", "Bearer " + apiKey);
        }
        var http = builder.build();
        for (int attempt = 0; ; attempt++) {
            var response = CLIENT.send(http, HttpResponse.BodyHandlers.ofInputStream());
            int status = response.statusCode();
            try (var input = response.body()) {
                if (status >= 200 && status < 300) {
                    var codec = protocol == Protocol.OPENAI ? new OpenAiCodec(onText) : new AnthropicCodec(onText);
                    boolean sse = response.headers().firstValue("Content-Type")
                            .map(s -> s.toLowerCase(Locale.ROOT).contains("text/event-stream")).orElse(stream);
                    return decode(input, sse, codec);
                }
                if (attempt >= retries || !Set.of(429, 502, 503, 504).contains(status)) {
                    throw new IOException("Model HTTP " + status);
                }
            }
            // Retry only responses rejected before any output, never a partial completion.
            long delay = response.headers().firstValue("Retry-After").filter(v -> v.matches("[0-9]{1,3}"))
                    .map(v -> Math.min(10_000L, 1000 * Long.parseLong(v))).orElse(250L << attempt);
            Thread.sleep(delay);
        }
    }

    private Reply decode(InputStream input, boolean sse, ResponseCodec codec) throws IOException {
        var deadline = Thread.startVirtualThread(() -> {
            try {
                Thread.sleep(timeout);
                input.close();
            } catch (InterruptedException | IOException ignored) {
                // Decoder completed or the peer already closed the connection.
            }
        });
        try {
            if (!sse) {
                byte[] body = input.readNBytes(RESPONSE_LIMIT + 1);
                if (body.length > RESPONSE_LIMIT) throw new IOException("Model response too large");
                codec.frame(Json.parse(new String(body, StandardCharsets.UTF_8)), false);
            } else {
                readEvents(input, codec);
            }
            return codec.finish();
        } finally {
            deadline.interrupt();
        }
    }

    private static void readEvents(InputStream input, ResponseCodec codec) throws IOException {
        var in = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8));
        var data = new StringBuilder();
        int received = 0;
        for (;;) {
            String line = in.readLine();
            if (line == null || line.isEmpty()) {
                if (!data.isEmpty()) {
                    String payload = data.toString().strip();
                    if (payload.equals("[DONE]")) return;
                    codec.frame(Json.parse(payload), true);
                    data.setLength(0);
                }
                if (line == null || codec.ended()) return;
            } else {
                received += line.length();
                if (received > RESPONSE_LIMIT) throw new IOException("Model response too large");
                if (line.startsWith("data:")) data.append(line.substring(5).stripLeading()).append('\n');
            }
        }
    }

    public static final class Builder {
        private final Protocol protocol;
        private final String model;
        private String key = "";
        private URI endpoint;
        private boolean stream = true;
        private Duration timeout = Duration.ofMinutes(2);
        private int retries = 2;
        private final ObjectNode options = Json.object();

        private Builder(Protocol protocol, String model) {
            this.protocol = protocol;
            if (model == null || model.isBlank()) throw new IllegalArgumentException("Specify a model");
            this.model = model;
            endpoint = URI.create(protocol == Protocol.OPENAI ? "https://api.openai.com/v1/chat/completions"
                    : "https://api.anthropic.com/v1/messages");
        }

        public Builder endpoint(String url) { endpoint = URI.create(url); return this; }
        public Builder apiKey(String key) { this.key = Objects.requireNonNull(key); return this; }
        public Builder stream(boolean enabled) { stream = enabled; return this; }

        public Builder timeout(Duration value) {
            if (value.isNegative() || value.isZero()) throw new IllegalArgumentException("Invalid timeout");
            timeout = value;
            return this;
        }

        public Builder retries(int value) {
            if (value < 0 || value > 5) throw new IllegalArgumentException("Expected 0..5 retries");
            retries = value;
            return this;
        }

        public Builder option(String name, Object value) {
            if (Set.of("model", "messages", "tools", "system", "stream").contains(name)) {
                throw new IllegalArgumentException("Reserved option");
            }
            options.set(name, Json.parse(Json.write(value)));
            return this;
        }

        public ChatModel build() { return new ChatModel(this); }
    }
}
