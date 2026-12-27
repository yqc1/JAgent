package dev.jagent.team.board;

import java.time.Duration;
import java.util.*;

/**
 * A serializable decision boundary, before a worker (and its execution budget) starts.
 * Include every decision input in revision. Keep questions independent from write approvals.
 */
public record OwnerGate(String revision, String question, List<String> choices, Duration timeout) {
    public OwnerGate(String revision, String question, List<String> choices) {
        this(revision, question, choices, Duration.ofDays(3));
    }

    public OwnerGate {
        revision = Assignment.text(revision, 1024);
        question = Assignment.text(question, 8000);
        choices = choices.stream().map(value -> Assignment.text(value, 8000)).toList();
        if (choices.isEmpty() || choices.size() > 128 || new HashSet<>(choices).size() != choices.size())
            throw new IllegalArgumentException("负责人选项须唯一且不能为空");
        expiry(timeout, 0);
    }

    static long expiry(Duration timeout, long now) {
        if (timeout == null || timeout.compareTo(Duration.ofMillis(1)) < 0
                || timeout.compareTo(Duration.ofDays(365)) > 0)
            throw new IllegalArgumentException("答复时限须为 1 毫秒至 365 天");
        return Math.addExact(now, timeout.toMillis());
    }

    boolean accepts(Board board, Board.OwnerDecision decision) {
        return decision != null && revision.equals(decision.revision()) && choices.equals(decision.choices())
                && question.equals(board.message(decision.questionId()).text()) && choices.contains(decision.value());
    }

    void park(Board board, Board.Task task) {
        task.decision = null;
        task.run = null;
        task.status = "waiting";
        task.summary = question;
        board.deliver(task.id, "me", "question", question, null, null);
        var post = board.messages.getLast();
        task.pendingQuestion = new Board.PendingQuestion(post.id(), expiry(timeout, post.at()), revision, choices);
        board.event(task.spec.agent(), task.id + " 等待负责人确认", "question");
    }
}
