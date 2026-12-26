package dev.jagent.team;

import dev.jagent.core.*;

/** Let a supervisor call a named worker. The target and its tools are fixed at registration. */
public final class Delegation {
    private Delegation() {}

    public static Tool to(String name, String description, Worker target) {
        Names.check(name);
        var schema = Json.parse("""
                {"type":"object","properties":{"task":{"type":"string","description":"Self-contained assignment"}},
                 "additionalProperties":false,"required":["task"]}
                """);
        // Child tools still pass through the caller's policy, even when delegation itself is allowed.
        var spec = new Tool.Spec("delegate_" + name, description, schema, Tool.Risk.READ);
        return Tool.of(spec, (args, context) -> {
            var task = args.get("task").asText();
            if (task.isBlank()) throw new IllegalArgumentException("Empty assignment");
            return context.child(name, target, task);
        });
    }
}
