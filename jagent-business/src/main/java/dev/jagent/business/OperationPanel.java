package dev.jagent.business;

import dev.jagent.core.*;
import java.util.*;
import java.util.function.Function;
import java.util.function.Supplier;

/** A UI-independent form and a set of explicitly registered operations on a trusted business service. */
public final class OperationPanel {
    public enum Kind { TEXT, MULTILINE, CHOICE, INTEGER, DECIMAL, DATE }

    /** A message intentionally safe to display to the caller. Do not include values or exception details. */
    public static final class FieldError extends IllegalArgumentException {
        private final String field;
        public FieldError(String field, String message) {
            super(Objects.requireNonNull(message));
            this.field = Names.check(field);
        }
        public String field() { return field; }
    }

    public record Reference(String panelId, String recordId) {
        public Reference {
            Names.check(panelId);
            if (recordId == null || recordId.isBlank() || recordId.length() > 256 || recordId.chars().anyMatch(Character::isISOControl)) {
                throw new IllegalArgumentException("Invalid record reference");
            }
        }
    }
    public enum Indicator { NEUTRAL, SUCCESS, ATTENTION, ERROR }

    public record Field(String id, String label, Kind kind, boolean required, List<String> choices, String hint) {
        public Field {
            Names.check(id);
            if (label == null || label.isBlank()) throw new IllegalArgumentException("Missing label");
            Objects.requireNonNull(kind);
            choices = List.copyOf(choices);
            hint = Objects.requireNonNullElse(hint, "");
            if ((kind == Kind.CHOICE) != !choices.isEmpty() || new HashSet<>(choices).size() != choices.size()
                    || choices.stream().anyMatch(choice -> choice.isBlank() || !choice.equals(choice.strip()))) {
                throw new IllegalArgumentException("Invalid field choices");
            }
        }

        public static Field text(String id, String label, String hint) {
            return new Field(id, label, Kind.TEXT, true, List.of(), hint);
        }

        public static Field choice(String id, String label, String... values) {
            return new Field(id, label, Kind.CHOICE, true, List.of(values), "");
        }
    }

    public record Action(String id, String label, Tool.Risk risk, boolean requiresApproval) {
        public Action(String id, String label, Tool.Risk risk) { this(id, label, risk, false); }
        public Action {
            Names.check(id);
            if (label == null || label.isBlank()) throw new IllegalArgumentException("Missing label");
            Objects.requireNonNull(risk);
        }
    }

    public record Spec(String id, String title, String description, List<Field> fields, List<Action> actions,
                       Map<String, List<String>> flow, Map<String, String> nodeLabels, String assistant,
                       String recordField) {
        public Spec(String id, String title, String description, List<Field> fields, List<Action> actions,
                    Map<String, List<String>> flow, Map<String, String> nodeLabels, String assistant) {
            this(id, title, description, fields, actions, flow, nodeLabels, assistant, null);
        }
        public Spec(String id, String title, String description, List<Field> fields, List<Action> actions,
                    Map<String, List<String>> flow, Map<String, String> nodeLabels) {
            this(id, title, description, fields, actions, flow, nodeLabels, null);
        }
        public Spec {
            if (assistant != null) Names.check(assistant);
            Names.check(id);
            if (title == null || title.isBlank()) throw new IllegalArgumentException("Missing panel title");
            Objects.requireNonNull(description);
            fields = List.copyOf(fields);
            if (recordField != null && fields.stream().noneMatch(f -> f.id().equals(recordField)
                    && f.required() && f.kind() == Kind.TEXT))
                throw new IllegalArgumentException("Record field must be a required text field");
            actions = List.copyOf(actions);
            var graph = new LinkedHashMap<String, List<String>>();
            flow.forEach((key, deps) -> graph.put(Names.check(key), List.copyOf(deps)));
            var resolved = new HashSet<String>();
            while (resolved.size() < graph.size()) {
                int prior = resolved.size();
                graph.forEach((node, deps) -> {
                    if (new HashSet<>(deps).size() != deps.size()) throw new IllegalArgumentException("Duplicate dependency");
                    if (resolved.containsAll(deps)) resolved.add(node);
                });
                if (prior == resolved.size()) throw new IllegalArgumentException("Missing or cyclic panel flow dependency");
            }
            flow = Collections.unmodifiableMap(graph);
            nodeLabels = Map.copyOf(nodeLabels);
            if (!flow.keySet().containsAll(nodeLabels.keySet())) throw new IllegalArgumentException("Unknown node label");
        }
    }

    /** A work item can prefill the form. Always re-check authorization and current state in the handler. */
    public record Item(String id, String title, String subtitle, String status,
                       Map<String, String> values, Map<String, String> metadata, Indicator indicator) {
        public Item(String id, String title, String subtitle, String status, Map<String, String> values, Map<String, String> metadata) {
            this(id, title, subtitle, status, values, metadata, Indicator.NEUTRAL);
        }
        public Item(String id, String title, String subtitle, String status, Map<String, String> values) {
            this(id, title, subtitle, status, values, Map.of());
        }
        public Item {
            Objects.requireNonNull(id);
            Objects.requireNonNull(title);
            Objects.requireNonNull(subtitle);
            Objects.requireNonNull(status);
            Objects.requireNonNull(indicator);
            values = Map.copyOf(values);
            metadata = Map.copyOf(metadata);
        }
    }

    public record View(Spec spec, List<Item> items) {
        public View {
            Objects.requireNonNull(spec);
            items = List.copyOf(items);
            var ids = new HashSet<String>();
            for (var item : items) {
                if (item.id().isBlank() || !ids.add(item.id())) throw new IllegalArgumentException("Invalid or duplicate item id");
                if (spec.recordField() != null && !item.id().equals(item.values().get(spec.recordField())))
                    throw new IllegalArgumentException("Record field does not match item id");
            }
        }
    }

    @FunctionalInterface
    public interface Handler {
        String apply(Map<String, String> form, RunContext context) throws Exception;
    }

    @FunctionalInterface
    public interface Assistant {
        String answer(Item item, String question, RunContext context) throws Exception;
    }

    @FunctionalInterface
    public interface ReviewedHandler {
        String apply(Map<String, String> form, Tool.Preview expected, RunContext context) throws Exception;
    }

    private record Binding(Function<Map<String, String>, Tool.Preview> review,
                           boolean requireApproval, ReviewedHandler handler) {}

    public record Submission(Worker worker, String task) {
        public RunHandle start(RunOptions options) { return worker.start(task, options); }
    }

    private final Spec spec;
    private final Supplier<List<Item>> items;
    private final Map<String, Binding> handlers;
    private final Assistant assistant;
    private final Function<String, Item> lookup;

    private OperationPanel(Builder b) {
        if (b.actions.isEmpty()) throw new IllegalArgumentException("A panel requires at least one action");
        spec = new Spec(b.id, b.title, b.description, List.copyOf(b.fields.values()), List.copyOf(b.actions.values()),
                b.flow, b.nodeLabels, b.assistantId, b.recordField);
        assistant = b.assistant;
        lookup = b.lookup;
        items = b.items;
        handlers = Map.copyOf(b.handlers);
    }

    public static Builder builder(String id, String title) { return new Builder(id, title); }
    public Spec spec() { return spec; }
    public View view() { return new View(spec, items.get()); }

    /** Resolve a reference only through the registered host. Never accept item values from the browser. */
    public Item record(String id) {
        new Reference(spec.id(), id);
        var item = lookup == null ? view().items().stream().filter(i -> i.id().equals(id)).findFirst().orElse(null)
                : lookup.apply(id);
        if (item == null || !id.equals(item.id())) throw new NoSuchElementException("Record unavailable");
        return item;
    }

    public Worker assistant(String worker, String id) {
        if (assistant == null || !Objects.equals(worker, spec.assistant())) {
            throw new IllegalArgumentException("Role not authorized for this record");
        }
        var item = record(id);
        return new Worker() {
            @Override public String name() { return worker; }
            @Override public String execute(String task, RunContext context) throws Exception {
                return assistant.answer(item, task, context);
            }
        };
    }

    /** Decode a JSON object without coercing null, nested structures or numbers into strings. */
    public static Map<String, String> fields(com.fasterxml.jackson.databind.JsonNode form) {
        if (!form.isObject()) throw new IllegalArgumentException("Expected a fields object");
        var values = new LinkedHashMap<String, String>();
        for (var entry : form.properties()) {
            if (!entry.getValue().isTextual()) throw new IllegalArgumentException("Field values must be strings");
            values.put(entry.getKey(), entry.getValue().textValue());
        }
        return Collections.unmodifiableMap(values);
    }

    /** Bind only after validating and copying input. Resolve the action from the server-owned registry. */
    public Submission prepare(String actionId, Map<String, String> values) {
        return prepare(actionId, values, null);
    }

    /** An explicit selection must still resolve to the submitted record. The handler owns authorization. */
    public Submission prepare(String actionId, Map<String, String> values, Reference selection) {
        var action = spec.actions().stream().filter(a -> a.id().equals(actionId)).findFirst()
                .orElseThrow(() -> new NoSuchElementException("Unknown panel action"));
        var form = validate(values);
        if (selection != null) {
            String key = spec.recordField();
            if (key == null || !spec.id().equals(selection.panelId()))
                throw new IllegalArgumentException("Unexpected record reference");
            if (!selection.recordId().equals(form.get(key)))
                throw new FieldError(key, "操作目标与所选记录不一致，请重新选择单据");
            var current = record(selection.recordId());
            if (!selection.recordId().equals(current.values().get(key)))
                throw new FieldError(key, "记录已变化，请刷新后重新选择");
        }
        var arguments = Json.parse(Json.write(form));
        // A malformed panel operation fails before a run or approval is created.
        var bound = bind(action.id(), form);
        var capability = capability(action, bound);
        Worker worker = new Worker() {
            @Override public String name() { return spec.id(); }
            @Override public String execute(String task, RunContext context) throws Exception {
                return context.call(capability, arguments);
            }
        };
        return new Submission(worker, spec.title() + " · " + action.label() + "\n" + arguments);
    }

    /** Tool inputs use the same string-valued wire contract as the two business clients. */
    public Tool tool(String action) {
        return capability(spec.actions().stream().filter(a -> a.id().equals(action)).findFirst()
                .orElseThrow(() -> new NoSuchElementException("Unknown panel action")), null);
    }

    private Tool capability(Action action, Tool.Prepared bound) {
        var schema = Json.object().put("type", "object").put("additionalProperties", false);
        var properties = schema.putObject("properties");
        var required = schema.putArray("required");
        for (var field : spec.fields()) {
            var property = properties.putObject(field.id()).put("type", "string")
                    .put("description", field.label() + " · " + field.kind() + " " + field.hint());
            if (field.kind() == Kind.CHOICE) field.choices().forEach(property.putArray("enum")::add);
            if (field.required()) required.add(field.id());
        }
        var definition = new Tool.Spec(action.id(), action.label(), schema, action.risk());
        return new Tool() {
            @Override public Tool.Spec spec() { return definition; }
            @Override public Tool.Prepared prepare(com.fasterxml.jackson.databind.JsonNode arguments) {
                return bound != null ? bound : bind(action.id(), validate(fields(arguments)));
            }
            @Override public String invoke(com.fasterxml.jackson.databind.JsonNode args, RunContext context) throws Exception {
                return prepare(args).handler().invoke(args, context);
            }
        };
    }

    private Tool.Prepared bind(String id, Map<String, String> form) {
        var binding = handlers.get(id);
        var review = binding.review();
        var preview = review == null ? null : Objects.requireNonNull(review.apply(form));
        return new Tool.Prepared(preview, binding.requireApproval(), (args, context) -> {
            context.check();
            if (review != null && !preview.equals(review.apply(form))) {
                throw new IllegalStateException("原始记录已变化，请刷新并重新核对，本次未写入");
            }
            context.check();
            return binding.handler().apply(form, preview, context);
        });
    }

    private Map<String, String> validate(Map<String, String> submitted) {
        var remaining = new HashMap<>(submitted);
        var normalized = new LinkedHashMap<String, String>();
        for (var field : spec.fields()) {
            String value = Objects.requireNonNullElse(remaining.remove(field.id()), "").strip();
            if (value.isEmpty() && !field.required()) continue;
            if (value.isBlank() || value.length() > 16_000) throw new IllegalArgumentException("Invalid field " + field.id());
            if (field.kind() == Kind.CHOICE && !field.choices().contains(value)) {
                throw new IllegalArgumentException("Invalid choice " + field.id());
            }
            if (field.kind() == Kind.INTEGER) {
                try { Long.parseLong(value); }
                catch (NumberFormatException e) { throw new IllegalArgumentException("Invalid integer " + field.id()); }
            }
            if (field.kind() == Kind.DECIMAL && (!value.matches("-?[0-9]{1,30}(\\.[0-9]{1,12})?"))) {
                throw new FieldError(field.id(), "请输入有效小数，最多 30 位整数和 12 位小数");
            }
            if (field.kind() == Kind.DATE) {
                try {
                    if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}") || java.time.LocalDate.parse(value).getYear() == 0) {
                        throw new FieldError(field.id(), "请选择有效日期");
                    }
                } catch (java.time.DateTimeException e) { throw new FieldError(field.id(), "请选择有效日期"); }
            }
            normalized.put(field.id(), value);
        }
        if (!remaining.isEmpty()) throw new IllegalArgumentException("Unexpected form field");
        return Collections.unmodifiableMap(normalized);
    }

    public static final class Builder {
        private final String id;
        private final String title;
        private String description = "";
        private Map<String, List<String>> flow = Map.of();
        private Map<String, String> nodeLabels = Map.of();
        private Supplier<List<Item>> items = List::of;
        private final Map<String, Field> fields = new LinkedHashMap<>();
        private final Map<String, Action> actions = new LinkedHashMap<>();
        private final Map<String, Binding> handlers = new LinkedHashMap<>();
        private String assistantId;
        private String recordField;
        private Assistant assistant;
        private Function<String, Item> lookup;

        private Builder(String id, String title) { this.id = Names.check(id); this.title = Objects.requireNonNull(title); }
        public Builder flow(Map<String, List<String>> value) { flow = Objects.requireNonNull(value); return this; }
        public Builder nodeLabels(Map<String, String> labels) { nodeLabels = Map.copyOf(labels); return this; }
        public Builder description(String value) { description = Objects.requireNonNull(value); return this; }
        public Builder items(Supplier<List<Item>> source) { items = Objects.requireNonNull(source); return this; }

        /** Bind this required text field to the selected item's id in record-aware clients. */
        public Builder recordField(String field) { recordField = Names.check(field); return this; }

        public Builder assistant(String worker, Assistant value) {
            assistantId = Names.check(worker);
            assistant = Objects.requireNonNull(value);
            return this;
        }

        public Builder lookup(Function<String, Item> source) { lookup = Objects.requireNonNull(source); return this; }

        public Builder field(Field field) {
            if (fields.putIfAbsent(field.id(), field) != null) throw new IllegalArgumentException("Duplicate field");
            return this;
        }

        public Builder action(String id, String label, Tool.Risk risk, Handler handler) {
            Objects.requireNonNull(handler);
            return register(id, label, risk, null, false, (form, ignored, ctx) -> handler.apply(form, ctx));
        }

        /** Review is read-only. Commit must still check revision and permissions atomically at the source. */
        public Builder reviewedAction(String id, String label, Tool.Risk risk,
                                      Function<Map<String, String>, Tool.Preview> review, ReviewedHandler handler) {
            return register(id, label, risk, Objects.requireNonNull(review), true, handler);
        }

        Builder register(String id, String label, Tool.Risk risk, Function<Map<String, String>, Tool.Preview> review,
                         boolean requireApproval, ReviewedHandler handler) {
            var action = new Action(id, label, risk, requireApproval);
            if (actions.putIfAbsent(id, action) != null) throw new IllegalArgumentException("Duplicate action");
            handlers.put(id, new Binding(review, requireApproval, Objects.requireNonNull(handler)));
            return this;
        }

        public Builder agent(String id, String label, Worker worker) {
            return agent(id, label, Tool.Risk.READ, worker);
        }

        public Builder agent(String id, String label, Tool.Risk risk, Worker worker) {
            Objects.requireNonNull(worker);
            return action(id, label, risk, (form, c) -> c.child(id, worker, Json.write(form)));
        }

        public OperationPanel build() { return new OperationPanel(this); }
    }
}
