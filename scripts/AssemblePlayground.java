import java.io.*;
import java.nio.file.*;
import java.time.LocalDateTime;
import java.util.*;
import java.util.jar.*;

/** Run from the project root after mvnw package and npm run build:demo. No plugin installation. */
public class AssemblePlayground {
    static final LocalDateTime STAMP = LocalDateTime.of(2026,1,1,0,0);
    static void add(JarOutputStream out, String name, byte[] data) throws IOException {
        var entry = new JarEntry(name);
        entry.setTimeLocal(STAMP);
        out.putNextEntry(entry);
        out.write(data);
        out.closeEntry();
    }
    static void include(JarOutputStream out, Path path, boolean examples) throws IOException {
        try (var jar = new JarFile(path.toFile())) {
            for (var entry : jar.stream().sorted(Comparator.comparing(JarEntry::getName)).toList()) {
                String name = entry.getName();
                if (entry.isDirectory() || name.equalsIgnoreCase("META-INF/MANIFEST.MF")) continue;
                if (examples && !name.matches("dev/jagent/examples/(Playground|ReviewTour|TravelDesk)([$][^/]*)?[.]class")) continue;
                try (var data = jar.getInputStream(entry)) { add(out, name, data.readAllBytes()); }
            }
        }
    }
    public static void main(String[] args) throws Exception {
        String version = Files.readString(Path.of("pom.xml")).split("<version>")[1].split("</version>")[0].strip();
        Path server = Path.of("jagent-server/target/jagent-server-" + version + "-all.jar");
        Path examples = Path.of("jagent-examples/target/jagent-examples-" + version + ".jar");
        Path web = Path.of("sdk/vue/demo-dist");
        if (!Files.isRegularFile(server) || !Files.isRegularFile(examples) || !Files.isRegularFile(web.resolve("index.html")))
            throw new IllegalStateException("Run mvnw package, then npm run build:demo in sdk/vue");
        Path built = Files.createDirectories(Path.of("dist")).resolve("jagent-playground.jar");
        try (var out = new JarOutputStream(new BufferedOutputStream(Files.newOutputStream(built)))) {
            add(out, "META-INF/MANIFEST.MF", ("Manifest-Version: 1.0\r\nMain-Class: dev.jagent.examples.Playground\r\n"
                    + "Multi-Release: true\r\nImplementation-Version: " + version + "\r\n\r\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
            include(out,server,false);
            include(out,examples,true);
            add(out,"licenses/JAgent.txt",Files.readAllBytes(Path.of("LICENSE")));
            add(out,"licenses/Vue.txt",Files.readAllBytes(Path.of("sdk/vue/node_modules/vue/LICENSE")));
            try (var notices = Files.list(Path.of("third-party"))) {
                for (var file : notices.filter(p -> p.getFileName().toString().matches("(jackson|sqlite-jdbc)-.*")).sorted().toList())
                    add(out,"licenses/"+file.getFileName(), Files.readAllBytes(file));
            }
            try (var files = Files.walk(web)) {
                for (var file : files.filter(Files::isRegularFile).sorted().toList()) {
                    String name = web.relativize(file).toString().replace('\\','/');
                    if (!name.equals("index.html") && !name.matches("assets/[a-zA-Z0-9_-]+[.](css|js|webp|png|svg)"))
                        throw new IllegalStateException("Unexpected asset " + name);
                    add(out,"playground/"+name,Files.readAllBytes(file));
                }
            }
        }
        System.out.println("Built "+built+" ("+Files.size(built)+" bytes)");
    }
}
