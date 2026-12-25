package com.viluong.ai.business;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;

/** Exact, accent-insensitive machine-name matching shared by Native sales flows. */
public final class NativeInventoryNameMatcher {
    private NativeInventoryNameMatcher() {}

    public static String normalize(String value) {
        if (value == null) return "";
        String decomposed = Normalizer.normalize(value, Normalizer.Form.NFD);
        StringBuilder output = new StringBuilder(decomposed.length());
        for (int offset = 0; offset < decomposed.length();) {
            int codePoint = decomposed.codePointAt(offset);
            int type = Character.getType(codePoint);
            if (type != Character.NON_SPACING_MARK
                && type != Character.COMBINING_SPACING_MARK
                && type != Character.ENCLOSING_MARK) {
                output.appendCodePoint(codePoint);
            }
            offset += Character.charCount(codePoint);
        }
        return output.toString()
            .replace('đ', 'd')
            .replace('Đ', 'D')
            .toLowerCase(Locale.ROOT)
            .trim();
    }

    public static boolean matches(String left, String right) {
        String normalizedLeft = normalize(left);
        return !normalizedLeft.isEmpty() && normalizedLeft.equals(normalize(right));
    }

    /** Returns the only exact normalized match, or -1 when none/ambiguous. */
    public static int findUniqueMatch(String productName, List<String> inventoryNames) {
        String target = normalize(productName);
        if (target.isEmpty() || inventoryNames == null) return -1;
        int matchIndex = -1;
        for (int index = 0; index < inventoryNames.size(); index++) {
            if (!target.equals(normalize(inventoryNames.get(index)))) continue;
            if (matchIndex >= 0) return -1;
            matchIndex = index;
        }
        return matchIndex;
    }

    /**
     * Quantity temporarily credited while validating an edit. This exactly
     * preserves explicit false, supports ID-linked historical rows, and only
     * infers a pre-ID row when its normalized product name is unique.
     */
    public static int getReturnedQuantity(
        String selectedInventoryId,
        String existingInventoryId,
        String existingProductName,
        boolean hasStockFlag,
        boolean stockDeducted,
        int quantity,
        List<String> inventoryIds,
        List<String> inventoryNames
    ) {
        String selectedId = selectedInventoryId == null ? "" : selectedInventoryId.trim();
        String linkedId = existingInventoryId == null ? "" : existingInventoryId.trim();
        if (selectedId.isEmpty() || inventoryIds == null || inventoryNames == null
            || inventoryIds.size() != inventoryNames.size()) return 0;

        int linkedIndex;
        if (!linkedId.isEmpty()) {
            linkedIndex = inventoryIds.indexOf(linkedId);
        } else {
            linkedIndex = findUniqueMatch(existingProductName, inventoryNames);
        }
        if (linkedIndex < 0 || linkedIndex >= inventoryIds.size()
            || !selectedId.equals(inventoryIds.get(linkedIndex))) return 0;

        boolean legacyUnmarkedIdless = !hasStockFlag && linkedId.isEmpty();
        boolean wasDeducted = hasStockFlag ? stockDeducted : !linkedId.isEmpty();
        if (legacyUnmarkedIdless) wasDeducted = true;
        if (!wasDeducted) return 0;
        return legacyUnmarkedIdless ? 1 : Math.max(1, quantity);
    }
}
