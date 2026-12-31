package dev.jagent.knowledge;

import java.nio.charset.StandardCharsets;
import java.util.*;

import static dev.jagent.knowledge.Inputs.*;

/** The exact material shown in the import preview. Content is held only until approval or expiry. */
final class Snapshot {
    record Origin(String kind, String address, String branch) {
        String key() { return hash(kind + "\n" + address + "\n" + branch); }
    }
    record File(String path, String object, String digest, long bytes, String body, long document) {
        static File text(String path, String object, String body) {
            return new File(path, object, hash(body), body.getBytes(StandardCharsets.UTF_8).length, body, 0);
        }
    }
    record Change(String kind, String path, String previous, long bytes) {}
    record Prior(long snapshot, String pin, String scope, int parser, int generation, Map<String, File> files) {
        static Prior empty() { return new Prior(0, "", "", 0, 0, Map.of()); }
    }

    final Origin origin;
    final Prior prior;
    final String scope;
    final String pin;
    final String head;
    final boolean rebuild;
    final Map<String, File> files = new LinkedHashMap<>();
    final Map<String, String> excluded = new LinkedHashMap<>();
    final Map<String, Integer> folders = new TreeMap<>();
    final Map<String, String> renames = new HashMap<>();
    long bytes;
    int skipped;

    Snapshot(Origin origin, Prior prior, String scope, String pin, String head, boolean rebuild) {
        this.origin = origin;
        this.prior = prior;
        this.scope = scope;
        this.pin = pin;
        this.head = head;
        this.rebuild = rebuild;
    }

    boolean rescope() { return prior.snapshot > 0 && !scope.equals(prior.scope); }

    void exclude(String path, String reason) {
        if (excluded.size() < 200) excluded.put(path, reason);
        skipped++;
    }

    void add(File file) {
        bytes += file.bytes;
        require(bytes <= 32L * 1024 * 1024 && files.size() < 4000, "单次最多收录 4,000 份、32 MiB 文本，请缩小目录范围");
        require(files.putIfAbsent(file.path, file) == null, "资料中存在重复记录，请检查来源主键");
    }

    List<Change> changes() {
        var result = new ArrayList<Change>();
        var old = new LinkedHashMap<>(prior.files);
        for (var file : files.values()) {
            var previous = old.remove(file.path);
            String from = renames.getOrDefault(file.path, "");
            if (previous == null && !from.isEmpty() && !files.containsKey(from) && old.remove(from) != null)
                result.add(new Change("renamed", file.path, from, file.bytes));
            else if (previous == null) result.add(new Change("added", file.path, "", file.bytes));
            else if (!previous.digest.equals(file.digest)) result.add(new Change("modified", file.path, "", file.bytes));
        }
        for (var removed : old.values()) result.add(new Change("deleted", removed.path, "", removed.bytes));
        return result;
    }

    String state() {
        if (prior.snapshot == 0) return "initial";
        if (rebuild) return "rebuild";
        if (rescope()) return "scope";
        if (pin.equals(prior.pin)) return "current";
        return changes().isEmpty() ? "checkpoint" : "update";
    }
}
