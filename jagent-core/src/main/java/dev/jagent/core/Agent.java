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
    private final List<String> localReferences;
    private final Map<String, Tool> tools;
    private final List<Tool.Spec> specs;

    private Agent(Builder builder) {
        name = Names.check(builder.name);
        instructions = builder.instructions;
        model = Objects.requireNonNull(builder.model, "A model is required");
        maxSteps = builder.maxSteps;
        history = builder.history;
        localReferences = builder.localReferences;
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
        var builder = builder().name(name).model(model).instructions(instructions).maxSteps(maxSteps).history(history)
                .localReferences(localReferences);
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
        return respond(task, context, List.of(), null);
    }

    /** Supply transient, untrusted data for this decision without adding it to the saved conversation. */
    public String executeWithData(String task, RunContext context, com.fasterxml.jackson.databind.JsonNode data) throws Exception {
        return respond(task, context, List.of(), Objects.requireNonNull(data));
    }

    /**
     * Start a turn with a host-selected operation. It is subject to ordinary tool policy and
     * budgets, and recorded as a call/result pair. The model cannot repeat the operation unless
     * it has also been registered as one of this agent's tools.
     */
    public String executeWithTool(String task, RunContext context, Tool operation,
                                  com.fasterxml.jackson.databind.JsonNode arguments) throws Exception {
        return respond(task, context, context.callForTurn(operation, arguments), null);
    }

    private String respond(String task, RunContext context, List<Message> initial,
                           com.fasterxml.jackson.databind.JsonNode data) throws Exception {
        // The one-turn grant covers the selected material and this question only. A different
        // model may have been used for earlier turns in the same conversation.
        var previous = localReferences.isEmpty() ? modelHistory(context.history()) : List.<Message>of();
        var recent = history instanceof RecentHistory policy ? policy.choose(previous) : null;
        var selected = recent != null ? recent.messages() : List.copyOf(history.select(previous));
        SessionStore.HistoryReduction reduction = null;
        if (!selected.equals(previous)) {
            if (recent != null) reduction = recent.describe(previous);
            context.emit(RunEvent.Type.CONTEXT_COMPACTED, Map.of("before", previous.size(), "after", selected.size(),
                    "beforeContentChars", contentChars(previous), "afterContentChars", contentChars(selected)));
        }
        var messages = new ArrayList<>(selected);
        // The provider did not request the host operation. Give it a single structured user input,
        // never a fabricated provider tool call (which may require provider-specific state).
        String input = task;
        if (data != null) input = Json.write(Map.of("request", task, "context", data));
        if (!initial.isEmpty()) input = Json.write(Map.of("request", task,
                "operation", initial.getFirst().calls().getFirst().name(), "result", initial.getLast().text()));
        messages.add(Message.user(input));
        for (int step = 0; step < maxSteps; step++) {
            var request = new Model.Request(effectiveInstructions, messages, specs);
            var answer = context.complete(model, request).message();
            messages.add(answer);
            if (answer.calls().isEmpty()) {
                var turn = new ArrayList<Message>();
                turn.add(Message.user(task));
                turn.addAll(initial);
                turn.addAll(messages.subList(selected.size() + 1, messages.size()));
                if (!localReferences.isEmpty()) turn.replaceAll(m ->
                        new Message(m.role(), m.text(), m.calls(), m.callId(), null, localReferences));
                context.remember(turn, reduction);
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

    /** Count visible content, without reserializing the entire session or exposing any text in events. */
    private static long contentChars(List<Message> history) {
        long total = 0;
        for (var message : history) {
            total += message.text().length();
            for (var call : message.calls()) total += call.arguments().length();
        }
        return total;
    }

    /** A completed host operation remains in the session audit and UI, outside future model prompts. */
    private static List<Message> modelHistory(List<Message> history) {
        var visible = new ArrayList<Message>();
        for (int start = 0; start < history.size();) {
            int end = start + 1;
            while (end < history.size() && history.get(end).role() != Message.Role.USER) end++;
            appendTurn(visible, history.subList(start, end));
            start = end;
        }
        return List.copyOf(visible);
    }

    private static void appendTurn(List<Message> visible, List<Message> history) {
        // Imported sessions may mark only the answer or a tool result.
        // Never replay any part of that turn or leave an unmatched tool call.
        for (var message : history) if (!message.localReferences().isEmpty()) return;
        for (int i = 0; i < history.size(); i++) {
            var message = history.get(i);
            if (message.calls().size() == 1 && message.text().isEmpty() && i + 1 < history.size()) {
                String id = message.calls().getFirst().id();
                if (id.startsWith(RunContext.HOST_CALL) && id.equals(history.get(i + 1).callId())) {
                    i++;
                    continue;
                }
            }
            visible.add(message);
        }
    }

    public static final class Builder {
        private String name = "agent";
        private String instructions = "";
        private Model model;
        private int maxSteps = 16;
        private HistoryPolicy history = HistoryPolicy.compact(64_000);
        private List<String> localReferences = List.of();

        /** Keep a local transcript with opaque reference IDs, excluding this entire turn from future model prompts. */
        public Builder localReferences(List<String> refs) {
            this.localReferences = List.copyOf(refs);
            return this;
        }
        private final Map<String, Tool> tools = new LinkedHashMap<>();

        private Builder() {}

        public Builder name(String name) { this.name = Names.check(name); return this; }
        public Builder model(Model model) { this.model = Objects.requireNonNull(model); return this; }

        /** Adapt a host-selected model while retaining the original definition and its other consumers. */
        public Builder decorateModel(java.util.function.UnaryOperator<Model> adapter) {
            return model(adapter.apply(Objects.requireNonNull(model, "Configure a model before decorating it")));
        }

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
