package com.viluong.ai.business;

import java.util.Locale;

/** Shared credential-field classifier for legacy migration and native backup/restore. */
public final class NativeCredentialFieldGuard {
    private NativeCredentialFieldGuard() {}

    public static boolean isSensitiveKey(String key) {
        if (key == null || key.isEmpty()) return false;
        // Normalize case before removing separators so camelCase names such as
        // apiKey/accessToken are not damaged by a case-sensitive character filter.
        String normalized = key.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        return normalized.contains("apikey")
            || normalized.endsWith("token")
            || normalized.endsWith("secret")
            || normalized.endsWith("password")
            || normalized.equals("credential")
            || normalized.equals("credentials")
            || normalized.equals("privatekey");
    }
}
