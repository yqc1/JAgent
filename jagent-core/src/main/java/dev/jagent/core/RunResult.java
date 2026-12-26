package dev.jagent.core;

import java.util.List;

public record RunResult(String id, Status status, String text, String error, Usage usage,
                        long elapsedMillis, List<Output> outputs) {
    public enum Status { SUCCEEDED, FAILED, CANCELLED, TIMED_OUT, LIMIT_REACHED }

    public record Usage(int modelCalls, int toolCalls, long inputTokens, long outputTokens) {}

    public record Output(String path, String text) {}

    public RunResult {
        outputs = List.copyOf(outputs);
    }

    public String requireText() {
        if (status != Status.SUCCEEDED) throw new IllegalStateException(status + ": " + error);
        return text;
    }
}
