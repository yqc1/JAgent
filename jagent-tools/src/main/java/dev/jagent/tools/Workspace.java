package dev.jagent.tools;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Small UTF-8 workspace tools. Use one instance per trusted root. These checks do not provide
 * OS isolation against a second process concurrently replacing directories.
 */
public final class Workspace {
    private static final int MAX_BYTES = 1024 * 1024;
    private static final int MAX_MATCHES = 100;
    private static final int PREVIEW_CHARS = 300;
    private static final Set<String> IGNORED = Set.of("node_modules", "target", "dist", "build", "credentials",
            "credentials.json", "secrets", "secrets.json", "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa",
            "id_ecdsa_sk", "id_ed25519_sk", "authorized_keys", "known_hosts", "kubeconfig", "netrc");
    private final LocalPath location;
    private final Path root;
    private final ReentrantLock writes = new ReentrantLock();

    public Workspace(Path root) throws IOException {
        location = LocalPath.directory(root);
        this.root = location.path();
    }

    public List<Tool> readOnly() {
        return List.of(
                tool("list_files", "List up to 100 entries under a relative directory. Use . for root.",
                        Tool.Risk.READ, this::list, "path"),
                tool("read_file", "Read a UTF-8 file relative to the workspace (up to 1 MiB).",
                        Tool.Risk.READ, (args, c) -> read(resolve(args.get("path").asText(), false)), "path"),
                tool("search_files", "Find literal text in small UTF-8 files below a directory. Use . for root.",
                        Tool.Risk.READ, this::search, "path", "query"));
    }

    public List<Tool> tools() {
        var all = new ArrayList<>(readOnly());
        all.add(tool("write_file", "Create a new UTF-8 file. Existing files cannot be overwritten.",
                Tool.Risk.WRITE, (a, c) -> mutate(a, c, true), "path", "content"));
        all.add(tool("edit_file", "Replace exactly one literal occurrence in an existing UTF-8 file.",
                Tool.Risk.WRITE, (a, c) -> mutate(a, c, false), "path", "before", "after"));
        return List.copyOf(all);
    }

    private Tool tool(String name, String text, Tool.Risk risk, Tool.Handler handler, String... keys) {
        var schema = Json.object().put("type", "object").put("additionalProperties", false);
        var properties = schema.putObject("properties");
        var required = schema.putArray("required");
        for (String key : keys) {
            properties.putObject(key).put("type", "string");
            required.add(key);
        }
        return Tool.of(new Tool.Spec(name, text, schema, risk), handler);
    }

    private static boolean visible(String part) {
        String lower = part.toLowerCase(Locale.ROOT);
        return lower.codePoints().noneMatch(c -> Character.isISOControl(c) || Character.getType(c) == Character.FORMAT)
                && !lower.isBlank() && !lower.startsWith(".") && !lower.endsWith(".") && !lower.endsWith(" ")
                && !lower.contains(":") && !lower.contains("\\") && !IGNORED.contains(lower)
                && !lower.matches(".*\\.(pem|key|p12|pfx|jks|keystore|kdbx)$")
                && !lower.matches("(con|prn|aux|nul|com[0-9]|lpt[0-9])(\\..*)?");
    }

    private Path resolve(String name, boolean directory) throws IOException {
        location.check();
        if (directory && ".".equals(name)) return root;
        Path rel = Path.of(name);
        if (rel.isAbsolute() || rel.getRoot() != null) throw new IOException("Use a relative path");
        Path current = root;
        for (Path part : rel) {
            if (!visible(part.toString())) throw new IOException("Restricted workspace path");
            current = current.resolve(part);
            if (Files.exists(current, LinkOption.NOFOLLOW_LINKS)) {
                Path real = current.toRealPath();
                if (Files.isSymbolicLink(current) || !real.equals(current) || !real.startsWith(root)
                        || (!Files.isRegularFile(current, LinkOption.NOFOLLOW_LINKS)
                        && !Files.isDirectory(current, LinkOption.NOFOLLOW_LINKS))) {
                    throw new IOException("Links and special files are not allowed");
                }
            }
        }
        if (!current.normalize().startsWith(root)) throw new IOException("Path outside workspace");
        if (directory && !Files.isDirectory(current)) throw new IOException("Directory not found");
        return current;
    }

    private String read(Path file) throws IOException {
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("File not found");
        if (Files.size(file) > MAX_BYTES) throw new IOException("File exceeds 1 MiB");
        String value = Files.readString(file);
        if (value.indexOf('\0') != -1) throw new IOException("Binary file");
        return value;
    }

    private String relative(Path file) {
        return root.relativize(file).toString().replace('\\', '/');
    }

    private List<Path> entries(Path dir) throws IOException {
        location.check();
        if (!dir.toRealPath().equals(dir)) throw new IOException("Directory changed during search");
        try (var paths = Files.list(dir)) {
            return paths.filter(p -> visible(p.getFileName().toString()) && !Files.isSymbolicLink(p))
                    .filter(p -> Files.isRegularFile(p, LinkOption.NOFOLLOW_LINKS)
                            || Files.isDirectory(p, LinkOption.NOFOLLOW_LINKS))
                    .limit(2000).sorted().toList();
        }
    }

    private String list(JsonNode args, RunContext context) throws IOException {
        return Json.write(entries(resolve(args.path("path").asText(), true)).stream().limit(MAX_MATCHES)
                .map(p -> relative(p) + (Files.isDirectory(p) ? "/" : "")).toList());
    }

    private String search(JsonNode args, RunContext context) throws IOException {
        var queue = new ArrayDeque<Path>();
        queue.add(resolve(args.path("path").asText(), true));
        String query = args.path("query").asText();
        if (query.isBlank()) throw new IllegalArgumentException("Empty query");
        var hits = new ArrayList<Map<String, Object>>();
        int visited = 0;
        while (!queue.isEmpty()) {
            for (var entry : entries(queue.removeFirst())) {
                context.check();
                if (++visited > 4000 || hits.size() >= MAX_MATCHES) return Json.write(hits);
                try {
                    Path safe = resolve(relative(entry), false);
                    if (Files.isDirectory(safe)) queue.add(safe);
                    else {
                        int lineNumber = 0;
                        for (var iter = read(safe).lines().iterator(); iter.hasNext();) {
                            String line = iter.next();
                            lineNumber++;
                            int match = line.indexOf(query);
                            if (match >= 0) {
                                hits.add(Map.of("path", relative(safe), "line", lineNumber,
                                        "text", searchPreview(line, match, query.length())));
                                if (hits.size() >= MAX_MATCHES) return Json.write(hits);
                            }
                        }
                    }
                } catch (IOException ignored) {
                    // Inaccessible, oversized and binary files are outside the search domain.
                }
            }
        }
        return Json.write(hits);
    }

    private static String searchPreview(String line, int match, int length) {
        if (line.length() <= PREVIEW_CHARS) return line;
        // Keep the original prefix when it fits the match. Otherwise show context on both sides.
        int start = 0;
        if (match + length > PREVIEW_CHARS) {
            int before = Math.max(0, PREVIEW_CHARS - length) / 2;
            start = Math.min(match - before, line.length() - PREVIEW_CHARS);
        }
        int end = start + PREVIEW_CHARS;
        if (Character.isLowSurrogate(line.charAt(start))) start++;
        if (Character.isHighSurrogate(line.charAt(end - 1))) end--;
        return line.substring(start, end);
    }

    private String mutate(JsonNode args, RunContext context, boolean create) throws Exception {
        writes.lockInterruptibly();
        try {
            context.check();
            String name = args.path("path").asText();
            Path file = resolve(name, false);
            String content;
            if (create) {
                content = args.path("content").asText();
                if (Files.exists(file)) throw new IOException("File already exists");
            } else {
                String old = read(file);
                String from = args.path("before").asText();
                if (from.isEmpty() || !old.contains(from) || old.indexOf(from) != old.lastIndexOf(from)) {
                    throw new IOException("Expected one exact match. Read the current file first");
                }
                content = old.replace(from, args.path("after").asText());
            }
            byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            if (bytes.length > MAX_BYTES) throw new IOException("Content exceeds 1 MiB");
            Files.createDirectories(file.getParent());
            resolve(name, false);
            Path tmp = Files.createTempFile(file.getParent(), ".jagent-", ".tmp");
            try {
                Files.write(tmp, bytes);
                context.check();
                resolve(name, false);
                if (create) Files.move(tmp, file);
                else Files.move(tmp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } finally {
                Files.deleteIfExists(tmp);
            }
            return Json.write(Map.of("path", relative(file), "bytes", bytes.length));
        } finally {
            writes.unlock();
        }
    }
}
