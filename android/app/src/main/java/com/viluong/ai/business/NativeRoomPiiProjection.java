package com.viluong.ai.business;

/**
 * Keeps personal customer/order identity fields only inside their authenticated
 * encrypted Room payload. The plaintext fallback is retained when ciphertext is
 * incomplete so a failed encryption can never silently erase recoverable data.
 */
public final class NativeRoomPiiProjection {
    private NativeRoomPiiProjection() {}

    public static String summaryValue(String plaintextValue, String iv, String ciphertext) {
        boolean encryptedPayloadAvailable = iv != null && !iv.trim().isEmpty()
            && ciphertext != null && !ciphertext.trim().isEmpty();
        if (encryptedPayloadAvailable) return "";
        return plaintextValue == null ? "" : plaintextValue;
    }
}
