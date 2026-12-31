package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.sql.SQLException;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;

import static dev.jagent.knowledge.Inputs.*;

/** Only the host can publish. An editable proposal has no effect on an employee or on an existing answer. */
final class Wiki {
    private Wiki() {}
    record Citation(String ref, String quote) {}
    record Content(String title, String body, String notes, String purpose, List<Citation> citations,
                   List<Ontology.Fact> facts, Rules.Rule rule, List<Rules.Check> checks,
                   Map<String,Integer> links, int restored, String caseRevision) {}
    record Page(String page, int version, long at, Content content, boolean stale) {}
    record Draft(String id, String page, int base, long at, Content content, boolean stale) {}
    record Review(long revision, Draft draft, Page previous, Rules.Comparison comparison, List<String> blockers,
                  List<String> dependents, int suspended, List<String> unverifiedCalls) {}
    record Impact(List<String> pages, List<String> drafts, int grants) {}

    static Content decode(String data) { return Json.convert(Json.parse(data), Content.class); }

    private static boolean directlyVisible(Store.Tx tx, Content data) throws SQLException {
        for (var cite : data.citations) if (Evidence.find(tx, cite.ref) == null) return false;
        if (data.rule != null && tx.number("SELECT count(*) FROM source WHERE id=? AND status<>'revoked'", data.rule.source()) != 1)
            return false;
        for (var check : data.checks) if (Evidence.find(tx, check.ref()) == null) return false;
        return true;
    }

    // An old article may cite v1 of a page whose v2 uses different sources. Checking only
    // the latest page would let revoked material reappear through history or rollback.
    // The cache lives only for this read. Authorizations are rechecked on every operation.
    private static final class Visibility {
        private final Set<Map.Entry<String,Integer>> permitted = new HashSet<>();

        boolean allows(Store.Tx tx, Content data) throws SQLException {
            if (!directlyVisible(tx, data)) return false;
            if (data.links.isEmpty()) return true;
            var pending = new ArrayDeque<>(data.links.entrySet());
            var visited = new HashSet<Map.Entry<String,Integer>>();
            while (!pending.isEmpty()) {
                var link = pending.removeFirst();
                if (permitted.contains(link) || !visited.add(link)) continue;
                String encoded = tx.text("SELECT data FROM wiki WHERE page=? AND version=?",
                        link.getKey(), link.getValue());
                if (encoded == null) return false;
                Content target = decode(encoded);
                if (!directlyVisible(tx, target)) return false;
                pending.addAll(target.links.entrySet());
            }
            permitted.addAll(visited);
            return true;
        }
    }

    static boolean versionVisible(Store.Tx tx, String page, int version) throws SQLException {
        String raw = tx.text("SELECT data FROM wiki WHERE page=? AND version=?", page, version);
        return raw != null && new Visibility().allows(tx, decode(raw));
    }

    private static boolean stale(Store.Tx tx, Content data) throws SQLException {
        return stale(tx, data, Long.MAX_VALUE);
    }

    private static boolean stale(Store.Tx tx, Content data, long knownAt) throws SQLException {
        for (var cite : data.citations) {
            if (!Evidence.currentAt(tx, Evidence.find(tx, cite.ref), knownAt)) return true;
        }
        for (var link : data.links.entrySet()) {
            if (tx.number("SELECT max(version) FROM wiki WHERE page=? AND at<=?", link.getKey(), knownAt)
                    != link.getValue()) return true;
        }
        return false;
    }

    private static Page page(Store.Tx tx, String key, int version, long at, Content data, long knownAt,
                             Visibility visibility) throws SQLException {
        if (!visibility.allows(tx, data)) return null;
        return new Page(key, version, at, data, stale(tx, data, knownAt));
    }

    static List<Page> pages(Store.Tx tx, long knownAt) throws SQLException {
        var visibility = new Visibility();
        var pages = tx.all("""
                SELECT w.page,w.version,w.at,w.data FROM wiki w
                JOIN (SELECT page,max(version) AS v FROM wiki WHERE at<=? GROUP BY page) latest
                ON latest.page=w.page AND latest.v=w.version ORDER BY w.at DESC
                """, r -> page(tx, r.getString(1), r.getInt(2), r.getLong(3), decode(r.getString(4)), knownAt, visibility), knownAt);
        pages.removeIf(Objects::isNull);
        var ids = new HashSet<String>();
        var invalid = new HashSet<String>();
        for (var p : pages) { ids.add(p.page); if (p.stale) invalid.add(p.page); }
        boolean changed;
        do {
            changed = false;
            for (var p : pages) {
                if (!ids.containsAll(p.content.links.keySet())) changed |= ids.remove(p.page);
                if (!Collections.disjoint(invalid, p.content.links.keySet())) changed |= invalid.add(p.page);
            }
        } while (changed);
        pages.removeIf(p -> !ids.contains(p.page));
        pages.replaceAll(p -> !p.stale && invalid.contains(p.page) ? new Page(p.page, p.version, p.at, p.content, true) : p);
        return pages;
    }

    static Page latest(Store.Tx tx, String id) throws SQLException {
        return pages(tx, Long.MAX_VALUE).stream().filter(p -> p.page.equals(id)).findFirst().orElse(null);
    }

    static List<Page> history(Store.Tx tx, String id) throws SQLException {
        require(latest(tx, id) != null, "词条不存在或依据已撤权");
        var visibility = new Visibility();
        var rows = tx.all("SELECT version,at,data FROM wiki WHERE page=? ORDER BY version DESC",
                r -> page(tx, id, r.getInt(1), r.getLong(2), decode(r.getString(3)), Long.MAX_VALUE, visibility), id);
        rows.removeIf(Objects::isNull);
        return rows;
    }

    /** Only a continuous, visible chain may supply an earlier clause. A withdrawn page,
     * changed purpose, replaced record source or invalid citation terminates that chain. */
    static List<Page> ruleHistory(Store.Tx tx, Page first, long knownAt) throws SQLException {
        if (first == null || first.stale || first.content.rule == null) return List.of();
        var original = first.content.rule;
        var result = new ArrayList<Page>();
        result.add(first);
        if (original.from().isEmpty()) return result;
        var visibility = new Visibility();
        var older = tx.all("SELECT version,at,data FROM wiki WHERE page=? AND version<? AND at<=? ORDER BY version DESC",
                row -> page(tx, first.page, row.getInt(1),row.getLong(2),decode(row.getString(3)),knownAt, visibility),
                first.page,first.version,knownAt);
        for (var item : older) {
            if (item == null || item.version != result.getLast().version - 1 || item.stale
                    || !item.content.purpose.equals(first.content.purpose)) break;
            var rule = item.content.rule;
            if (rule == null || !original.source().equals(rule.source()) || !original.metric().equals(rule.metric())
                    || !original.event().equals(rule.event())) break;
            result.add(item);
            if (rule.from().isEmpty()) break;
        }
        return result;
    }

    static List<Draft> drafts(Store.Tx tx) throws SQLException {
        var list = new ArrayList<Draft>();
        var visibility = new Visibility();
        Set<String> visibleLinks = new HashSet<>();
        for (var p : pages(tx, Long.MAX_VALUE)) visibleLinks.add(p.page);
        for (var d : tx.all("SELECT id,page,base,at,data FROM draft ORDER BY at DESC",
                r -> new Draft(r.getString(1), r.getString(2), r.getInt(3), r.getLong(4), decode(r.getString(5)),false))) {
            if (visibility.allows(tx, d.content) && visibleLinks.containsAll(d.content.links.keySet()))
                list.add(new Draft(d.id, d.page, d.base, d.at, d.content, stale(tx,d.content)
                        || tx.number("SELECT max(version) FROM wiki WHERE page=?", d.page) != d.base));
        }
        return list;
    }

    static Draft draft(Store.Tx tx, String id) throws SQLException {
        return drafts(tx).stream().filter(d -> d.id.equals(id)).findFirst()
                .orElseThrow(() -> new IllegalStateException("草稿已变化或依据不可用"));
    }

    static Draft edit(Store.Tx tx, JsonNode request) throws SQLException {
        String replace = optional(request, "replace", 40);
        String page = optional(request, "page", 40);
        Draft existing = replace.isEmpty() ? null : draft(tx, replace);
        if (existing != null) page = existing.page;
        Page old = page.isEmpty() ? null : latest(tx, page);
        require(page.isEmpty() || old != null || (existing != null && existing.base == 0), "请选择可用的词条");
        int version = old == null ? 0 : old.version;
        require(existing == null || existing.base == version, "该草稿已有新版本，请重新核对");
        if (page.isEmpty()) page = id();
        var input = request.path("content");
        var cites = new ArrayList<Citation>();
        var refs = new LinkedHashSet<String>();
        var selected = input.path("citations");
        require(selected.isArray() && !selected.isEmpty() && selected.size() <= 12, "请指定 1 到 12 段原文");
        for (var value : selected) {
            String ref = field(value,"ref",38);
            refs.add(ref);
            var hit = Evidence.read(tx, ref, true);
            String quote = field(value,"quote",1200);
            require(hit.body().contains(quote), "引文与原始内容不一致，请重新选择原文");
            var citation = new Citation(ref, quote);
            if (!cites.contains(citation)) cites.add(citation);
        }
        var facts = Ontology.parse(tx, input.path("facts"), refs);
        var rule = Rules.parse(tx, input.path("rule"));
        String purpose = optional(input,"purpose",100);
        if (rule != null) {
            require(!purpose.isEmpty(), "请限定规则适用的工作用途");
            boolean original = false;
            for (var cite : cites) original |= !Evidence.read(tx,cite.ref,true).kind().equals("note");
            require(original, "规则须有一条原始依据，不能只使用模型回复");
        }
        var links = new TreeMap<String,Integer>();
        for (String link : strings(input,"links", 20,40)) {
            Page target = latest(tx,link);
            require(!link.equals(page) && target != null && !target.stale, "关联词条不可用或指向自身");
            require(!dependsOn(tx, target, page, new HashSet<>()), "关联词条会形成循环依赖");
            links.put(link,target.version);
        }
        String note = input.has("notes") ? optional(input,"notes",12000) : old == null ? "" : old.content.notes;
        var checks = old == null ? List.<Rules.Check>of() : old.content.checks;
        String caseRevision = optional(input,"caseRevision",500);
        if (!caseRevision.isEmpty()) {
            require(old != null && !old.content.checks.isEmpty() && rule != null && !rule.from().isEmpty()
                    && !refs.equals(old.content.citations.stream().map(Citation::ref).collect(java.util.stream.Collectors.toSet())),
                    "修订案例需要新依据、生效日期及变更说明");
            checks = List.of();
        }
        var data = new Content(field(input,"title",120), field(input,"body",24000),note,purpose,cites,facts,rule,
                checks,links,0,caseRevision);
        require(!TextIndex.sensitive(Json.write(data)), "请移除疑似凭据后再保存");
        if (existing != null) tx.update("DELETE FROM draft WHERE id=?", existing.id);
        return save(tx,page,version,data);
    }

    private static boolean dependsOn(Store.Tx tx, Page target, String page, Set<String> seen) throws SQLException {
        if (!seen.add(target.page)) return false;
        if (target.content.links.containsKey(page)) return true;
        for (var child : target.content.links.keySet()) {
            var p = latest(tx,child);
            if (p != null && dependsOn(tx,p,page,seen)) return true;
        }
        return false;
    }

    private static Draft save(Store.Tx tx, String page, int version, Content data) throws SQLException {
        var d = new Draft(id(), page, version, tx.stamp(), data, stale(tx,data));
        tx.update("INSERT INTO draft VALUES(?,?,?,?,?)", d.id,d.page,version,Json.write(data),d.at);
        tx.changed("draft",d.page);
        return d;
    }

    static Draft rollback(Store.Tx tx, String page, int version) throws SQLException {
        var history = history(tx, page);
        var current = history.getFirst();
        var back = history.stream().filter(p -> p.version == version && version < current.version)
                .findFirst().orElseThrow(() -> new IllegalStateException("请选择可访问的历史版本"));
        var content = back.content;
        return save(tx, page, current.version, new Content(content.title, content.body, current.content.notes, content.purpose,
                content.citations, content.facts, content.rule, content.checks, content.links, version, ""));
    }

    // A valid quotation does not guarantee a correct explanation. Surface suspicious identifiers,
    // without pretending we can prove or disprove the semantics of a natural-language paragraph.
    private static final Pattern CALL = Pattern.compile(
            "(?<![a-zA-Z0-9_$.])([a-zA-Z_$][a-zA-Z0-9_$]{0,119}(?:\\.[a-zA-Z_$][a-zA-Z0-9_$]{0,119}){0,8})\\h*\\(");

    private static List<String> unverifiedCalls(Store.Tx tx, Content content) throws SQLException {
        var seen = new HashSet<String>();
        var names = new HashSet<String>();
        boolean hasCode = false;
        for (var cite : content.citations) {
            if (!seen.add(cite.ref)) continue;
            var hit = Evidence.read(tx, cite.ref, false);
            if (!hit.path().endsWith(".java")) continue;
            hasCode = true;
            var match = CALL.matcher(hit.body());
            while (match.find()) {
                String full = match.group(1);
                names.add(full);
                names.add(full.substring(full.lastIndexOf('.')+1));
            }
        }
        if (!hasCode) return List.of();
        var missing = new LinkedHashSet<String>();
        var match = CALL.matcher(content.body);
        while (match.find() && missing.size() < 12) {
            String name = match.group(1);
            if (!names.contains(name)) missing.add(name);
        }
        return List.copyOf(missing);
    }

    static Review review(Store.Tx tx, String id, List<String> keep) throws SQLException {
        return review(tx, draft(tx, id), keep, pages(tx,Long.MAX_VALUE), Set.of());
    }

    static Review review(Store.Tx tx, Draft draft, List<String> keep, List<Page> planned, Set<String> included)
            throws SQLException {
        var previous = latest(tx, draft.page);
        var content = draft.content;
        var comparison = Rules.compare(tx, ruleHistory(tx,previous,Long.MAX_VALUE),draft,keep);
        var blockers = new LinkedHashSet<>(comparison.failures());
        if (draft.stale || draft.base != (previous == null ? 0 : previous.version))
            blockers.add("依据、关联词条或基础版本已变化，请重新核对");
        var facts = new ArrayList<Ontology.Fact>();
        var dependents = new ArrayList<String>();
        for (var page : planned) {
            if (page.page.equals(draft.page)) continue;
            if (!included.contains(page.page) && page.content.links.containsKey(draft.page)) dependents.add(page.content.title);
            if (page.stale && content.links.containsKey(page.page)) blockers.add("关联词条待核对 · " + page.content.title);
            if (page.stale || !content.purpose.equals(page.content.purpose)) continue;
            facts.addAll(page.content.facts);
            var old = page.content.rule;
            var rule = content.rule;
            if (rule != null && old != null && old.metric().equals(rule.metric()) && old.source().equals(rule.source())
                    && Ontology.start(old.from()) < Ontology.end(rule.until()) && Ontology.start(rule.from()) < Ontology.end(old.until()))
                blockers.add("同一用途的规则时间重叠 · " + page.content.title);
        }
        for (var fact : content.facts) {
            if (facts.stream().anyMatch(fact::conflicts)) blockers.add("同一对象的属性冲突 · " + fact.key() + " / " + fact.field());
            facts.add(fact);
        }
        int grants = (int)tx.number("SELECT count(*) FROM access WHERE page=? AND active=1 AND expires>?",
                draft.page, System.currentTimeMillis());
        return new Review(tx.info().revision(),draft,previous,comparison,List.copyOf(blockers),dependents,grants,
                unverifiedCalls(tx, content));
    }

    static Page publish(Store.Tx tx, String id, long revision, List<String> keep) throws SQLException {
        var existing = tx.text("SELECT page FROM wiki WHERE command=?", id);
        if (existing != null) {
            var published = history(tx, existing);
            long version = tx.number("SELECT version FROM wiki WHERE command=?", id);
            return published.stream().filter(p -> p.version == version).findFirst().orElseThrow();
        }
        tx.expect(revision);
        var review = review(tx, id, keep);
        var page = write(tx, review, tx.stamp());
        tx.changed(page.content.restored > 0 ? "rollback" : "publish", page.page);
        return page;
    }

    static Page write(Store.Tx tx, Review review, long time) throws SQLException {
        if (!review.blockers.isEmpty()) throw new IllegalStateException(review.blockers.getFirst());
        var d = review.draft;
        var c = d.content;
        var approved = new Content(c.title,c.body,c.notes,c.purpose,c.citations,c.facts,c.rule,
                review.comparison.checks(),c.links,c.restored,c.caseRevision);
        var page = new Page(d.page, d.base + 1, time, approved,false);
        tx.update("INSERT INTO wiki VALUES(?,?,?,?,?)",page.page,page.version,page.at,Json.write(approved),d.id);
        tx.update("UPDATE access SET active=0 WHERE page=?",page.page);
        tx.update("DELETE FROM draft WHERE id=?",d.id);
        return page;
    }

    private static boolean uses(Store.Tx tx, Content data, String source, Set<String> paths) throws SQLException {
        if (data.rule != null && data.rule.source().equals(source)) return true;
        for (var cite : data.citations) {
            var hit = Evidence.find(tx, cite.ref);
            if (hit != null && hit.source().equals(source) && (paths == null || paths.contains(hit.path()))) return true;
        }
        return false;
    }

    static Impact impact(Store.Tx tx, String source, Snapshot next, boolean apply) throws SQLException {
        Set<String> paths = null;
        if (next != null && !next.rebuild) {
            paths = new HashSet<>();
            for (var change : next.changes()) {
                paths.add(change.path());
                if (!change.previous().isEmpty()) paths.add(change.previous());
            }
            if (paths.isEmpty()) return new Impact(List.of(),List.of(),0);
        }
        var affected = new LinkedHashMap<String,String>();
        var drafts = new ArrayList<String>();
        var pages = pages(tx, Long.MAX_VALUE);
        for (var p : pages) if (uses(tx, p.content, source, paths)) affected.put(p.page,p.content.title);
        int previous;
        do {
            previous = affected.size();
            for (var p : pages) if (!Collections.disjoint(p.content.links.keySet(),affected.keySet()))
                affected.put(p.page,p.content.title);
        } while (previous != affected.size());
        for (var d : drafts(tx)) if (uses(tx,d.content,source,paths)
                || !Collections.disjoint(d.content.links.keySet(),affected.keySet())) drafts.add(d.content.title);
        int grants = 0;
        for (var key : affected.keySet()) {
            grants += (int) tx.number("SELECT count(*) FROM access WHERE page=? AND active=1 AND expires>?", key, System.currentTimeMillis());
            if (apply) tx.update("UPDATE access SET active=0 WHERE page=?", key);
        }
        return new Impact(List.copyOf(affected.values()), drafts, grants);
    }

    static String markdown(Store.Tx tx, String id) throws SQLException {
        var page = latest(tx,id);
        require(page != null && !page.stale, "请先核对当前依据");
        var c = page.content;
        var result = new StringBuilder("# ").append(c.title).append("\n\n").append(c.body);
        if (!c.notes.isEmpty()) result.append("\n\n## 人工备注\n\n").append(c.notes);
        result.append("\n\n## 依据\n");
        int i = 0;
        for (var cite : c.citations) {
            var h = Evidence.read(tx, cite.ref, true);
            result.append("\n").append(++i).append(". ").append(h.address());
            if (!h.branch().isEmpty()) result.append(" · ").append(h.branch());
            if (!h.path().equals(h.address())) result.append(" · ").append(h.path());
            result.append(" · L").append(h.start()).append("–").append(h.end()).append(" · ")
                    .append(h.pin()).append("\n\n> ").append(cite.quote.replace("\n", "\n> ")).append('\n');
        }
        result.append("\n## 修订记录\n");
        for (var item : history(tx,id)) result.append("\n- v").append(item.version)
                .append(" · ").append(Instant.ofEpochMilli(item.at)).append(" · ").append(item.content.title);
        return result.append('\n').toString();
    }
}
