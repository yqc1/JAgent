package dev.jagent.examples;

import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.time.Duration;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

@Timeout(10)
class ExpenseWorkspaceTest {
    private static final Map<String, String> FORM = Map.of("claimId", "BX-1042");

    @Test void oneRegistrationOffersAReadOnlyAgentAndAPanel() throws Exception {
        try (var backend = ExpenseWorkspace.open()) {
            var role = backend.collaboration().catalog().roles().getFirst();
            assertTrue(role.tools().contains("lookup_claim"));
            assertFalse(role.tools().contains("submit"));
            var receipt = backend.act("expense", "check", FORM, null).await().requireText();
            assertTrue(receipt.contains("368 元"));
            assertEquals(receipt, backend.submit("finance", "核对 BX-1042", null).await().requireText());
            assertFalse(backend.submit("finance", "核对 BX-9999", null).await().requireText().contains("368 元"));
        }
    }

    @Test void onlyAnApprovedPanelActionChangesTheRecord() throws Exception {
        try (var backend = ExpenseWorkspace.open()) {
            for (boolean allow : new boolean[]{false, true, true}) {
                var before = backend.panel("expense").items().getFirst().status();
                var run = backend.act("expense", "submit", FORM, null);
                long cursor = 0;
                while (run.approvals().isEmpty() && !run.done()) {
                    for (var event : run.eventsAfter(cursor, Duration.ofMillis(100))) cursor = event.sequence();
                }
                assertEquals(before, backend.panel("expense").items().getFirst().status());
                assertTrue(run.approve(run.approvals().getFirst().id(), allow));
                var result = run.await();
                if (!allow) assertEquals(RunResult.Status.FAILED, result.status());
                else assertTrue(result.requireText().contains(before.equals("已提交") ? "已在复核队列" : "已提交复核"));
                assertEquals(allow ? "已提交" : "待提交", backend.panel("expense").items().getFirst().status());
            }
        }
    }
}
