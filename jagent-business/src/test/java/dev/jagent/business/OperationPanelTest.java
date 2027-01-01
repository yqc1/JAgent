package dev.jagent.business;

import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static dev.jagent.business.OperationPanel.*;
import static org.junit.jupiter.api.Assertions.*;

class OperationPanelTest {
    private static OperationPanel example(Handler handler) {
        return OperationPanel.builder("returns", "退货")
                .field(Field.text("sku", "商品", "商品编号"))
                .field(Field.choice("reason", "原因", "破损", "缺失"))
                .field(new Field("amount", "件数", Kind.INTEGER, true, List.of(), ""))
                .field(new Field("comment", "说明", Kind.MULTILINE, false, List.of(), ""))
                .action("save", "登记", Tool.Risk.WRITE, handler).build();
    }

    private static Map<String, String> input() {
        return Map.of("sku", " a-1 ", "reason", "缺失", "amount", "2", "comment", " ");
    }

    @Test void anExplicitRecordFieldMustBeARealTarget() {
        var builder = OperationPanel.builder("orders","订单").recordField("orderId")
                .action("check","核对",Tool.Risk.READ,(form,context)->"ok");
        assertThrows(IllegalArgumentException.class, builder::build);
        var item = new Item("a","A","","",Map.of("orderId","b"));
        var panel = builder.field(Field.text("orderId","订单编号",""))
                .items(()->List.of(item)).build();
        assertThrows(IllegalArgumentException.class, panel::view);
        var lookup = builder.lookup(id->item).build();
        assertThrows(FieldError.class, ()->lookup.prepare("check",Map.of("orderId","a"),new Reference("orders","a")));
        assertThrows(IllegalArgumentException.class, ()->example((f,c)->"ok")
                .prepare("save",input(),new Reference("returns","a-1")));
    }

    @Test void freezesInputBeforeApprovalAndRunsExactlyOnce() {
        var count = new AtomicInteger();
        var panel = example((values, ctx) -> {
            assertThrows(UnsupportedOperationException.class, () -> values.put("sku", "x"));
            assertFalse(values.containsKey("comment"));
            count.incrementAndGet();
            return values.get("sku");
        });
        var copy = new HashMap<>(input());
        var bound = panel.prepare("save", copy);
        copy.put("sku", "different");
        assertEquals(RunResult.Status.FAILED, bound.start(RunOptions.defaults()).await().status());
        assertEquals(0, count.get());
        var result = bound.start(RunOptions.defaults().withPolicy((path, tool, args) -> {
            assertEquals("a-1", args.get("sku").textValue());
            assertEquals(Tool.Risk.WRITE, tool.risk());
            assertEquals("returns", path);
            return Policy.Decision.ALLOW;
        })).await();
        assertEquals("a-1", result.requireText());
        assertEquals(1, result.usage().toolCalls());
        assertEquals(1, count.get());
    }

    @Test void onlyAcceptsDeclaredFieldsAndActions() {
        var panel = example((values, c) -> "unexpected");
        assertThrows(NoSuchElementException.class, () -> panel.prepare("delete", input()));
        for (var replacement : Map.of("reason","任意","sku"," ", "amount","2.1","comment","x".repeat(16_001),
                "extra","forged").entrySet()) {
            var invalid = new HashMap<>(input());
            invalid.put(replacement.getKey(), replacement.getValue());
            assertThrows(IllegalArgumentException.class, () -> panel.prepare("save", invalid));
        }
        assertThrows(IllegalArgumentException.class, () -> fields(Json.parse("{\"amount\":1}")));
        assertThrows(IllegalArgumentException.class, () -> fields(Json.parse("{\"amount\":null}")));
        assertThrows(IllegalArgumentException.class, () -> fields(Json.parse("[]")));
        assertEquals(input(), fields(Json.parse(Json.write(input()))));
    }

    @Test void registryAndGraphRejectAmbiguousContracts() {
        var catalog = Catalog.builder();
        var panel = example((v, c) -> "ok");
        catalog.install(builder -> builder.panel(panel));
        assertThrows(IllegalArgumentException.class, () -> catalog.panel(panel));
        assertThrows(IllegalArgumentException.class, () -> Field.choice("choice", "Choice", "a", "a"));
        assertThrows(IllegalArgumentException.class, () -> OperationPanel.builder("x", "Bad").build());
        assertThrows(IllegalArgumentException.class, () -> OperationPanel.builder("x", "Bad")
                .flow(Map.of("a", List.of("a"))).agent("go", "Go", (t,c) -> t).build());
        assertThrows(IllegalArgumentException.class, () -> OperationPanel.builder("x", "Bad")
                .flow(Map.of("a", List.of("missing"))).agent("go", "Go", (t,c) -> t).build());
        var item = new Item("same", "name", "", "", Map.of());
        assertThrows(IllegalArgumentException.class, () -> new View(panel.spec(), List.of(item, item)));
        assertSame(panel, catalog.build().panel("returns"));
    }

    @Test void readWrapperCannotBypassAnInnerWritePolicy() {
        var writes = new AtomicInteger();
        Tool writer = Tool.of(new Tool.Spec("writer", "writes", Json.object(), Tool.Risk.WRITE),
                (args, ctx) -> Integer.toString(writes.incrementAndGet()));
        var panel = OperationPanel.builder("data", "Data")
                .agent("query", "Query", (task, ctx) -> ctx.call(writer, Json.object())).build();
        var result = panel.prepare("query", Map.of()).start(RunOptions.defaults()).await();
        assertEquals(RunResult.Status.FAILED, result.status());
        assertEquals(0, writes.get());
    }
}
