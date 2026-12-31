package dev.jagent.knowledge;

import java.nio.file.*;
import java.sql.*;
import java.util.*;

import static dev.jagent.knowledge.Inputs.*;

/** One SQLite file per library. A write acquires the SQLite lock before checking the expected revision. */
final class Store {
    final Path folder;
    final String id;

    Store(Path folder, String id) {
        require(id.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"), "知识库标识无效");
        this.folder = folder.resolve(id);
        this.id = id;
    }

    record Info(String id, String name, long revision, long updated) {}
    @FunctionalInterface interface Work<T> { T call(Tx tx) throws Exception; }
    @FunctionalInterface interface Mapper<T> { T map(ResultSet row) throws SQLException; }

    static final class Tx {
        private final Connection db;
        Tx(Connection db) { this.db = db; }

        private PreparedStatement prepare(String sql, Object... args) throws SQLException {
            var statement = db.prepareStatement(sql);
            for (int i = 0; i < args.length; i++) statement.setObject(i + 1, args[i]);
            return statement;
        }

        int update(String sql, Object... args) throws SQLException {
            try (var statement = prepare(sql, args)) { return statement.executeUpdate(); }
        }

        <T> List<T> all(String sql, Mapper<T> reader, Object... args) throws SQLException {
            try (var statement = prepare(sql, args); var rows = statement.executeQuery()) {
                var result = new ArrayList<T>();
                while (rows.next()) result.add(reader.map(rows));
                return result;
            }
        }

        <T> T one(String sql, Mapper<T> reader, Object... args) throws SQLException {
            var values = all(sql, reader, args);
            return values.isEmpty() ? null : values.getFirst();
        }

        String text(String sql, Object... args) throws SQLException { return one(sql, r -> r.getString(1), args); }
        long number(String sql, Object... args) throws SQLException {
            return Objects.requireNonNullElse(one(sql, r -> r.getLong(1), args), 0L);
        }
        long insert(String sql, Object... args) throws SQLException {
            update(sql, args);
            return number("SELECT last_insert_rowid()");
        }
        Info info() throws SQLException {
            return one("SELECT id,name,revision,updated FROM library",
                    r -> new Info(r.getString(1), r.getString(2), r.getLong(3), r.getLong(4)));
        }
        void expect(long rev) throws SQLException {
            require(rev == info().revision(), "知识库已变化，请刷新后重新核对");
        }
        long stamp() throws SQLException {
            return Math.max(System.currentTimeMillis(), info().updated() + 1);
        }
        void changed(String action, String ref) throws SQLException {
            long now = stamp();
            update("UPDATE library SET revision=revision+1,updated=?", now);
            update("INSERT INTO audit(revision,action,ref,at) SELECT revision,?,?,? FROM library", action, ref, now);
        }
    }

    private Connection open(boolean create) throws Exception {
        var file = folder.resolve("knowledge.sqlite");
        if (create) {
            Files.createDirectories(folder.getParent());
            Files.createDirectory(folder);
        }
        require(!Files.isSymbolicLink(folder) && (create || Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)), "找不到本机知识库");
        Class.forName("org.sqlite.JDBC");
        var db = DriverManager.getConnection("jdbc:sqlite:" + file.toUri().toASCIIString() + (create ? "?mode=rwc" : "?mode=rw"));
        try (var sql = db.createStatement()) {
            sql.execute("PRAGMA busy_timeout=7000");
            sql.execute("PRAGMA foreign_keys=ON");
            sql.execute("PRAGMA trusted_schema=OFF");
            sql.execute("PRAGMA secure_delete=ON");
        } catch (Exception e) { db.close(); throw e; }
        return db;
    }

    <T> T read(Work<T> work) throws Exception { return transaction(false, false, work); }
    <T> T write(Work<T> work) throws Exception { return transaction(true, false, work); }

    private <T> T transaction(boolean write, boolean create, Work<T> work) throws Exception {
        try (var db = open(create); var sql = db.createStatement()) {
            if (!write) sql.execute("PRAGMA query_only=ON");
            sql.execute(write ? "BEGIN IMMEDIATE" : "BEGIN");
            var tx = new Tx(db);
            try {
                if (!create) require(tx.info().id.equals(id), "知识库标识与目录不一致");
                var result = work.call(tx);
                checkCancelled();
                sql.execute("COMMIT");
                return result;
            } catch (Exception e) {
                sql.execute("ROLLBACK");
                throw e;
            }
        }
    }

    Info create(String name) throws Exception {
        return transaction(true, true, tx -> {
            for (String sql : SCHEMA.split(";")) if (!sql.isBlank()) tx.update(sql);
            tx.update("INSERT INTO library VALUES(?,?,0,?)", id, name, System.currentTimeMillis());
            return tx.info();
        });
    }

    private static final String SCHEMA = """
        CREATE TABLE library(id TEXT PRIMARY KEY,name TEXT NOT NULL,revision INTEGER NOT NULL,updated INTEGER NOT NULL);
        CREATE TABLE audit(revision INTEGER PRIMARY KEY,action TEXT NOT NULL,ref TEXT NOT NULL,at INTEGER NOT NULL);
        CREATE TABLE source(id TEXT PRIMARY KEY,kind TEXT NOT NULL,address TEXT NOT NULL,branch TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',latest INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE snapshot(id INTEGER PRIMARY KEY AUTOINCREMENT,source TEXT NOT NULL REFERENCES source ON DELETE CASCADE,
            pin TEXT NOT NULL,scope TEXT NOT NULL,parser INTEGER NOT NULL,generation INTEGER NOT NULL,at INTEGER NOT NULL);
        CREATE INDEX source_history ON snapshot(source,id);
        CREATE TABLE document(id INTEGER PRIMARY KEY AUTOINCREMENT,source TEXT NOT NULL REFERENCES source ON DELETE CASCADE,
            path TEXT NOT NULL,object TEXT NOT NULL,digest TEXT NOT NULL,bytes INTEGER NOT NULL,body TEXT NOT NULL,parser INTEGER NOT NULL,
            UNIQUE(source,path,digest,parser));
        CREATE TABLE member(snapshot INTEGER REFERENCES snapshot ON DELETE CASCADE,
            document INTEGER REFERENCES document ON DELETE CASCADE,PRIMARY KEY(snapshot,document));
        CREATE TABLE piece(id INTEGER PRIMARY KEY AUTOINCREMENT,document INTEGER REFERENCES document ON DELETE CASCADE,
            start INTEGER NOT NULL,end INTEGER NOT NULL,symbol TEXT NOT NULL,body TEXT NOT NULL,digest TEXT NOT NULL);
        CREATE INDEX by_document ON piece(document);
        CREATE VIRTUAL TABLE search USING fts5(symbol,path,body,tokenize='unicode61 remove_diacritics 0');
        CREATE TABLE draft(id TEXT PRIMARY KEY,page TEXT NOT NULL,base INTEGER NOT NULL,data TEXT NOT NULL,at INTEGER NOT NULL);
        CREATE TABLE wiki(page TEXT NOT NULL,version INTEGER NOT NULL,at INTEGER NOT NULL,data TEXT NOT NULL,
            command TEXT UNIQUE NOT NULL,PRIMARY KEY(page,version));
        CREATE INDEX wiki_timeline ON wiki(at);
        CREATE TABLE access(id TEXT PRIMARY KEY,employee TEXT NOT NULL,profile TEXT NOT NULL,page TEXT NOT NULL,version INTEGER NOT NULL,
            task TEXT NOT NULL,model TEXT NOT NULL,summary TEXT NOT NULL,expires INTEGER NOT NULL,active INTEGER NOT NULL,
            FOREIGN KEY(page,version) REFERENCES wiki(page,version) ON DELETE CASCADE);
        CREATE TABLE use_log(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,actor TEXT NOT NULL,task TEXT NOT NULL,
            ref TEXT NOT NULL,model TEXT NOT NULL,input INTEGER NOT NULL,output INTEGER NOT NULL);
        CREATE TABLE applied(command TEXT PRIMARY KEY,snapshot INTEGER NOT NULL REFERENCES snapshot ON DELETE CASCADE);
        PRAGMA user_version=1;
        """;
}
