package dev.jagent.business.annotation;

import java.lang.annotation.*;

/** A method argument visible in the generated business form and the tool schema. */
@Target(ElementType.PARAMETER)
@Retention(RetentionPolicy.RUNTIME)
@Documented
public @interface Field {
    String value();
    /** Supply a stable id when the application is compiled without -parameters. */
    String id() default "";
    boolean required() default true;
    String hint() default "";
    String[] choices() default {};
    boolean multiline() default false;
}
