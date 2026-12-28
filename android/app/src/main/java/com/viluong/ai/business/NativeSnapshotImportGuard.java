package com.viluong.ai.business;

/** Pure guard for the one-time legacy import; it must never replace published Room data. */
public final class NativeSnapshotImportGuard {
    private NativeSnapshotImportGuard() {}

    public static void requireNoPublishedRoomData(
        boolean hasMigrationState,
        int recordCount,
        int orderCount,
        int customerCount,
        int inventoryCount
    ) {
        if (hasMigrationState || recordCount > 0 || orderCount > 0
            || customerCount > 0 || inventoryCount > 0) {
            throw new IllegalStateException(
                "Room đã có dữ liệu hoặc trạng thái di trú; từ chối nhập snapshot WebView để bảo vệ dữ liệu Native hiện có."
            );
        }
    }

    public static void requireNoPendingStaging(int stagingCount) {
        if (stagingCount > 0) {
            throw new IllegalStateException(
                "Đã có staging chưa hoàn tất; giữ nguyên lô dữ liệu để tránh xóa hoặc thay thế dữ liệu đang chờ."
            );
        }
    }
}
