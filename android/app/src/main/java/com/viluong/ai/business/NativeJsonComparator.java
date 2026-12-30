package com.viluong.ai.business;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.Iterator;

/**
 * Android-compatible structural JSON equality.
 * Object key order is ignored; array order is significant.
 * Numeric values compare by value (for example 1 and 1.0 are equal).
 */
final class NativeJsonComparator {
    private NativeJsonComparator() {}

    static boolean areEqual(JSONObject left, JSONObject right) {
        if (left == right) return true;
        if (left == null || right == null || left.length() != right.length()) return false;
        Iterator<String> keys = left.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (!right.has(key)) return false;
            try {
                if (!valuesEqual(left.get(key), right.get(key))) return false;
            } catch (JSONException error) {
                return false;
            }
        }
        return true;
    }

    private static boolean valuesEqual(Object left, Object right) {
        if (left == right) return true;
        if (left == null || right == null) return false;
        if (left == JSONObject.NULL || right == JSONObject.NULL) {
            return left == JSONObject.NULL && right == JSONObject.NULL;
        }
        if (left instanceof JSONObject && right instanceof JSONObject) {
            return areEqual((JSONObject) left, (JSONObject) right);
        }
        if (left instanceof JSONArray && right instanceof JSONArray) {
            JSONArray a = (JSONArray) left;
            JSONArray b = (JSONArray) right;
            if (a.length() != b.length()) return false;
            for (int i = 0; i < a.length(); i++) {
                try {
                    if (!valuesEqual(a.get(i), b.get(i))) return false;
                } catch (JSONException error) {
                    return false;
                }
            }
            return true;
        }
        if (left instanceof Number && right instanceof Number) {
            try {
                return new BigDecimal(left.toString()).compareTo(new BigDecimal(right.toString())) == 0;
            } catch (NumberFormatException ignored) {
                return left.equals(right);
            }
        }
        return left.equals(right);
    }
}
