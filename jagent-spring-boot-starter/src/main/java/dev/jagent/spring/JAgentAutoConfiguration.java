package dev.jagent.spring;

import dev.jagent.core.*;
import dev.jagent.business.*;
import dev.jagent.models.Models;
import dev.jagent.tools.Actions;
import org.springframework.beans.factory.ListableBeanFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.*;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;

/** No network I/O at startup. A user-supplied Model or Agent bean takes precedence. */
@AutoConfiguration
@EnableConfigurationProperties(JAgentProperties.class)
public class JAgentAutoConfiguration {
    @Bean
    @ConditionalOnMissingBean(Model.class)
    @ConditionalOnProperty(prefix = "jagent", name = "model")
    Model agentModel(JAgentProperties settings) {
        return Models.create(settings.provider(), settings.model(), settings.endpoint(), settings.apiKey(), settings.stream());
    }

    @Bean
    @ConditionalOnMissingBean(Catalog.class)
    Catalog businessAgents(ObjectProvider<AgentModule> modules, ListableBeanFactory beans) {
        var builder = Catalog.builder();
        modules.orderedStream().forEach(builder::install);
        beans.getBeansWithAnnotation(AgentTools.class).values().forEach(builder::actions);
        return builder.build();
    }

    @Bean
    @ConditionalOnMissingBean(SessionStore.class)
    SessionStore agentSessions() {
        return new MemorySessions();
    }

    @Bean
    @ConditionalOnBean(Model.class)
    @ConditionalOnMissingBean(Agent.class)
    Agent defaultAgent(Model model, JAgentProperties settings, ObjectProvider<Tool> tools,
                       ObjectProvider<AgentPlugin> plugins, ListableBeanFactory beans) {
        var builder = Agent.builder().model(model).name(settings.name()).instructions(settings.instructions())
                .maxSteps(settings.maxSteps()).tools(tools.orderedStream().toList());
        beans.getBeansWithAnnotation(AgentTools.class).values().forEach(bean -> {
            builder.tools(Actions.from(bean));
            builder.tools(BusinessActions.from(bean).tools());
        });
        plugins.orderedStream().forEach(builder::plugin);
        return builder.build();
    }
}
