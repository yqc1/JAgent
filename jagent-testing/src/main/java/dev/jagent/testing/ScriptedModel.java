package dev.jagent.testing;

import dev.jagent.core.Model;
import java.util.*;
import java.util.function.Consumer;
import java.util.function.Function;

/** Strict offline test double. Unexpected calls and unused expectations both fail tests. */
public final class ScriptedModel implements Model {
    private final Queue<Function<Request, Reply>> script = new ArrayDeque<>();
    private final List<Request> requests = new ArrayList<>();

    public synchronized ScriptedModel then(Function<Request, Reply> response) {
        script.add(Objects.requireNonNull(response));
        return this;
    }

    public ScriptedModel text(String text) {
        return then(request -> Reply.text(text));
    }

    public ScriptedModel call(String id, String name, String arguments) {
        return then(request -> Reply.call(id, name, arguments));
    }

    @Override public synchronized Reply complete(Request request, Consumer<String> onText) {
        requests.add(request);
        if (script.isEmpty()) throw new AssertionError("Unexpected model call #" + requests.size());
        return script.remove().apply(request);
    }

    public synchronized List<Request> requests() { return List.copyOf(requests); }

    public synchronized void verify() {
        if (!script.isEmpty()) throw new AssertionError(script.size() + " unused model responses");
    }
}
