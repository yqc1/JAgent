package dev.jagent.core;

import java.util.regex.Pattern;

/** IDs are portable across model providers, URL path segments and Windows filesystems. */
public final class Names {
    private static final Pattern VALID = Pattern.compile("[a-zA-Z0-9_-]{1,64}");

    private Names() {}

    public static String check(String value) {
        if (value == null || !VALID.matcher(value).matches()) {
            throw new IllegalArgumentException("Expected an identifier of 1..64 letters, digits, '_' or '-'");
        }
        return value;
    }
}
