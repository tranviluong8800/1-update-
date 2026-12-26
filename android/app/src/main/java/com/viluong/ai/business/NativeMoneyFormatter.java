package com.viluong.ai.business;

import java.text.NumberFormat;
import java.util.Locale;

/** Shared Vietnamese đồng formatting for Native screens. */
public final class NativeMoneyFormatter {
    private static final Locale VI_VN = new Locale("vi", "VN");

    private NativeMoneyFormatter() {}

    public static String formatVnd(double amount) {
        long safe = Double.isFinite(amount) ? Math.round(amount) : 0L;
        return NumberFormat.getNumberInstance(VI_VN).format(safe) + " ₫";
    }

    /** Compact labels for dense two- or three-column cards, matching the Web formatter. */
    public static String formatShortVnd(double amount) {
        long safe = Double.isFinite(amount) ? Math.max(0L, Math.round(amount)) : 0L;
        if (safe >= 1_000_000L) {
            long roundedTenths = Math.round(safe / 100_000.0d);
            long millions = roundedTenths / 10L;
            long remainder = roundedTenths % 10L;
            return remainder == 0L ? millions + "tr" : millions + "tr" + remainder;
        }
        if (safe >= 1_000L) {
            long thousands = Math.round(safe / 1_000.0d);
            return NumberFormat.getNumberInstance(VI_VN).format(thousands) + "k";
        }
        return safe + "₫";
    }
}
