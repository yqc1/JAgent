package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.nio.file.*;
import java.sql.*;
import java.util.*;

import static dev.jagent.knowledge.Inputs.*;

/** Strictly read-only regular SQLite tables. Only host-validated identifiers enter a statement. */
final class LocalRecords {
    record Table(String name, String key, List<String> fields) {}
    record Data(String key, List<JsonNode> rows) {}

    private final Path workspace;
    LocalRecords(Path workspace) { this.workspace = workspace; }

    Path file(String relative) throws Exception {
        require(!relative.contains("\\") && !relative.contains(":") && !relative.startsWith("/")
                && Arrays.stream(relative.split("/", -1)).noneMatch(p -> p.isBlank() || p.equals(".") || p.equals("..")),
                "请选择工作区中的相对路径");
        Path path = workspace;
        for (String segment : relative.split("/")) {
            path = path.resolve(segment);
            require(!Files.isSymbolicLink(path) && path.toRealPath().startsWith(workspace), "不支持链接或目录外的文件");
        }
        require(Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS), "未找到工作区文件");
        return path;
    }

    private Connection open(String relative) throws Exception {
        String check = TextIndex.exclusion(relative + ".txt", 1);
        require(check.isEmpty() && relative.matches("(?i).+\\.(sqlite3?|db)"), "请选择工作区中的 SQLite 文件");
        var path = file(relative);
        Class.forName("org.sqlite.JDBC");
        var db = DriverManager.getConnection("jdbc:sqlite:" + path.toUri().toASCIIString() + "?mode=ro");
        try (var st = db.createStatement()) {
            st.execute("PRAGMA query_only=ON");
            st.execute("PRAGMA trusted_schema=OFF");
            st.execute("PRAGMA busy_timeout=1500");
        } catch (Exception e) { db.close(); throw e; }
        return db;
    }

    private static boolean name(String s) {
        return s.matches("[\\p{L}_][\\p{L}_0-9]{0,62}")
                && !s.matches("(?i).*(password|passwd|pwd|secret|token|credential|api_?key|salt|cookie|authorization|密[码钥]|令牌).*");
    }

    List<Table> tables(String address) throws Exception {
        try (var db = open(address)) {
            return tables(db);
        }
    }

    private List<Table> tables(Connection db) throws SQLException {
        var tx = new Store.Tx(db);
        var result = new ArrayList<Table>();
        for (var table : tx.all("""
                SELECT name FROM pragma_table_list WHERE schema='main' AND type='table'
                  AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 200
                """, r -> r.getString(1))) {
            if (!name(table)) continue;
            var keys = tx.all("SELECT name FROM pragma_table_info(?) WHERE pk>0", r -> r.getString(1), table);
            var fields = tx.all("""
                    SELECT name FROM pragma_table_info(?) WHERE upper(type) IN
                    ('INTEGER','INT','TEXT','REAL','NUMERIC','DATE','BOOLEAN','DATETIME','VARCHAR','BIGINT')
                    """, r -> r.getString(1), table).stream().filter(LocalRecords::name).toList();
            if (keys.size() == 1 && fields.contains(keys.getFirst())) result.add(new Table(table, keys.getFirst(), fields));
        }
        return result;
    }

    Data read(String address, String table, List<String> fields) throws Exception {
        try (var db = open(address)) {
            db.setAutoCommit(false);
            var definition = tables(db).stream().filter(t -> t.name.equals(table)).findFirst()
                    .orElseThrow(() -> new IllegalStateException("需要带单一主键的普通数据表"));
            require(fields.contains(definition.key) && definition.fields.containsAll(fields), "请选择主键和获准收录的列");
            var projection = fields.stream().map(f -> "substr(CAST(\"" + f + "\" AS TEXT),1,4097)").toList();
            String sql = "SELECT " + String.join(",", projection) + " FROM \"" + definition.name
                    + "\" ORDER BY \"" + definition.key + "\" LIMIT 501";
            var data = new ArrayList<JsonNode>();
            try (var st = db.createStatement()) {
                st.setQueryTimeout(5);
                try (var rows = st.executeQuery(sql)) {
                    while (rows.next()) {
                        checkCancelled();
                        require(data.size() < 500, "单次最多 500 条记录，请通过宿主接入更小的只读范围");
                        var record = Json.object();
                        for (int i = 0; i < fields.size(); i++) {
                            String s = rows.getString(i + 1);
                            require(s == null || s.length() <= 4096, "存在过长的列值，请缩小字段范围");
                            if (s != null) record.put(fields.get(i), s);
                        }
                        data.add(record);
                    }
                }
            }
            return new Data(definition.key, data);
        }
    }
}
