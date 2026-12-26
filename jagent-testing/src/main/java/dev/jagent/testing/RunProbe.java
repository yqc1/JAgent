package dev.jagent.testing;

import dev.jagent.core.*;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

public final class RunProbe implements Consumer<RunEvent> {
    private final List<RunEvent> events = new CopyOnWriteArrayList<>();

    @Override public void accept(RunEvent event) { events.add(event); }

    public List<RunEvent> events() { return List.copyOf(events); }

    public RunProbe called(String name, int times) {
        long actual = events.stream().filter(e -> e.type() == RunEvent.Type.TOOL_REQUESTED)
                .filter(e -> name.equals(e.data().get("tool"))).count();
        if (actual != times) throw new AssertionError("Expected " + times + " calls to " + name + ", got " + actual);
        return this;
    }

    public RunProbe finished(String path) {
        if (events.stream().noneMatch(e -> e.path().equals(path) && e.type() == RunEvent.Type.WORKER_FINISHED)) {
            throw new AssertionError("Worker did not finish: " + path);
        }
        return this;
    }
}
