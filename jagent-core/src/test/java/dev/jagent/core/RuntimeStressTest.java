package dev.jagent.core;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(20)
class RuntimeStressTest {
    @Test void manyIndependentSessionsNeverMixMessages() throws Exception {
        var sessions = new MemorySessions();
        var echo = Agent.builder().model((r, out) -> Model.Reply.text(r.messages().getFirst().text())).build();
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var tasks = new ArrayList<Future<?>>();
            for (int i = 0; i < 120; i++) {
                String id = "session-" + i;
                tasks.add(pool.submit(() -> {
                    var options = RunOptions.defaults().withSession(sessions, id);
                    assertEquals(id, echo.run(id, options).requireText());
                    assertEquals(id, echo.run("followup", options).requireText());
                    assertEquals(2, sessions.get(id).revision());
                }));
            }
            for (var task : tasks) task.get();
            assertEquals(120, sessions.list().size());
        }
    }

    @Test void ringBufferWrapsAndCanResumeAtTheTail() throws Exception {
        var agent = Agent.builder().model((r, sink) -> {
            for (int i = 0; i < 5000; i++) sink.accept("x");
            return Model.Reply.text("x".repeat(5000));
        }).build();
        var handle = agent.start("go");
        assertEquals(5000, handle.await().requireText().length());
        var batch = handle.eventsAfter(0, Duration.ZERO);
        assertEquals(4096, batch.size());
        assertTrue(handle.firstSequence() > 1);
        assertEquals(handle.firstSequence(), batch.getFirst().sequence());
        long cursor = batch.getLast().sequence() - 1;
        assertEquals(1, handle.eventsAfter(cursor, Duration.ZERO).size());
    }

    @Test void cancellationCannotBeIgnoredByALateWorker() throws Exception {
        var sessions = new MemorySessions();
        var entered = new CountDownLatch(1);
        var released = new CountDownLatch(1);
        var stopped = new CountDownLatch(1);
        Worker stubborn = (t, c) -> {
            entered.countDown();
            while (released.getCount() > 0) {
                try { released.await(); } catch (InterruptedException ignored) { }
            }
            try { c.check(); } finally { stopped.countDown(); }
            return "late";
        };
        var handle = stubborn.start("wait", RunOptions.defaults().withSession(sessions, "wait"));
        try {
            assertTrue(entered.await(3, TimeUnit.SECONDS));
            assertTrue(handle.cancel());
            assertEquals(RunResult.Status.CANCELLED, handle.await().status());
        } finally {
            released.countDown();
        }
        assertTrue(stopped.await(3, TimeUnit.SECONDS));
        assertTrue(sessions.list().isEmpty());
        var events = handle.eventsAfter(0, Duration.ZERO);
        assertEquals(RunEvent.Type.RUN_FINISHED, events.getLast().type());
        assertEquals(1, events.stream().filter(e -> e.type() == RunEvent.Type.RUN_FINISHED).count());
    }

    @Test void concurrentApprovalsOnlyHaveOneWinner() throws Exception {
        var waiting = new CountDownLatch(1);
        var granted = new AtomicInteger();
        var tool = Tool.of(new Tool.Spec("act", "test", Json.object(), Tool.Risk.EXECUTE),
                (a, c) -> String.valueOf(granted.incrementAndGet()));
        var agent = Agent.builder().tools(tool).model((r, out) -> r.messages().size() == 1
                ? Model.Reply.call("1", "act", "{}") : Model.Reply.text("ok")).build();
        var handle = agent.start("task", RunOptions.defaults().withPolicy(Policy.confirmChanges())
                .onEvent(event -> { if (event.type() == RunEvent.Type.APPROVAL_REQUESTED) waiting.countDown(); }));
        assertTrue(waiting.await(3, TimeUnit.SECONDS));
        String id = handle.approvals().getFirst().id();
        var winners = new AtomicInteger();
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < 50; i++) pool.submit(() -> {
                if (handle.approve(id, true)) winners.incrementAndGet();
            });
        }
        assertEquals("ok", handle.await().requireText());
        assertEquals(1, winners.get());
        assertEquals(1, granted.get());
    }
}
