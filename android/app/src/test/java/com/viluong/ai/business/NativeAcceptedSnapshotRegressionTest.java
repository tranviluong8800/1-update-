package com.viluong.ai.business;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeAcceptedSnapshotRegressionTest {
    @Test public void acceptedIncomingRecordDoesNotConflictAgainOnRetry() throws Exception {
        JSONObject current = new JSONObject("{\"id\":\"order-2\",\"version\":9,\"updatedAt\":9000,\"updatedBy\":\"device-a\",\"amount\":250}");
        JSONObject incoming = new JSONObject("{\"id\":\"order-2\",\"version\":7,\"baseVersion\":6,\"updatedAt\":7000,\"updatedBy\":\"device-b\",\"amount\":250}");
        NativeRecordConflictPolicy.Decision decision = NativeRecordConflictPolicy.inspect(current, incoming);
        assertFalse(decision.conflict);
    }

    @Test public void differentBusinessFieldsStillConflictAfterMetadataIsIgnored() throws Exception {
        JSONObject current = new JSONObject("{\"id\":\"order-2\",\"version\":9,\"updatedAt\":9000,\"amount\":250}");
        JSONObject incoming = new JSONObject("{\"id\":\"order-2\",\"version\":9,\"updatedAt\":10000,\"amount\":300}");
        NativeRecordConflictPolicy.Decision decision = NativeRecordConflictPolicy.inspect(current, incoming);
        assertTrue(decision.conflict);
    }
}
