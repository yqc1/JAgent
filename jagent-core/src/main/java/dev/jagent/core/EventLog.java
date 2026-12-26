package dev.jagent.core;

import java.util.ArrayDeque;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/** Bounded replay buffer. A slow network reader never holds up a model stream. */
final class EventLog {
    private static final int CAPACITY = 4096;
    private final ArrayDeque<RunEvent> events = new ArrayDeque<>();
    private final String id;
    private final Consumer<RunEvent> observer;
    private long sequence;
    private boolean ended;

    EventLog(String id, Consumer<RunEvent> observer) {
        this.id = id;
        this.observer = observer;
    }

    synchronized void publish(String path, RunEvent.Type type, Map<String, Object> data) {
        if (ended) return;
        var event = new RunEvent(++sequence, System.currentTimeMillis(), id, path, type, data);
        if (events.size() == CAPACITY) events.removeFirst();
        events.addLast(event);
        ended = type == RunEvent.Type.RUN_FINISHED;
        notifyAll();
        try {
            observer.accept(event);
        } catch (RuntimeException ignored) {
            // Diagnostics must never convert a successful tool invocation into a retry.
        }
    }

    synchronized List<RunEvent> after(long cursor, long waitMillis) throws InterruptedException {
        if (!ended && sequence <= cursor && waitMillis > 0) wait(waitMillis);
        return events.stream().filter(e -> e.sequence() > cursor).toList();
    }

    synchronized long first() {
        return events.isEmpty() ? 1 : events.getFirst().sequence();
    }
}
