package dev.jagent.business;

/** Application extension point. Modules are registered by the host, never selected by model output. */
@FunctionalInterface
public interface AgentModule {
    void configure(Catalog.Builder catalog);
}
