package dev.jagent.models;

import java.util.Locale;

/** Shared provider selection for Spring and the standalone backend. URL is the complete endpoint. */
public final class Models {
    private Models() {}

    public static ChatModel create(String provider, String model, String endpoint, String key, boolean stream) {
        return create(provider, model, endpoint, key, stream, null, null, null);
    }

    /** Optional generation controls. Empty values leave the provider defaults untouched. */
    public static ChatModel create(String provider, String model, String endpoint, String key, boolean stream,
                                   Double temperature, Integer maxTokens, Boolean thinking) {
        String protocol = provider.toLowerCase(Locale.ROOT);
        var builder = switch (protocol) {
            case "openai", "compatible" -> ChatModel.openAI(model);
            case "anthropic" -> ChatModel.anthropic(model);
            case "deepseek" -> ChatModel.deepSeek(model);
            default -> throw new IllegalArgumentException("Unknown model provider: " + provider);
        };
        if (endpoint != null && !endpoint.isBlank()) builder.endpoint(endpoint);
        if (key != null) builder.apiKey(key);
        if (temperature != null) {
            double ceiling = protocol.equals("anthropic") ? 1.0 : 2.0;
            if (!Double.isFinite(temperature) || temperature < 0 || temperature > ceiling)
                throw new IllegalArgumentException("Temperature out of range");
            builder.option("temperature", temperature);
        }
        if (maxTokens != null) {
            if (maxTokens < 1) throw new IllegalArgumentException("Expected a positive output token limit");
            builder.option(protocol.equals("openai") ? "max_completion_tokens" : "max_tokens", maxTokens);
        }
        if (thinking != null) {
            if (!protocol.equals("deepseek")) throw new IllegalArgumentException("Thinking requires the DeepSeek provider");
            builder.option("thinking", java.util.Map.of("type", thinking ? "enabled" : "disabled"));
        }
        return builder.stream(stream).build();
    }
}
