package com.viluong.ai.business;

import java.util.Arrays;
import java.util.List;

public final class NativeInventoryNameMatcherTest {
    private static void equal(int expected, int actual, String label) {
        if (expected != actual) throw new AssertionError(label + ": expected " + expected + ", got " + actual);
    }

    private static void equal(String expected, String actual, String label) {
        if (!expected.equals(actual)) throw new AssertionError(label + ": expected " + expected + ", got " + actual);
    }

    public static void main(String[] args) {
        List<String> ids = Arrays.asList("machine-a", "machine-b");
        List<String> names = Arrays.asList("Máy Ép Nhiệt 8 Tầng", "Máy Cắt Da");
        equal("may ep nhiet 8 tang", NativeInventoryNameMatcher.normalize("May Ep Nhiet 8 Tang"), "Vietnamese accent normalization");
        equal(0, NativeInventoryNameMatcher.findUniqueMatch("May Ep Nhiet 8 Tang", names), "Unique exact machine match");
        equal(-1, NativeInventoryNameMatcher.findUniqueMatch("May Ep Nhiet 8 Tang", Arrays.asList("Máy Ép Nhiệt 8 Tầng", "MAY EP NHIET 8 TANG")), "Duplicate names stay ambiguous");

        equal(1, NativeInventoryNameMatcher.getReturnedQuantity(
            "machine-a", "", "May Ep Nhiet 8 Tang", false, false, 4, ids, names
        ), "Legacy unmarked row restores one deducted unit");
        equal(0, NativeInventoryNameMatcher.getReturnedQuantity(
            "machine-a", "", "May Ep Nhiet 8 Tang", true, false, 1, ids, names
        ), "Explicit false never restores stock");
        equal(3, NativeInventoryNameMatcher.getReturnedQuantity(
            "machine-a", "machine-a", "May Ep Nhiet 8 Tang", false, false, 3, ids, names
        ), "ID-linked row without flag restores saved quantity");
        equal(2, NativeInventoryNameMatcher.getReturnedQuantity(
            "machine-a", "", "May Ep Nhiet 8 Tang", true, true, 2, ids, names
        ), "Explicit true idless exact row restores saved quantity");
        equal(1, NativeInventoryNameMatcher.getReturnedQuantity(
            "machine-a", "machine-a", "May Ep Nhiet 8 Tang", false, false, 0, ids, names
        ), "ID-linked deducted order with invalid zero quantity returns the minimum one unit");
        equal(0, NativeInventoryNameMatcher.getReturnedQuantity(
            "machine-a", "", "May Ep Nhiet 8 Tang", false, false, 1,
            ids, Arrays.asList("Máy Ép Nhiệt 8 Tầng", "MAY EP NHIET 8 TANG")
        ), "Ambiguous legacy match never restores stock");
        equal(0, NativeInventoryNameMatcher.getReturnedQuantity(
            "machine-b", "", "May Ep Nhiet 8 Tang", false, false, 1, ids, names
        ), "A different machine is not credited");

        System.out.println("Native inventory stock reconciliation: 10 assertions passed.");
    }
}
