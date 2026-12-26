package dev.jagent.desktop;

import dev.jagent.business.*;
import dev.jagent.core.Tool;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import javax.imageio.ImageIO;
import javax.swing.*;
import java.awt.*;
import java.nio.file.*;
import java.util.List;
import java.util.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(35)
class StudioTest {
    @BeforeEach void setup() throws Exception { SwingUtilities.invokeAndWait(Style::setup); }

    @Test void rendersBothBusinessPanelsAndReviewAtTwoSizes(@TempDir Path output) throws Exception {
        Snapshot.capture(output);
        for (String name : List.of("start", "business", "business-small", "business-light",
                "inventory", "inventory-small", "review", "welcome", "small")) {
            var image = ImageIO.read(output.resolve(name + ".png").toFile());
            assertTrue(image.getHeight() >= 650);
            assertTrue(image.getWidth() >= 1030);
            var colors = new HashSet<Integer>();
            for (int x=0; x<image.getWidth(); x+=3) {
                for (int y=0; y<image.getHeight(); y+=3) colors.add(image.getRGB(x, y));
            }
            assertTrue(colors.size() > 25, "Expected real Swing content in " + name);
            if (name.startsWith("inventory")) {
                // Four product labels must be painted, including on an offscreen cell renderer.
                for (int i = 0; i < 4; i++) {
                    int bright = 0;
                    for (int x = 258; x < 378; x++) for (int y = 258 + i * 59; y < 288 + i * 59; y++) {
                        if (new Color(image.getRGB(x,y)).getGreen() > 140) bright++;
                    }
                    assertTrue(bright > 10, "Missing inventory label " + i);
                }
            }
        }
    }

    @Test void customRendererLosesItsAuthorityOnNavigationAndReceivesRunningState() throws Exception {
        SwingUtilities.invokeAndWait(() -> {
            var current = new AtomicReference<PanelRenderer.Actions>();
            var commands = new AtomicInteger();
            var control = new JButton("submit");
            PanelRenderer renderer = new PanelRenderer() {
                public String panelId() { return "custom"; }
                public JComponent render(OperationPanel.View view, Actions actions) {
                    current.set(actions);
                    actions.onRunning(active -> control.setEnabled(!active));
                    return control;
                }
            };
            var host = new BusinessPane.Host() {
                public void act(String id, String action, Map<String, String> values) { commands.incrementAndGet(); }
                public void refresh(String id) { commands.incrementAndGet(); }
                public void switched() {}
                public void cancel() {}
            };
            var panel = OperationPanel.builder("custom", "Test")
                    .action("go", "Go", Tool.Risk.READ, (v,c) -> "ok").build();
            var pane = new BusinessPane(host);
            pane.bind(Map.of(renderer.panelId(), renderer));
            pane.display(panel.view(), null, true);
            var actions = current.get();
            actions.submit("go", Map.of());
            pane.begin("go");
            assertFalse(control.isEnabled());
            actions.submit("go", Map.of());
            actions.refresh();
            assertEquals(1, commands.get());
            pane.running(false);
            assertTrue(control.isEnabled());
            pane.display(panel.view(), null, true);
            actions.submit("go", Map.of());
            actions.refresh();
            assertEquals(1, commands.get());
            current.get().submit("go", Map.of());
            assertEquals(2, commands.get());
        });
    }

    @Test void formOnlyPanelCanStartWithoutChatOrDemoData() throws Exception {
        SwingUtilities.invokeAndWait(() -> {
            var result = new AtomicReference<Map<String,String>>();
            var pane = new BusinessPane(new BusinessPane.Host() {
                public void act(String p, String a, Map<String,String> v) { result.set(v); }
                public void refresh(String id) {}
                public void switched() {}
                public void cancel() {}
            });
            var panel = OperationPanel.builder("inquiries", "咨询")
                    .field(OperationPanel.Field.text("customer", "客户", "姓名"))
                    .field(OperationPanel.Field.choice("channel", "来源", "门店", "线上"))
                    .action("compose", "生成草稿", Tool.Risk.READ, (v,c) -> "ok").build();
            pane.display(panel.view(), null, true);
            var values = Map.of("customer", "林女士", "channel", "线上");
            pane.restoreData(values);
            Snapshot.findButton(pane, "生成草稿").doClick();
            assertEquals(values, result.get());
        });
    }
}
