import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;
import dev.jagent.knowledge.KnowledgeSpace;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

/** Runs against the independently unpacked Windows runtime, JAR and real user manual. */
public class PortableKnowledgeCheck {
    private static JsonNode call(KnowledgeSpace space, String op, Object... fields) throws Exception {
        var input = Json.object();
        for (int i = 0; i < fields.length; i+=2) input.set((String)fields[i],Json.parse(Json.write(fields[i+1])));
        return Json.parse(Json.write(space.execute(op,input)));
    }

    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("Portable knowledge verification failed");
    }

    public static void main(String[] args) throws Exception {
        Path home = Path.of(args[0]);
        Path folder = Path.of(args[1]);
        String manual = Files.readString(folder.resolve("README.md"));
        check(manual.contains("](docs/knowledge.md)"));
        check(Files.readString(folder.resolve("docs/knowledge.md")).contains("JAgent 知识库使用指南"));
        String library;
        String page;
        String text;
        try (var space = new KnowledgeSpace(home,folder,null,Map.of(),Map::of)) {
            var book = call(space,"create","name",folder.getFileName().toString());
            library = book.path("id").asText();
            var preview = call(space,"preview","library",library,"revision",0,"kind","file","address","README.md");
            check(call(space,"apply","library",library,"token",preview.get("token")).get("indexed").asInt()==1);
            var hit = call(space,"search","library",library,"query","登录").get(0);
            text = hit.get("body").asText().strip();
            check(manual.contains(text) && text.contains("登录"));
            var quote = text.lines().filter(s->s.contains("登录")).findFirst().orElseThrow().strip();
            var draft = call(space,"draft","library",library,"revision",1,"content",Map.of(
                    "title",hit.get("path"), "body",text,
                    "citations",List.of(Map.of("ref",hit.get("ref"),"quote",quote))));
            page = call(space,"publish","library",library,"revision",2,"draft",draft.get("id")).path("page").asText();
            var revision = call(space,"draft","library",library,"revision",3,"page",page,"content",Map.of(
                    "title",hit.get("path"),"body",quote,
                    "citations",List.of(Map.of("ref",hit.get("ref"),"quote",quote))));
            call(space,"publish","library",library,"revision",4,"draft",revision.get("id"));
        }
        try (var space = new KnowledgeSpace(home,folder,null,Map.of(),Map::of)) {
            var back = call(space,"rollback","library",library,"revision",5,"page",page,"version",1);
            var restored = call(space,"publish","library",library,"revision",6,"draft",back.get("id"));
            check(restored.path("version").asInt()==3 && text.equals(restored.at("/content/body").asText()));
            check(call(space,"history","library",library,"page",page).size()==3);
            check(call(space,"usage","library",library).isEmpty());
            System.out.println("JAGENT_KNOWLEDGE_READY");
        }
    }
}
