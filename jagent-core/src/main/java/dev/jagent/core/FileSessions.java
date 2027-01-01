package dev.jagent.core;

import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.channels.OverlappingFileLockException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.FileTime;
import java.util.concurrent.ConcurrentHashMap;
import java.util.HexFormat;
import java.util.List;

/** One atomic JSON snapshot per session. Keep this directory private and outside tool workspaces. */
public final class FileSessions implements SessionStore {
    private static final HexFormat HEX = HexFormat.of();
    private final Path directory;
    private record Stamp(FileTime modified, long size, Object key) {}
    private record Preview(Stamp stamp, Summary summary) {}
    private final ConcurrentHashMap<String, Preview> previews = new ConcurrentHashMap<>();

    public FileSessions(Path directory) throws IOException {
        this.directory = Files.createDirectories(directory).toRealPath();
    }

    private Path path(String id, String suffix) {
        var name = HEX.formatHex(Names.check(id).getBytes(StandardCharsets.US_ASCII));
        return directory.resolve(name + suffix);
    }

    @Override public Snapshot get(String id) throws IOException {
        var file = path(id, ".json");
        if (Files.isSymbolicLink(file)) throw new IOException("Invalid session file");
        try {
            var value = Json.convert(Json.parse(Files.readString(file)), Snapshot.class);
            if (value == null || !id.equals(value.id())) throw new IOException("Mismatched session ID");
            return value;
        } catch (NoSuchFileException e) {
            return Snapshot.empty(id);
        } catch (IllegalArgumentException e) {
            throw new IOException("Corrupt session data", e);
        }
    }

    @Override public List<String> list() throws IOException {
        try (var paths = Files.list(directory)) {
            return paths.filter(p -> Files.isRegularFile(p, LinkOption.NOFOLLOW_LINKS))
                    .map(p -> p.getFileName().toString())
                    .filter(n -> n.matches("(?:[0-9a-f]{2}){1,64}\\.json"))
                    .map(n -> new String(HEX.parseHex(n.substring(0, n.length() - 5)), StandardCharsets.US_ASCII))
                    .filter(n -> n.matches("[a-zA-Z0-9_-]+")).sorted().toList();
        }
    }

    @Override public Summary describe(String id) throws IOException {
        var file = path(id, ".json");
        try {
            var attrs = Files.readAttributes(file, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
            if (!attrs.isRegularFile()) throw new IOException("Invalid session file");
            var stamp = new Stamp(attrs.lastModifiedTime(), attrs.size(), attrs.fileKey());
            var cached = previews.get(id);
            if (cached != null && cached.stamp().equals(stamp)) return cached.summary();
            var summary = Summary.from(get(id), stamp.modified().toMillis());
            if (summary.revision() > 0) previews.put(id, new Preview(stamp, summary));
            return summary;
        } catch (NoSuchFileException absent) {
            previews.remove(id);
            return Summary.from(Snapshot.empty(id), 0);
        }
    }

    @Override public Lease acquire(String id) throws IOException {
        var channel = FileChannel.open(path(id, ".lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE,
                LinkOption.NOFOLLOW_LINKS);
        try {
            if (channel.tryLock() == null) throw new IllegalStateException("Session is busy");
        } catch (IOException | RuntimeException e) {
            channel.close();
            if (e instanceof OverlappingFileLockException) throw new IllegalStateException("Session is busy");
            throw e;
        }
        return new Lease() {
            private void check() {
                if (!channel.isOpen()) throw new IllegalStateException("Closed session");
            }

            public Snapshot read() throws IOException {
                check();
                return get(id);
            }

            public void save(List<Message> history) throws IOException {
                saveTurn(history, null);
            }

            @Override public void saveTurn(List<Message> history, TurnReceipt receipt) throws IOException {
                var snapshot = read().next(history, receipt);
                var temp = Files.createTempFile(directory, "session-", ".tmp");
                try {
                    Files.writeString(temp, Json.write(snapshot));
                    Files.move(temp, path(id, ".json"), StandardCopyOption.ATOMIC_MOVE,
                            StandardCopyOption.REPLACE_EXISTING);
                    previews.remove(id);
                } finally {
                    Files.deleteIfExists(temp);
                }
            }

            public void delete() throws IOException {
                check();
                Files.deleteIfExists(path(id, ".json"));
                previews.remove(id);
            }

            public void close() throws IOException {
                channel.close();
            }
        };
    }
}
