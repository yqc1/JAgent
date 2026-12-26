package dev.jagent.core;

import java.util.*;

/** Immutable agent definition. Conversation state is supplied per run, never stored in the agent. */
public final class Agent implements Worker {
    private final String name;
    private final String instructions;
    private final String effectiveInstructions;
    private final Model model;
    private final int maxSteps;
    private final HistoryPolicy history;
    private final Map<String, Tool> tools;
    private final List<Tool.Spec> specs;

    private Agent(Builder builder) {
        name = Names.check(builder.name);
        instructions = builder.instructions;
        model = Objects.requireNonNull(builder.model, "A model is required");
        maxSteps = builder.maxSteps;
        history = builder.history;
        var prompt = new StringJoiner("\n\n");
        if (!instructions.isEmpty()) prompt.add(instructions);
        for (var tool : builder.tools.values()) {
            if (tool instanceof Tool.Indexed indexed && !indexed.guidance().isBlank()) prompt.add(indexed.guidance());
        }
        effectiveInstructions = prompt.toString();
        tools = Map.copyOf(builder.tools);
        specs = builder.tools.values().stream().map(Tool::spec).toList();
    }

    public static Builder builder() { return new Builder(); }

    @Override public String name() { return name; }
    public List<Tool.Spec> tools() { return specs; }

    public Map<String, Tool.Resource> resources(String tool) {
        return tools.get(tool) instanceof Tool.Indexed indexed ? Map.copyOf(indexed.resources()) : Map.of();
    }

    /** Derive a task-local agent while preserving the host model, system instructions and history policy. */
    public Builder restrictedTo(Collection<String> allowed, java.util.function.UnaryOperator<Tool> decorate) {
        var builder = builder().name(name).model(model).instructions(instructions).maxSteps(maxSteps).history(history);
        for (String id : allowed) {
            var original = tools.get(id);
            if (original == null) throw new IllegalArgumentException("Unknown capability");
            var scoped = decorate.apply(original);
            if (!scoped.spec().name().equals(id) || scoped.spec().risk() != original.spec().risk()) {
                throw new IllegalArgumentException("A scoped tool must retain its identity and risk");
            }
            builder.tools(scoped);
        }
        return builder;
    }

    @Override
    public String execute(String task, RunContext context) throws Exception {
        var previous = context.history();
        var selected = List.copyOf(history.select(previous));
        if (!selected.equals(previous)) {
            context.emit(RunEvent.Type.CONTEXT_COMPACTED, Map.of("before", previous.size(), "after", selected.size()));
        }
        var messages = new ArrayList<>(selected);
        messages.add(Message.user(task));
        for (int step = 0; step < maxSteps; step++) {
            var request = new Model.Request(effectiveInstructions, messages, specs);
            var answer = context.complete(model, request).message();
            messages.add(answer);
            if (answer.calls().isEmpty()) {
                context.remember(messages.subList(selected.size(), messages.size()));
                return answer.text();
            }
            if (step + 1 == maxSteps) throw new IllegalStateException("Agent step limit reached");
            var ids = new HashSet<String>();
            for (var call : answer.calls()) {
                if (!ids.add(call.id())) throw new IllegalStateException("Duplicate tool call ID");
            }
            // Execute in provider order so mutations never race inside a turn.
            for (var call : answer.calls()) {
                messages.add(Message.tool(call.id(), context.tool(call, tools.get(call.name()))));
            }
        }
        throw new IllegalStateException("Invalid agent step limit");
    }

    public static final class Builder {
        private String name = "agent";
        private String instructions = "";
        private Model model;
        private int maxSteps = 16;
        private HistoryPolicy history = HistoryPolicy.compact(64_000);
        private final Map<String, Tool> tools = new LinkedHashMap<>();

        private Builder() {}

        public Builder name(String name) { this.name = Names.check(name); return this; }
        public Builder model(Model model) { this.model = Objects.requireNonNull(model); return this; }

        public Builder instructions(String text) {
            this.instructions = Objects.requireNonNull(text);
            return this;
        }

        public Builder appendInstructions(String text) {
            return instructions(instructions.isEmpty() ? text : instructions + "\n\n" + text);
        }

        public Builder maxSteps(int maxSteps) {
            if (maxSteps < 1) throw new IllegalArgumentException("Invalid step count");
            this.maxSteps = maxSteps;
            return this;
        }

        public Builder history(HistoryPolicy policy) {
            this.history = Objects.requireNonNull(policy);
            return this;
        }

        public Builder tools(Tool... values) { return tools(List.of(values)); }

        public Builder tools(Collection<? extends Tool> values) {
            for (var tool : values) {
                var key = tool.spec().name();
                if (tools.putIfAbsent(key, tool) != null) throw new IllegalArgumentException("Duplicate tool: " + key);
            }
            return this;
        }

        public Builder plugin(AgentPlugin plugin) {
            plugin.install(this);
            return this;
        }

        public Builder loadPlugins(ClassLoader loader) {
            ServiceLoader.load(AgentPlugin.class, loader).forEach(this::plugin);
            return this;
        }

        public Agent build() { return new Agent(this); }
    }
}
