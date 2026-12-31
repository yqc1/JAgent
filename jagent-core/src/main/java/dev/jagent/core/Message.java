package dev.jagent.core;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import java.util.Objects;

/** One provider-independent message. A tool result refers to exactly one assistant call. */
public record Message(Role role, String text, List<Call> calls, String callId, String reasoning,
                      @JsonInclude(JsonInclude.Include.NON_EMPTY) List<String> localReferences) {
    public Message(Role role, String text, List<Call> calls, String callId, String reasoning) {
        this(role, text, calls, callId, reasoning, List.of());
    }
    public enum Role { USER, ASSISTANT, TOOL }

    public record Call(String id, String name, String arguments) {
        public Call {
            if (id == null || id.isBlank()) throw new IllegalArgumentException("Missing tool call ID");
            Objects.requireNonNull(name);
            Objects.requireNonNull(arguments);
        }
    }

    public Message {
        Objects.requireNonNull(role);
        text = Objects.requireNonNullElse(text, "");
        calls = List.copyOf(calls);
        localReferences = localReferences == null ? List.of() : List.copyOf(localReferences);
        if (role != Role.ASSISTANT && !calls.isEmpty()) throw new IllegalArgumentException("Bad tool owner");
        if ((role == Role.TOOL) != (callId != null)) throw new IllegalArgumentException("Bad tool result ID");
    }

    public static Message user(String text) {
        return new Message(Role.USER, text, List.of(), null, null);
    }

    public static Message assistant(String text) {
        return new Message(Role.ASSISTANT, text, List.of(), null, null);
    }

    public static Message tool(String id, String result) {
        return new Message(Role.TOOL, result, List.of(), id, null);
    }

    /** Avoid retaining transient provider reasoning in persisted history. */
    public Message forHistory() {
        return reasoning == null ? this : new Message(role, text, calls, callId, null, localReferences);
    }
}
