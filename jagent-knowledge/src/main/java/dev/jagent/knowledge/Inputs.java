package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.*;

final class Inputs {
    private Inputs() {}

    static void require(boolean valid, String reason) {
        if (!valid) throw new IllegalStateException(reason);
    }

    static String field(JsonNode node, String name, int limit) {
        String value = optional(node, name, limit);
        require(!value.isBlank(), "请填写 " + name);
        return value;
    }

    static String optional(JsonNode node, String name, int limit) {
        JsonNode v = node.path(name);
        if (v.isMissingNode() || v.isNull()) return "";
        require(v.isTextual() && v.textValue().length() <= limit && v.textValue().indexOf(0) == -1,
                "字段格式或长度不符 · " + name);
        return v.textValue().strip();
    }

    static List<String> strings(JsonNode node, String name, int limit, int length) {
        var values = node.path(name);
        if (values.isMissingNode()) return List.of();
        require(values.isArray() && values.size() <= limit, "请检查列表 · " + name);
        var result = new LinkedHashSet<String>();
        for (var item : values) {
            require(item.isTextual() && !item.asText().isBlank() && item.asText().length() <= length
                    && item.asText().indexOf(0) == -1, "请检查选项 · " + name);
            result.add(item.asText().strip());
        }
        return List.copyOf(result);
    }

    static long time(JsonNode node, String name, long fallback) {
        String s = optional(node, name, 48);
        if (s.isEmpty()) return fallback;
        try { return Instant.parse(s).toEpochMilli(); }
        catch (DateTimeParseException | ArithmeticException e) { throw new IllegalStateException("请填写带时区的有效时间"); }
    }

    static String hash(String text) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new AssertionError(e);
        }
    }

    static String id() { return UUID.randomUUID().toString(); }
    static JsonNode tree(Object obj) { return Json.parse(Json.write(obj)); }
    static void checkCancelled() throws InterruptedException {
        if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
    }
}
