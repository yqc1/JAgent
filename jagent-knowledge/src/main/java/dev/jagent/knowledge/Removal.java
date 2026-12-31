package dev.jagent.knowledge;

import java.sql.SQLException;
import java.util.*;

import static dev.jagent.knowledge.Inputs.require;

/**
 * Plan deletion by pinned version. A rejected or abandoned edit cannot erase its independent
 * published page. Removing a current page must not silently make one of its older versions live.
 */
final class Removal {
    private Removal() {}

    record Summary(int pages, int revisions, int drafts, long grants) {}
    private record Version(String page, int number) {}
    private record Proposal(String id, Version base, Wiki.Content content) {}

    static Summary run(Store.Tx tx, String source, boolean apply) throws SQLException {
        var snapshots = new HashSet<>(tx.all("SELECT id FROM snapshot WHERE source=?",
                row -> row.getString(1), source));
        require(!snapshots.isEmpty(), "该来源已不存在，请刷新后重新核对");
        var byPage = new HashMap<String,List<Version>>();
        var dependents = new HashMap<Version,List<Version>>();
        var queue = new ArrayDeque<Version>();
        var entries = tx.all("SELECT page,version,data FROM wiki ORDER BY version",
                row -> Map.entry(new Version(row.getString(1), row.getInt(2)), Wiki.decode(row.getString(3))));
        for (var entry : entries) {
            var version = entry.getKey();
            byPage.computeIfAbsent(version.page, key -> new ArrayList<>()).add(version);
            var data = entry.getValue();
            if (uses(data, source, snapshots)) queue.add(version);
            data.links().forEach((key, number) ->
                    dependents.computeIfAbsent(new Version(key,number), ignored -> new ArrayList<>()).add(version));
        }

        var removed = new HashSet<Version>();
        int pages = 0;
        while (!queue.isEmpty()) {
            Version version = queue.removeFirst();
            if (!removed.add(version)) continue;
            var history = byPage.get(version.page);
            if (history.getLast().equals(version)) {
                pages++;
                queue.addAll(history);
            }
            queue.addAll(dependents.getOrDefault(version, List.of()));
        }

        int drafts = 0;
        for (var draft : tx.all("SELECT id,page,base,data FROM draft", row ->
                new Proposal(row.getString(1), new Version(row.getString(2), row.getInt(3)), Wiki.decode(row.getString(4))))) {
            if (removed.contains(draft.base) || uses(draft.content, source, snapshots)
                    || draft.content.links().entrySet().stream()
                        .anyMatch(link -> removed.contains(new Version(link.getKey(),link.getValue())))) {
                drafts++;
                if (apply) tx.update("DELETE FROM draft WHERE id=?", draft.id);
            }
        }
        long grants = 0;
        for (var version : removed) {
            grants += tx.number("SELECT count(*) FROM access WHERE page=? AND version=?", version.page, version.number);
            if (apply) tx.update("DELETE FROM wiki WHERE page=? AND version=?", version.page, version.number);
        }
        return new Summary(pages,removed.size(),drafts,grants);
    }

    private static boolean uses(Wiki.Content content, String source, Set<String> snapshots) {
        return content.rule() != null && source.equals(content.rule().source())
                || content.citations().stream().anyMatch(c -> snapshots.contains(snapshot(c.ref())))
                || content.checks().stream().anyMatch(c -> snapshots.contains(snapshot(c.ref())));
    }

    private static String snapshot(String ref) {
        return ref.substring(0,ref.indexOf('.'));
    }
}
