package dev.jagent.core;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** A non-blocking, exclusive write lease spans the entire turn. Readers see the last commit. */
public interface SessionStore {
    record Snapshot(String id, long revision, List<Message> messages) {
        public Snapshot {
            Names.check(id);
            if (revision < 0) throw new IllegalArgumentException("Negative revision");
            messages = List.copyOf(messages);
        }

        public static Snapshot empty(String id) {
            return new Snapshot(id, 0, List.of());
        }
    }

    /** A compact, read-only projection. Do not include tool results or model messages in navigation. */
    record Summary(String id, String title, long updated, long revision, int turns) {
        public static Summary from(Snapshot snapshot, long updated) {
            String first = "";
            int turns = 0;
            for (var m : snapshot.messages()) {
                if (m.role() != Message.Role.USER) continue;
                turns++;
                if (first.isEmpty() && !m.text().isBlank()) first = m.text().strip();
            }
            if (first.startsWith("{") || first.startsWith("[")) first = "";
            String title = first.replaceAll("[\\p{Z}\\p{Cc}]+", " ").strip();
            if (title.codePointCount(0, title.length()) > 56)
                title = title.substring(0, title.offsetByCodePoints(0, 56)) + "…";
            return new Summary(snapshot.id(), title.isEmpty() ? snapshot.id() : title,
                    updated, snapshot.revision(), turns);
        }
    }

    interface Lease extends AutoCloseable {
        Snapshot read() throws IOException;
        void save(List<Message> history) throws IOException;
        void delete() throws IOException;
        @Override void close() throws IOException;
    }

    Snapshot get(String id) throws IOException;
    List<String> list() throws IOException;
    Lease acquire(String id) throws IOException;

    default Summary describe(String id) throws IOException {
        return Summary.from(get(id), 0);
    }

    default List<Summary> summaries() throws IOException {
        var entries = new ArrayList<Summary>();
        for (var id : list()) {
            try {
                var item = describe(id);
                if (item.revision() > 0) entries.add(item);
            } catch (IOException unreadable) {
                // Preserve the rest of the list. Opening the individual session reports its error.
                entries.add(new Summary(id, id, 0, 0, 0));
            }
        }
        return entries.stream().sorted(Comparator.comparingLong(Summary::updated).reversed()
                .thenComparing(Summary::id)).toList();
    }

    default void delete(String id) throws IOException {
        try (var lease = acquire(id)) {
            lease.delete();
        }
    }

    default void fork(String source, String destination) throws IOException {
        var snapshot = get(source);
        if (snapshot.revision() == 0) throw new IllegalArgumentException("Unknown source session");
        try (var lease = acquire(destination)) {
            if (lease.read().revision() != 0) throw new IllegalStateException("Destination already exists");
            lease.save(snapshot.messages());
        }
    }
}
