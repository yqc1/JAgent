package dev.jagent.core;

import com.fasterxml.jackson.databind.JsonNode;

/** Decides one invocation at a time. ASK is resolved through RunHandle.approve. */
@FunctionalInterface
public interface Policy {
    enum Decision { ALLOW, ASK, DENY }

    Decision decide(String agentPath, Tool.Spec tool, JsonNode args);

    static Policy readOnly() {
        return (path, tool, args) -> tool.risk() == Tool.Risk.READ ? Decision.ALLOW : Decision.DENY;
    }

    static Policy confirmChanges() {
        return (path, tool, args) -> tool.risk() == Tool.Risk.READ ? Decision.ALLOW : Decision.ASK;
    }
}
