package com.viluong.ai.business;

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
        return compact.matches("(0\\\\d{9}|84\\\\d{9}|0084\\\\d{9})");
    }

    static boolean matches(String left, String right) {
        String leftDigits = digitsOnly(left);
        String rightDigits = digitsOnly(right);
        if (leftDigits.isEmpty() || rightDigits.isEmpty()) return false;
        if (leftDigits.equals(rightDigits)) return true;
        return leftDigits.length() >= 9 && rightDigits.length() >= 9
            && leftDigits.substring(leftDigits.length() - 9)
                .equals(rightDigits.substring(rightDigits.length() - 9));
    }
}
