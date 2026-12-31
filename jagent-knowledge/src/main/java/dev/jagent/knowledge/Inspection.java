package dev.jagent.knowledge;

import java.sql.SQLException;
import java.util.*;

import static dev.jagent.knowledge.Inputs.checkCancelled;

/** A user-triggered consistency pass. It never refreshes a remote source or contacts a model. */
final class Inspection {
    private Inspection() {}
    record Finding(String kind, String id, String title, String detail, boolean needsReview) {}
    record Report(long revision, int pages, int sources, int drafts, List<Finding> findings) {}

    static Report run(Store.Tx tx) throws SQLException, InterruptedException {
        var sources = Evidence.list(tx).stream().filter(s -> !s.status().equals("revoked")).toList();
        var pages = Wiki.pages(tx, Long.MAX_VALUE);
        var drafts = Wiki.drafts(tx);
        var referenced = new HashSet<String>();
        var inUse = new HashSet<String>();
        var items = new ArrayList<Finding>();
        long now = System.currentTimeMillis();
        for (var page : pages) {
            if (!page.stale()) referenced.addAll(page.content().links().keySet());
        }
        for (var page : pages) {
            checkCancelled();
            var c = page.content();
            if (page.stale()) {
                items.add(new Finding("wiki",page.page(),c.title(),"原文或关联版本已变化，暂停引用",true));
                continue;
            }
            if (c.rule() != null) inUse.add(c.rule().source());
            for (var citation : c.citations()) inUse.add(Evidence.read(tx,citation.ref(),true).source());
            if ((c.rule()!=null && Ontology.end(c.rule().until())<=now)
                    || c.facts().stream().anyMatch(f -> Ontology.end(f.until())<=now)) {
                items.add(new Finding("wiki",page.page(),c.title(),"有适用期已结束的属性或规则，请核对当前口径",true));
            }
            if (c.links().isEmpty() && !referenced.contains(page.page()))
                items.add(new Finding("wiki",page.page(),c.title(),"独立词条，尚未关联其他 Wiki",false));
        }
        for (var d : drafts) {
            checkCancelled();
            if (d.stale()) {
                items.add(new Finding("review",d.id(),d.content().title(),"草稿的基础版本或引用已变化",true));
                continue;
            }
            var review = Wiki.review(tx,d,List.of(),pages,Set.of());
            if (!review.blockers().isEmpty())
                items.add(new Finding("review",d.id(),d.content().title(),review.blockers().getFirst(),true));
            else if (!review.unverifiedCalls().isEmpty())
                items.add(new Finding("review",d.id(),d.content().title(),"存在未在原文中找到的代码调用",true));
        }
        for (var source : sources) {
            if (inUse.contains(source.id()) || source.kind().equals("note")) continue;
            String name = source.address() + (source.branch().isBlank() ? "" : " · " + source.branch());
            items.add(new Finding("source",source.id(),name,"尚未被有效词条引用，可以保留为原始资料",false));
        }
        items.sort(Comparator.comparing(Finding::needsReview).reversed());
        return new Report(tx.info().revision(),pages.size(),sources.size(),drafts.size(),List.copyOf(items));
    }
}
