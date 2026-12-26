package dev.jagent.server;

import dev.jagent.core.*;
import dev.jagent.mcp.McpClient;
import dev.jagent.server.examples.ExpenseMcp;
import dev.jagent.tools.Skills;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

@Timeout(25)
class LocalExtensionsTest {
    @TempDir Path root;

    private static List<String> server() {
        return List.of(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
                "-cp", System.getProperty("java.class.path"), ExpenseMcp.class.getName());
    }

    @Test void realStdioToolUsesDecimalMathAndRequiresPermission() throws Exception {
        try (var mcp = McpClient.start("travel", server(), root)) {
            assertEquals(1, mcp.tools().size());
            assertEquals(Tool.Risk.EXTERNAL, mcp.tools().getFirst().spec().risk());
            var caller = Agent.builder().plugin(mcp).model((q, output) -> q.messages().size() == 1
                    ? Model.Reply.call("id", "travel_total", q.messages().getFirst().text())
                    : Model.Reply.text(q.messages().getLast().text())).build();
            var task = Json.write(Map.of("amounts", List.of("186.50", "42", "0.10", "0.20")));
            assertTrue(caller.run(task).requireText().contains("denied"));
            var approved = RunOptions.defaults().withPolicy((path, spec, args) ->
                    "travel_total".equals(spec.name()) ? Policy.Decision.ALLOW : Policy.Decision.DENY);
            var result = Json.parse(caller.run(task, approved).requireText());
            assertEquals("228.80", result.path("total").asText());
            assertEquals(4, result.path("count").asInt());
            for (var invalid : List.of("[]", "[42]", "[\"-0.1\"]", "[\"1.001\"]", "[\"NaN\"]")) {
                var text = caller.run("{\"amounts\":" + invalid + "}", approved).requireText();
                String expected = "[42]".equals(invalid) ? "Wrong type for $.amounts[]" : "MCP tool reported an error";
                assertTrue(text.contains(expected), text);
            }
            assertEquals("228.80", Json.parse(caller.run(task, approved).requireText()).path("total").asText());
        }
    }

    @Test void registeredServerAndIndividualToolHaveDistinctGrants() throws Exception {
        var path = root.resolve("app.json");
        var spec = Map.of("models", Map.of("m", Map.of("model", "offline", "endpoint", "http://127.0.0.1:1")),
                "policy", "confirmChanges", "mcp", Map.of("travel", server(), "travel_extra", server()),
                "agents", Map.of("assistant", Map.of("model", "m", "mcpServers", List.of("travel")),
                        "check", Map.of("model", "m", "tools", List.of("travel_extra_total")),
                        "writer", Map.of("model", "m")));
        Files.writeString(path, Json.write(spec));
        try (var app = Application.open(path)) {
            var library = app.backend().collaboration().catalog();
            assertTrue(library.role("assistant").tools().contains("travel_total"));
            assertFalse(library.role("assistant").tools().contains("travel_extra_total"));
            assertFalse(library.role("assistant").defaultTools().contains("travel_total"));
            assertTrue(library.role("check").tools().contains("travel_extra_total"));
            assertFalse(library.role("check").tools().contains("travel_total"));
            assertFalse(library.role("writer").tools().contains("travel_total"));
            assertEquals("EXTERNAL", library.tool("travel_total").risk());
        }
        Files.writeString(path, Json.write(Map.of("models", spec.get("models"),
                "agents", Map.of("x", Map.of("model", "m", "mcpServers", List.of("missing"))))));
        assertThrows(IllegalArgumentException.class, () -> Application.open(path));
    }

    @Test void javaPluginAndSkillComposeWithoutLeakingToUnrelatedAgents() throws Exception {
        var folder = Files.createDirectories(root.resolve("review"));
        Files.writeString(folder.resolve("SKILL.md"),
                "---\nname: review\ndescription: Check missing receipts\n---\nReview code RC-9");
        AgentPlugin extension = builder -> builder.appendInstructions("Only process synthetic claims.")
                .tools(Tool.of(new Tool.Spec("claim_status", "Lookup", Json.parse("""
                        {"type":"object","properties":{},"additionalProperties":false}
                        """), Tool.Risk.READ), (args, context) -> "Claim is pending"));
        var agent = Agent.builder().plugin(extension).plugin(Skills.from(root)).model((request, out) -> {
            assertTrue(request.system().contains("Only process synthetic claims."));
            assertTrue(request.system().contains("Check missing receipts"));
            assertFalse(request.system().contains("RC-9"));
            var history = request.messages();
            return switch (history.size()) {
                case 1 -> Model.Reply.call("s", "open_skill", "{\"name\":\"review\"}");
                case 3 -> Model.Reply.call("p", "claim_status", "{}");
                default -> Model.Reply.text(history.get(2).text() + " / " + history.getLast().text());
            };
        }).build();
        assertEquals("Review code RC-9 / Claim is pending", agent.run("check").requireText());
        assertThrows(IllegalArgumentException.class, () -> Agent.builder().plugin(extension).plugin(extension));
        assertTrue(Agent.builder().model((r, out) -> Model.Reply.text("ok")).build().tools().isEmpty());
    }
}
