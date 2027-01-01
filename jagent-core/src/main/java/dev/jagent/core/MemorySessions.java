package dev.jagent.core;

import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

public final class MemorySessions implements SessionStore {
    private record Saved(Snapshot snapshot, Summary summary) {}
    private final ConcurrentHashMap<String, Saved> sessions = new ConcurrentHashMap<>();
    private final Set<String> busy = ConcurrentHashMap.newKeySet();

    @Override public Snapshot get(String id) {
        var saved = sessions.get(Names.check(id));
        return saved == null ? Snapshot.empty(id) : saved.snapshot();
    }

    @Override public Summary describe(String id) {
        var saved = sessions.get(Names.check(id));
        return saved == null ? Summary.from(Snapshot.empty(id), 0) : saved.summary();
    }

    @Override public List<String> list() {
        return sessions.keySet().stream().sorted().toList();
    }

    @Override public Lease acquire(String id) {
        if (!busy.add(Names.check(id))) throw new IllegalStateException("Session is busy");
        return new Lease() {
            private boolean active = true;

            public Snapshot read() {
                if (!active) throw new IllegalStateException("Closed session");
                return get(id);
            }

            public void save(List<Message> history) {
                saveTurn(history, null);
            }

            @Override public void saveTurn(List<Message> history, TurnReceipt receipt) {
                var snapshot = read().next(history, receipt);
                sessions.put(id, new Saved(snapshot, Summary.from(snapshot, System.currentTimeMillis())));
            }

            public void delete() {
                if (!active) throw new IllegalStateException("Closed session");
                sessions.remove(id);
            }

            public void close() {
                if (active) busy.remove(id);
                active = false;
            }
        };
    }
}
