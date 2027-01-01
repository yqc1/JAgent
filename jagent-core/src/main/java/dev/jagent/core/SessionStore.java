package dev.jagent.core;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** A non-blocking, exclusive write lease spans the entire turn. Readers see the last commit. */
public interface SessionStore {
    /** UTF-16 offsets in the last eligible final answer. The marker is supplied by the policy. */
    record AnswerCut(int prefixEnd, int suffixStart, int originalChars, String marker) {}

    /** Counts after one-turn grants and host operations were excluded. No message content. */
    record HistoryReduction(int availableTurns, int retainedTurns, int omittedToolResults,
                            boolean lastAnswerExcerpt,
                            @JsonInclude(JsonInclude.Include.NON_NULL) AnswerCut answerCut) {
        public HistoryReduction(int availableTurns, int retainedTurns, int omittedToolResults,
                                boolean lastAnswerExcerpt) {
            this(availableTurns, retainedTurns, omittedToolResults, lastAnswerExcerpt, null);
        }
    }

    /** Coordinates in the full saved history, never in the model's compacted context. */
    record TurnReceipt(String runId, String worker, int firstMessage, int messageCount,
                       long savedAt, RunResult.Usage usage,
                       @JsonInclude(JsonInclude.Include.NON_NULL) HistoryReduction historyReduction) {
        public TurnReceipt(String runId, String worker, int firstMessage, int messageCount,
                           long savedAt, RunResult.Usage usage) {
            this(runId, worker, firstMessage, messageCount, savedAt, usage, null);
        }
    }

    record Snapshot(String id, long revision, List<Message> messages,
                    @JsonInclude(JsonInclude.Include.NON_EMPTY) List<TurnReceipt> receipts) {
        public Snapshot(String id, long revision, List<Message> messages) {
            this(id, revision, messages, List.of());
        }

        public Snapshot {
            Names.check(id);
            if (revision < 0) throw new IllegalArgumentException("Negative revision");
            messages = List.copyOf(messages);
            receipts = receipts == null ? List.of() : List.copyOf(receipts);
        }

        Snapshot next(List<Message> history, TurnReceipt receipt) {
            // Replacing history (including a fork) must not bind it to runs from another session.
            if (receipt == null) return new Snapshot(id, revision + 1, history);
            int start = messages.size();
            if (receipt.firstMessage() != start || receipt.messageCount() != history.size() - start
                    || receipt.messageCount() < 2 || history.get(start).role() != Message.Role.USER
                    || !history.subList(0, start).equals(messages)) {
                throw new IllegalArgumentException("Run receipt must describe the appended turn");
            }
            var next = new ArrayList<>(receipts);
            next.add(receipt);
            return new Snapshot(id, revision + 1, history, next);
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
        /** Existing external stores can keep saving messages without run metadata. */
        default void saveTurn(List<Message> history, TurnReceipt receipt) throws IOException {
            save(history);
        }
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
