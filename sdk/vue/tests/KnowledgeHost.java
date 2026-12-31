import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import dev.jagent.core.Json;
import dev.jagent.knowledge.KnowledgeReviewAccess;
import dev.jagent.knowledge.KnowledgeSpace;
import dev.jagent.knowledge.RecordSource;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;

import static java.nio.charset.StandardCharsets.UTF_8;

/** One browser session and two independent reviews of the project's actual npm lockfiles.
 * This loopback container only exists during the installed-package test. */
public final class KnowledgeHost {
    private record Task(String library, String draft, String csrfToken, boolean canPublish) {}
    private record Review(Task task, KnowledgeReviewAccess access) {}

    private final KnowledgeSpace space;
    private final String session = UUID.randomUUID().toString();
    private final Map<String,Review> reviews = new LinkedHashMap<>();

    private KnowledgeHost(KnowledgeSpace space) { this.space = space; }

    private JsonNode execute(String op, Object... fields) throws Exception {
        var request = Json.object();
        for (int i = 0; i < fields.length; i += 2)
            request.set((String) fields[i], Json.parse(Json.write(fields[i + 1])));
        return Json.parse(Json.write(space.execute(op, request)));
    }

    private record Dependencies(Path path) implements RecordSource {
        public String id() { return path.getParent().getFileName().toString(); }
        public String title() { return id() + "/package-lock.json"; }
        public String keyField() { return "path"; }
        public boolean allowed() { return Files.isReadable(path); }
        public List<JsonNode> read() throws IOException {
            var rows = new ArrayList<JsonNode>();
            var packages = Json.parse(Files.readString(path)).required("packages");
            for (var entry : packages.properties()) {
                if (entry.getKey().isEmpty()) continue;
                var row = Json.object().put("path",entry.getKey());
                for (String field : List.of("version","license"))
                    if (entry.getValue().hasNonNull(field)) row.set(field,entry.getValue().get(field));
                rows.add(row);
            }
            return rows;
        }
    }

    private void prepare(Path lockfile, String dependency, boolean publish) throws Exception {
        var source = new Dependencies(lockfile);
        space.register(source);
        var name = Json.parse(Files.readString(lockfile)).required("name").asText();
        var library = execute("create", "name",name).required("id").asText();
        var preview = execute("preview", "kind","record","library",library,"revision",0,"address",source.id());
        execute("apply","library",library,"token",preview.required("token"));
        String key = "path=node_modules/" + dependency;
        var records = execute("records","library",library,"source",preview.required("source"));
        String ref = java.util.stream.StreamSupport.stream(records.spliterator(),false)
                .filter(r -> key.equals(r.required("key").asText())).findFirst().orElseThrow().required("ref").asText();
        var row = Json.parse(execute("read","library",library,"ref",ref).required("body").asText());
        var title = name + " · 依赖清单核对";
        var rule = Map.of("source",preview.required("source"),"metric","依赖版本登记",
                "conditions",List.of(Map.of("field","version","op","present")),
                "yes","有版本记录","no","请补充版本依据");
        var content = Map.of("title", title, "purpose", "构建核对",
                "body", source.title() + " 中的 " + dependency + " 版本为 " + row.required("version").asText() + "。",
                "rule",rule, "citations",List.of(Map.of("ref",ref,"quote",row.required("path").asText())));
        var draft = execute("draft","library",library,"revision",1,"content",content).required("id").asText();
        var task = new Task(library,draft,UUID.randomUUID().toString(),publish);
        var policy = new KnowledgeReviewAccess.Policy() {
            public boolean canReview() { return source.allowed(); }
            public boolean canReadOriginal(String reference) { return canReview() && ref.equals(reference); }
            public boolean canPublish() { return canReview() && publish; }
        };
        reviews.put(draft,new Review(task, new KnowledgeReviewAccess(space,library,draft,policy)));
    }

    private static void reply(HttpExchange ex, int status, String mime, byte[] content) throws IOException {
        var headers = ex.getResponseHeaders();
        headers.set("Cache-Control","no-store");
        headers.set("X-Content-Type-Options","nosniff");
        headers.set("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; object-src 'none'");
        headers.set("Content-Type", mime + "; charset=utf-8");
        ex.sendResponseHeaders(status,content.length);
        ex.getResponseBody().write(content);
    }

    private void handle(HttpExchange ex, String endpoint, Path site) throws IOException {
        try (ex) {
            var h = ex.getRequestHeaders();
            var path = ex.getRequestURI().getPath();
            if (endpoint.equals(h.getFirst("Host")) && ("review=" + session).equals(h.getFirst("Cookie"))) {
                if (ex.getRequestMethod().equals("GET")) {
                    String type = switch (path) {
                        case "/" -> "text/html";
                        case "/panel.js" -> "text/javascript";
                        case "/panel.css" -> "text/css";
                        default -> null;
                    };
                    if (type != null) {
                        var file = site.resolve(path.equals("/") ? "index.html" : path.substring(1));
                        reply(ex,200,type,Files.readAllBytes(file));
                        return;
                    }
                }
                var parts = path.split("/",-1);
                if (ex.getRequestMethod().equals("POST") && ("http://" + endpoint).equals(h.getFirst("Origin"))
                        && "application/json".equals(h.getFirst("Content-Type"))
                        && parts.length == 5 && path.startsWith("/api/reviews/")) {
                    var review = reviews.get(parts[3]);
                    if (review != null && review.task.csrfToken.equals(h.getFirst("X-CSRF-Token"))) {
                        byte[] body = ex.getRequestBody().readNBytes(16385);
                        if (body.length <= 16384) {
                            try {
                                var result = review.access.execute(parts[4],Json.parse(new String(body,UTF_8)));
                                reply(ex,200,"application/json",Json.write(result).getBytes(UTF_8));
                                return;
                            } catch (IllegalArgumentException | IllegalStateException denied) {
                                // No server details in the browser.
                            } catch (Exception failure) {
                                throw new IOException("Review failed",failure);
                            }
                        }
                    }
                }
            }
            reply(ex,403,"application/json","{}".getBytes(UTF_8));
        }
    }

    public static void main(String[] args) throws Exception {
        var project = Path.of(args[0]);
        var home = Path.of(args[1]);
        try (var space = new KnowledgeSpace(home,project,null,Map.of(),Map::of)) {
            var host = new KnowledgeHost(space);
            host.prepare(project.resolve("desktop/package-lock.json"),"react",false);
            host.prepare(project.resolve("sdk/vue/package-lock.json"),"vue",true);
            var server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),8);
            String endpoint = "127.0.0.1:" + server.getAddress().getPort();
            server.createContext("/",ex -> host.handle(ex,endpoint,home.resolve("dist")));
            server.start();
            try {
                // The parent passes these ephemeral credentials to its isolated browser only.
                System.out.println(Json.write(Map.of("origin","http://" + endpoint, "session",host.session,
                        "tasks",host.reviews.values().stream().map(Review::task).toList())));
                System.in.read();
            } finally { server.stop(0); }
        }
    }
}
