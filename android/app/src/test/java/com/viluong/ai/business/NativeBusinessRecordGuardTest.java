package com.viluong.ai.business;

import java.util.HashSet;
import java.util.Set;

public final class NativeBusinessRecordGuardTest {
    private static int assertions;

    private static void accepted(Set<String> ids, String id, String type, int index) {
        NativeBusinessRecordGuard.requireUniqueId(ids, id, type, index);
        assertions++;
    }

    private static void rejected(Set<String> ids, String id, String type, int index) {
        boolean rejected = false;
        try {
            NativeBusinessRecordGuard.requireUniqueId(ids, id, type, index);
        } catch (IllegalArgumentException expected) {
            rejected = true;
        }
        if (!rejected) throw new AssertionError("Expected invalid/duplicate ID to be rejected: " + id);
        assertions++;
    }

    private static void acceptedArray(String json, String type) {
        NativeBusinessRecordGuard.requireArrayJsonText(json, type);
        assertions++;
    }

    private static void rejectedArray(String json, String type) {
        boolean rejected = false;
        try {
            NativeBusinessRecordGuard.requireArrayJsonText(json, type);
        } catch (IllegalArgumentException expected) {
            rejected = true;
        }
        if (!rejected) throw new AssertionError("Expected invalid business array JSON to be rejected: " + json);
        assertions++;
    }

    public static void main(String[] args) {
        Set<String> orders = new HashSet<>();
        accepted(orders, "ord-1", "đơn hàng", 0);
        accepted(orders, "ord-2", "đơn hàng", 1);
        rejected(orders, "ord-1", "đơn hàng", 2);
        rejected(orders, " ord-1 ", "đơn hàng", 3);
        rejected(orders, "", "đơn hàng", 4);
        rejected(orders, "   ", "đơn hàng", 5);
        rejected(orders, " ord-3", "đơn hàng", 6);
        rejected(orders, "ord-4 ", "đơn hàng", 7);
        rejected(orders, null, "đơn hàng", 8);

        // The same ID is valid in a different entity collection/table.
        accepted(new HashSet<>(), "ord-1", "khách hàng", 0);

        acceptedArray("[]", "đơn hàng");
        acceptedArray(" [ ] ", "đơn hàng");
        rejectedArray(null, "đơn hàng");
        rejectedArray("", "đơn hàng");
        rejectedArray("   ", "đơn hàng");
        rejectedArray("null", "đơn hàng");
        rejectedArray("{}", "đơn hàng");
        rejectedArray("\"[]\"", "đơn hàng");
        rejectedArray("[", "đơn hàng");
        System.out.println("Native business record ID guard: " + assertions + " assertions passed.");
    }
}
