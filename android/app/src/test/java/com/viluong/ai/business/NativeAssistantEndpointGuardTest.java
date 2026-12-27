package com.viluong.ai.business;

public final class NativeAssistantEndpointGuardTest {
    public static void main(String[] args) {
        assertEquals("https://api.example.com/v1/chat/completions",
            NativeAssistantEndpointGuard.requireAllowed("https://api.example.com/v1/chat/completions"));
        assertEquals("http://localhost:3000/v1/chat/completions",
            NativeAssistantEndpointGuard.requireAllowed("http://localhost:3000/v1/chat/completions"));
        assertEquals("http://127.0.0.1:3000/v1/chat/completions",
            NativeAssistantEndpointGuard.requireAllowed("http://127.0.0.1:3000/v1/chat/completions"));
        assertRejected("http://api.example.com/v1/chat/completions");
        assertRejected("http://localhost.attacker.example/v1/chat/completions");
        assertRejected("http://127.0.0.2/v1/chat/completions");
        assertRejected("https://user:secret@api.example.com/v1/chat/completions");
        assertRejected("https://api.example.com/v1/chat/completions#fragment");
        assertRejected("javascript:alert(1)");
        assertRejected("");
        System.out.println("Native AI endpoint allowlist: 10 assertions passed.");
    }

    private static void assertRejected(String endpoint) {
        try {
            NativeAssistantEndpointGuard.requireAllowed(endpoint);
            throw new AssertionError("Expected endpoint to be rejected: " + endpoint);
        } catch (IllegalArgumentException expected) {
            // Expected: credential-bearing Native requests must not use an unsafe URL.
        }
    }

    private static void assertEquals(String expected, String actual) {
        if (!expected.equals(actual)) {
            throw new AssertionError("Expected " + expected + " but got " + actual);
        }
    }
}
