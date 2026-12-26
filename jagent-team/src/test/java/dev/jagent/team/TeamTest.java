package dev.jagent.team;

import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(10)
class TeamTest {
    private static final Worker ECHO = (task, context) -> task;
    private static final Worker FAIL = (task, context) -> { throw new IllegalArgumentException("failure"); };

    @Test void parallelExecutionAndOrderedFanIn() {
        var barrier = new CyclicBarrier(2);
        Worker same = (task, context) -> {
            assertTrue(Thread.currentThread().isVirtual());
            barrier.await(3, TimeUnit.SECONDS);
            return context.path();
        };
        var team = Team.builder().node("summary", ECHO, (task, results) -> String.join(",", results.values()), "b", "a")
                .node("a", same).node("b", same).build();
        var result = team.run("test");
        assertEquals("team/b,team/a", result.requireText());
        assertEquals(4, result.outputs().size());
        assertEquals(List.of("b", "a"), team.graph().get("summary"));
    }

    @Test void verifiesDagBeforeStartingWork() {
        assertThrows(IllegalArgumentException.class, () -> Team.builder().node("a", ECHO, "b").build());
        assertThrows(IllegalArgumentException.class, () -> Team.builder().node("a", ECHO, "b").node("b", ECHO, "a").build());
        assertThrows(IllegalArgumentException.class, () -> Team.builder().node("a", ECHO).node("a", ECHO));
        assertThrows(IllegalArgumentException.class, () -> Team.builder().build());
    }

    @Test void independentBranchesSurviveOnlyWhenRequested() {
        var team = Team.builder().node("c", ECHO, "b").node("b", ECHO, "a").node("a", FAIL).node("other", ECHO);
        assertEquals(RunResult.Status.FAILED, team.build().run("ok").status());
        var partial = team.failureMode(Team.FailureMode.SKIP_DEPENDENTS).build().run("ok");
        assertEquals("ok", Json.parse(partial.requireText()).path("answers").path("other").asText());
        assertEquals(3, Json.parse(partial.text()).path("failedOrSkipped").size());
        assertEquals(2, partial.outputs().size());
    }

    @Test void dynamicDelegationSharesToolPolicyAndModelBudget() {
        var dangerous = Tool.of(new Tool.Spec("write", "write", Json.object(), Tool.Risk.WRITE),
                (a, c) -> { throw new AssertionError("Should have been denied"); });
        var sub = Agent.builder().tools(dangerous).model((r, s) -> r.messages().size() == 1
                ? Model.Reply.call("sub", "write", "{}") : Model.Reply.text(r.messages().getLast().text())).build();
        var boss = Agent.builder().name("lead").tools(Delegation.to("dev", "code", sub))
                .model((r, s) -> r.messages().size() == 1 ? Model.Reply.call("1", "delegate_dev", "{\"task\":\"code\"}")
                        : Model.Reply.text(r.messages().getLast().text())).build();
        var result = boss.run("work");
        assertTrue(result.requireText().contains("denied"));
        assertEquals("lead/dev", result.outputs().getFirst().path());
        assertEquals(4, result.usage().modelCalls());
        assertEquals(2, result.usage().toolCalls());
        var limits = new Limits(3, 4, 2, 1, 2000, 500, Duration.ofSeconds(3));
        assertEquals(RunResult.Status.LIMIT_REACHED, boss.run("work", RunOptions.defaults().withLimits(limits)).status());
    }

    @Test void cancellationPropagatesToActiveBranches() throws Exception {
        var started = new CountDownLatch(2);
        var stopped = new CountDownLatch(2);
        Worker slow = (t, c) -> {
            started.countDown();
            try { Thread.sleep(30_000); } finally { stopped.countDown(); }
            return t;
        };
        var handle = Team.builder().node("a", slow).node("b", slow).build().start("go");
        assertTrue(started.await(3, TimeUnit.SECONDS));
        assertTrue(handle.cancel());
        assertEquals(RunResult.Status.CANCELLED, handle.await().status());
        assertTrue(stopped.await(3, TimeUnit.SECONDS));
    }

    @Test void modelConcurrencyIsLimitedAcrossNestedTeams() {
        var running = new AtomicInteger();
        var high = new AtomicInteger();
        var agent = Agent.builder().model((r, s) -> {
            high.accumulateAndGet(running.incrementAndGet(), Math::max);
            Thread.sleep(20);
            running.decrementAndGet();
            return Model.Reply.text("done");
        }).build();
        var pair = Team.builder().node("a", agent).node("b", agent).build();
        var limits = new Limits(5, 5, 4, 1, 100, 400, Duration.ofSeconds(3));
        var result = Team.builder().node("x", pair).node("y", pair).build()
                .run("task", RunOptions.defaults().withLimits(limits));
        assertEquals(RunResult.Status.SUCCEEDED, result.status());
        assertEquals(1, high.get());
        assertEquals(4, result.usage().modelCalls());
    }
}
