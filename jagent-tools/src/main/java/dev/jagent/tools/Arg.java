package dev.jagent.tools;

import java.lang.annotation.*;

/** Explicit parameter name for libraries compiled without javac -parameters. */
@Target(ElementType.PARAMETER)
@Retention(RetentionPolicy.RUNTIME)
@Documented
public @interface Arg {
    String value();
    String description() default "";
}
