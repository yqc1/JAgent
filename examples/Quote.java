import dev.jagent.business.AgentAction;
import dev.jagent.business.Catalog;
import dev.jagent.business.annotation.Field;
import dev.jagent.core.RunOptions;
import dev.jagent.core.Tool;

import java.math.BigDecimal;
import java.util.Map;

/** Run with a JDK 21 and the release JAR: java -cp jagent-playground.jar examples/Quote.java */
public class Quote {
    @AgentAction(name = "Quote", risk = Tool.Risk.READ, approval = false)
    public String quote(@Field(id = "quantity", value = "Quantity") int quantity,
                        @Field(id = "price", value = "Unit price") BigDecimal price) {
        return price.multiply(BigDecimal.valueOf(quantity)).toPlainString();
    }

    public static void main(String[] args) throws Exception {
        var catalog = Catalog.builder().actions(new Quote()).build();
        var panel = catalog.panel("quote");
        var request = panel.prepare("quote", Map.of("quantity", "3", "price", "149.99"));
        var result = request.start(RunOptions.defaults()).await().requireText();
        System.out.println("Tool: " + catalog.tools().getFirst().spec().name());
        System.out.println("Fields: " + panel.spec().fields().stream().map(f -> f.kind().name()).toList());
        System.out.println("Total: " + result);
        if (!result.equals("449.97")) throw new AssertionError("Unexpected total");
    }
}
