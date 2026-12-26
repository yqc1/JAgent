package dev.jagent.business;

import dev.jagent.business.annotation.Field;
import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(12)
class BusinessActionsTest {
    enum Mode { DIRECT, REVIEW }
    static class Service {
        final AtomicInteger writes = new AtomicInteger();
        @AgentAction(name = "预订", id = "reserve")
        public String create(@Field("单价") BigDecimal price, @Field("件数") int count, @Field("方式") Mode mode,
                             @Field("日期") LocalDate date, @Field(value = "备注", required = false) String note,
                             Tool.Preview preview, RunContext context) {
            context.check();
            writes.incrementAndGet();
            return price.multiply(BigDecimal.valueOf(count)).toPlainString() + " " + mode + " " + date + " " + preview.changes().size();
        }
        @AgentAction(name = "读", risk = Tool.Risk.READ, approval = false, panel = false)
        public String read() { return "ok"; }
        @AgentAction(name = "仅界面", tool = false)
        public String formOnly() { return "sent"; }
        public String internal() { throw new AssertionError(); }
    }
    private static final Map<String, String> FORM = Map.of("price", "234567890123456789.07", "count", "3",
            "date", "2028-02-29", "mode", "DIRECT");
    private static final RunOptions ALLOW = RunOptions.defaults().withPolicy((p, t, a) -> Policy.Decision.ALLOW);

    private static RunHandle.Approval waitFor(RunHandle handle) throws Exception {
        long cursor = 0;
        while (handle.approvals().isEmpty() && !handle.done()) {
            for (var event : handle.eventsAfter(cursor, Duration.ofMillis(50))) cursor = event.sequence();
        }
        return handle.approvals().getFirst();
    }

    @Test void singleDeclarationWorksThroughBothAdaptersWithExactTypes() throws Exception {
        var bean = new Service();
        var catalog = Catalog.builder().actions(bean).build();
        assertEquals(List.of("reserve", "formOnly"), catalog.panels().stream().map(OperationPanel.Spec::id).toList());
        assertEquals(List.of("reserve", "read"), catalog.tools().stream().map(t -> t.spec().name()).toList());
        assertEquals(List.of("DECIMAL", "INTEGER", "CHOICE", "DATE", "TEXT"),
                catalog.panel("reserve").spec().fields().stream().map(f -> f.kind().name()).toList());
        var panel = catalog.panel("reserve").prepare("reserve", FORM).start(ALLOW);
        var preview = waitFor(panel);
        assertEquals(0, bean.writes.get());
        assertTrue(panel.approve(preview.id(), true));
        var text = panel.await().requireText();
        assertEquals("703703670370370367.21 DIRECT 2028-02-29 4", text);
        var operation = catalog.tools().getFirst();
        Worker worker = (prompt, ctx) -> ctx.call(operation, Json.parse(Json.write(FORM)));
        var run = worker.start("run", ALLOW);
        var second = waitFor(run);
        assertEquals(preview.preview(), second.preview());
        assertTrue(run.approve(second.id(), true));
        assertEquals(text, run.await().requireText());
        assertEquals(2, bean.writes.get());
        assertEquals(RunResult.Status.FAILED, worker.run("deny").status());
        assertEquals(2, bean.writes.get());
    }

    @Test void changedBusinessRevisionInvalidatesTheOldApproval() throws Exception {
        class Versioned implements BusinessActions.Reviewer {
            int revision = 1;
            int writes;
            public Tool.Preview review(String id, Map<String, String> values) {
                return new Tool.Preview("确认登记", "v" + revision, List.of(), List.of("已核对"));
            }
            @AgentAction(name = "登记")
            public String apply(@Field(value = "编号", id = "id") String id, Tool.Preview approved) {
                writes++;
                return approved.revision();
            }
        }
        var bean = new Versioned();
        var panel = Catalog.builder().actions(bean).build().panel("apply");
        var old = panel.prepare("apply", Map.of("id", "a")).start(ALLOW);
        var request = waitFor(old);
        assertEquals("v1", request.preview().revision());
        bean.revision++;
        assertTrue(old.approve(request.id(), true));
        assertEquals(RunResult.Status.FAILED, old.await().status());
        assertEquals(0, bean.writes);
        var fresh = panel.prepare("apply", Map.of("id", "a")).start(ALLOW);
        assertTrue(fresh.approve(waitFor(fresh).id(), true));
        assertEquals("v2", fresh.await().requireText());
        assertEquals(1, bean.writes);
    }

    @Test void malformedValuesNeverCreateAnApproval() {
        var bean = new Service();
        var panel = Catalog.builder().actions(bean).build().panel("reserve");
        for (var invalid : List.of(Map.of("count", "2147483648"), Map.of("date", "2027-02-29"),
                Map.of("extra", "42"), Map.of("price", "1.0e4"), Map.of("mode", "bad"))) {
            var form = new HashMap<>(FORM);
            form.putAll(invalid);
            assertThrows(IllegalArgumentException.class, () -> panel.prepare("reserve", form));
        }
        assertEquals(0, bean.writes.get());
    }

    @Test void duplicateOrAmbiguousInputsFailDuringRegistration() {
        class Bad {
            @AgentAction(name = "bad")
            public String broken(@Field(value = "Date", required = false) long value) { return ""; }
        }
        assertThrows(IllegalArgumentException.class, () -> BusinessActions.from(new Bad()));
        assertThrows(IllegalArgumentException.class, () -> Catalog.builder().actions(new Service()).actions(new Service()));
    }
}
