package dev.jagent.spring;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

@ConfigurationProperties("jagent")
public record JAgentProperties(@DefaultValue("openai") String provider, String model, String endpoint,
                               String apiKey, @DefaultValue("true") boolean stream,
                               @DefaultValue("agent") String name, @DefaultValue("") String instructions,
                               @DefaultValue("16") int maxSteps) {
    @Override public String toString() {
        return "JAgentProperties[provider=" + provider + ", model=" + model + ", name=" + name + "]";
    }
}
