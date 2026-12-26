package dev.jagent.core;

import java.util.Objects;
import java.util.function.Consumer;

public record RunOptions(Limits limits, Policy policy, SessionStore sessions, String sessionId,
                         Consumer<RunEvent> listener) {
    public RunOptions {
        Objects.requireNonNull(limits);
        Objects.requireNonNull(policy);
        Objects.requireNonNull(listener);
        if ((sessions == null) != (sessionId == null)) throw new IllegalArgumentException("Missing session settings");
        if (sessionId != null) Names.check(sessionId);
    }

    public static RunOptions defaults() {
        return new RunOptions(Limits.defaults(), Policy.readOnly(), null, null, e -> {});
    }

    public RunOptions withSession(SessionStore store, String id) {
        return new RunOptions(limits, policy, store, id, listener);
    }

    public RunOptions withPolicy(Policy value) {
        return new RunOptions(limits, value, sessions, sessionId, listener);
    }

    public RunOptions withLimits(Limits value) {
        return new RunOptions(value, policy, sessions, sessionId, listener);
    }

    public RunOptions onEvent(Consumer<RunEvent> sink) {
        return new RunOptions(limits, policy, sessions, sessionId, sink);
    }
}
