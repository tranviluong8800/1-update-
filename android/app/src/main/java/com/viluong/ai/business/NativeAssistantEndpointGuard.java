package com.viluong.ai.business;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Strict endpoint allowlist for credential-bearing Native AI requests. */
public final class NativeAssistantEndpointGuard {
    private NativeAssistantEndpointGuard() {}

    public static String requireAllowed(String rawEndpoint) {
        if (rawEndpoint == null || rawEndpoint.trim().isEmpty()) {
            throw new IllegalArgumentException("API Base URL không được để trống.");
        }
        final URI uri;
        try {
            uri = new URI(rawEndpoint.trim());
        } catch (URISyntaxException error) {
            throw new IllegalArgumentException("API Base URL không đúng định dạng.", error);
        }

        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (!uri.isAbsolute() || scheme == null || host == null || host.trim().isEmpty()
            || uri.getUserInfo() != null || uri.getFragment() != null) {
            throw new IllegalArgumentException("API Base URL phải có host hợp lệ và không chứa user-info hoặc fragment.");
        }

        String normalizedScheme = scheme.toLowerCase(Locale.ROOT);
        if ("https".equals(normalizedScheme)) {
            return uri.toASCIIString();
        }
        if ("http".equals(normalizedScheme) && isLoopbackHost(host)) {
            return uri.toASCIIString();
        }
        throw new IllegalArgumentException("API Base URL phải dùng HTTPS; HTTP chỉ được phép với localhost/loopback chính xác.");
    }

    private static boolean isLoopbackHost(String host) {
        String normalized = host.toLowerCase(Locale.ROOT);
        return "localhost".equals(normalized)
            || "127.0.0.1".equals(normalized)
            || "::1".equals(normalized)
            || "[::1]".equals(normalized);
    }
}
