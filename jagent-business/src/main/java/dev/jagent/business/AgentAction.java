package dev.jagent.business;

import dev.jagent.core.Tool;
import java.lang.annotation.*;

/** Opt a public Java method into a generated operation panel and/or a model-facing tool. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@Documented
public @interface AgentAction {
    /** Human-readable panel title. */
    String name();
    /** Stable identifier. Defaults to the Java method name. */
    String id() default "";
    String description() default "";
    String label() default "";
    Tool.Risk risk() default Tool.Risk.WRITE;
    /** Additional approval even when the host policy would allow the operation. Never overrides a denial. */
    boolean approval() default true;
    boolean panel() default true;
    boolean tool() default true;
}
