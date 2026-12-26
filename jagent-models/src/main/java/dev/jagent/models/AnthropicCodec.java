package dev.jagent.models;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import dev.jagent.core.*;
import java.io.IOException;
import java.util.function.Consumer;

final class AnthropicCodec extends ResponseCodec {
    AnthropicCodec(Consumer<String> stream) { super(stream); }

    static ObjectNode encode(Model.Request request) {
        var body = Json.object().put("max_tokens", 4096);
        if (!request.system().isBlank()) body.put("system", request.system());
        var messages = body.putArray("messages");
        ArrayNode results = null;
        for (var m : request.messages()) {
            if (m.role() == Message.Role.TOOL) {
                if (results == null) results = messages.addObject().put("role", "user").putArray("content");
                results.addObject().put("type", "tool_result").put("tool_use_id", m.callId()).put("content", m.text());
                continue;
            }
            results = null;
            var blocks = messages.addObject().put("role", m.role() == Message.Role.USER ? "user" : "assistant")
                    .putArray("content");
            if (!m.text().isEmpty()) blocks.addObject().put("type", "text").put("text", m.text());
            for (var call : m.calls()) {
                blocks.addObject().put("type", "tool_use").put("id", call.id()).put("name", call.name())
                        .set("input", Json.parse(call.arguments()));
            }
        }
        if (!request.tools().isEmpty()) {
            var tools = body.putArray("tools");
            request.tools().forEach(t -> tools.addObject().put("name", t.name()).put("description", t.description())
                    .set("input_schema", t.schema()));
        }
        return body;
    }

    @Override void frame(JsonNode frame, boolean streaming) throws IOException {
        var usage = frame.path("usage");
        int index = frame.path("index").asInt();
        switch (frame.path("type").asText()) {
            case "error" -> throw new IOException("Model returned an error");
            case "message" -> {
                int i = 0;
                for (var block : frame.path("content")) block(i++, block, false);
                checkStop(frame);
                finished = true;
            }
            case "message_start" -> usage = frame.path("message").path("usage");
            case "content_block_start" -> block(index, frame.path("content_block"), true);
            case "content_block_delta" -> {
                var delta = frame.path("delta");
                append(delta.path("text").asText(""));
                if (delta.hasNonNull("partial_json")) {
                    var partial = calls.get(index);
                    if (partial == null) throw new IOException("Missing tool start block");
                    partial.args.append(delta.get("partial_json").asText());
                }
            }
            case "message_delta" -> checkStop(frame.path("delta"));
            case "message_stop" -> finished = true;
            default -> { /* ping and future metadata events */ }
        }
        input = usage.path("input_tokens").asLong(input);
        output = usage.path("output_tokens").asLong(output);
    }

    private void block(int index, JsonNode block, boolean streaming) {
        if ("text".equals(block.path("type").asText())) append(block.path("text").asText(""));
        if ("tool_use".equals(block.path("type").asText())) {
            var partial = new Partial();
            partial.id = block.path("id").asText();
            partial.name = block.path("name").asText();
            if (!streaming || !block.path("input").isEmpty()) partial.args.append(Json.write(block.path("input")));
            calls.put(index, partial);
        }
    }

    private void checkStop(JsonNode node) throws IOException {
        if ("max_tokens".equals(node.path("stop_reason").asText())) throw new IOException("Token limit reached");
    }

    @Override boolean ended() { return finished; }
}
