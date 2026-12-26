package dev.jagent.core;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** A capability. Register only trusted implementations, including those marked READ. */
public interface Tool {
    enum Risk { READ, WRITE, EXECUTE, EXTERNAL }

    record Spec(String name, String description, JsonNode schema, Risk risk) {
        public Spec {
            Names.check(name);
            Objects.requireNonNull(description);
            Objects.requireNonNull(risk);
            if (!schema.isObject()) throw new IllegalArgumentException("Tool schema must be an object");
            schema = schema.deepCopy();
        }

        @Override
        public JsonNode schema() {
            return schema.deepCopy();
        }
    }

    @FunctionalInterface
    interface Handler {
        String invoke(JsonNode args, RunContext context) throws Exception;
    }

    /** Server-authored information shown with a single approval, never copied from model output. */
    record Change(String label, String before, String after) {
        public Change {
            Objects.requireNonNull(label);
            Objects.requireNonNull(after);
        }
    }

    record Preview(String summary, String revision, List<Change> changes, List<String> evidence) {
        public Preview {
            Objects.requireNonNull(summary);
            revision = Objects.requireNonNullElse(revision, "");
            changes = List.copyOf(changes);
            evidence = List.copyOf(evidence);
        }
    }

    /** Preparing must be read-only. The bound handler executes only after the policy and any approval. */
    record Prepared(Preview preview, boolean requireApproval, Handler handler) {
        public Prepared { Objects.requireNonNull(handler); }
    }

    default Prepared prepare(JsonNode arguments) throws Exception {
        return new Prepared(null, false, this::invoke);
    }

    /** Public metadata for items offered by an indexed tool. Never put resource bodies here. */
    record Resource(String description, String version) {}

    /** Tool-specific hints are re-evaluated after narrowing capabilities. Host policy belongs on the Agent. */
    interface Indexed extends Tool {
        String guidance();
        Map<String, Resource> resources();
    }

    Spec spec();

    String invoke(JsonNode args, RunContext context) throws Exception;

    static Tool of(Spec spec, Handler handler) {
        Objects.requireNonNull(spec);
        Objects.requireNonNull(handler);
        return new Tool() {
            public Spec spec() { return spec; }

            public String invoke(JsonNode args, RunContext context) throws Exception {
                return handler.invoke(args, context);
            }
        };
    }
}
