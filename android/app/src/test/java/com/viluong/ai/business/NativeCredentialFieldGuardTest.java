package com.viluong.ai.business;

public final class NativeCredentialFieldGuardTest {
    private static int assertions;

    private static void expect(String key, boolean expected, String label) {
        boolean actual = NativeCredentialFieldGuard.isSensitiveKey(key);
        if (actual != expected) {
            throw new AssertionError(label + ": expected " + expected + ", got " + actual);
        }
        assertions++;
    }

    public static void main(String[] args) {
        expect("apiKey", true, "camelCase API key");
        expect("API_KEY", true, "uppercase API key");
        expect("openWeatherApiKey", true, "service API key");
        expect("firebase.api-key", true, "punctuated Firebase API key");
        expect("accessToken", true, "camelCase access token");
        expect("refresh-token", true, "refresh token");
        expect("idToken", true, "ID token");
        expect("clientSecret", true, "client secret");
        expect("password", true, "password");
        expect("privateKey", true, "private key");
        expect("credentials", true, "credentials object");
        expect("googlePasswordMasked", false, "masked password label");
        expect("businessName", false, "safe business name");
        expect("accountNumber", false, "safe bank account number");
        expect("safePreference", false, "safe preference");
        expect("", false, "empty key");
        expect(null, false, "null key");
        System.out.println("Native credential field guard: " + assertions + " assertions passed.");
    }
}
