package dev.jagent.core;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.Map;

/** Validates the common JSON Schema subset used by built-ins. Handlers own semantic checks. */
final class Arguments {
    private Arguments() {}

    static void validate(JsonNode schema, JsonNode value) {
        validate(schema, value, "$", 0);
    }

    private static void validate(JsonNode schema, JsonNode value, String path, int depth) {
        if (depth > 32) throw new IllegalArgumentException("Arguments too deeply nested");
        boolean valid = switch (schema.path("type").asText("")) {
            case "object" -> value.isObject();
            case "string" -> value.isTextual();
            case "integer" -> value.isIntegralNumber();
            case "number" -> value.isNumber();
            case "boolean" -> value.isBoolean();
            case "array" -> value.isArray();
            case "null" -> value.isNull();
            default -> true;
        };
        if (!valid) throw new IllegalArgumentException("Wrong type for " + path);
        if (schema.has("enum") && !schema.get("enum").valueStream().anyMatch(value::equals)) {
            throw new IllegalArgumentException("Invalid choice for " + path);
        }
        if (value.isObject()) {
            for (var required : schema.path("required")) {
                if (!value.has(required.asText())) throw new IllegalArgumentException("Missing " + required.asText());
            }
            JsonNode properties = schema.path("properties");
            for (Map.Entry<String, JsonNode> entry : value.properties()) {
                String key = entry.getKey();
                if (properties.has(key)) {
                    validate(properties.get(key), entry.getValue(), path + "." + key, depth + 1);
                } else if (schema.path("additionalProperties").isBoolean()
                        && !schema.path("additionalProperties").asBoolean()) {
                    throw new IllegalArgumentException("Unknown argument " + key);
                }
            }
        }
        if (value.isArray() && schema.has("items")) {
            for (var item : value) validate(schema.get("items"), item, path + "[]", depth + 1);
        }
    }
}
