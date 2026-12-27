import java.io.*;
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
            "jagent-server", "jagent-spring-boot-starter");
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

    public static void main(String[] args) throws Exception {
        if (args.length > 1) throw new IllegalArgumentException("StageMaven.java [directory]");
        String version = Files.readString(Path.of("pom.xml")).split("<version>")[1].split("</version>")[0].strip();
        if (!version.matches("[0-9]+[.][0-9]+[.][0-9]+")) throw new IllegalArgumentException("Require a release version");
        var feed = new StageMaven();
        for (String module : MODULES) feed.stage(version,module);
        var root = Path.of(args.length == 1 ? args[0] : "dist/maven");
        for (var item : feed.entries.entrySet()) {
            var dest = root.resolve(item.getKey());
            Files.createDirectories(dest.getParent());
            Files.write(dest,item.getValue());
        }
        Files.createDirectories(Path.of("dist"));
        var file = Path.of("dist","jagent-maven-"+version+".zip");
        Files.write(file,zip(feed.entries));
        System.out.println("Staged " + MODULES.size() + " Maven coordinates, sources and checksums under " + root);
        System.out.println("Repository archive " + file);
    }
}
