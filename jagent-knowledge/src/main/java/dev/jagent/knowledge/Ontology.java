package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;

import java.sql.SQLException;
import java.text.Normalizer;
import java.time.Instant;
import java.util.*;

import static dev.jagent.knowledge.Inputs.*;

/** Single-valued, evidence-backed assertions. Names alone never merge objects across sources. */
final class Ontology {
    private Ontology() {}

    record Fact(String source, String ref, String type, String key, String field, String value,
                String targetType, String targetKey, String from, String until) {
        String identity() { return hash(source + "\n" + type + "\n" + key); }
        boolean active(long asOf) { return start(from) <= asOf && asOf < end(until); }
        boolean conflicts(Fact other) {
            return identity().equals(other.identity()) && field.equals(other.field)
                    && (!value.equals(other.value) || !targetType.equals(other.targetType) || !targetKey.equals(other.targetKey))
                    && start(from) < end(other.until) && start(other.from) < end(until);
        }
    }
    record Assertion(String page, int version, long recorded, String title, String purpose, Fact fact) {}
    record Type(String name, List<String> fields, int instances) {}
    record Graph(List<Assertion> facts, List<Type> types) {}
    record Related(String page, int version, String title, String reason, String ref) {}

    /** Published labels and one hop of explicit links, separately from raw full-text matches.
     * Never infer a same-name join and never search across a source filter. */
    static List<Related> related(List<Wiki.Page> pages, String query, long asOf) {
        String term = canonical(query);
        if (term.length() < 2) return List.of();
        var hits = new LinkedHashMap<String,Related>();
        var candidates = pages.stream().filter(p -> !p.stale()).toList();
        for (var page : candidates) {
            var c = page.content();
            String ref = c.citations().getFirst().ref();
            String reason = matches(term,c.title()) ? "词条标题" : "";
            if (matches(term,c.purpose())) reason = "工作用途";
            if (c.rule()!=null && matches(term,c.rule().metric())) reason = "已发布规则";
            for (var f : c.facts()) {
                if (!f.active(asOf)) continue;
                if (matches(term,f.key()) || matches(term,f.targetKey()) || matches(term,f.field())
                        || matches(term,f.value())) {
                    reason = f.type() + " · " + f.field();
                    ref = f.ref();
                    break;
                }
            }
            if (!reason.isEmpty()) hits.put(page.page(),new Related(page.page(),page.version(),c.title(),reason,ref));
            if (hits.size()==5) return List.copyOf(hits.values());
        }
        var direct = Set.copyOf(hits.keySet());
        for (var page : candidates) {
            if (direct.contains(page.page())) continue;
            for (String target : page.content().links().keySet()) {
                if (direct.contains(target)) {
                    hits.put(page.page(), new Related(page.page(),page.version(),page.content().title(),
                            "引用「"+hits.get(target).title()+"」",page.content().citations().getFirst().ref()));
                    break;
                }
            }
            if (hits.size()==5) break;
        }
        return List.copyOf(hits.values());
    }

    private static String canonical(String text) {
        return Normalizer.normalize(text,Normalizer.Form.NFKC).strip().toLowerCase(Locale.ROOT);
    }

    private static boolean matches(String query, String value) {
        String term = canonical(value);
        return term.length() > 1 && (term.contains(query) || query.contains(term));
    }

    static long start(String s) { return s.isBlank() ? Long.MIN_VALUE : Instant.parse(s).toEpochMilli(); }
    static long end(String s) { return s.isBlank() ? Long.MAX_VALUE : Instant.parse(s).toEpochMilli(); }

    private static String identifier(JsonNode node, String name) {
        var id = field(node, name, 120);
        require(id.chars().noneMatch(Character::isISOControl), "对象标识中不能包含控制字符");
        return id;
    }

    static List<Fact> parse(Store.Tx db, JsonNode input, Set<String> allowed) throws SQLException {
        if (!input.isArray()) { require(input.isMissingNode(), "请检查对象列表"); return List.of(); }
        require(input.size() <= 24, "每篇词条最多 24 个对象属性");
        var facts = new LinkedHashSet<Fact>();
        for (var item : input) {
            String ref = field(item, "ref", 38);
            require(allowed.contains(ref), "对象的依据必须是本词条的原文引用");
            var hit = Evidence.read(db, ref, true);
            require(!hit.kind().equals("note"), "模型回复只能作为笔记，事实请引用原始资料");
            require(time(item, "from", Long.MIN_VALUE) < time(item, "until", Long.MAX_VALUE), "事实适用区间无效");
            String targetType = optional(item,"targetType",120);
            String targetKey = optional(item,"targetKey",120);
            require(targetType.isEmpty() == targetKey.isEmpty(), "关联对象须同时给出类型和标识");
            facts.add(new Fact(hit.source(), ref, identifier(item,"type"), identifier(item,"key"),
                    identifier(item,"field"), field(item,"value", 500), targetType, targetKey,
                    optional(item, "from", 48), optional(item, "until", 48)));
        }
        return List.copyOf(facts);
    }

    static Graph graph(List<Wiki.Page> pages, long asOf, String purpose) {
        var facts = new ArrayList<Assertion>();
        var typeFields = new TreeMap<String, Set<String>>();
        var instances = new TreeMap<String, Set<String>>();
        for (var page : pages) {
            if (page.stale() || !purpose.isEmpty() && !purpose.equals(page.content().purpose())) continue;
            for (var fact : page.content().facts()) {
                if (!fact.active(asOf)) continue;
                facts.add(new Assertion(page.page(), page.version(), page.at(), page.content().title(),
                        page.content().purpose(), fact));
                typeFields.computeIfAbsent(fact.type, k -> new TreeSet<>()).add(fact.field);
                instances.computeIfAbsent(fact.type, k -> new HashSet<>()).add(fact.identity());
            }
        }
        return new Graph(facts, typeFields.entrySet().stream().map(e -> new Type(e.getKey(),
                List.copyOf(e.getValue()), instances.get(e.getKey()).size())).toList());
    }
}
