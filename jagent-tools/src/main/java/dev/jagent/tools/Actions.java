package dev.jagent.tools;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.jagent.core.*;
import java.lang.reflect.*;
import java.util.*;

/** Reflective adapter with explicit method opt-in and fail-fast schema validation. */
public final class Actions {
    private Actions() {}

    public static List<Tool> from(Object bean) {
        var tools = new TreeMap<String, Tool>();
        for (var method : bean.getClass().getMethods()) {
            var action = method.getAnnotation(Action.class);
            if (action == null || method.isSynthetic() || method.isBridge()) continue;
            if (!method.canAccess(Modifier.isStatic(method.getModifiers()) ? null : bean) && !method.trySetAccessible()) {
                throw new IllegalArgumentException("Inaccessible action " + method.getName());
            }
            String name = action.name().isEmpty() ? method.getName() : action.name();
            var parameters = method.getParameters();
            var schema = object();
            var names = new String[parameters.length];
            for (int i = 0; i < parameters.length; i++) {
                var p = parameters[i];
                if (p.getType() == RunContext.class) continue;
                var arg = p.getAnnotation(Arg.class);
                if (arg == null && !p.isNamePresent()) throw new IllegalArgumentException("Use @Arg or compile with -parameters");
                names[i] = Names.check(arg != null ? arg.value() : p.getName());
                var property = describe(p.getType(), new HashSet<>());
                if (arg != null && !arg.description().isBlank()) property.put("description", arg.description());
                add(schema, names[i], property);
            }
            var spec = new Tool.Spec(name, action.value(), schema, action.risk());
            Tool tool = Tool.of(spec, (args, context) -> {
                Object[] values = new Object[parameters.length];
                for (int i = 0; i < parameters.length; i++) {
                    values[i] = names[i] == null ? context : Json.convert(args.get(names[i]), parameters[i].getType());
                }
                try {
                    Object result = method.invoke(bean, values);
                    return result instanceof String string ? string : Json.write(result);
                } catch (InvocationTargetException e) {
                    if (e.getCause() instanceof Exception cause) throw cause;
                    throw e;
                }
            });
            if (tools.putIfAbsent(name, tool) != null) throw new IllegalArgumentException("Duplicate action " + name);
        }
        return List.copyOf(tools.values());
    }

    private static ObjectNode object() {
        var node = Json.object().put("type", "object").put("additionalProperties", false);
        node.putObject("properties");
        node.putArray("required");
        return node;
    }

    private static void add(ObjectNode schema, String name, JsonNode item) {
        var props = (ObjectNode) schema.get("properties");
        if (props.has(name)) throw new IllegalArgumentException("Duplicate argument " + name);
        props.set(name, item);
        schema.withArray("required").add(name);
    }

    private static ObjectNode describe(Class<?> type, Set<Class<?>> stack) {
        var schema = Json.object();
        if (type == String.class) return schema.put("type", "string");
        if (type == boolean.class || type == Boolean.class) return schema.put("type", "boolean");
        if (Set.of(int.class, Integer.class, long.class, Long.class).contains(type)) return schema.put("type", "integer");
        if (Set.of(float.class, Float.class, double.class, Double.class).contains(type)) return schema.put("type", "number");
        if (type.isEnum()) {
            var choices = schema.put("type", "string").putArray("enum");
            for (Object value : type.getEnumConstants()) choices.add(((Enum<?>) value).name());
            return schema;
        }
        if (type.isArray()) {
            schema.put("type", "array").set("items", describe(type.getComponentType(), stack));
            return schema;
        }
        if (type.isRecord() && stack.add(type)) {
            var result = object();
            for (var component : type.getRecordComponents()) {
                add(result, component.getName(), describe(component.getType(), stack));
            }
            stack.remove(type);
            return result;
        }
        throw new IllegalArgumentException("Unsupported or recursive tool argument type: " + type.getName());
    }
}
