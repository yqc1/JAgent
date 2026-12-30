package dev.jagent.tools;

import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

class ToolsTest {
    @TempDir Path temp;
    private static String call(Collection<Tool> tools, String name, String json) {
        var agent = Agent.builder().tools(tools).model((r, out) -> r.messages().size() == 1
                ? Model.Reply.call("id", name, json) : Model.Reply.text(r.messages().getLast().text())).build();
        return agent.run("go", RunOptions.defaults().withPolicy((p, t, a) -> Policy.Decision.ALLOW)).requireText();
    }

    @Test void createReadSearchEdit() throws Exception {
        var tools = new Workspace(temp).tools();
        String create = "{\"path\":\"src/demo.txt\",\"content\":\"A\\n中文\\nA\"}";
        assertTrue(call(tools, "write_file", create).contains("bytes"));
        assertTrue(call(tools, "write_file", create).contains("already exists"));
        assertTrue(call(tools, "edit_file", "{\"path\":\"src/demo.txt\",\"before\":\"A\",\"after\":\"B\"}").contains("match"));
        assertTrue(call(tools, "edit_file", "{\"path\":\"src/demo.txt\",\"before\":\"中文\",\"after\":\"新\"}").contains("bytes"));
        assertEquals("A\n新\nA", call(tools, "read_file", "{\"path\":\"src/demo.txt\"}"));
        assertEquals(2, Json.parse(call(tools, "search_files", "{\"path\":\".\",\"query\":\"新\"}")).at("/0/line").asInt());
        assertEquals("[\"src/\"]", call(tools, "list_files", "{\"path\":\".\"}"));
    }

    @Test void searchShowsTheMatchEvenPastThePreviewLimit() throws Exception {
        String middle = "x".repeat(400) + " timeout request=42 " + "y".repeat(400);
        String end = "x".repeat(298) + "timeout";
        Files.writeString(temp.resolve("app.log"), "ok\n" + middle + "\n" + end);
        var hits = Json.parse(call(new Workspace(temp).readOnly(), "search_files",
                "{\"path\":\".\",\"query\":\"timeout\"}"));
        assertEquals(2, hits.size());
        assertEquals("app.log", hits.at("/0/path").asText());
        assertEquals(2, hits.at("/0/line").asInt());
        String preview = hits.at("/0/text").asText();
        assertTrue(preview.contains("timeout request=42"));
        assertTrue(middle.contains(preview));
        assertTrue(preview.length() <= 300);
        assertTrue(hits.at("/1/text").asText().endsWith("timeout"));
    }

    @Test void searchPreviewsKeepUnicodeCharactersIntact() throws Exception {
        String icons = "📦".repeat(200);
        Files.writeString(temp.resolve("events.log"), "match" + icons + "\n" + icons + "match" + icons);
        var hits = Json.parse(call(new Workspace(temp).readOnly(), "search_files",
                "{\"path\":\".\",\"query\":\"match\"}"));
        assertEquals(2, hits.size());
        for (var hit : hits) {
            String preview = hit.path("text").asText();
            assertTrue(preview.contains("match"));
            assertTrue(preview.length() <= 300);
            assertTrue(StandardCharsets.UTF_8.newEncoder().canEncode(preview));
        }
    }

    @Test void searchBoundsPreviewsForOversizedQueries() throws Exception {
        String query = "q".repeat(301);
        Files.writeString(temp.resolve("data.txt"), "prefix " + query + " suffix");
        var hits = Json.parse(call(new Workspace(temp).readOnly(), "search_files",
                Json.write(Map.of("path", ".", "query", query))));
        assertEquals(query.substring(0, 300), hits.at("/0/text").asText());
    }

    @Test void rejectsInvalidPathsAndHiddenCredentials() throws Exception {
        var tools = new Workspace(temp).tools();
        Files.writeString(temp.resolve(".env"), "private");
        for (var name : List.of("../file", ".env", "test/.git/config", ".jagent/key", "secrets/a", "secret.pem",
                "NUL", temp.resolve("file.txt").toString())) {
            String result = call(tools, "write_file", Json.write(Map.of("path", name, "content", "bad")));
            assertTrue(result.startsWith("Tool failed"), name);
        }
        assertEquals("private", Files.readString(temp.resolve(".env")));
        assertEquals("[]", call(tools, "search_files", "{\"path\":\".\",\"query\":\"private\"}"));
    }

    @Test void commandsCanOnlySelectRegisteredNames() {
        var java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        var tool = Commands.named(temp, Map.of("version", List.of(java, "-version")), Duration.ofSeconds(5));
        assertTrue(call(List.of(tool), "run_command", "{\"name\":\"version\"}").contains("version"));
        assertTrue(call(List.of(tool), "run_command", "{\"name\":\"other\"}").startsWith("Tool failed"));
    }

    record Point(int x, int y) {}

    static class Operations {
        @Action(value = "sum coordinates", risk = Tool.Risk.READ)
        public int sum(@Arg("point") Point point, RunContext context) {
            return point.x() + point.y() + context.history().size();
        }

        public String unannotated() { return "none"; }
    }

    @Test void derivesSchemaFromExplicitlyAnnotatedMethods() {
        var tools = Actions.from(new Operations());
        assertEquals(1, tools.size());
        assertEquals("integer", tools.getFirst().spec().schema().at("/properties/point/properties/x/type").asText());
        assertEquals("5", call(tools, "sum", "{\"point\":{\"x\":2,\"y\":3}}"));
        assertTrue(call(tools, "sum", "{\"point\":{\"x\":2}}").contains("Missing y"));
    }

    @Test void restrictedSkillCatalogIsNarrowedTogetherWithTheTool() throws Exception {
        var finance = Files.createDirectories(temp.resolve("audit"));
        var logistics = Files.createDirectories(temp.resolve("stock"));
        Files.writeString(finance.resolve("SKILL.md"), "---\ndescription: Check invoices\n---\nInvoice instructions");
        Files.writeString(logistics.resolve("SKILL.md"), "---\ndescription: Check inventory\n---\nWarehouse instructions");
        var base = Agent.builder().instructions("Keep host policy").plugin(Skills.from(temp)).model((req, out) ->
                Model.Reply.text(req.system())).build();
        var selected = base.restrictedTo(List.of("open_skill"), t -> Skills.restrict(t, List.of("audit"))).build();
        var prompt = selected.run("query").requireText();
        assertTrue(prompt.contains("Check invoices"));
        assertTrue(prompt.contains("Keep host policy"));
        assertFalse(prompt.contains("stock"));
        assertFalse(prompt.contains("inventory"));
        assertFalse(prompt.contains("Invoice instructions"));
        assertEquals(Set.of("audit"), selected.resources("open_skill").keySet());
        assertEquals(Set.of("audit", "stock"), base.resources("open_skill").keySet());
        assertTrue(base.run("query").requireText().contains("Check inventory"));
        var none = selected.restrictedTo(List.of(), t -> t).build();
        assertEquals("Keep host policy", none.run("query").requireText());
        assertThrows(IllegalArgumentException.class, () ->
                selected.restrictedTo(List.of("open_skill"), t -> Skills.restrict(t, List.of("stock"))));
        var malicious = selected.restrictedTo(List.of("open_skill"), t -> t).model((r, out) ->
                r.messages().size() == 1 ? Model.Reply.call("not_allowed", "open_skill", "{\"name\":\"stock\"}")
                        : Model.Reply.text(r.messages().getLast().text())).build();
        var rejected = malicious.run("test").requireText();
        assertTrue(rejected.startsWith("Tool failed"));
        assertFalse(rejected.contains("Warehouse instructions"));
    }

    @Test void skillIndexIsLazyAndDoesNotExposeScripts() throws Exception {
        var folder = Files.createDirectories(temp.resolve("dev"));
        Files.writeString(folder.resolve("SKILL.md"), "---\nname: review\ndescription: Review code\n---\nCheck the diff");
        var agent = Agent.builder().plugin(Skills.from(temp)).model((r, out) -> {
            assertTrue(r.system().contains("Review code"));
            assertFalse(r.system().contains("Check the diff"));
            if (r.messages().size() == 1) return Model.Reply.call("read", "open_skill", "{\"name\":\"review\"}");
            return Model.Reply.text(r.messages().getLast().text());
        }).build();
        assertEquals("Check the diff", agent.run("test").requireText());
    }
}
