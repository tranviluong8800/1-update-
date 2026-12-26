package com.viluong.ai.business;

public final class NativeMoneyFormatterTest {
    private static int assertions;

    private static void expect(String actual, String expected, String label) {
        if (!expected.equals(actual)) {
            throw new AssertionError(label + ": expected <" + expected + ">, got <" + actual + ">");
        }
        assertions++;
    }

    public static void main(String[] args) {
        expect(NativeMoneyFormatter.formatVnd(500000), "500.000 ₫", "Full VND format");
        expect(NativeMoneyFormatter.formatVnd(7500000), "7.500.000 ₫", "Full million format");
        expect(NativeMoneyFormatter.formatShortVnd(7500000), "7tr5", "Compact 7.5 million");
        expect(NativeMoneyFormatter.formatShortVnd(500000), "500k", "Compact 500 thousand");
        expect(NativeMoneyFormatter.formatShortVnd(1000000), "1tr", "Exact million");
        expect(NativeMoneyFormatter.formatShortVnd(999), "999₫", "Sub-thousand exact amount");
        expect(NativeMoneyFormatter.formatShortVnd(-5000), "0₫", "Negative values clamp to zero");
        expect(NativeMoneyFormatter.formatShortVnd(Double.NaN), "0₫", "Non-finite values are safe");
        System.out.println("Native VND formatting parity: " + assertions + " assertions passed.");
    }
}
