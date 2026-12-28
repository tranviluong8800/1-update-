package com.viluong.ai.business;

public final class NativeDatabaseBackupCaptureGuardTest {
    private static int assertions;

    private static void expect(boolean actual, boolean expected, String label) {
        if (actual != expected) throw new AssertionError(label + ": expected " + expected + ", got " + actual);
        assertions++;
    }

    public static void main(String[] args) {
        expect(NativeDatabaseBackupCaptureGuard.shouldCapture(false, false), true,
            "First pre-Room launch must capture");
        expect(NativeDatabaseBackupCaptureGuard.shouldCapture(true, false), false,
            "A completed failed attempt must not recapture after Room may have migrated");
        expect(NativeDatabaseBackupCaptureGuard.shouldCapture(false, true), false,
            "A successful original snapshot must never be overwritten");
        expect(NativeDatabaseBackupCaptureGuard.shouldCapture(true, true), false,
            "A captured snapshot remains immutable after subsequent launches");
        System.out.println("Native pre-Room backup capture guard: " + assertions + " assertions passed.");
    }
}
