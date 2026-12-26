package com.viluong.ai.business;

public final class NativeRoomPiiProjectionTest {
    private static int assertions;

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
        assertions++;
    }

    public static void main(String[] args) {
        check("".equals(NativeRoomPiiProjection.summaryValue("Nguyen Van A", "iv", "cipher")),
            "Verified encrypted payload must keep PII out of plaintext summary columns.");
        check("".equals(NativeRoomPiiProjection.summaryValue("0901234567", "iv", "cipher")),
            "Phone summary must be blank when encrypted payload is present.");
        check("".equals(NativeRoomPiiProjection.summaryValue("12 Duong A", "iv", "cipher")),
            "Address summary must be blank when encrypted payload is present.");
        check("Nguyen Van A".equals(NativeRoomPiiProjection.summaryValue("Nguyen Van A", "", "cipher")),
            "Missing IV must preserve the recoverable legacy summary.");
        check("0901234567".equals(NativeRoomPiiProjection.summaryValue("0901234567", "iv", "")),
            "Missing ciphertext must preserve the recoverable legacy summary.");
        check("".equals(NativeRoomPiiProjection.summaryValue(null, "iv", "cipher")),
            "Null PII must remain a non-null empty Room summary.");
        check("".equals(NativeRoomPiiProjection.summaryValue("", "iv", "cipher")),
            "Empty PII remains an empty Room summary.");
        System.out.println("Native Room PII summary projection: " + assertions + " assertions passed.");
    }
}
