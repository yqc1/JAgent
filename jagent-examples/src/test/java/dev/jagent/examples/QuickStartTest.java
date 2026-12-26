package dev.jagent.examples;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class QuickStartTest {
    @Test void exampleRunsWithoutSecrets() {
        var result = QuickStart.example();
        assertEquals("A100: shipped\nContact support within 30 days.", result.requireText());
        assertEquals(1, result.usage().toolCalls());
    }
}
