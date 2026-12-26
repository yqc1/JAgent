package dev.jagent.spring;

import dev.jagent.core.*;
import dev.jagent.tools.Action;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.annotation.*;
import org.springframework.core.env.MapPropertySource;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class SpringTest {
    @Configuration(proxyBeanMethods = false)
    @EnableAutoConfiguration
    static class App {}

    @AgentTools
    static class Hello {
        @Action(value = "hello", risk = Tool.Risk.READ)
        public String hello() { return "hello"; }
    }

    @AgentTools
    static class Stock {
        @dev.jagent.business.AgentAction(name = "查询", risk = Tool.Risk.READ, approval = false)
        public String lookup(@dev.jagent.business.annotation.Field("编号") String code) { return "stock " + code; }
    }

    @Test void aHostCanUseBusinessPanelsWithoutAModelOrDefaultAgent() {
        try (var context = new AnnotationConfigApplicationContext()) {
            context.register(App.class, Stock.class);
            context.refresh();
            assertTrue(context.getBeansOfType(Agent.class).isEmpty());
            var catalog = context.getBean(dev.jagent.business.Catalog.class);
            assertEquals("stock SO2", catalog.panel("lookup")
                    .prepare("lookup", Map.of("code", "SO2"))
                    .start(RunOptions.defaults()).await().requireText());
        }
    }

    @Test void businessMethodsInstallAsToolsAndPanels() {
        try (var context = new AnnotationConfigApplicationContext()) {
            context.register(App.class, Stock.class);
            context.registerBean(Model.class, () -> (r, out) -> r.messages().getLast().role() == Message.Role.USER
                    ? Model.Reply.call("c", "lookup", Json.write(Map.of("code","SO2"))) : Model.Reply.text(r.messages().getLast().text()));
            context.refresh();
            var catalog = context.getBean(dev.jagent.business.Catalog.class);
            var answer = catalog.panel("lookup").prepare("lookup", Map.of("code", "SO2"))
                    .start(RunOptions.defaults()).await().requireText();
            assertEquals("stock SO2", answer);
            assertEquals(answer, context.getBean(Agent.class).run("go").requireText());
        }
    }

    @Test void discoversStarterAndActions() {
        try (var context = new AnnotationConfigApplicationContext()) {
            context.register(App.class, Hello.class);
            context.registerBean(Model.class, () -> (r, out) -> r.messages().size() == 1
                    ? Model.Reply.call("c", "hello", "{}") : Model.Reply.text(r.messages().getLast().text()));
            context.refresh();
            assertEquals("hello", context.getBean(Agent.class).run("go").requireText());
            assertInstanceOf(MemorySessions.class, context.getBean(SessionStore.class));
        }
    }

    @Test void loadsSettingsAndRedactsKeys() {
        try (var context = new AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("test",
                    Map.of("jagent.model", "sample", "jagent.name", "assistant", "jagent.api-key", "not-for-logs")));
            context.register(App.class);
            context.refresh();
            assertEquals("assistant", context.getBean(Agent.class).name());
            assertFalse(context.getBean(JAgentProperties.class).toString().contains("not-for-logs"));
        }
    }

    @Test void discoversApplicationModulesWithoutRequiringACloudModel() {
        try (var context = new AnnotationConfigApplicationContext()) {
            context.register(App.class);
            context.registerBean(dev.jagent.business.AgentModule.class, () -> b -> b.panel(
                    dev.jagent.business.OperationPanel.builder("stock", "库存")
                            .action("query", "查询", Tool.Risk.READ, (form, ctx) -> "42").build()));
            context.refresh();
            var catalog = context.getBean(dev.jagent.business.Catalog.class);
            var submission = catalog.panel("stock").prepare("query", Map.of());
            assertEquals("42", submission.start(RunOptions.defaults()).await().requireText());
        }
    }

    @Test void unconfiguredApplicationsNeedNoModel() {
        try (var context = new AnnotationConfigApplicationContext(App.class)) {
            assertTrue(context.getBeansOfType(Agent.class).isEmpty());
        }
    }
}
