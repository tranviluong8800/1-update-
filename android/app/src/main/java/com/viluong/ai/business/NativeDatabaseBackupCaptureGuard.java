package com.viluong.ai.business;

/** Prevents later app launches from replacing the one-time pre-Room database snapshot. */
public final class NativeDatabaseBackupCaptureGuard {
    private NativeDatabaseBackupCaptureGuard() {}

    public static boolean shouldCapture(boolean captureAttempted, boolean captured) {
        return !captureAttempted && !captured;
    }
}
