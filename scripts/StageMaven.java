import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.util.*;
import java.util.zip.*;

/** Build a Maven-layout, fixed-version repository directly from this checkout's packaged modules. */
public class StageMaven {
    private static final LocalDateTime STAMP = LocalDateTime.of(2026,1,1,0,0);
    private static final List<String> MODULES = List.of("jagent-parent", "jagent-core", "jagent-business",
            "jagent-team", "jagent-models", "jagent-tools", "jagent-mcp", "jagent-testing",
            "jagent-knowledge", "jagent-server", "jagent-spring-boot-starter");
    private final Map<String,byte[]> entries = new TreeMap<>();

    private static byte[] zip(Map<String,byte[]> files) throws IOException {
        var bytes = new ByteArrayOutputStream();
        try (var archive = new ZipOutputStream(bytes)) {
            for (var item : files.entrySet()) {
                var entry = new ZipEntry(item.getKey());
                entry.setTimeLocal(STAMP);
                archive.putNextEntry(entry);
                archive.write(item.getValue());
                archive.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    private static byte[] text(Path path) throws IOException {
        return Files.readString(path).replace("\r\n","\n").getBytes(StandardCharsets.UTF_8);
    }

    private void artifact(String name, byte[] content) throws Exception {
        if (entries.put(name,content) != null) throw new IOException("Duplicate artifact");
        for (var algorithm : List.of("SHA-1","SHA-256","SHA-512")) {
            var digest = HexFormat.of().formatHex(MessageDigest.getInstance(algorithm).digest(content));
            var suffix = algorithm.replace("-","").toLowerCase(Locale.ROOT);
            entries.put(name+"."+suffix, (digest+"\n").getBytes(StandardCharsets.US_ASCII));
        }
    }

    private void stage(String version, String module) throws Exception {
        String base = "dev/jagent/"+module+"/"+version+"/"+module+"-"+version;
        var source = Path.of(module.equals("jagent-parent") ? "." : module);
        byte[] descriptor = text(source.resolve("pom.xml"));
        if (!new String(descriptor,StandardCharsets.UTF_8).contains("<version>"+version+"</version>"))
            throw new IOException("Module version mismatch in " + module);
        artifact(base+".pom", descriptor);
        if (module.equals("jagent-parent")) return;
        var jar = source.resolve("target").resolve(module+"-"+version+".jar");
        artifact(base+".jar",Files.readAllBytes(jar));
        var src = source.resolve("src/main/java");
        var sources = new TreeMap<String,byte[]>();
        sources.put("META-INF/LICENSE", text(Path.of("LICENSE")));
        try (var stream = Files.walk(src)) {
            for (var file : stream.filter(p -> Files.isRegularFile(p,LinkOption.NOFOLLOW_LINKS)
                    && p.toString().endsWith(".java")).toList()) {
                sources.put(src.relativize(file).toString().replace('\\','/'),text(file));
            }
        }
        artifact(base+"-sources.jar",zip(sources));
    }

    // Pages replaces the entire feed on each deployment. Keep published coordinates byte-for-byte
    // stable. Local repository ZIPs and standalone starters still contain only the current version.
    private static void restorePublishedFeed(Path root, String version, String expected) throws Exception {
        String name = "jagent-maven-" + version + ".zip";
        Path local = Path.of("dist", "JAgent-v" + version, name);
        if (!Files.isRegularFile(local)) local = Path.of("dist", name);
        byte[] bytes;
        if (Files.isRegularFile(local)) {
            bytes = Files.readAllBytes(local);
        } else {
            var uri = URI.create("https://github.com/yqc1/JAgent/releases/download/v" + version + "/" + name);
            try (var client = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL)
                    .connectTimeout(Duration.ofSeconds(15)).build()) {
                var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(60)).build();
                var result = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
                if (result.statusCode() != 200) throw new IOException("Failed to obtain " + name);
                bytes = result.body();
            }
        }
        if (!expected.equals(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))))
            throw new IOException("Unexpected checksum for " + name);
        try (var archive = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            for (ZipEntry entry; (entry = archive.getNextEntry()) != null; ) {
                String file = entry.getName();
                if (!file.matches("dev/jagent/jagent-[a-z-]+/" + java.util.regex.Pattern.quote(version) + "/[a-z0-9.-]+"))
                    throw new IOException("Unexpected Maven entry");
                var dest = root.resolve(file);
                Files.createDirectories(dest.getParent());
                Files.copy(archive, dest, StandardCopyOption.REPLACE_EXISTING);
            }
        }
        System.out.println("Restored verified Maven release " + name);
    }

    public static void main(String[] args) throws Exception {
        if (args.length > 1) throw new IllegalArgumentException("StageMaven.java [directory]");
        String version = Files.readString(Path.of("pom.xml")).split("<version>")[1].split("</version>")[0].strip();
        if (!version.matches("[0-9]+[.][0-9]+[.][0-9]+")) throw new IllegalArgumentException("Require a release version");
        var feed = new StageMaven();
        for (String module : MODULES) feed.stage(version,module);
        var root = Path.of(args.length == 1 ? args[0] : "dist/maven");
        boolean pages = root.toAbsolutePath().normalize().equals(Path.of("sdk/vue/tour-dist/maven").toAbsolutePath());
        if (pages) {
            restorePublishedFeed(root, "0.6.0", "4ac28466d32ae3d2fc349ac232fea6a44c8bc7569d26ffe576b590d829748886");
            restorePublishedFeed(root, "0.9.0", "e3c5a646300516e2be7939f6b0b2a31c7a5278e69814cc058f8d0518c4bbd78c");
            restorePublishedFeed(root, "0.10.0", "c9a813dd9358762ee750d6dfa002bfc83ef0b76fabd92a3d0e646c9f24720850");
            restorePublishedFeed(root, "0.11.0", "048cd5689fd02ff9413eafdce6cd1ce3de80782aad82212950a2de59ab966d4b");
            restorePublishedFeed(root, "0.12.0", "288be2765c9cd4ea0a99b642e5bf1b1334d43d21c1b6a96e6efdf4dc67e6cfac");
        }
        // The local consumer tests the checkout. Do not replace a released Maven coordinate on Pages.
        boolean published = pages && version.equals("0.12.0");
        if (!published) {
            for (var item : feed.entries.entrySet()) {
                var dest = root.resolve(item.getKey());
                Files.createDirectories(dest.getParent());
                Files.write(dest,item.getValue());
            }
        }
        Files.createDirectories(Path.of("dist"));
        var file = Path.of("dist","jagent-maven-"+version+".zip");
        Files.write(file,zip(feed.entries));
        if (!published) System.out.println("Staged " + MODULES.size() + " Maven coordinates, sources and checksums under " + root);
        System.out.println("Repository archive " + file);
    }
}
