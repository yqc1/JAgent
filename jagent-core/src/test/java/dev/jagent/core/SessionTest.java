package dev.jagent.core;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.io.IOException;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class SessionTest {
    @TempDir Path directory;

    @Test void storesAreTransactionalAndBranchable() throws Exception {
        for (var store : List.<SessionStore>of(new MemorySessions(), new FileSessions(directory))) {
            var options = RunOptions.defaults().withSession(store, "s1");
            var echo = Agent.builder().model((r, stream) -> Model.Reply.text("messages=" + r.messages().size())).build();
            assertEquals("messages=1", echo.run("第一条", options).requireText());
            store.fork("s1", "s2");
            assertEquals("messages=3", echo.run("continue", options).requireText());
            assertEquals(2, store.get("s1").revision());
            assertEquals(2, store.get("s2").messages().size());
            assertThrows(IllegalStateException.class, () -> store.fork("s1", "s2"));
            try (var held = store.acquire("s1")) {
                assertEquals(RunResult.Status.FAILED, echo.run("busy", options).status());
                assertEquals(2, held.read().revision());
            }
            Worker failure = (t, c) -> { throw new IOException("broken"); };
            assertEquals("broken", failure.run("x", options).error());
            assertEquals(2, store.get("s1").revision());
            assertEquals(List.of("s1", "s2"), store.list());
            store.delete("s1");
            assertEquals(List.of("s2"), store.list());
            assertThrows(IllegalArgumentException.class, () -> store.get("../bad"));
        }
        assertEquals("第一条", new FileSessions(directory).get("s2").messages().getFirst().text());
    }

    @Test void compactRetainsAnswersWhenLargeToolOutputDoesNotFit() {
        var history = List.of(Message.user("question"), Model.Reply.call("c", "read", "{}").message(),
                Message.tool("c", "x".repeat(3000)), Message.assistant("answer"), Message.user("new"),
                Message.assistant("reply"));
        assertEquals(List.of(history.get(0), history.get(3), history.get(4), history.get(5)),
                HistoryPolicy.compact(600).select(history));
    }

    @Test void compactOnlyOnTurnBoundaries() {
        var tail = List.of(Message.user("new"), Message.assistant("reply"));
        var history = new java.util.ArrayList<>(List.of(Message.user("x".repeat(1000)),
                Model.Reply.call("id", "foo", "{}").message(), Message.tool("id", "ok"), Message.assistant("old")));
        history.addAll(tail);
        assertEquals(tail, HistoryPolicy.recent(500).select(history));
    }
}
