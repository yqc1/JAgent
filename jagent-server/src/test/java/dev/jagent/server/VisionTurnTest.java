package dev.jagent.server;

import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.jagent.core.*;
import dev.jagent.team.Team;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.net.URI;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(15)
class VisionTurnTest {
    // Observed YOLO11s car detections from design/reviews/vision-parking.webm at 50%.
    private static ObjectNode selection() {
        return (ObjectNode) Json.parse("""
                {"id":"da8a52e3e0954d6fafa918a7adb177af","session":"inspect","model":"review",
                 "weight":"85a76fe86dd8","label":"car","classId":2,"threshold":50,"minimum":2,"durationMs":6000,
                 "sampled":75,"peak":2,"matches":2,"points":[{"ms":3360,"count":2},{"ms":3440,"count":2}]}
                """);
    }

    private static Worker reader(ObjectNode data, Model model) {
        var extra = Tool.of(new Tool.Spec("read_file", "workspace", Json.object(), Tool.Risk.READ),
                (args, context) -> fail("unrelated tool was exposed"));
        var agent = Agent.builder().name("assistant").model(model).tools(extra).build();
        return VisionTurn.reader(agent, data, "inspect", "review");
    }

    @Test void frozenToolIsTheOnlyCapabilityAndLaterTurnsNeverInheritIt() throws Exception {
        var store = new MemorySessions();
        var options = RunOptions.defaults().withSession(store, "inspect");
        var request = new AtomicReference<Model.Request>();
        var data = selection();
        var scoped = reader(data, (r, text) -> {
            request.set(r);
            return Model.Reply.text("03.360 / 03.440");
        });
        data.removeAll();
        assertEquals("03.360 / 03.440", scoped.run("selected car frames", options).requireText());
        assertEquals(List.of("vision_summary"), request.get().tools().stream().map(Tool.Spec::name).toList());
        var question = request.get().messages().getFirst().text();
        assertTrue(question.contains("3360") && question.contains("3440"));
        assertFalse(question.contains("da8a52") || question.contains("inspect"));
        var audit = store.get("inspect").messages();
        assertEquals(4, audit.size());
        assertTrue(audit.stream().allMatch(m -> m.localReferences().equals(
                List.of("vision:" + selection().get("id").textValue() + ":2:50:2"))));
        store.fork("inspect", "forked");
        var next = Agent.builder().name("next").model((r, sink) -> {
            request.set(r);
            return Model.Reply.text("next");
        }).build();
        next.run("new question", options).requireText();
        assertEquals(List.of(Message.user("new question")), request.get().messages());
        var team = Team.builder().node("reviewer", (task, context) -> task).build();
        assertEquals("new topic", team.run("new topic", options.withSession(store, "forked")).requireText());
    }

    @Test void rejectUnboundedOrCrossScopeFields() {
        var altered = new ArrayList<>(List.of(selection().put("path", "/project/video.mp4"),
                selection().put("weight", "best.pt"), selection().put("label", "car\nextra"),
                selection().put("classId", 512), selection().put("threshold", 1), selection().put("model", "different"),
                selection().put("sampled", 999999999999L), selection().put("durationMs", 2.1),
                selection().put("matches", 3), selection().put("session", "other")));
        var reversed = selection();
        ((ObjectNode) reversed.get("points").get(1)).put("ms", 3360);
        altered.add(reversed);
        for (var data : altered)
            assertThrows(IllegalArgumentException.class, () -> reader(data, (r, out) -> fail()));
    }

    @Test void localApiRejectsForgedAndMixedScopeBeforeDispatch() throws Exception {
        String token = UUID.randomUUID().toString(), grant = UUID.randomUUID().toString();
        try (var backend = new Backend(Map.of("assistant", (Worker) (t,c) -> fail()), new MemorySessions(),
                RunOptions.defaults()); var api = new LocalApi(backend, 0, token, grant);
             var client = HttpClient.newHttpClient()) {
            api.start();
            var url = URI.create("http://127.0.0.1:" + api.port() + "/v1/runs");
            for (String key : List.of("", "knowledge", "webEmployees", "employees", "autoTeam", "record")) {
                var body = Json.object().put("session", "inspect").put("task","question").put("worker","assistant");
                body.set("vision", selection());
                var request = HttpRequest.newBuilder(url).header("Authorization", "Bearer " + token)
                        .header("Content-Type", "application/json");
                if (!key.isEmpty()) {
                    request.header("X-JAgent-Desktop-Grant", grant);
                    if (key.equals("autoTeam")) body.put(key, true);
                    else body.putNull(key);
                }
                var response = client.send(request.POST(HttpRequest.BodyPublishers.ofString(Json.write(body))).build(),
                        HttpResponse.BodyHandlers.ofString());
                assertEquals(400, response.statusCode(), key);
                assertEquals("Invalid request", Json.parse(response.body()).path("error").asText());
                assertFalse(response.body().contains("85a76fe86dd8"));
            }
            assertTrue(backend.runs().isEmpty());
        }
    }
}
