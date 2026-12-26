package dev.jagent.team.board;

import dev.jagent.core.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;

/** A single-writer snapshot store. Command receipts and board state are committed together. */
public interface BoardStore {
    record Entry(Board board, Map<String, String> receipts) {}

    List<Entry> load() throws IOException;
    void save(Entry entry) throws IOException;

    static BoardStore memory() {
        return new BoardStore() {
            public List<Entry> load() { return List.of(); }
            public void save(Entry entry) {}
        };
    }

    static BoardStore directory(Path directory) throws IOException {
        var root = Files.createDirectories(directory).toRealPath();
        return new BoardStore() {
            public List<Entry> load() throws IOException {
                var entries = new ArrayList<Entry>();
                try (var files = Files.newDirectoryStream(root, "*.board.json")) {
                    for (var file : files) {
                        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) continue;
                        var entry = Json.convert(Json.parse(Files.readString(file)), Entry.class);
                        if (!file.equals(path(entry.board().id))) throw new IOException("Invalid board id");
                        entries.add(entry);
                    }
                }
                return entries;
            }

            private Path path(String id) { return root.resolve(Names.check(id) + ".board.json"); }

            public void save(Entry entry) throws IOException {
                var target = path(entry.board().id);
                var temp = Files.createTempFile(root, "board-", ".tmp");
                try {
                    Files.writeString(temp, Json.write(entry));
                    Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } finally {
                    Files.deleteIfExists(temp);
                }
            }
        };
    }
}
