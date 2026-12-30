package com.viluong.ai.business;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativePaymentLedgerTest {
    @Test public void partialReceiptReducesDebtAndPreservesHistory() throws Exception {
        JSONObject order = new JSONObject("{\"id\":\"o1\",\"remainingAmount\":900,\"status\":\"partial\"}");
        NativePaymentLedger.apply(order, new JSONObject("{\"id\":\"p1\",\"amount\":300,\"method\":\"cash\",\"paidAt\":\"2026-12-28T03:00:00Z\"}"));
        assertEquals(600.0, order.getDouble("remainingAmount"), 0.001);
        assertEquals("partial", order.getString("status"));
        JSONArray rows = order.getJSONArray("paymentTransactions");
        assertEquals(1, rows.length());
        assertEquals("p1", rows.getJSONObject(0).getString("id"));
    }

    @Test public void finalReceiptMarksOrderPaid() throws Exception {
        JSONObject order = new JSONObject("{\"id\":\"o1\",\"remainingAmount\":250}");
        NativePaymentLedger.apply(order, new JSONObject("{\"amount\":250,\"method\":\"transfer\",\"bankName\":\"VCB\"}"));
        assertEquals(0.0, order.getDouble("remainingAmount"), 0.001);
        assertEquals("paid", order.getString("status"));
        assertEquals("VCB", order.getJSONArray("paymentTransactions").getJSONObject(0).getString("bankName"));
    }

    @Test public void rejectsOverpaymentWithoutMutatingOrder() throws Exception {
        JSONObject order = new JSONObject("{\"id\":\"o1\",\"remainingAmount\":100}");
        try {
            NativePaymentLedger.apply(order, new JSONObject("{\"amount\":101,\"method\":\"cash\"}"));
            fail("Overpayment must be rejected.");
        } catch (IllegalArgumentException expected) {
            assertEquals(100.0, order.getDouble("remainingAmount"), 0.001);
            assertFalse(order.has("paymentTransactions"));
        }
    }

    @Test public void rejectsDuplicateReceiptId() throws Exception {
        JSONObject order = new JSONObject("{\"id\":\"o1\",\"remainingAmount\":200,\"paymentTransactions\":[{\"id\":\"p1\",\"amount\":50,\"method\":\"cash\"}]}");
        try {
            NativePaymentLedger.apply(order, new JSONObject("{\"id\":\"p1\",\"amount\":50,\"method\":\"cash\"}"));
            fail("Duplicate receipt IDs must be rejected.");
        } catch (IllegalStateException expected) {
            assertEquals(200.0, order.getDouble("remainingAmount"), 0.001);
            assertEquals(1, order.getJSONArray("paymentTransactions").length());
        }
    }
}
