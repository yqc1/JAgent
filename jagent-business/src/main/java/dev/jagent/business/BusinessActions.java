package dev.jagent.business;

import dev.jagent.core.*;
import dev.jagent.business.OperationPanel.Kind;
import dev.jagent.business.annotation.Field;

import java.lang.reflect.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * Project annotated methods to both front ends and tools. Only explicitly annotated
 * methods and arguments are considered. Nothing is executed during registration.
 */
public final class BusinessActions implements AgentModule {
    /** Optional per-service read-only review. A revision can be passed back via Tool.Preview. */
    @FunctionalInterface
    public interface Reviewer {
        Tool.Preview review(String action, Map<String, String> fields);
    }

    private record Argument(Class<?> type, OperationPanel.Field field) {
        Object convert(Map<String, String> form, Tool.Preview review, RunContext context) {
            if (type == RunContext.class) return context;
            if (type == Tool.Preview.class) return review;
            String value = form.get(field.id());
            if (value == null) return null;
            try {
                if (type == String.class) return value;
                if (type == long.class || type == Long.class) return Long.valueOf(value);
                if (type == int.class || type == Integer.class) return Integer.valueOf(value);
                if (type == BigDecimal.class) return new BigDecimal(value);
                if (type == LocalDate.class) return LocalDate.parse(value);
                if (type == boolean.class || type == Boolean.class) return Boolean.valueOf(value);
                for (var member : type.getEnumConstants()) {
                    if (((Enum<?>) member).name().equals(value)) return member;
                }
            } catch (NumberFormatException e) {
                throw new OperationPanel.FieldError(field.id(), field.label() + "超出数值范围");
            }
            throw new OperationPanel.FieldError(field.id(), "请选择有效的" + field.label());
        }
    }

    private final List<OperationPanel> panels;
    private final List<Tool> tools;

    public static BusinessActions from(Object bean) {
        return new BusinessActions(Objects.requireNonNull(bean));
    }

    private BusinessActions(Object bean) {
        var forms = new ArrayList<OperationPanel>();
        var capabilities = new ArrayList<Tool>();
        var ids = new HashSet<String>();
        var methods = Arrays.stream(bean.getClass().getMethods())
                .filter(m -> !m.isSynthetic() && !m.isBridge() && m.isAnnotationPresent(AgentAction.class))
                .sorted(Comparator.comparing(Method::getName)).toList();
        for (var method : methods) {
            var action = method.getAnnotation(AgentAction.class);
            String id = Names.check(action.id().isEmpty() ? method.getName() : action.id());
            if (!ids.add(id)) throw new IllegalArgumentException("Duplicate business action " + id);
            if (!action.panel() && !action.tool()) throw new IllegalArgumentException("No enabled adapter for " + id);
            if (Modifier.isStatic(method.getModifiers()) || method.getReturnType() == void.class
                    || !method.canAccess(bean) && !method.trySetAccessible()) {
                throw new IllegalArgumentException("Expected an accessible instance method with a result: " + id);
            }
            var builder = OperationPanel.builder(id, action.name()).description(action.description());
            var args = Arrays.stream(method.getParameters()).map(BusinessActions::argument).toList();
            var injected = new HashSet<Class<?>>();
            for (var arg : args) {
                if (arg.field() != null) builder.field(arg.field());
                else if (!injected.add(arg.type())) throw new IllegalArgumentException("Repeated injected argument: " + id);
            }
            String label = action.label().isBlank() ? action.name() : action.label();
            var panel = builder.register(id, label, action.risk(), form -> {
                for (var arg : args) arg.convert(form, null, null);
                if (bean instanceof Reviewer source) return source.review(id, form);
                var changes = args.stream().map(Argument::field).filter(Objects::nonNull)
                        .filter(f -> form.containsKey(f.id()))
                        .map(f -> new Tool.Change(f.label(), null, form.get(f.id()))).toList();
                return new Tool.Preview(label, "", changes, List.of());
            }, action.approval(), (form, review, context) -> {
                var parameters = args.stream().map(a -> a.convert(form, review, context)).toArray();
                try {
                    Object result = method.invoke(bean, parameters);
                    return result instanceof String text ? text : Json.write(result);
                } catch (InvocationTargetException e) {
                    if (e.getCause() instanceof Exception cause) throw cause;
                    throw e;
                }
            }).build();
            if (action.panel()) forms.add(panel);
            if (action.tool()) capabilities.add(panel.tool(id));
        }
        panels = List.copyOf(forms);
        tools = List.copyOf(capabilities);
    }

    private static Argument argument(Parameter parameter) {
        Class<?> type = parameter.getType();
        var input = parameter.getAnnotation(Field.class);
        if (type == RunContext.class || type == Tool.Preview.class) {
            if (input != null) throw new IllegalArgumentException("Internal parameter cannot be exposed");
            return new Argument(type, null);
        }
        if (input == null) throw new IllegalArgumentException("Annotate each input with @Field");
        if (input.id().isBlank() && !parameter.isNamePresent()) {
            throw new IllegalArgumentException("Use @Field(id=...) or compile with -parameters");
        }
        if (!input.required() && type.isPrimitive()) throw new IllegalArgumentException("Optional inputs require a nullable type");
        String id = input.id().isBlank() ? parameter.getName() : input.id();
        var choices = List.of(input.choices());
        if (type != String.class && (input.multiline() || !choices.isEmpty())
                || input.multiline() && !choices.isEmpty()) throw new IllegalArgumentException("Incompatible options for " + id);
        Kind kind;
        if (type == String.class) kind = !choices.isEmpty() ? Kind.CHOICE : input.multiline() ? Kind.MULTILINE : Kind.TEXT;
        else if (type == int.class || type == Integer.class || type == long.class || type == Long.class) kind = Kind.INTEGER;
        else if (type == BigDecimal.class) kind = Kind.DECIMAL;
        else if (type == LocalDate.class) kind = Kind.DATE;
        else if (type == boolean.class || type == Boolean.class) {
            kind = Kind.CHOICE;
            choices = List.of("true", "false");
        } else if (type.isEnum()) {
            kind = Kind.CHOICE;
            choices = Arrays.stream(type.getEnumConstants()).map(e -> ((Enum<?>) e).name()).toList();
        } else throw new IllegalArgumentException("Unsupported business field type " + type.getName());
        return new Argument(type, new OperationPanel.Field(id, input.value(), kind, input.required(), choices, input.hint()));
    }

    public List<OperationPanel> panels() { return panels; }
    public List<Tool> tools() { return tools; }

    @Override public void configure(Catalog.Builder catalog) {
        panels.forEach(catalog::panel);
        tools.forEach(catalog::tool);
    }
}
