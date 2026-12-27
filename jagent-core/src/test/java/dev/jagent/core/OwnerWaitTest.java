package dev.jagent.core;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.time.Duration;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(10)
class OwnerWaitTest {
    private final CompletableFuture<String> reply = new CompletableFuture<>();

    private RunHandle start(Duration timeout, long after) throws Exception {
        var live = new CompletableFuture<RunHandle>();
        Worker worker = (task, ctx) -> {
            var value = live.get().awaitOwner(reply, timeout);
            if (after > 0) Thread.sleep(after);
            return value;
        };
        var handle = worker.start("ask", RunOptions.defaults().withLimits(
                Limits.defaults().withTimeout(Duration.ofMillis(350))));
        live.complete(handle);
        for (int i = 0; i < 100 && !handle.waitingForOwner(); i++) Thread.sleep(4);
        assertTrue(handle.waitingForOwner());
        return handle;
    }

    @Test void theDeadlineResumesAfterTheAnswer() throws Exception {
        var handle = start(Duration.ofSeconds(4), 0);
        Thread.sleep(500);
        assertFalse(handle.done());
        reply.complete("approved value");
        assertEquals("approved value", handle.await().requireText());
        assertFalse(handle.waitingForOwner());
    }

    @Test void theWaitItselfExpires() throws Exception {
        var handle = start(Duration.ofMillis(200), 0);
        assertEquals(RunResult.Status.TIMED_OUT, handle.await().status());
        assertTrue(handle.await().error().contains("答复"));
    }

    @Test void workAfterAWaitStillTimesOut() throws Exception {
        var handle = start(Duration.ofSeconds(4), 3000);
        Thread.sleep(470);
        reply.complete("ready");
        assertEquals(RunResult.Status.TIMED_OUT, handle.await().status());
        assertTrue(handle.await().elapsedMillis() < 3000);
    }

    @Test void cancellationWakesBothThreads() throws Exception {
        var handle = start(Duration.ofDays(1), 0);
        Thread.sleep(440);
        assertTrue(handle.cancel());
        assertEquals(RunResult.Status.CANCELLED, handle.await().status());
    }
}
