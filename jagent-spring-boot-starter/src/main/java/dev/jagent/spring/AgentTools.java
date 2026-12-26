package dev.jagent.spring;

import org.springframework.stereotype.Component;
import java.lang.annotation.*;

/** Marks a Spring component with @Action tools or @AgentAction methods that also generate business panels. */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@Component
public @interface AgentTools {}
