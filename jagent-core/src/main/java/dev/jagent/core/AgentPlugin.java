package dev.jagent.core;

/** Explicitly installed, trusted extension. Plugins can contribute tools and instructions. */
@FunctionalInterface
public interface AgentPlugin {
    void install(Agent.Builder builder);
}
