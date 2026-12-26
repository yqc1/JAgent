package dev.jagent.mcp;

import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.Path;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(15)
class McpClientTest {
    @TempDir Path cwd;

    private List<String> cmd(String mode) {
        return List.of(Path.of(System.getProperty("java.home"), "bin", "java").toString(), "-cp",
                System.getProperty("java.class.path"), McpFixture.class.getName(), mode);
    }

    private Agent agent(McpClient client, String name) {
        return Agent.builder().plugin(client).model((r, out) -> r.messages().size() == 1
                ? Model.Reply.call("id", name, "{\"msg\":\"hello\"}") : Model.Reply.text(r.messages().getLast().text())).build();
    }

    @Test void initializesPaginatesInvokesAndCloses() throws Exception {
        var client = McpClient.start("local", cmd("ok"), cwd);
        try (client) {
            assertEquals(2, client.tools().size());
            var caller = agent(client, "local_dev_echo");
            assertTrue(caller.run("task").requireText().contains("denied"));
            var options = RunOptions.defaults().withPolicy((path, spec, args) -> Policy.Decision.ALLOW);
            assertEquals("hello", caller.run("task", options).requireText());
            assertTrue(agent(client, "local_second").run("task", options).requireText().contains("MCP tool reported"));
        }
        assertThrows(java.io.IOException.class, client::refresh);
    }

    @Test void rejectsUnsupportedProtocolVersion() {
        assertThrows(java.io.IOException.class, () -> McpClient.start("local", cmd("bad"), cwd));
    }
}
