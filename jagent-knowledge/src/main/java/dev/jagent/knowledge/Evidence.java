package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.sql.*;
import java.util.*;

import static dev.jagent.knowledge.Inputs.*;

/** Immutable references point to a particular snapshot and piece. All reads rejoin the current ACL. */
final class Evidence {
    private Evidence() {}
    record Source(String id, String kind, String address, String branch, String status, long snapshot,
                  String pin, JsonNode scope, long updated, long files, long pieces, long versions) {}
    record Hit(String ref, String source, String kind, String address, String branch, String pin, String path,
               int start, int end, String symbol, String body, String digest, boolean current, long collected) {}
    record Applied(long snapshot, String pin, boolean duplicate, int indexed, int reused) {}
    record Version(long snapshot, String pin, long at, long files) {}
    record Diff(String path, String before, String after, int line) {}
    private static final String FIELDS = """
        SELECT n.id||'.'||p.id AS ref,s.id,s.kind,s.address,s.branch,n.pin,d.path,p.start,p.end,p.symbol,p.body,p.digest,
            (s.status <> 'revoked' AND n.generation=latest.generation AND
              EXISTS(SELECT 1 FROM member cm WHERE cm.snapshot=s.latest AND cm.document=d.id)),n.at
        """;
    private static final String JOINS = """
        JOIN document d ON d.id=p.document
        JOIN source s ON s.id=d.source AND s.status<>'revoked'
        JOIN snapshot latest ON latest.id=s.latest
        JOIN member m ON m.document=d.id
        JOIN snapshot n ON n.id=m.snapshot AND n.source=s.id
        """;

    static List<Source> list(Store.Tx db) throws SQLException {
        return db.all("""
                SELECT s.id,s.kind,s.address,s.branch,s.status,n.id,n.pin,n.scope,n.at,
                  (SELECT count(*) FROM member WHERE snapshot=n.id),
                  (SELECT count(*) FROM member m JOIN piece p ON p.document=m.document WHERE snapshot=n.id),
                  (SELECT count(*) FROM snapshot WHERE source=s.id)
                FROM source s JOIN snapshot n ON n.id=s.latest ORDER BY n.at DESC
                """, r -> new Source(r.getString(1), r.getString(2), r.getString(3), r.getString(4), r.getString(5),
                r.getLong(6), r.getString(7), Json.parse(r.getString(8)), r.getLong(9), r.getLong(10),
                r.getLong(11), r.getLong(12)));
    }

    static List<Version> versions(Store.Tx db, String source) throws SQLException {
        return db.all("""
                SELECT n.id,n.pin,n.at,(SELECT count(*) FROM member WHERE snapshot=n.id)
                FROM snapshot n JOIN source s ON n.source=s.id WHERE s.id=? AND s.status<>'revoked'
                ORDER BY n.id DESC LIMIT 200
                """, r -> new Version(r.getLong(1), r.getString(2), r.getLong(3), r.getLong(4)), source);
    }

    static Snapshot.Prior prior(Store.Tx db, String source) throws SQLException {
        var status = db.text("SELECT status FROM source WHERE id=?", source);
        if (status == null) return Snapshot.Prior.empty();
        require(status.equals("active"), "来源已暂停或撤权，不能直接更新");
        var files = new LinkedHashMap<String,Snapshot.File>();
        for (var file : db.all("""
                SELECT d.path,d.object,d.digest,d.bytes,d.id FROM source s
                JOIN member m ON m.snapshot=s.latest JOIN document d ON d.id=m.document WHERE s.id=?
                """, r -> new Snapshot.File(r.getString(1), r.getString(2), r.getString(3), r.getLong(4),
                null, r.getLong(5)), source)) files.put(file.path(), file);
        return db.one("""
                SELECT n.id,n.pin,n.scope,n.parser,n.generation FROM source s JOIN snapshot n ON s.latest=n.id WHERE s.id=?
                """, r -> new Snapshot.Prior(r.getLong(1), r.getString(2), r.getString(3), r.getInt(4), r.getInt(5), files), source);
    }

    private static Hit hit(ResultSet r) throws SQLException {
        return new Hit(r.getString(1), r.getString(2), r.getString(3), r.getString(4), r.getString(5),
                r.getString(6), r.getString(7), r.getInt(8), r.getInt(9), r.getString(10), r.getString(11),
                r.getString(12), r.getBoolean(13), r.getLong(14));
    }

    static Hit find(Store.Tx db, String ref) throws SQLException {
        if (ref == null || !ref.matches("[1-9]\\d{0,17}\\.[1-9]\\d{0,17}")) return null;
        var ids = ref.split("\\.");
        return db.one(FIELDS + " FROM piece p " + JOINS + " WHERE n.id=? AND p.id=?",
                Evidence::hit, Long.parseLong(ids[0]), Long.parseLong(ids[1]));
    }

    static Hit read(Store.Tx db, String ref, boolean live) throws SQLException {
        var hit = find(db, ref);
        require(hit != null, "依据不存在或已撤权");
        require(!live || hit.current, "依据已更新，请从当前来源重新选择");
        return hit;
    }

    /** Resolve the snapshot in force then, with the source permissions in force now. */
    static boolean currentAt(Store.Tx db, Hit hit, long knownAt) throws SQLException {
        if (hit == null || hit.collected > knownAt) return false;
        if (knownAt == Long.MAX_VALUE) return hit.current;
        int dot = hit.ref.indexOf('.');
        return db.number("""
                SELECT count(*) FROM piece p
                JOIN member m ON m.document=p.document
                JOIN snapshot n ON n.id=m.snapshot
                JOIN source s ON s.id=n.source AND s.status<>'revoked'
                JOIN snapshot cited ON cited.source=s.id AND cited.id=? AND cited.generation=n.generation
                WHERE p.id=? AND s.id=? AND n.id=(
                  SELECT max(id) FROM snapshot WHERE source=s.id AND at<=?)
                """, Long.parseLong(hit.ref.substring(0,dot)), Long.parseLong(hit.ref.substring(dot+1)),
                hit.source, knownAt) == 1;
    }

    static List<Hit> search(Store.Tx db, String q, String source, long version, int limit, int offset) throws SQLException {
        require(version == 0 || !source.isEmpty(), "请指定历史来源");
        String terms = TextIndex.query(q);
        require(q.isBlank() || !terms.isEmpty(), "请输入可检索的文字或编号");
        require(limit >= 1 && limit <= 50 && offset >= 0 && offset <= 100000, "请检查分页范围");
        String from = terms.isEmpty() ? " FROM piece p " : " FROM search JOIN piece p ON p.id=search.rowid ";
        var args = new ArrayList<Object>();
        var sql = new StringBuilder(FIELDS).append(from).append(JOINS);
        sql.append(" WHERE ");
        if (version == 0) sql.append("n.id=s.latest");
        else { sql.append("n.id=?"); args.add(version); }
        if (!source.isEmpty()) { sql.append(" AND s.id=?"); args.add(source); }
        if (!terms.isEmpty()) {
            sql.append("""
                     AND search MATCH ?
                     ORDER BY CASE WHEN lower(p.symbol)=lower(?) THEN 0
                       WHEN instr(lower(p.body),lower(?))>0 THEN 1
                       WHEN instr(lower(d.path),lower(?))>0 THEN 2 ELSE 3 END,
                    """);
            // In mixed repositories a short button label can outscore the guide explaining
            // the operation. Prefer explanatory text for questions. Exact matches stay first.
            if (TextIndex.question(q)) sql.append("""
                    bm25(search,1,1,2) * CASE WHEN s.kind IN ('web','api','db','record')
                      OR lower(d.path) GLOB '*.md' OR lower(d.path) GLOB '*.mdx'
                      OR lower(d.path) GLOB '*.rst' OR lower(d.path) GLOB '*.adoc'
                      OR lower(d.path) GLOB '*.txt' THEN 2.0 ELSE 1.0 END
                    """);
            else sql.append("bm25(search,5,1.3,1)");
            sql.append(",d.path,p.start,p.id");
            args.addAll(List.of(terms, q, q, q));
        } else sql.append(" ORDER BY n.at DESC,d.path,p.start,p.id");
        args.add(limit);
        args.add(offset);
        sql.append(" LIMIT ? OFFSET ?");
        return db.all(sql.toString(), Evidence::hit, args.toArray());
    }

    static Applied applied(Store.Tx db, String token) throws SQLException {
        return db.one("""
                SELECT n.id,n.pin FROM applied a JOIN snapshot n ON a.snapshot=n.id
                JOIN source s ON s.id=n.source AND s.status<>'revoked' WHERE a.command=?
                """, r -> new Applied(r.getLong(1), r.getString(2), true, 0, 0), token);
    }

    static Applied publish(Store.Tx db, String token, Snapshot next) throws Exception {
        var origin = next.origin;
        String key = origin.key();
        require(next.prior.snapshot() == db.number("SELECT latest FROM source WHERE id=?", key),
                "上次收录版本已改变，请重新预览");
        require(!next.files.isEmpty() || next.prior.snapshot() > 0, "所选范围没有可收录的文本");
        if (next.state().equals("current")) return new Applied(next.prior.snapshot(), next.pin, true, 0, next.files.size());
        db.update("INSERT OR IGNORE INTO source(id,kind,address,branch) VALUES(?,?,?,?)",
                key, origin.kind(), origin.address(), origin.branch());
        require("active".equals(db.text("SELECT status FROM source WHERE id=?", key)), "来源已暂停或撤权");
        long snapshot = db.insert("""
                INSERT INTO snapshot(source,pin,scope,parser,generation,at) VALUES(?,?,?,?,?,?)
                """, key, next.pin, next.scope, TextIndex.PARSER, next.prior.generation() + (next.rebuild ? 1 : 0), db.stamp());
        int indexed = 0;
        int count = 0;
        for (var file : next.files.values()) {
            checkCancelled();
            long document = file.document() > 0 ? file.document() : db.number(
                    "SELECT id FROM document WHERE source=? AND path=? AND digest=? AND parser=?",
                    key, file.path(), file.digest(), TextIndex.PARSER);
            if (document == 0) {
                indexed++;
                document = db.insert("""
                        INSERT INTO document(source,path,object,digest,bytes,body,parser) VALUES(?,?,?,?,?,?,?)
                        """, key, file.path(), file.object(), file.digest(), file.bytes(), file.body(), TextIndex.PARSER);
                String pathTokens = TextIndex.tokens(file.path());
                for (var piece : TextIndex.split(file.body())) {
                    require(++count <= 120000, "本次索引超过 12 万个片段，请缩小范围");
                    if (count % 100 == 0) checkCancelled();
                    long id = db.insert("""
                            INSERT INTO piece(document,start,end,symbol,body,digest) VALUES(?,?,?,?,?,?)
                            """, document, piece.start(), piece.end(), piece.symbol(), piece.body(), hash(piece.body()));
                    db.update("INSERT INTO search(rowid,symbol,path,body) VALUES(?,?,?,?)",
                            id, TextIndex.tokens(piece.symbol()), pathTokens, TextIndex.tokens(piece.body()));
                }
            }
            db.update("INSERT INTO member(snapshot,document) VALUES(?,?)", snapshot, document);
        }
        db.update("UPDATE source SET latest=? WHERE id=?", snapshot, key);
        db.update("INSERT INTO applied VALUES(?,?)", token, snapshot);
        db.changed(next.state(), key);
        return new Applied(snapshot, next.pin, false, indexed, next.files.size() - indexed);
    }

    static Diff diff(Store.Tx db, Snapshot plan, String path) throws SQLException {
        var old = plan.prior.files().get(plan.renames.getOrDefault(path, path));
        var file = plan.files.get(path);
        require(old != null || file != null, "预览中找不到此文件");
        String before = old == null ? "" : db.text("SELECT body FROM document WHERE id=?", old.document());
        String after = file == null ? "" : file.body() == null ? before : file.body();
        var first = before.lines().toList();
        var second = after.lines().toList();
        int i = 0;
        while (i < Math.min(first.size(), second.size()) && first.get(i).equals(second.get(i))) i++;
        int start = Math.max(0, i - 3);
        return new Diff(path, window(first, start), window(second, start), start + 1);
    }

    private static String window(List<String> lines, int start) {
        return String.join("\n", lines.subList(start, Math.min(start + 50, lines.size())));
    }

    static void remove(Store.Tx db, String source) throws SQLException {
        db.update("""
                DELETE FROM search WHERE rowid IN (SELECT p.id FROM piece p JOIN document d ON p.document=d.id WHERE d.source=?)
                """, source);
        require(db.update("DELETE FROM source WHERE id=?", source) == 1, "来源不存在");
    }
}
