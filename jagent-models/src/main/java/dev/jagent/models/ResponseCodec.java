package dev.jagent.models;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Message;
import dev.jagent.core.Model;
import java.io.IOException;
import java.util.*;
import java.util.function.Consumer;

abstract class ResponseCodec {
    static final class Partial {
        String id = "";
        String name = "";
        final StringBuilder args = new StringBuilder();

        Message.Call call() {
            if (name.isBlank()) throw new IllegalArgumentException("Missing tool name");
            return new Message.Call(id, name, args.isEmpty() ? "{}" : args.toString());
        }
    }

    private final StringBuilder text = new StringBuilder();
    private final Consumer<String> stream;
    final StringBuilder reasoning = new StringBuilder();
    final SortedMap<Integer, Partial> calls = new TreeMap<>();
    long input;
    long output;
    boolean finished;

    ResponseCodec(Consumer<String> stream) {
        this.stream = stream;
    }

    void append(String delta) {
        if (delta.isEmpty()) return;
        text.append(delta);
        stream.accept(delta);
    }

    abstract void frame(JsonNode frame, boolean streaming) throws IOException;
    boolean ended() { return false; }

    Model.Reply finish() throws IOException {
        if (!finished) throw new IOException("Incomplete model response");
        if (text.isEmpty() && calls.isEmpty()) throw new IOException("Empty model response");
        var message = new Message(Message.Role.ASSISTANT, text.toString(),
                calls.values().stream().map(Partial::call).toList(), null,
                reasoning.isEmpty() ? null : reasoning.toString());
        return new Model.Reply(message, input, output);
    }
}
