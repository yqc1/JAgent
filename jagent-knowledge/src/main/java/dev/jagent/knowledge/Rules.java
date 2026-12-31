package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.sql.SQLException;
import java.util.*;

import static dev.jagent.knowledge.Inputs.*;

/** Bounded, side-effect-free decisions. Never run expressions, SQL or model-generated code. */
final class Rules {
    private Rules() {}
    record Condition(String field, String op, String value) {}
    record Rule(String source, String metric, List<Condition> conditions, String yes, String no,
                String event, String from, String until, Integer minutes) {}
    record Check(String ref, Map<String,String> fields, String expected) {}
    record Outcome(String value, String reason) {
        static Outcome unknown(String reason) { return new Outcome("", reason); }
    }
    record Impact(String ref, String key, Outcome before, Outcome after, String status) {}
    record Record(String ref, String key, JsonNode fields) {}
    record Comparison(List<Impact> results, List<String> failures, List<Check> checks) {}
    private static final Set<String> OPERATORS = Set.of("is", "isNot", "present", "absent", "before", "since");
    private static final Set<String> SYSTEMS = Set.of("api", "db", "record");

    static List<Record> records(Store.Tx db, String source) throws SQLException {
        require(SYSTEMS.contains(Objects.toString(db.text(
                "SELECT kind FROM source WHERE id=? AND status<>'revoked'", source), "")), "应选择已收录且可访问的结构化记录");
        return db.all("""
                SELECT s.latest||'.'||p.id,d.path,p.body FROM source s JOIN member m ON m.snapshot=s.latest
                JOIN document d ON d.id=m.document JOIN piece p ON p.document=d.id WHERE s.id=? ORDER BY d.path LIMIT 501
                """, r -> new Record(r.getString(1), r.getString(2), Json.parse(r.getString(3))), source);
    }

    static Set<String> fields(List<Record> records) {
        Set<String> keys = new TreeSet<>();
        for (var record : records) record.fields.fieldNames().forEachRemaining(keys::add);
        return keys;
    }

    static Rule parse(Store.Tx db, JsonNode node) throws SQLException {
        if (node.isNull() || node.isMissingNode()) return null;
        String source = field(node, "source", 64);
        var fields = fields(records(db, source));
        var conditions = new ArrayList<Condition>();
        var values = node.path("conditions");
        require(values.isArray() && values.size() >= 1 && values.size() <= 5, "请指定 1 至 5 个条件");
        for (var value : values) {
            String name = field(value, "field", 80);
            String op = field(value, "op", 20);
            require(fields.contains(name) && OPERATORS.contains(op), "请使用来源中已有的字段和支持的比较方式");
            var expected = op.equals("present") || op.equals("absent") ? "" : field(value, "value", 160);
            if (op.equals("since") || op.equals("before")) time(value, "value", 0);
            conditions.add(new Condition(name, op, expected));
        }
        String event = optional(node, "event", 80);
        require(time(node, "from", Long.MIN_VALUE) < time(node, "until", Long.MAX_VALUE), "开始时间应早于结束时间");
        Integer minutes = null;
        if (node.hasNonNull("minutes")) {
            require(node.path("minutes").isIntegralNumber() && node.path("minutes").canConvertToInt(), "请填写自然分钟");
            minutes = node.path("minutes").intValue();
            require(minutes > 0 && minutes <= 525600, "时限须在 1 到 525600 分钟内");
        }
        String from = optional(node, "from", 48);
        String until = optional(node, "until", 48);
        require(event.isEmpty() ? (from.isEmpty() && until.isEmpty() && minutes == null) : fields.contains(event),
                "按生效区间或时限计算时必须指定业务时间字段");
        return new Rule(source, field(node,"metric", 64), List.copyOf(conditions), field(node,"yes",120),
                optional(node,"no",120), event, from, until, minutes);
    }

    static Outcome evaluate(Rule rule, JsonNode data) {
        if (rule == null) return Outcome.unknown("无已发布口径");
        try {
            java.time.Instant when = null;
            if (!rule.event.isEmpty()) {
                if (!data.path(rule.event).isTextual()) return Outcome.unknown("缺少业务时间 · " + rule.event);
                when = java.time.Instant.parse(data.path(rule.event).asText());
                if ((!rule.from.isEmpty() && when.isBefore(java.time.Instant.parse(rule.from))) ||
                        (!rule.until.isEmpty() && !when.isBefore(java.time.Instant.parse(rule.until))))
                    return Outcome.unknown("不在适用区间");
            }
            boolean passes = true;
            for (var cond : rule.conditions) {
                boolean present = data.hasNonNull(cond.field) && !data.path(cond.field).asText().isBlank();
                if (!present && !Set.of("present","absent").contains(cond.op)) return Outcome.unknown("缺少字段 · " + cond.field);
                String value = data.path(cond.field).asText();
                passes &= switch (cond.op) {
                    case "present" -> present;
                    case "absent" -> !present;
                    case "is" -> value.equals(cond.value);
                    case "isNot" -> !value.equals(cond.value);
                    case "before" -> java.time.Instant.parse(value).isBefore(java.time.Instant.parse(cond.value));
                    case "since" -> !java.time.Instant.parse(value).isBefore(java.time.Instant.parse(cond.value));
                    default -> throw new IllegalStateException("未知条件");
                };
            }
            if (!passes) return rule.no.isEmpty() ? Outcome.unknown("条件未满足") : new Outcome(rule.no,"条件未满足");
            return new Outcome(rule.yes + (rule.minutes == null ? "" : " · " + when.plusSeconds(60L * rule.minutes)), "条件全部满足");
        } catch (java.time.DateTimeException | ArithmeticException e) {
            return Outcome.unknown("业务时间缺失或时区无效");
        }
    }

    /** An amendment takes effect at its inclusive lower bound. Later records never fall
     * back merely because the newest rule is inapplicable, expired or lacks evidence. */
    static Wiki.Page applicable(List<Wiki.Page> timeline, JsonNode row) {
        if (timeline.isEmpty()) return null;
        Wiki.Page active = timeline.getFirst();
        for (int i=1; i<timeline.size(); i++) {
            Rule rule = active.content().rule();
            if (rule == null || rule.from.isEmpty() || !row.path(rule.event).isTextual()) break;
            try {
                if (!java.time.Instant.parse(row.path(rule.event).textValue()).isBefore(
                        java.time.Instant.parse(rule.from))) break;
            } catch (java.time.DateTimeException e) { break; }
            var earlier = timeline.get(i);
            Rule old = earlier.content().rule();
            if (old == null || !old.event.equals(rule.event) || !old.source.equals(rule.source)
                    || !old.metric.equals(rule.metric) || !active.content().purpose().equals(earlier.content().purpose())) break;
            active = earlier;
        }
        return active;
    }

    private static Rule effective(List<Wiki.Page> versions, JsonNode row) {
        var active = applicable(versions, row);
        return active == null ? null : active.content().rule();
    }

    /** Exactly the inputs used by the predicate, date window and duration. */
    static Set<String> requiredFields(Rule rule) {
        var keys = new LinkedHashSet<String>();
        for (var c : rule.conditions) keys.add(c.field);
        if (!rule.event.isEmpty()) keys.add(rule.event);
        return keys;
    }

    static Comparison compare(Store.Tx db, List<Wiki.Page> published, Wiki.Draft draft, List<String> save) throws SQLException {
        var previous = published.isEmpty() ? null : published.getFirst().content().rule();
        var candidate = draft.content().rule();
        var proposed = new ArrayList<Wiki.Page>();
        proposed.add(new Wiki.Page(draft.page(),draft.base()+1,draft.at(),draft.content(),draft.stale()));
        proposed.addAll(published);
        var results = new ArrayList<Impact>();
        var failures = new ArrayList<String>();
        var checks = new ArrayList<Check>();
        for (var check : draft.content().checks()) {
            var row = tree(check.fields);
            if (!evaluate(effective(proposed,row),row).value.equals(check.expected))
                failures.add("保留案例 " + check.ref + " 的预期是「" + check.expected + "」");
            checks.add(check);
        }
        if (previous != null && candidate != null && !previous.source.equals(candidate.source))
            failures.add("修改记录源请新建独立条目，保留旧口径的适用范围");
        var wanted = new HashSet<>(save);
        Rule dataset = candidate != null ? candidate : previous;
        if (dataset != null) for (var record : records(db, dataset.source)) {
            var before = evaluate(effective(published,record.fields), record.fields);
            var selected = effective(proposed, record.fields);
            var after = evaluate(selected, record.fields);
            String status = after.value.isEmpty() ? "unknown" : before.value.equals(after.value) ? "same" : "changed";
            results.add(new Impact(record.ref, record.key, before, after, status));
            if (wanted.remove(record.ref)) {
                require(!after.value.isEmpty() && selected != null, "不能把未判定的结果作为确定案例");
                var minimum = new TreeMap<String,String>();
                for (String key : requiredFields(selected)) if (record.fields.hasNonNull(key)) {
                    String value = record.fields.path(key).asText();
                    require(value.length() <= 200, "案例字段过长，请先脱敏");
                    minimum.put(key, value);
                }
                var check = new Check(record.ref, minimum, after.value);
                if (!checks.contains(check)) checks.add(check);
            }
        }
        require(wanted.isEmpty() && checks.size() <= 60, "请重新选择当前版本的核对案例，每篇最多 60 条");
        return new Comparison(results, failures, checks);
    }
}
