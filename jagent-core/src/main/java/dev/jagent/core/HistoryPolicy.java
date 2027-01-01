package dev.jagent.core;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;

/** Reduces completed turns only. The in-flight turn is always kept intact. */
@FunctionalInterface
public interface HistoryPolicy {
    List<Message> select(List<Message> history);

    /**
     * Keep the latest consecutive questions and final answers first, then restore whole
     * tool exchanges, newest turn first. Only the model's view of history is reduced.
     */
    static HistoryPolicy compact(int characters) {
        if (characters < 1) throw new IllegalArgumentException("Invalid history budget");
        record Turn(List<Message> full, List<Message> minimum) {}
        return (RecentHistory) history -> {
            var turns = new ArrayList<Turn>();
            long remaining = characters - 1L; // reserve '[' and count each comma or ']' with its message
            int end = history.size();
            for (int i = end - 1; i >= 0 && remaining > 0; i--) {
                if (history.get(i).role() != Message.Role.USER) continue;
                var full = history.subList(i, end).stream().map(Message::forHistory).toList();
                boolean reducible = canReduce(full);
                var minimum = reducible && full.size() > 2 ? List.of(full.getFirst(), full.getLast()) : full;
                long next = charge(remaining, minimum);
                if (next < 0) {
                    if (turns.isEmpty() && reducible) return excerpt(full.getFirst(), full.getLast(), characters);
                    break;
                }
                turns.add(new Turn(full, minimum));
                remaining = next;
                end = i;
            }
            var selected = new ArrayDeque<Message>();
            for (var turn : turns) {
                var keep = turn.minimum();
                if (remaining > 0 && keep.size() < turn.full().size()) {
                    remaining = charge(remaining, turn.full().subList(1, turn.full().size() - 1));
                    if (remaining >= 0) keep = turn.full();
                }
                for (var message : keep.reversed()) selected.addFirst(message);
            }
            return new RecentHistory.Selection(List.copyOf(selected));
        };
    }

    private static long charge(long remaining, List<Message> messages) {
        for (var message : messages) {
            // Skip serializing a large tool result if even the raw text cannot fit.
            if (message.text().length() >= remaining) return -1;
            remaining -= Json.write(message).length() + 1L;
        }
        return remaining;
    }

    /** Treat incomplete, reference-bound or multi-answer turns as indivisible. */
    private static boolean canReduce(List<Message> turn) {
        var last = turn.getLast();
        return last.role() == Message.Role.ASSISTANT && last.calls().isEmpty()
                && turn.stream().allMatch(m -> m.localReferences().isEmpty())
                && turn.subList(1, turn.size() - 1).stream()
                        .allMatch(m -> m.role() == Message.Role.TOOL || !m.calls().isEmpty());
    }

    /** Last resort for one oversized prose answer. Never shorten a user's instructions. */
    private static RecentHistory.Selection excerpt(Message question, Message answer, int characters) {
        var best = new RecentHistory.Selection(List.of());
        if (question.text().length() >= characters) return best;
        String text = answer.text(), start = text.stripLeading();
        if (start.startsWith("{") || start.startsWith("[") || start.startsWith("<") || start.startsWith("\"")
                || text.contains("~~~") || text.contains("```")) return best;
        long available = characters - 3L - Json.write(question).length(); // '[', ',' and ']'
        if (available <= 0) return best;
        // Preserve at least eight code points on each side and measure after JSON escaping.
        int low = 8, high = (int) Math.min(text.codePointCount(0, text.length()), available) / 2;
        var marker = "\n...[middle omitted]...\n";
        while (low <= high) {
            int n = (low + high) >>> 1;
            int left = text.offsetByCodePoints(0, n), right = text.offsetByCodePoints(text.length(), -n);
            var shorter = Message.assistant(text.substring(0, left) + marker + text.substring(right));
            if (Json.write(shorter).length() <= available) {
                best = new RecentHistory.Selection(List.of(question, shorter),
                        new SessionStore.AnswerCut(left, right, text.length(), marker));
                low = n + 1;
            } else high = n - 1;
        }
        return best;
    }

    static HistoryPolicy recent(int characters) {
        if (characters < 1) throw new IllegalArgumentException("Invalid history budget");
        return (RecentHistory) history -> {
            int keepFrom = history.size();
            long size = 0;
            for (int i = history.size() - 1; i >= 0; i--) {
                Message message = history.get(i);
                size += Json.write(message).length();
                if (size > characters) break;
                if (message.role() == Message.Role.USER) keepFrom = i;
            }
            return new RecentHistory.Selection(history.subList(keepFrom, history.size()));
        };
    }
}
