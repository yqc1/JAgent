package dev.jagent.examples;

import dev.jagent.business.OperationPanel;
import dev.jagent.core.RunHandle;
import dev.jagent.core.RunResult;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.time.Duration;
import java.util.HashMap;

import static org.junit.jupiter.api.Assertions.*;

@Timeout(12)
class TravelDeskTest {
    private static RunHandle.Approval pending(RunHandle run) throws Exception {
        long cursor = 0;
        while (run.approvals().isEmpty() && !run.done()) {
            for (var event : run.eventsAfter(cursor, Duration.ofMillis(100))) cursor = event.sequence();
        }
        return run.approvals().getFirst();
    }

    private static RunResult decide(RunHandle run, boolean allow) throws Exception {
        var approval = pending(run);
        assertEquals("submit", approval.tool());
        assertTrue(run.approve(approval.id(), allow));
        return run.await();
    }

    @Test void businessWorkerAndPanelUseTheSameDataWithoutAModel() throws Exception {
        try (var backend = TravelDesk.open()) {
            var item = backend.panel("travel").items().getFirst();
            var check = backend.act("travel", "check", item.values(), null).await();
            assertEquals(0, check.usage().modelCalls());
            assertTrue(check.requireText().contains("368 元"));
            var form = new HashMap<>(item.values());
            form.put("amount", "369");
            assertThrows(OperationPanel.FieldError.class, () -> backend.act("travel", "submit", form, null));
            assertEquals(RunResult.Status.FAILED, decide(backend.act("travel", "submit", item.values(), null), false).status());
            assertEquals("待处理", backend.panel("travel").items().getFirst().status());
            assertTrue(decide(backend.act("travel", "submit", item.values(), null), true).requireText().contains("已送审"));
            assertTrue(decide(backend.act("travel", "submit", item.values(), null), true).requireText().contains("未重复"));
            var chat = backend.submit("finance", "查询 BX-1042", "sample").await();
            assertEquals(0, chat.usage().modelCalls());
            assertTrue(chat.requireText().contains("已送审"));
            assertEquals("查询 BX-1042", backend.sessionSummaries().getFirst().title());
            assertEquals("待处理", backend.panel("travel").items().get(1).status());
        }
    }

    @Test void recordScopedQuestionNeverListsOtherClaims() throws Exception {
        try (var backend = TravelDesk.open()) {
            var ref = new OperationPanel.Reference("travel", "BX-1043");
            var text = backend.submit("finance", "这张单还缺什么？", null, null, ref).await().requireText();
            assertTrue(text.contains("缺少项目编号"));
            assertTrue(text.contains("1260 元"));
            assertFalse(text.contains("杭州"));
            assertFalse(backend.submit("finance", "查询 BX-1042", null, null, ref).await().requireText().contains("杭州"));
            assertThrows(IllegalArgumentException.class, () -> backend.submit("finance", "x", null, "fake", ref));
            assertThrows(IllegalArgumentException.class, () -> backend.submit("finance", "x", null, null,
                    new OperationPanel.Reference("travel", "missing")));
        }
    }

    @Test void concurrentApprovalInvalidatesAnOlderPreview() throws Exception {
        try (var backend = TravelDesk.open()) {
            var input = backend.panel("travel").items().getFirst().values();
            var first = backend.act("travel", "submit", input, null);
            var preview = pending(first).preview();
            var other = backend.act("travel", "submit", input, null);
            var competing = decide(other, true);
            assertTrue(competing.requireText().contains("FS-BX-1042"));
            assertTrue(preview.revision().endsWith("/v1"));
            assertTrue(decide(first, true).error().contains("变化"));
        }
    }

    @Test void largerAmountsRequireAProjectIdEvenIfTheUiIsBypassed() throws Exception {
        try (var backend = TravelDesk.open()) {
            var form = new HashMap<>(backend.panel("travel").items().get(1).values());
            var missing = assertThrows(OperationPanel.FieldError.class, () -> backend.act("travel", "submit", form, null));
            assertEquals("project", missing.field());
            form.put("memo", "项目编号 PR-32");
            assertThrows(OperationPanel.FieldError.class, () -> backend.act("travel", "submit", form, null));
            assertTrue(backend.runs().isEmpty());
            form.put("project", "P-204 · 青岚交付");
            assertEquals(RunResult.Status.SUCCEEDED, decide(backend.act("travel", "submit", form, null), true).status());
        }
    }
}
