package dev.jagent.core;

import java.util.Map;

/** Monotonically sequenced inside one run. Timestamps use epoch milliseconds. */
public record RunEvent(long sequence, long timestamp, String runId, String path, Type type,
                       Map<String, Object> data) {
    public enum Type {
        RUN_STARTED, WORKER_STARTED, WORKER_FINISHED, WORKER_FAILED, CONTEXT_COMPACTED,
        MODEL_STARTED, TEXT_DELTA, MODEL_FINISHED, TEAM_PLANNED, TOOL_REQUESTED, APPROVAL_REQUESTED,
        APPROVAL_RESOLVED, TOOL_FINISHED, NODE_SKIPPED, RUN_FINISHED
    }

    public RunEvent {
        data = Map.copyOf(data);
    }
}
