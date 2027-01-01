package dev.jagent.core;

import java.util.Objects;
import java.util.function.Consumer;

public record RunOptions(Limits limits, Policy policy, SessionStore sessions, String sessionId,
                         Consumer<RunEvent> listener, String receiptWorker) {
    public RunOptions(Limits limits, Policy policy, SessionStore sessions, String sessionId,
                      Consumer<RunEvent> listener) {
        this(limits, policy, sessions, sessionId, listener, null);
    }

    public RunOptions {
        Objects.requireNonNull(limits);
        Objects.requireNonNull(policy);
        Objects.requireNonNull(listener);
        if ((sessions == null) != (sessionId == null)) throw new IllegalArgumentException("Missing session settings");
        if (sessionId != null) Names.check(sessionId);
        if (receiptWorker != null && (sessionId == null || receiptWorker.isBlank()))
            throw new IllegalArgumentException("A public worker name requires a session");
    }

    public static RunOptions defaults() {
        return new RunOptions(Limits.defaults(), Policy.readOnly(), null, null, e -> {});
    }

    public RunOptions withSession(SessionStore store, String id) {
        return new RunOptions(limits, policy, store, id, listener);
    }

    /** Bind a host's public worker name to the receipt, without changing internal event paths. */
    public RunOptions withSession(SessionStore store, String id, String publicWorker) {
        return new RunOptions(limits, policy, store, id, listener, publicWorker);
    }

    public RunOptions withPolicy(Policy value) {
        return new RunOptions(limits, value, sessions, sessionId, listener, receiptWorker);
    }

    public RunOptions withLimits(Limits value) {
        return new RunOptions(value, policy, sessions, sessionId, listener, receiptWorker);
    }

    public RunOptions onEvent(Consumer<RunEvent> sink) {
        return new RunOptions(limits, policy, sessions, sessionId, sink, receiptWorker);
    }
}
