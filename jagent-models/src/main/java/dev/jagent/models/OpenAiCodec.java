package dev.jagent.models;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.jagent.core.*;
import java.io.IOException;
import java.util.Locale;
import java.util.function.Consumer;

final class OpenAiCodec extends ResponseCodec {
    OpenAiCodec(Consumer<String> stream) { super(stream); }

    static ObjectNode encode(Model.Request request) {
        var body = Json.object();
        var messages = body.putArray("messages");
        if (!request.system().isBlank()) messages.addObject().put("role", "system").put("content", request.system());
        for (var m : request.messages()) {
            var item = messages.addObject().put("role", m.role().name().toLowerCase(Locale.ROOT)).put("content", m.text());
            if (m.callId() != null) item.put("tool_call_id", m.callId());
            if (m.reasoning() != null) item.put("reasoning_content", m.reasoning());
            if (!m.calls().isEmpty()) {
                var calls = item.putArray("tool_calls");
                for (var call : m.calls()) {
                    calls.addObject().put("id", call.id()).put("type", "function").putObject("function")
                            .put("name", call.name()).put("arguments", call.arguments());
                }
            }
        }
        if (!request.tools().isEmpty()) {
            var tools = body.putArray("tools");
            request.tools().forEach(t -> tools.addObject().put("type", "function").putObject("function")
                    .put("name", t.name()).put("description", t.description()).set("parameters", t.schema()));
        }
        return body;
    }

    @Override void frame(JsonNode frame, boolean streaming) throws IOException {
        if (frame.hasNonNull("error")) throw new IOException("Model returned an error");
        if (frame.hasNonNull("usage")) {
            input = frame.path("usage").path("prompt_tokens").asLong(input);
            output = frame.path("usage").path("completion_tokens").asLong(output);
        }
        for (var choice : frame.path("choices")) {
            if (choice.path("index").asInt() != 0) continue;
            var data = choice.path(streaming ? "delta" : "message");
            append(data.path("content").asText(""));
            reasoning.append(data.path("reasoning_content").asText(""));
            int ordinal = 0;
            for (var call : data.path("tool_calls")) {
                var partial = calls.computeIfAbsent(call.path("index").asInt(ordinal++), i -> new Partial());
                partial.id += call.path("id").asText("");
                var fn = call.path("function");
                partial.name += fn.path("name").asText("");
                partial.args.append(fn.path("arguments").asText(""));
            }
            if (choice.hasNonNull("finish_reason")) {
                String stop = choice.get("finish_reason").asText();
                if (!"stop".equals(stop) && !"tool_calls".equals(stop)) {
                    throw new IOException("Model did not complete normally");
                }
                finished = true;
            }
        }
    }
}
