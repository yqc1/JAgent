package dev.jagent.knowledge;

import java.sql.SQLException;
import java.util.*;

import static dev.jagent.knowledge.Inputs.require;

/** A dependency-aware group approval: one instant, one transaction and one audit revision. */
final class Publication {
    private Publication() {}
    record Plan(long revision, List<Wiki.Review> reviews) {}

    static Plan review(Store.Tx tx, List<String> ids) throws SQLException {
        require(ids.size() >= 2 && ids.size() <= 6, "请选择 2 至 6 篇待核对的草稿");
        var all = new HashMap<String,Wiki.Draft>();
        for (var draft : Wiki.drafts(tx)) all.put(draft.id(), draft);
        var selected = new LinkedHashMap<String,Wiki.Draft>();
        for (String id : ids) {
            var d = all.get(id);
            require(d != null, "所选草稿已变化或不可用");
            require(selected.putIfAbsent(d.page(),d)==null, "同一个词条只能选择一份修订");
        }
        var planned = new LinkedHashMap<String,Wiki.Page>();
        for (var page : Wiki.pages(tx,Long.MAX_VALUE)) planned.put(page.page(),page);
        for (var entry : selected.entrySet()) {
            var d = entry.getValue();
            var c = d.content();
            var links = new TreeMap<>(c.links());
            links.replaceAll((page,v) -> selected.containsKey(page) ? selected.get(page).base()+1 : v);
            var bound = new Wiki.Content(c.title(),c.body(),c.notes(),c.purpose(),c.citations(),c.facts(),c.rule(),
                    c.checks(),links,c.restored(),c.caseRevision());
            entry.setValue(new Wiki.Draft(d.id(),d.page(),d.base(),d.at(),bound,d.stale()));
            planned.put(d.page(),new Wiki.Page(d.page(),d.base()+1,d.at(),bound,d.stale()));
        }
        var seen = new HashSet<String>();
        for (String page : selected.keySet()) {
            visit(page,planned,seen,new HashSet<>());
        }
        var reviews = new ArrayList<Wiki.Review>();
        for (var d : selected.values()) {
            reviews.add(Wiki.review(tx,d,List.of(),List.copyOf(planned.values()),selected.keySet()));
        }
        return new Plan(tx.info().revision(),List.copyOf(reviews));
    }

    private static void visit(String page, Map<String,Wiki.Page> graph, Set<String> complete, Set<String> active) {
        if (complete.contains(page)) return;
        require(graph.containsKey(page),"所选修订依赖的词条不可用");
        require(active.add(page),"合并后的关联词条会产生循环，请调整依赖");
        for (var target : graph.get(page).content().links().keySet()) visit(target,graph,complete,active);
        active.remove(page);
        complete.add(page);
    }

    static List<Wiki.Page> apply(Store.Tx tx, List<String> ids, long revision) throws SQLException {
        require(ids.size() >= 2 && ids.size() <= 6, "请选择 2 至 6 篇待核对的草稿");
        var result = new ArrayList<Wiki.Page>();
        for (String id : ids) {
            if (tx.number("SELECT count(*) FROM wiki WHERE command=?",id) == 1)
                result.add(Wiki.publish(tx,id,revision,List.of()));
        }
        if (!result.isEmpty()) {
            long at = result.getFirst().at();
            require(result.size() == ids.size() && result.stream().allMatch(p -> p.at()==at)
                    && tx.number("SELECT count(*) FROM wiki WHERE at=?",at)==ids.size(),
                    "已有部分草稿被处理，请刷新后再次核对");
            return result;
        }
        tx.expect(revision);
        var plan = review(tx,ids);
        long at = tx.stamp();
        for (var review : plan.reviews) result.add(Wiki.write(tx,review,at));
        tx.changed("publishset",result.getFirst().page());
        return List.copyOf(result);
    }
}
