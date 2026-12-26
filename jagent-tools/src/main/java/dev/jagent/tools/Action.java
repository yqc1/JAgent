package dev.jagent.tools;

import dev.jagent.core.Tool;
import java.lang.annotation.*;

/** Export a public method as an agent tool. Name defaults to the method name. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@Documented
public @interface Action {
    String value();
    String name() default "";
    Tool.Risk risk() default Tool.Risk.EXTERNAL;
}
