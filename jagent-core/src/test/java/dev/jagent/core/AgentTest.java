package dev.jagent.core;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

import static dev.jagent.core.RunResult.Status.*;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(10)
class AgentTest {
    static final String SCHEMA = """
            {"type":"object","properties":{"city":{"type":"string"}},"required":["city"],"additionalProperties":false}
            """;

    private static Tool tool(Tool.Risk risk, Tool.Handler handler) {
        return Tool.of(new Tool.Spec("lookup", "lookup city", Json.parse(SCHEMA), risk), handler);
    }

    private static Agent caller(Tool tool, String args) {
        return Agent.builder().model((r, out) -> r.messages().getLast().role() == Message.Role.TOOL
                ? Model.Reply.text(r.messages().getLast().text())
                : Model.Reply.call("c1", "lookup", args)).tools(tool).build();
    }

    @Test void streamsAndExecutesOneTurn() throws Exception {
        var events = new CopyOnWriteArrayList<RunEvent>();
        var agent = Agent.builder().instructions("help").tools(tool(Tool.Risk.READ, (args, c) ->
                args.get("city").asText() + " 18°C")).model((r, stream) -> {
            assertEquals("help", r.system());
            if (r.messages().size() == 1) return Model.Reply.call("weather", "lookup", "{\"city\":\"上海\"}");
            var result = r.messages().getLast();
            assertEquals("weather", result.callId());
            stream.accept("上海 ");
            stream.accept("18°C");
            return new Model.Reply(Message.assistant(result.text()), 21, 3);
        }).build();
        var handle = agent.start("天气", RunOptions.defaults().onEvent(events::add));
        assertEquals("上海 18°C", handle.await().requireText());
        assertEquals(new RunResult.Usage(2, 1, 21, 3), handle.usage());
        assertEquals(events, handle.eventsAfter(0, Duration.ZERO));
        assertEquals(2, events.stream().filter(e -> e.type() == RunEvent.Type.TEXT_DELTA).count());
        assertEquals(RunEvent.Type.RUN_FINISHED, events.getLast().type());
        assertFalse(handle.cancel());
    }

    @Test void invalidArgumentsNeverInvokeHandler() {
        var tool = tool(Tool.Risk.READ, (a, c) -> { throw new AssertionError("Invalid tool invocation"); });
        for (var args : List.of("[]", "{bad", "{}", "{\"city\":45}", "{\"city\":\"a\",\"extra\":1}")) {
            assertTrue(caller(tool, args).run("try").requireText().contains("failed"));
        }
        assertThrows(IllegalArgumentException.class, () -> Agent.builder().tools(tool, tool));
    }

    @Test void permissionsAndApprovalsAreSingleUse() throws Exception {
        var calls = new AtomicInteger();
        var agent = caller(tool(Tool.Risk.WRITE, (a, c) -> "count=" + calls.incrementAndGet()), "{\"city\":\"NY\"}");
        assertTrue(agent.run("try").requireText().contains("denied"));
        for (boolean allow : List.of(false, true)) {
            var prompt = new CountDownLatch(1);
            var h = agent.start("try", RunOptions.defaults().withPolicy(Policy.confirmChanges())
                    .onEvent(e -> { if (e.type() == RunEvent.Type.APPROVAL_REQUESTED) prompt.countDown(); }));
            assertTrue(prompt.await(3, TimeUnit.SECONDS));
            var id = h.approvals().getFirst().id();
            assertFalse(h.approve("wrong", true));
            assertTrue(h.approve(id, allow));
            assertFalse(h.approve(id, true));
            assertEquals(allow, h.await().requireText().equals("count=1"));
        }
        assertEquals(1, calls.get());
    }

    @Test void stopsForCancellationAndTimeout() throws Exception {
        var started = new CountDownLatch(1);
        Worker slow = (task, context) -> { started.countDown(); Thread.sleep(30_000); return "late"; };
        var handle = slow.start("wait");
        assertTrue(started.await(3, TimeUnit.SECONDS));
        assertTrue(handle.cancel());
        assertEquals(CANCELLED, handle.await().status());
        assertEquals(TIMED_OUT, slow.run("wait", RunOptions.defaults()
                .withLimits(Limits.defaults().withTimeout(Duration.ofMillis(80)))).status());
    }

    @Test void enforcesGlobalBudgets() {
        var limits = new Limits(1, 1, 1, 1, 1, 1000, Duration.ofSeconds(4));
        var options = RunOptions.defaults().withLimits(limits);
        var agent = caller(tool(Tool.Risk.READ, (a, c) -> "ok"), "{\"city\":\"x\"}");
        assertEquals(LIMIT_REACHED, agent.run("once", options).status());
        var expensive = Agent.builder().model((r, s) -> new Model.Reply(Message.assistant("hi"), 2, 1)).build();
        assertEquals(LIMIT_REACHED, expensive.run("pay", options).status());
    }

    @Test void observerExceptionDoesNotChangeSuccess() {
        var agent = Agent.builder().model((r, s) -> Model.Reply.text("ok")).build();
        assertEquals("ok", agent.run("go", RunOptions.defaults().onEvent(e -> {
            throw new IllegalArgumentException();
        })).requireText());
    }
}
