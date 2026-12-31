package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.util.*;

import static dev.jagent.knowledge.Inputs.*;

/** Discover rows in an already authorized JSON response without storing the envelope.
 * A path selects one array, never a join, wildcard, script or network operation. */
final class ApiRecords {
    private ApiRecords() {}
    record Shape(String pointer, int count, List<String> fields, List<String> keys) {}

    static JsonNode parse(JsonNode request) {
        String raw = field(request,"text",100_000);
        try {
            return Json.parse(raw.startsWith("\ufeff") ? raw.substring(1) : raw);
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException("请粘贴 API 返回的 JSON 对象或记录数组");
        }
    }

    static List<Shape> inspect(JsonNode document) {
        var candidates = new ArrayList<Shape>();
        find(document,"",0,candidates);
        candidates.sort(Comparator.comparing((Shape shape) -> shape.keys().isEmpty())
                .thenComparing(Comparator.comparingInt(Shape::count).reversed()));
        return List.copyOf(candidates);
    }

    private static boolean usable(String key) {
        return !key.isBlank() && key.equals(key.strip()) && key.length() <= 80
                && key.chars().noneMatch(Character::isISOControl) && Sources.allowedField(key);
    }

    private static String segment(String key) {
        return key.replace("~","~0").replace("/","~1");
    }

    private static void find(JsonNode node, String path, int depth, List<Shape> shapes) {
        if (depth > 7 || path.length() > 240 || shapes.size() >= 40) return;
        if (node.isArray()) {
            if (node.isEmpty() || node.size() > 500) return;
            for (var row : node) if (!row.isObject()) return;
            describe(node,path,shapes);
            // A single wrapper is common in calendar and report responses. Never flatten
            // sibling objects together or pick the first of several possible parents.
            if (node.size() == 1) find(node.get(0),path+"/0",depth+1,shapes);
        } else if (node.isObject()) {
            if (depth == 0) describe(node,path,shapes);
            node.properties().forEach(entry -> {
                if (usable(entry.getKey()) && entry.getValue().isContainerNode())
                    find(entry.getValue(),path+"/"+segment(entry.getKey()),depth+1,shapes);
            });
        }
    }

    private static void describe(JsonNode node, String pointer, List<Shape> shapes) {
        var rows = rows(node);
        var fields = new LinkedHashSet<String>();
        for (var row : rows) columns(row,"",0,fields);
        if (fields.isEmpty()) return;
        var keys = new ArrayList<String>();
        for (var key : fields) {
            var unique = new HashSet<String>();
            for (var row : rows) {
                var value = cell(row,key);
                if (!value.isTextual() && !value.isIntegralNumber()) break;
                String id = value.asText().strip();
                if (id.isEmpty() || id.length() > 160 || id.chars().anyMatch(Character::isISOControl)
                        || !unique.add(id)) break;
            }
            if (unique.size() == rows.size()) keys.add(key);
        }
        keys.sort(Comparator.comparingInt(ApiRecords::preference));
        shapes.add(new Shape(pointer,rows.size(),List.copyOf(fields),List.copyOf(keys)));
    }

    private static int preference(String key) {
        return switch (key.toLowerCase(Locale.ROOT)) {
            case "id", "uid", "uuid", "编号" -> 0;
            case "key", "code", "number", "编码" -> 1;
            default -> key.startsWith("/") ? 3 : 2;
        };
    }

    private static void columns(JsonNode node, String path, int depth, Set<String> fields) {
        if (depth > 5 || fields.size() >= 120 || path.length() > 80) return;
        if (node.isObject()) {
            node.properties().forEach(entry -> {
                String name = entry.getKey();
                if (!usable(name) || fields.size() >= 120) return;
                String next = path+"/"+segment(name);
                if (entry.getValue().isValueNode()) {
                    String field = path.isEmpty() && !name.startsWith("/") ? name : next;
                    if (field.length() <= 80) fields.add(field);
                } else columns(entry.getValue(),next,depth+1,fields);
            });
        } else if (node.isArray() && node.size() <= 8) {
            for (int i=0; i<node.size(); i++) columns(node.get(i),path+"/"+i,depth+1,fields);
        } else if (node.isValueNode() && !path.isEmpty()) fields.add(path);
    }

    private static JsonNode cell(JsonNode row, String field) {
        return field.startsWith("/") ? row.at(field) : row.path(field);
    }

    static List<JsonNode> rows(JsonNode node) {
        if (!node.isArray()) return List.of(node);
        var result = new ArrayList<JsonNode>();
        node.forEach(result::add);
        return result;
    }

    static List<JsonNode> project(JsonNode document, String pointer, String key, List<String> fields) {
        require((pointer.isEmpty() || pointer.startsWith("/")) && fields.contains(key), "请选择记录列表、主键和收录字段");
        var selected = document.at(pointer);
        require(selected.isArray() || selected.isObject(), "未找到原先的记录列表，请重新识别");
        if (selected.isArray() && selected.isEmpty()) return List.of();
        var shape = inspect(document).stream().filter(s -> s.pointer.equals(pointer)).findFirst()
                .orElseThrow(() -> new IllegalStateException("所选数据需为可识别的对象或最多 500 条记录"));
        require(shape.keys.contains(key), "主键缺失或不唯一，请重新识别记录");
        require(shape.fields.containsAll(fields), "字段结构已变化，请重新识别并检查收录范围");
        var result = new ArrayList<JsonNode>();
        for (var row : rows(selected)) {
            var projected = Json.object();
            for (String field : fields) {
                var value = cell(row,field);
                if (!value.isMissingNode()) projected.set(field,value);
            }
            result.add(projected);
        }
        return result;
    }
}
