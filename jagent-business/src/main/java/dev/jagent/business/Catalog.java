package dev.jagent.business;

import dev.jagent.core.Names;
import dev.jagent.core.Worker;
import dev.jagent.core.Tool;
import java.util.*;

/** Immutable registry that can be shared by Spring, HTTP and native desktop adapters. */
public final class Catalog {
    private final Map<String, Worker> workers;
    private final Map<String, OperationPanel> panels;
    private final List<Tool> tools;

    private Catalog(Builder builder) {
        tools = List.copyOf(builder.tools.values());
        workers = Collections.unmodifiableMap(new LinkedHashMap<>(builder.workers));
        panels = Collections.unmodifiableMap(new LinkedHashMap<>(builder.panels));
    }

    public static Builder builder() { return new Builder(); }
    public Map<String, Worker> workers() { return workers; }
    public List<Tool> tools() { return tools; }
    public List<OperationPanel.Spec> panels() { return panels.values().stream().map(OperationPanel::spec).toList(); }

    public OperationPanel panel(String id) {
        var result = panels.get(Names.check(id));
        if (result == null) throw new NoSuchElementException("Unknown panel");
        return result;
    }

    public static final class Builder {
        private final Map<String, Worker> workers = new LinkedHashMap<>();
        private final Map<String, OperationPanel> panels = new LinkedHashMap<>();
        private final Map<String, Tool> tools = new LinkedHashMap<>();
        private Builder() {}

        public Builder actions(Object service) {
            return install(BusinessActions.from(service));
        }

        public Builder tool(Tool tool) {
            String id = Objects.requireNonNull(tool).spec().name();
            if (tools.putIfAbsent(id, tool) != null) throw new IllegalArgumentException("Duplicate tool " + id);
            return this;
        }

        public Builder worker(String id, Worker worker) {
            if (workers.putIfAbsent(Names.check(id), Objects.requireNonNull(worker)) != null) {
                throw new IllegalArgumentException("Duplicate worker " + id);
            }
            return this;
        }

        public Builder workers(Map<String, ? extends Worker> values) {
            values.forEach(this::worker);
            return this;
        }

        public Builder panel(OperationPanel panel) {
            var id = panel.spec().id();
            if (panels.putIfAbsent(id, panel) != null) throw new IllegalArgumentException("Duplicate panel " + id);
            return this;
        }

        public Builder install(AgentModule module) {
            Objects.requireNonNull(module).configure(this);
            return this;
        }

        public Builder loadModules(ClassLoader loader) {
            ServiceLoader.load(AgentModule.class, loader).forEach(this::install);
            return this;
        }

        public Catalog build() { return new Catalog(this); }
    }
}
