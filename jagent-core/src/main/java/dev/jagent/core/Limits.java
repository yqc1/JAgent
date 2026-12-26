package dev.jagent.core;

import java.time.Duration;
import java.util.Objects;

/** One budget shared by the entire run, including dynamically delegated work. */
public record Limits(int modelCalls, int toolCalls, int depth, int parallelModels, long tokens,
                     int toolResultChars, Duration timeout) {
    public Limits {
        Objects.requireNonNull(timeout);
        if (modelCalls < 1 || toolCalls < 0 || depth < 0 || parallelModels < 1
                || tokens < 1 || toolResultChars < 128 || timeout.isNegative() || timeout.isZero()
                || timeout.compareTo(Duration.ofDays(1)) > 0) {
            throw new IllegalArgumentException("Invalid run limits");
        }
    }

    public static Limits defaults() {
        return new Limits(32, 64, 6, 4, 200_000, 24_000, Duration.ofMinutes(5));
    }

    public Limits withTimeout(Duration duration) {
        return new Limits(modelCalls, toolCalls, depth, parallelModels, tokens, toolResultChars, duration);
    }
}
