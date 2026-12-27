package dev.jagent.server;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import dev.jagent.core.Json;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.ConcurrentLinkedQueue;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(25)
class EmployeeApiTest {
    @TempDir Path directory;
    private final String token = UUID.randomUUID().toString();
    private final HttpClient client = HttpClient.newHttpClient();
    private final Queue<JsonNode> requests = new ConcurrentLinkedQueue<>();
    private final Map<String, String> employee = Map.of("id", UUID.randomUUID().toString(),
            "name", "Cost analyst", "brief", "Compare annual rates only");
    private HttpServer provider;
    private Application application;
    private LocalApi api;

    @BeforeEach void start() throws Exception {
        provider = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        provider.createContext("/", exchange -> {
            try (exchange) {
                var input = Json.parse(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                requests.add(input);
                var body = Json.write(Map.of("choices", List.of(Map.of(
                        "message", Map.of("role", "assistant", "content", "answer " + requests.size()),
                        "finish_reason", "stop")))).getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, body.length);
                exchange.getResponseBody().write(body);
            }
        });
        provider.start();
        var file = directory.resolve("config.json");
        Files.writeString(file, """
                {"models":{
                   "normal":{"model":"normal","endpoint":"http://127.0.0.1:%1$d/normal"},
                   "review":{"model":"review","endpoint":"http://127.0.0.1:%1$d/review"}},
                 "agents":{"assistant":{"model":"normal","allowedModels":["review"],"autoTeam":true},
                           "restricted":{"model":"normal"}}}
                """.formatted(provider.getAddress().getPort()));
        application = Application.open(file);
        api = new LocalApi(application.backend(), 0, token);
        api.start();
    }

    @AfterEach void close() throws Exception {
        if (api != null) api.close();
        if (application != null) application.close();
        if (provider != null) provider.stop(0);
        client.close();
    }

    private HttpResponse<String> submit(Map<String, Object> body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + api.port() + "/v1/runs"))
                .header("Authorization", "Bearer " + token)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(Json.write(body))).build();
        return client.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private Map<String, Object> base() {
        return new HashMap<>(Map.of("worker", "assistant", "task", "Compare these prices",
                "session", "my-chat", "model", "review", "autoTeam", true, "employees", List.of(employee)));
    }

    private String run(Map<String, Object> body) throws Exception {
        var response = submit(body);
        assertEquals(202, response.statusCode(), response::body);
        var id = Json.parse(response.body()).path("id").asText();
        return application.backend().handle(id).await().requireText();
    }

    @Test void assignmentsUseTheSelectedModelAndExpireAfterOneTurn() throws Exception {
        var body = base();
        assertEquals("answer 2", run(body));
        assertEquals(2, requests.size());
        var worker = requests.remove();
        var supervisor = requests.remove();
        for (var call : List.of(worker, supervisor)) {
            assertEquals("review", call.path("model").asText());
            assertTrue(call.path("tools").isEmpty());
        }
        assertTrue(worker.path("messages").toString().contains(employee.get("brief")));
        assertTrue(supervisor.path("messages").toString().contains("answer 1"));
        assertFalse(supervisor.path("messages").toString().contains(employee.get("brief")));

        // Keeping the flag in the same conversation must not re-use yesterday's roster.
        body.remove("employees");
        body.remove("model");
        body.put("task", "Just an acknowledgement");
        assertEquals("answer 1", run(body));
        assertEquals(1, requests.size());
        var direct = requests.remove();
        assertEquals("normal", direct.path("model").asText());
        assertTrue(direct.path("messages").toString().contains("answer 2"));
        assertFalse(direct.path("messages").toString().contains(employee.get("brief")));
        assertFalse(direct.path("messages").toString().contains("delegate_tasks"));
    }

    @Test void rejectsInvalidOrUnauthorizedRostersBeforeStartingAnyRun() throws Exception {
        for (var extra : List.of("tools", "skills", "model", "apiKey", "record")) {
            var row = new HashMap<>(employee);
            row.put(extra, "unapproved");
            var body = base();
            body.put("employees", List.of(row));
            assertEquals(400, submit(body).statusCode(), extra);
        }
        for (Object rows : List.of("bad", Map.of(), List.of(), List.of(employee, employee),
                Collections.nCopies(5, employee),
                List.of(Map.of("id", "bad", "name", "test", "brief", "test")),
                List.of(employee, Map.of("id", UUID.randomUUID().toString(), "name", employee.get("name"), "brief", "test")))) {
            var body = base();
            body.put("employees", rows);
            assertEquals(400, submit(body).statusCode());
        }
        var missing = base();
        missing.remove("autoTeam");
        assertEquals(400, submit(missing).statusCode());
        for (var change : Map.<String, Object>of("autoTeam", false, "model", "unapproved",
                "worker", "restricted", "record", Map.of("panelId", "inventory", "recordId", "23")).entrySet()) {
            var body = base();
            if (change.getKey().equals("worker")) body.remove("model");
            body.put(change.getKey(), change.getValue());
            assertEquals(400, submit(body).statusCode(), change.getKey());
        }
        assertTrue(application.backend().runs().isEmpty());
        assertTrue(requests.isEmpty());
    }
}
