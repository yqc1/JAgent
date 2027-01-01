package dev.jagent.core;

import java.util.List;

/**
 * Only the built-in policies guarantee a suffix of eligible user turns.
 * Custom policies can omit arbitrary messages or replace them with a summary.
 */
@FunctionalInterface
interface RecentHistory extends HistoryPolicy {
    Selection choose(List<Message> history);

    @Override default List<Message> select(List<Message> history) {
        return choose(history).messages();
    }

    // The exact cut travels with the selected messages. Policies are reused by
    // concurrent sessions and must not keep information about their last call.
    record Selection(List<Message> messages, SessionStore.AnswerCut cut) {
        Selection(List<Message> messages) { this(messages, null); }
        public Selection { messages = List.copyOf(messages); }

        SessionStore.HistoryReduction describe(List<Message> eligible) {
            int available = 0, retained = 0, tools = 0;
            for (var message : eligible) {
                if (message.role() == Message.Role.USER) available++;
                if (message.role() == Message.Role.TOOL) tools++;
            }
            for (var message : messages) {
                if (message.role() == Message.Role.USER) retained++;
                if (message.role() == Message.Role.TOOL) tools--;
            }
            if (available == retained && tools == 0 && cut == null) return null;
            return new SessionStore.HistoryReduction(available, retained, tools, cut != null, cut);
        }
    }
}
