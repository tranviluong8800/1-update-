package com.viluong.ai.business;

import org.junit.Test;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public final class NativeCustomerPhoneMatcherTest {
    @Test
    public void matchesLocalAndInternationalVietnameseFormats() {
        assertTrue(NativeCustomerPhoneMatcher.matches("0901234567", "+84901234567"));
        assertTrue(NativeCustomerPhoneMatcher.matches("090 123 4567", "090-123-4567"));
        assertTrue(NativeCustomerPhoneMatcher.matches("84901234567", "0084901234567"));
    }

    @Test
    public void rejectsDifferentAndIncompleteNumbers() {
        assertFalse(NativeCustomerPhoneMatcher.matches("0901234567", "0901234568"));
        assertFalse(NativeCustomerPhoneMatcher.matches("12345678", "22345678"));
        assertFalse(NativeCustomerPhoneMatcher.matches("", "0901234567"));
        assertFalse(NativeCustomerPhoneMatcher.matches(null, "0901234567"));
        assertFalse(NativeCustomerPhoneMatcher.matches("0901234567", null));
    }

    @Test
    public void allowsExactShortIdentifiersOnlyWhenTheyAreIdentical() {
        assertTrue(NativeCustomerPhoneMatcher.matches("12345678", "12 345 678"));
        assertFalse(NativeCustomerPhoneMatcher.matches("12345678", "12345679"));
    }
}
