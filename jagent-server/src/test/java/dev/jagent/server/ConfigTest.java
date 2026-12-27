package dev.jagent.server;

import com.sun.net.httpserver.HttpServer;
import dev.jagent.core.Json;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.net.InetSocketAddress;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

class ConfigTest {
    @TempDir Path root;

    @Test void runsAnEntireTeamFromAConfigAndResumesAfterRestart() throws Exception {
        var http = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var calls = new AtomicInteger();
        http.createContext("/", x -> {
            try (x) {
                calls.incrementAndGet();
                var request = Json.parse(new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                String role = request.at("/messages/0/content").asText();
                String task = request.at("/messages/1/content").asText();
                if ("lead".equals(role)) role = task.contains("api") && task.contains("test") ? "joined" : "missing";
                String body = "{\"choices\":[{\"message\":{\"content\":\"" + role + "\"},\"finish_reason\":\"stop\"}]}";
                x.getResponseHeaders().set("Content-Type", "application/json");
                x.sendResponseHeaders(200, 0);
                x.getResponseBody().write(body.getBytes(StandardCharsets.UTF_8));
            }
        });
        http.start();
        try {
            Path config = root.resolve("app.json");
            Files.createDirectory(root.resolve("code"));
            Files.writeString(config, """
                    {"workspace":"code","sessionDirectory":"data","limits":{"seconds":8},
                     "models":{"m":{"provider":"compatible","model":"demo","endpoint":"http://127.0.0.1:%d"}},
                     "agents":{"api":{"model":"m","instructions":"api","tools":["list_files"]},
                               "test":{"model":"m","instructions":"test"},
                               "lead":{"model":"m","instructions":"lead","delegates":["api"]}},
                     "teams":{"review":{"nodes":[{"id":"a","agent":"api"},{"id":"b","agent":"test"},
                                {"id":"final","agent":"lead","after":["a","b"]}]}},
                     "panels":{"care":{"title":"Support","fields":[{"id":"request","label":"Request"}],
                        "actions":[{"id":"plan","label":"Plan","worker":"review"}]}}}
                    """.formatted(http.getAddress().getPort()));
            try (var app = Application.open(config)) {
                var profile = app.backend().profile();
                assertEquals("configured", profile.mode());
                assertEquals("m", profile.models().getFirst().alias());
                var description = Json.write(profile);
                assertFalse(description.contains("endpoint") || description.contains("127.0.0.1")
                        || description.contains("apiKey") || description.contains("instructions"));
                assertEquals("joined", app.backend().submit("review", "hello", "test").await().requireText());
                assertEquals(3, calls.get());
                var backend = app.backend();
                var panel = backend.panel("care").spec();
                assertEquals(3, panel.flow().size());
                assertTrue(panel.fields().getFirst().required());
                assertThrows(IllegalArgumentException.class, () -> backend.act("care", "plan", java.util.Map.of(), null));
                assertEquals("joined", backend.act("care", "plan", java.util.Map.of("request", "Help"), null).await().requireText());
                assertEquals(6, calls.get());
            }
            try (var app = Application.open(config)) {
                assertEquals("joined", app.backend().session("test").messages().getLast().text());
            }
        } finally {
            http.stop(0);
        }
    }

    @Test void roleScopedRoutingUsesTheSelectedProviderWithoutChangingTheDefault() throws Exception {
        var http = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var requests = new java.util.concurrent.ConcurrentLinkedQueue<String>();
        http.createContext("/", exchange -> {
            try (exchange) {
                var request = Json.parse(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                var answer = exchange.getRequestURI().getPath() + "/" + request.path("model").asText();
                requests.add(answer);
                var body = "{\"choices\":[{\"message\":{\"content\":\"" + answer + "\"},\"finish_reason\":\"stop\"}]}";
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, 0);
                exchange.getResponseBody().write(body.getBytes(StandardCharsets.UTF_8));
            }
        });
        http.start();
        try {
            var file = root.resolve("routing.json");
            Files.writeString(file, """
                {"models":{
                  "fast":{"model":"model-fast","endpoint":"http://127.0.0.1:%1$d/primary"},
                  "deep":{"model":"model-deep","endpoint":"http://127.0.0.1:%1$d/secondary"}},
                 "agents":{"assistant":{"model":"fast","allowedModels":["deep","fast"],"autoTeam":true},
                           "limited":{"model":"fast"}},
                 "teams":{"review":{"nodes":[{"id":"first","agent":"limited"}]}}}
                """.formatted(http.getAddress().getPort()));
            try (var application = Application.open(file)) {
                var backend = application.backend();
                var catalog = backend.collaboration().catalog();
                assertEquals(java.util.List.of("fast", "deep"), catalog.role("assistant").models());
                assertEquals(java.util.List.of("fast"), catalog.role("limited").models());
                var chosen = backend.submit("assistant", "test", null, "deep");
                var normal = backend.submit("assistant", "test", null);
                assertEquals("/secondary/model-deep", chosen.await().requireText());
                assertEquals("/primary/model-fast", normal.await().requireText());
                assertEquals("deep", backend.info(chosen.id()).model());
                assertEquals("fast", backend.info(normal.id()).model());
                assertThrows(IllegalArgumentException.class, () -> backend.submit("limited", "test", null, "deep"));
                assertThrows(IllegalArgumentException.class, () -> backend.submit("review", "test", null, "deep"));
                assertThrows(IllegalArgumentException.class, () -> backend.submit("assistant", "test", null, "unknown"));
                assertThrows(IllegalArgumentException.class, () -> backend.submit("limited", "test", null, null, null, true));
                assertThrows(IllegalArgumentException.class, () -> backend.submit("review", "test", null, null, null, true));
                assertThrows(IllegalArgumentException.class, () -> backend.submit("assistant", "test", null, "unknown", null, true));
                assertEquals("/secondary/model-deep", backend.submit("assistant", "test", "auto", "deep", null, true).await().requireText());
                assertFalse(catalog.role("assistant").tools().contains("delegate_tasks"));
                assertEquals(3, requests.size());
            }
        } finally {
            http.stop(0);
        }
    }

    @Test void unavailableModelIsRejectedBeforeRunningAnyAgent() throws Exception {
        var file = root.resolve("invalid.json");
        Files.writeString(file, """
            {"models":{"fast":{"model":"m","endpoint":"http://127.0.0.1:8080/v1/chat/completions"}},
             "agents":{"writer":{"model":"fast","allowedModels":["missing"]}}}
            """);
        assertThrows(IllegalArgumentException.class, () -> Application.open(file));
    }

    @Test void panelCannotInvokeUnregisteredWorker() throws Exception {
        Path path = root.resolve("app.json");
        Files.writeString(path, """
                {"models":{"m":{"model":"x","endpoint":"http://localhost:8000/"}},
                 "agents":{"a":{"model":"m"}},
                 "panels":{"test":{"title":"Test","actions":[{"id":"go","label":"Go","worker":"other"}]}}}
                """);
        var error = assertThrows(IllegalArgumentException.class, () -> Application.open(path));
        assertTrue(error.getMessage().contains("Unknown panel worker"));
    }

    @Test void cyclesAndUnknownSettingsAreRejected() throws Exception {
        Path path = root.resolve("config.json");
        Files.writeString(path, """
                {"models":{"m":{"model":"x","endpoint":"http://localhost:8000/"}},
                 "agents":{"a":{"model":"m","delegates":["b"]},"b":{"model":"m","delegates":["a"]}}}
                """);
        assertThrows(IllegalArgumentException.class, () -> Application.open(path));
        Files.writeString(path, "{\"wrong\":true}");
        assertThrows(IllegalArgumentException.class, () -> AppConfig.load(path));
    }
}
