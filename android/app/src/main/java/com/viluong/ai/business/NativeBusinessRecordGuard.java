package com.viluong.ai.business;

import java.util.Set;

/** Reject duplicate IDs before Room's REPLACE primary-key policy can hide data loss. */
public final class NativeBusinessRecordGuard {
    private NativeBusinessRecordGuard() {}

    public static void requireUniqueId(Set<String> seenIds, String rawId, String type, int index) {
        if (seenIds == null) throw new IllegalArgumentException("Thiếu bộ kiểm tra ID.");
        String id = rawId == null ? "" : rawId;
        if (id.trim().isEmpty()) {
            throw new IllegalArgumentException("Bản ghi " + type + " tại vị trí " + index + " thiếu ID.");
        }
        if (!id.equals(id.trim())) {
            throw new IllegalArgumentException("Bản ghi " + type + " tại vị trí " + index + " có ID chứa khoảng trắng đầu/cuối.");
        }
        if (!seenIds.add(id)) {
            throw new IllegalArgumentException("Danh sách " + type + " có ID trùng lặp: " + id + ".");
        }
    }
}
