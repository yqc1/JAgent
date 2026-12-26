package dev.jagent.examples;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.net.URI;
import java.net.http.*;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(15)
class PlaygroundTest {
    @Test void gatewayOnlyForwardsDemoEndpointsAndRejectsOtherOrigins() throws Exception {
        try (var demo = new Playground(0); var client = HttpClient.newHttpClient()) {
            var base = demo.origin() + "/api/jagent/";
            var responses = HttpResponse.BodyHandlers.ofString();
            assertEquals(200,client.send(HttpRequest.newBuilder(URI.create(base+"health")).build(),responses).statusCode());
            assertEquals(404,client.send(HttpRequest.newBuilder(URI.create(base+"config")).build(),responses).statusCode());
            assertEquals(403,client.send(HttpRequest.newBuilder(URI.create(base+"boards"))
                    .header("Origin","https://invalid.example").build(),responses).statusCode());
            var create = HttpRequest.newBuilder(URI.create(base+"boards"))
                    .POST(HttpRequest.BodyPublishers.ofString("{\"id\":\"a\",\"template\":\"blank\",\"title\":\"demo\"}"));
            assertEquals(403,client.send(create.build(),responses).statusCode());
            assertEquals(415,client.send(create.header("Origin",demo.origin()).build(),responses).statusCode());
            var result = client.send(create.header("Content-Type","application/json").build(),responses);
            assertEquals(201,result.statusCode());
            assertFalse(result.body().contains("Bearer"));
        }
    }
}
