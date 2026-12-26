package dev.jagent.testing;

import dev.jagent.core.Model;
import java.util.*;
import java.util.function.Consumer;

/** In-memory model boundary recording. Application tools still run, so substitute fakes for side effects. */
public final class ModelTape implements Model {
    private record Frame(Request request, Reply reply, List<String> chunks) {}
    private final Model delegate;
    private final List<Frame> frames = new ArrayList<>();

    public ModelTape(Model delegate) {
        this.delegate = Objects.requireNonNull(delegate);
    }

    @Override public synchronized Reply complete(Request request, Consumer<String> stream) throws Exception {
        var chunks = new ArrayList<String>();
        var reply = delegate.complete(request, chunk -> {
            chunks.add(chunk);
            stream.accept(chunk);
        });
        frames.add(new Frame(request, reply, List.copyOf(chunks)));
        return reply;
    }

    public synchronized Model replay() {
        var copy = new ArrayDeque<>(frames);
        return (request, stream) -> {
            Frame next;
            synchronized (copy) {
                next = copy.poll();
            }
            if (next == null || !next.request().equals(request)) {
                throw new IllegalStateException("Recorded model request differs from replay");
            }
            next.chunks().forEach(stream);
            return next.reply();
        };
    }
}
