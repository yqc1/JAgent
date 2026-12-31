package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.sql.SQLException;
import java.util.*;

import static dev.jagent.knowledge.Inputs.*;

/** A reproducible host calculation. No model gets to pick a rule, read another row or change the result. */
record Decision(String page, String ref, String purpose, int version, int activeVersion, long revision,
                Rules.Outcome result, List<Wiki.Citation> basis, KnowledgeTurn.Selection context) {
    static Decision resolve(Store.Tx tx, String page, JsonNode input, long knownAt) throws SQLException {
        var published = Wiki.pages(tx, knownAt).stream()
                .filter(p -> p.page().equals(page) && !p.stale() && p.content().rule() != null).findFirst()
                .orElseThrow(() -> new IllegalStateException("当前没有可用的已核对规则"));
        String purpose = field(input,"purpose",100);
        require(published.content().purpose().equals(purpose), "工作用途不匹配");
        var record = Evidence.read(tx,field(input,"ref",38),false);
        require(Evidence.currentAt(tx,record,knownAt), "这条记录在所选时间不可用，请重新选择");
        require(record.source().equals(published.content().rule().source()), "记录来源与口径不匹配");
        var fields = Json.parse(record.body());
        var selected = Rules.applicable(Wiki.ruleHistory(tx,published,knownAt),fields);
        var rule = selected.content().rule();
        var result = Rules.evaluate(rule, fields);
        var citations = selected.content().citations();
        KnowledgeTurn.Selection context = null;
        // A historical replay stays local. Only a fresh decision can be attached to the conversation.
        if (knownAt == Long.MAX_VALUE) {
            var projected = Json.object();
            for (var key : Rules.requiredFields(rule)) {
                if (fields.has(key)) projected.set(key, fields.get(key));
            }
            var parts = new LinkedHashMap<String,String>();
            parts.put(record.ref(), Json.write(projected));
            for (var quote : citations)
                parts.merge(quote.ref(), quote.quote(), (left,right) -> left+"\n…\n"+right);
            String body = "适用规则 v" + selected.version() + " · " + rule.metric() + " · "
                    + (result.value().isEmpty() ? "待核实" : result.value())
                    + "\n" + result.reason();
            context = KnowledgeSpace.material(tx, parts, selected.content().title(), body, selected.version(),
                    published.version(), purpose, true);
        }
        return new Decision(page,record.ref(),purpose,selected.version(),published.version(),tx.info().revision(),
                result,citations,context);
    }
}
