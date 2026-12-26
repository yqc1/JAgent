package dev.jagent.core;

import java.util.List;
import java.util.Objects;
import java.util.function.Consumer;

/** Adapter boundary for streaming and non-streaming chat models. Implementations must be thread-safe. */
@FunctionalInterface
public interface Model {
    Reply complete(Request request, Consumer<String> onText) throws Exception;

    record Request(String system, List<Message> messages, List<Tool.Spec> tools) {
        public Request {
            system = Objects.requireNonNullElse(system, "");
            messages = List.copyOf(messages);
            tools = List.copyOf(tools);
        }
    }

    record Reply(Message message, long inputTokens, long outputTokens) {
        public Reply {
            if (message.role() != Message.Role.ASSISTANT) throw new IllegalArgumentException("Expected assistant");
            if (inputTokens < 0 || outputTokens < 0) throw new IllegalArgumentException("Negative usage");
        }

        public static Reply text(String text) {
            return new Reply(Message.assistant(text), 0, 0);
        }

        public static Reply call(String id, String name, String arguments) {
            var call = new Message.Call(id, name, arguments);
            return new Reply(new Message(Message.Role.ASSISTANT, "", List.of(call), null, null), 0, 0);
        }
    }
}
