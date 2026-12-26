package dev.jagent.core;

import java.util.List;

/** Reduces completed turns only. The in-flight turn is always kept intact. */
@FunctionalInterface
public interface HistoryPolicy {
    List<Message> select(List<Message> history);

    /** Keep final user/assistant pairs from older turns before dropping any recent tool exchanges. */
    static HistoryPolicy compact(int characters) {
        var full = recent(characters);
        return history -> {
            var tail = full.select(history);
            if (tail.size() == history.size()) return tail;
            int remaining = characters;
            for (var message : tail) remaining -= Json.write(message).length();
            if (remaining <= 0) return tail;
            var older = history.subList(0, history.size() - tail.size()).stream()
                    .filter(m -> m.role() == Message.Role.USER
                            || (m.role() == Message.Role.ASSISTANT && m.calls().isEmpty()))
                    .map(Message::forHistory).toList();
            var selected = new java.util.ArrayList<>(recent(remaining).select(older));
            selected.addAll(tail);
            return List.copyOf(selected);
        };
    }

    static HistoryPolicy recent(int characters) {
        if (characters < 1) throw new IllegalArgumentException("Invalid history budget");
        return history -> {
            int keepFrom = history.size();
            long size = 0;
            for (int i = history.size() - 1; i >= 0; i--) {
                Message message = history.get(i);
                size += Json.write(message).length();
                if (size > characters) break;
                if (message.role() == Message.Role.USER) keepFrom = i;
            }
            return List.copyOf(history.subList(keepFrom, history.size()));
        };
    }
}
