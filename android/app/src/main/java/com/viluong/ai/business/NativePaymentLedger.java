package com.viluong.ai.business;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.time.Instant;
import java.util.UUID;

final class NativePaymentLedger {
    private NativePaymentLedger() {}

    static JSONObject apply(JSONObject order, JSONObject receipt) throws JSONException {
        if (order == null) throw new IllegalArgumentException("Thiếu đơn hàng.");
        if (receipt == null) throw new IllegalArgumentException("Thiếu khoản thu.");
        double outstanding = order.optDouble("remainingAmount", Double.NaN);
        double amount = receipt.optDouble("amount", Double.NaN);
        if (!Double.isFinite(outstanding) || outstanding < 0.0) throw new IllegalStateException("Công nợ hiện tại không hợp lệ.");
        if (!Double.isFinite(amount) || amount <= 0.0) throw new IllegalArgumentException("Số tiền thu phải lớn hơn 0.");
        if (amount > outstanding + 0.0001) throw new IllegalArgumentException("Số tiền thu vượt quá công nợ còn lại.");

        String method = receipt.optString("method", "").trim().toLowerCase(java.util.Locale.ROOT);
        if (!"cash".equals(method) && !"transfer".equals(method)) {
            throw new IllegalArgumentException("Phương thức thu chỉ hỗ trợ tiền mặt hoặc chuyển khoản.");
        }

        JSONArray previous = order.optJSONArray("paymentTransactions");
        JSONArray transactions = previous == null ? new JSONArray() : new JSONArray(previous.toString());
        String id = receipt.optString("id", "").trim();
        if (id.isEmpty()) id = "pay-" + UUID.randomUUID();
        for (int index = 0; index < transactions.length(); index++) {
            JSONObject existing = transactions.optJSONObject(index);
            if (existing != null && id.equals(existing.optString("id", "").trim())) {
                throw new IllegalStateException("Mã giao dịch thu tiền đã tồn tại.");
            }
        }

        String paidAt = receipt.optString("paidAt", "").trim();
        if (paidAt.isEmpty()) paidAt = Instant.now().toString();
        JSONObject saved = new JSONObject()
            .put("id", id).put("method", method).put("amount", amount).put("paidAt", paidAt);
        copyIfPresent(receipt, saved, "bankName");
        copyIfPresent(receipt, saved, "bankCode");
        copyIfPresent(receipt, saved, "bankLogo");
        copyIfPresent(receipt, saved, "accountNumber");
        copyIfPresent(receipt, saved, "accountName");
        transactions.put(saved);

        double nextOutstanding = Math.max(0.0, outstanding - amount);
        order.put("paymentTransactions", transactions);
        order.put("remainingAmount", nextOutstanding);
        order.put("remainingMethod", method);
        order.put("status", nextOutstanding <= 0.0001 ? "paid" : "partial");
        return order;
    }

    private static void copyIfPresent(JSONObject source, JSONObject target, String key) throws JSONException {
        Object value = source.opt(key);
        if (value != null && value != JSONObject.NULL && !String.valueOf(value).trim().isEmpty()) target.put(key, value);
    }
}
