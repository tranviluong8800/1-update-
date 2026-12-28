package com.viluong.ai.business;

public final class NativeSnapshotImportGuardTest {
    private static int assertions;

    private static void expectBlocked(Runnable action, String label) {
        boolean blocked = false;
        try {
            action.run();
        } catch (IllegalStateException expected) {
            blocked = true;
        }
        if (!blocked) throw new AssertionError(label);
        assertions++;
    }

    public static void main(String[] args) {
        NativeSnapshotImportGuard.requireNoPublishedRoomData(false, 0, 0, 0, 0);
        assertions++;
        NativeSnapshotImportGuard.requireNoPendingStaging(0);
        assertions++;

        expectBlocked(() -> NativeSnapshotImportGuard.requireNoPublishedRoomData(true, 0, 0, 0, 0),
            "A migration state must block legacy overwrite.");
        expectBlocked(() -> NativeSnapshotImportGuard.requireNoPublishedRoomData(false, 1, 0, 0, 0),
            "Raw Room records must block legacy overwrite.");
        expectBlocked(() -> NativeSnapshotImportGuard.requireNoPublishedRoomData(false, 0, 1, 0, 0),
            "Existing orders must block legacy overwrite.");
        expectBlocked(() -> NativeSnapshotImportGuard.requireNoPublishedRoomData(false, 0, 0, 1, 0),
            "Existing customers must block legacy overwrite.");
        expectBlocked(() -> NativeSnapshotImportGuard.requireNoPublishedRoomData(false, 0, 0, 0, 1),
            "Existing inventory must block legacy overwrite.");
        expectBlocked(() -> NativeSnapshotImportGuard.requireNoPendingStaging(1),
            "Incomplete staging must never be cleared by a new import.");

        System.out.println("Native snapshot import guard: " + assertions + " assertions passed.");
    }
}
