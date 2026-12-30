package com.viluong.ai.business;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Native post-processing for browser result lists; keeps the existing React result cards unchanged. */
public final class NativeBrowserSearchEngine {
    private static final Pattern PRICE_WITH_UNIT = Pattern.compile(
        "(?i)([0-9][0-9.,]*)\\s*(triệu|tr|củ|cu|nghìn|nghin|ngàn|ngan|k|vnd|đ|₫)"
    );
    private static final Pattern PRICE_AFTER_CURRENCY = Pattern.compile(
        "(?i)(?:vnd|đ|₫)\\s*([0-9][0-9.,]*)"
    );
    private static final Pattern SALES = Pattern.compile(
        "(?i)([0-9][0-9.,]*)\\s*(k|nghìn|nghin|ngàn|ngan)?\\s*(?:đã bán|da ban|sold|lượt bán|luot ban)"
    );

    private NativeBrowserSearchEngine() {}

    private static double parseNumber(String raw) {
        if (raw == null || raw.trim().isEmpty()) return 0;
        String value = raw.trim().replace(" ", "");
        int dot = value.lastIndexOf('.');
        int comma = value.lastIndexOf(',');
        if (dot >= 0 && comma >= 0) {
            char decimal = dot > comma ? '.' : ',';
            int decimalAt = Math.max(dot, comma);
            if (value.length() - decimalAt - 1 == 3) value = value.replace(".", "").replace(",", "");
            else if (decimal == '.') value = value.replace(",", "");
            else value = value.replace(".", "").replace(',', '.');
        } else if (dot >= 0 || comma >= 0) {
            int separator = Math.max(dot, comma);
            if (value.length() - separator - 1 == 3) value = value.replace(".", "").replace(",", "");
            else value = value.replace(',', '.');
        }
        try { return Double.parseDouble(value); } catch (Exception ignored) { return 0; }
    }

    private static double priceOf(JSONObject item) {
        double direct = item.optDouble("priceValue", item.optDouble("price", 0));
        if (direct > 0) return direct;
        String text = (item.optString("title", "") + " " + item.optString("snippet", "") + " "
            + item.optString("priceText", "")).toLowerCase(Locale.ROOT);
        Matcher withUnit = PRICE_WITH_UNIT.matcher(text);
        if (withUnit.find()) {
            double value = parseNumber(withUnit.group(1));
            String unit = withUnit.group(2).toLowerCase(Locale.ROOT);
            if (unit.startsWith("tr") || unit.startsWith("tri") || unit.startsWith("củ") || unit.equals("cu")) return value * 1_000_000d;
            if (unit.equals("k") || unit.startsWith("ngh")) return value * 1_000d;
            return value;
        }
        Matcher afterCurrency = PRICE_AFTER_CURRENCY.matcher(text);
        if (afterCurrency.find()) return parseNumber(afterCurrency.group(1));
        return 0;
    }

    private static double salesOf(JSONObject item) {
        double direct = item.optDouble("salesCount", item.optDouble("soldCount", 0));
        if (direct > 0) return direct;
        String text = (item.optString("title", "") + " " + item.optString("snippet", "")).toLowerCase(Locale.ROOT);
        Matcher matcher = SALES.matcher(text);
        if (!matcher.find()) return 0;
        double value = parseNumber(matcher.group(1));
        String unit = matcher.group(2) == null ? "" : matcher.group(2).toLowerCase(Locale.ROOT);
        return unit.equals("k") || unit.startsWith("ngh") ? value * 1000d : value;
    }

    private static boolean isMall(JSONObject item) {
        if (item.has("isMall")) return item.optBoolean("isMall", false);
        if (item.has("mallOnly")) return item.optBoolean("mallOnly", false);
        if (item.optBoolean("official", false) || item.optBoolean("isOfficial", false)) return true;
        String text = (item.optString("title", "") + " " + item.optString("snippet", "") + " "
            + item.optString("sellerType", "") + " " + item.optString("badge", "")).toLowerCase(Locale.ROOT);
        if (text.contains("mall") || text.contains("official") || text.contains("chính hãng")
            || text.contains("chinh hang") || text.contains("tiki trading") || text.contains("lazmall")) return true;
        // The upstream query already carries the Mall constraint. Keep untagged
        // web links because public search providers often omit seller metadata.
        return true;
    }

    public static JSONArray filterAndSort(JSONArray input, JSONObject filters) {
        if (input == null) return new JSONArray();
        JSONObject safeFilters = filters == null ? new JSONObject() : filters;
        String sort = safeFilters.optString("sort", "relevance");
        boolean mallOnly = safeFilters.optBoolean("mallOnly", false);
        double minPrice = Math.max(0, safeFilters.optDouble("minPrice", 0));
        double maxPrice = Math.max(0, safeFilters.optDouble("maxPrice", 0));
        boolean hasPriceRange = minPrice > 0 || maxPrice > 0;
        List<JSONObject> items = new ArrayList<>();
        for (int i = 0; i < input.length(); i++) {
            JSONObject item = input.optJSONObject(i);
            if (item == null) continue;
            if (mallOnly && !isMall(item)) continue;
            double price = priceOf(item);
            // Keep unpriced links visible; the search query itself already includes
            // the price constraint and a missing price must not hide useful sources.
            if (price > 0 && hasPriceRange && ((minPrice > 0 && price < minPrice) || (maxPrice > 0 && price > maxPrice))) continue;
            items.add(item);
        }
        if ("price_asc".equals(sort) || "price_desc".equals(sort)) {
            final boolean ascending = "price_asc".equals(sort);
            Collections.sort(items, (left, right) -> {
                double lp = priceOf(left), rp = priceOf(right);
                if (lp <= 0 && rp <= 0) return 0;
                if (lp <= 0) return 1;
                if (rp <= 0) return -1;
                return ascending ? Double.compare(lp, rp) : Double.compare(rp, lp);
            });
        } else if ("sales".equals(sort)) {
            Collections.sort(items, (left, right) -> Double.compare(salesOf(right), salesOf(left)));
        }
        JSONArray result = new JSONArray();
        for (JSONObject item : items) result.put(item);
        return result;
    }
}
