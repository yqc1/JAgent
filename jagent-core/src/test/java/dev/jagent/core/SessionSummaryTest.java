package dev.jagent.core;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.nio.file.attribute.FileTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class SessionSummaryTest {
    @TempDir Path dir;

    @Test void titlesAreCompactAndNeverBuiltFromToolsOrReplies() throws Exception {
        for (var store : List.<SessionStore>of(new FileSessions(dir), new MemorySessions())) {
            try (var lease = store.acquire("s")) {
                lease.save(List.of(Message.user("  整理\n 会议纪要  "), Message.tool("t", "private"),
                        Message.assistant("not for navigation"), Message.user("第二轮")));
            }
            var first = store.summaries().getFirst();
            assertEquals("整理 会议纪要", first.title());
            assertEquals(2, first.turns());
            assertTrue(first.updated() > 0);
            try (var lease = store.acquire("s")) {
                lease.save(List.of(Message.user("🎉".repeat(60))));
            }
            assertEquals("🎉".repeat(56) + "…", store.describe("s").title());
            assertEquals(2, store.describe("s").revision());
            store.fork("s", "branch");
            store.delete("s");
            assertEquals(List.of("branch"), store.summaries().stream().map(SessionStore.Summary::id).toList());
        }
    }

    @Test void diskOrderSurvivesRestartAndCorruptionIsIsolated() throws Exception {
        var store = new FileSessions(dir);
        for (var id : List.of("z","a")) try (var lease = store.acquire(id)) {
            lease.save(List.of(Message.user("内容 " + id)));
        }
        Files.setLastModifiedTime(dir.resolve("7a.json"), FileTime.fromMillis(12000));
        var reopened = new FileSessions(dir);
        assertEquals("a", reopened.summaries().getFirst().id());
        Files.writeString(dir.resolve("7a.json"), "not valid");
        assertEquals("z", reopened.summaries().getLast().title());
        assertEquals(0, reopened.summaries().getLast().revision());
        assertEquals("内容 a", reopened.summaries().getFirst().title());
    }
}
