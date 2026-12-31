package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;

/**
 * Host-authorized, read-only connector for a specific account and workspace.
 * The host chooses the projection. No SQL, tokens or server addresses come from an agent.
 * Return false as soon as the caller loses access to any field in the projection.
 */
public interface RecordSource {
    String id();
    String title();
    String keyField();
    boolean allowed();
    List<JsonNode> read() throws Exception;
}
