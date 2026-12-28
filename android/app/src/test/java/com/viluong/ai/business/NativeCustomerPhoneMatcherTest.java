package com.viluong.ai.business;

/** Standalone JVM checks; deliberately avoids a Maven/JUnit dependency in CI. */
public final class NativeCustomerPhoneMatcherTest {
    private static int assertions;

    public static void main(String[] args) {
        matchesLocalAndInternationalVietnameseFormats();
        rejectsDifferentAndIncompleteNumbers();
        allowsExactShortIdentifiersOnlyWhenTheyAreIdentical();
        doesNotMatchUnrelatedNumbersWithTheSameSuffix();
        validatesVietnamesePhoneInputFormats();
        excludesTheDefaultPlaceholderFromCustomerIdentity();
        matchesAccentInsensitiveVietnameseNames();
        onlyMissingCustomerIdsUseLegacyIdentityFallback();
        doesNotCreateProfilesForAmbiguousOrders();
        System.out.println("Native customer phone matcher: " + assertions + " assertions passed.");
    }

    private static void matchesLocalAndInternationalVietnameseFormats() {
        assertTrue(NativeCustomerPhoneMatcher.matches("0901234567", "+84901234567"));
        assertTrue(NativeCustomerPhoneMatcher.matches("090 123 4567", "090-123-4567"));
        assertTrue(NativeCustomerPhoneMatcher.matches("84901234567", "0084901234567"));
    }

    private static void rejectsDifferentAndIncompleteNumbers() {
        assertFalse(NativeCustomerPhoneMatcher.matches("0901234567", "0901234568"));
        assertFalse(NativeCustomerPhoneMatcher.matches("12345678", "22345678"));
        assertFalse(NativeCustomerPhoneMatcher.matches("", "0901234567"));
        assertFalse(NativeCustomerPhoneMatcher.matches(null, "0901234567"));
        assertFalse(NativeCustomerPhoneMatcher.matches("0901234567", null));
    }

    private static void allowsExactShortIdentifiersOnlyWhenTheyAreIdentical() {
        assertTrue(NativeCustomerPhoneMatcher.matches("12345678", "12 345 678"));
        assertFalse(NativeCustomerPhoneMatcher.matches("12345678", "12345679"));
    }

    private static void doesNotMatchUnrelatedNumbersWithTheSameSuffix() {
        assertFalse(NativeCustomerPhoneMatcher.matches("0901234567", "1901234567"));
        assertFalse(NativeCustomerPhoneMatcher.matches("0901234567", "901234567"));
        assertFalse(NativeCustomerPhoneMatcher.matches("0901234567", "1230901234567"));
    }

    private static void validatesVietnamesePhoneInputFormats() {
        assertTrue(NativeCustomerPhoneMatcher.isValidVietnameseNumber("0901234567"));
        assertTrue(NativeCustomerPhoneMatcher.isValidVietnameseNumber("+84901234567"));
        assertTrue(NativeCustomerPhoneMatcher.isValidVietnameseNumber("84901234567"));
        assertTrue(NativeCustomerPhoneMatcher.isValidVietnameseNumber("0084901234567"));
        assertTrue(NativeCustomerPhoneMatcher.isValidVietnameseNumber("090 123 4567"));
        assertTrue(NativeCustomerPhoneMatcher.isValidVietnameseNumber("090-123-4567"));
        assertTrue(NativeCustomerPhoneMatcher.isValidVietnameseNumber("(+84) 901-234-567"));
        assertFalse(NativeCustomerPhoneMatcher.isValidVietnameseNumber("090123456"));
        assertFalse(NativeCustomerPhoneMatcher.isValidVietnameseNumber("8490123456"));
        assertFalse(NativeCustomerPhoneMatcher.isValidVietnameseNumber("090+1234567"));
        assertFalse(NativeCustomerPhoneMatcher.isValidVietnameseNumber("090abc4567"));
        assertFalse(NativeCustomerPhoneMatcher.isValidVietnameseNumber(null));
    }

    private static void excludesTheDefaultPlaceholderFromCustomerIdentity() {
        assertFalse(NativeCustomerPhoneMatcher.isRealVietnameseNumber("0900000000"));
        assertFalse(NativeCustomerPhoneMatcher.isRealVietnameseNumber("+84900000000"));
        // The placeholder remains syntactically valid but must not claim a unique identity slot.
        assertFalse(NativeCustomerPhoneMatcher.isRealVietnameseNumber(""));
        assertFalse(NativeCustomerPhoneMatcher.isRealVietnameseNumber("090123456"));
        assertTrue(NativeCustomerPhoneMatcher.isRealVietnameseNumber("0901234567"));
        assertTrue(NativeCustomerPhoneMatcher.isRealVietnameseNumber("+84901234567"));
    }

    private static void onlyMissingCustomerIdsUseLegacyIdentityFallback() {
        assertTrue(NativeCustomerPhoneMatcher.mayFallbackToLegacyCustomerIdentity("", false));
        assertTrue(NativeCustomerPhoneMatcher.mayFallbackToLegacyCustomerIdentity("deleted-id", false));
        assertFalse(NativeCustomerPhoneMatcher.mayFallbackToLegacyCustomerIdentity("existing-other-id", true));
    }

    private static void matchesAccentInsensitiveVietnameseNames() {
        assertTrue(NativeCustomerPhoneMatcher.matchesName("Nguyễn Văn A", "Nguyen Van A"));
        assertTrue(NativeCustomerPhoneMatcher.matchesName("Đặng Thị Bích", "Dang Thi Bich"));
        assertFalse(NativeCustomerPhoneMatcher.matchesName("Nguyễn Văn A", "Nguyễn Văn B"));
        assertFalse(NativeCustomerPhoneMatcher.matchesName("", "Khách Lẻ"));
        assertTrue(NativeCustomerPhoneMatcher.containsName("Nguyễn Văn A", "nguyen"));
        assertTrue(NativeCustomerPhoneMatcher.containsName("Đặng Thị Bích", "thi"));
        assertFalse(NativeCustomerPhoneMatcher.containsName("Nguyễn Văn A", "van b"));
    }

    private static void doesNotCreateProfilesForAmbiguousOrders() {
        assertTrue(NativeCustomerPhoneMatcher.canCreateUnmatchedCustomer(true, 0, 4));
        assertFalse(NativeCustomerPhoneMatcher.canCreateUnmatchedCustomer(true, 1, 0));
        assertFalse(NativeCustomerPhoneMatcher.canCreateUnmatchedCustomer(true, 2, 0));
        assertTrue(NativeCustomerPhoneMatcher.canCreateUnmatchedCustomer(false, 0, 0));
        assertFalse(NativeCustomerPhoneMatcher.canCreateUnmatchedCustomer(false, 0, 1));
        assertFalse(NativeCustomerPhoneMatcher.canCreateUnmatchedCustomer(false, 0, 2));
    }

    private static void assertTrue(boolean value) {
        assertions++;
        if (!value) throw new AssertionError("Expected phone numbers to match.");
    }

    private static void assertFalse(boolean value) {
        assertions++;
        if (value) throw new AssertionError("Expected phone numbers not to match.");
    }
}
