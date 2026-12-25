package com.viluong.ai.business;

import java.text.Normalizer;
import java.util.Locale;

/** Normalizes Vietnamese phone-number formats for stable Native customer matching. */
final class NativeCustomerPhoneMatcher {
    private NativeCustomerPhoneMatcher() { }

    private static String digitsOnly(String phone) {
        return phone == null ? "" : phone.replaceAll("[^0-9]", "");
    }

    static boolean isValidVietnameseNumber(String phone) {
        if (phone == null) return false;
        String value = phone.trim();
        if (value.isEmpty() || !value.matches("[0-9+()\\s.-]+")) return false;
        String compact = value.replaceAll("[\\s().-]", "");
        if (compact.startsWith("+")) compact = compact.substring(1);
        return compact.matches("(0\\d{9}|84\\d{9}|0084\\d{9})");
    }

    /** Match names with the same Vietnamese accent folding used by the React UI. */
    static boolean matchesName(String left, String right) {
        String normalizedLeft = normalizeName(left);
        return !normalizedLeft.isEmpty() && normalizedLeft.equals(normalizeName(right));
    }

    /** Accent-insensitive partial name search, matching the React customer search. */
    static boolean containsName(String value, String query) {
        String normalizedQuery = normalizeName(query);
        return normalizedQuery.isEmpty() || normalizeName(value).contains(normalizedQuery);
    }

    private static String normalizeName(String value) {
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

    /** The app's default placeholder is valid-looking but must never identify a customer. */
    static boolean isRealVietnameseNumber(String phone) {
        return isValidVietnameseNumber(phone) && !matches(phone, "0900000000");
    }

    /**
     * Do not create a second profile when an unmatched order identity is already
     * ambiguous. A valid phone may still identify a different customer sharing
     * the same name; without a real phone, any existing name match is ambiguous.
     */
    static boolean canCreateUnmatchedCustomer(
        boolean hasRealPhone,
        int matchingPhoneCount,
        int matchingNameCount
    ) {
        return hasRealPhone ? matchingPhoneCount == 0 : matchingNameCount == 0;
    }

    /**
     * Mirrors React lookup: a resolvable stable customer ID is authoritative;
     * only an absent or stale ID may fall back to a unique legacy phone/name.
     */
    static boolean mayFallbackToLegacyCustomerIdentity(String customerId, boolean idResolves) {
        return customerId == null || customerId.trim().isEmpty() || !idResolves;
    }

    private static String canonicalVietnameseDigits(String digits) {
        if (digits.matches("0\\d{9}")) return digits.substring(1);
        if (digits.matches("84\\d{9}")) return digits.substring(2);
        if (digits.matches("0084\\d{9}")) return digits.substring(4);
        return "";
    }

    static boolean matches(String left, String right) {
        String leftDigits = digitsOnly(left);
        String rightDigits = digitsOnly(right);
        if (leftDigits.isEmpty() || rightDigits.isEmpty()) return false;

        // Preserve exact legacy identifiers and exact stored values.
        if (leftDigits.equals(rightDigits)) return true;

        // Only equate different representations when BOTH are valid Vietnamese numbers.
        // A suffix-only comparison can otherwise attach an order to the wrong customer.
        if (!isValidVietnameseNumber(left) || !isValidVietnameseNumber(right)) return false;

        String leftCanonical = canonicalVietnameseDigits(leftDigits);
        String rightCanonical = canonicalVietnameseDigits(rightDigits);
        return !leftCanonical.isEmpty() && leftCanonical.equals(rightCanonical);
    }
}
