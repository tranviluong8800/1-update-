package com.viluong.ai.business;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

/** Regression coverage for multi-device optimistic concurrency decisions. */
public class NativeMultiDeviceConflictRegressionTest {
    @Test public void sameVersionWithDifferentEditsMustConflict() throws Exception {
        JSONObject local = new JSONObject("{\"id\":\"order-1\",\"version\":6,\"updatedAt\":2000,\"amount\":500}");
        JSONObject remote = new JSONObject("{\"id\":\"order-1\",\"version\":6,\"updatedAt\":3000,\"amount\":700}");
        assertTrue(NativeRecordConflictPolicy.inspect(local, remote).conflict);
    }

    @Test public void olderDeviceCannotReplaceNewerRecord() throws Exception {
        JSONObject local = new JSONObject("{\"id\":\"customer-1\",\"updatedAt\":\"2026-12-28T09:00:00+07:00\",\"phone\":\"0900000000\"}");
        JSONObject remote = new JSONObject("{\"id\":\"customer-1\",\"updatedAt\":\"2026-12-28T08:00:00+07:00\",\"phone\":\"0911111111\"}");
        NativeRecordConflictPolicy.Decision result = NativeRecordConflictPolicy.inspect(local, remote);
        assertTrue(result.conflict);
        assertEquals("incoming_timestamp_older", result.reason);
    }

    @Test public void newRecordStartsAtVersionOne() throws Exception {
        JSONObject incoming = new JSONObject("{\"id\":\"machine-1\"}");
        assertEquals(1L, NativeRecordConflictPolicy.nextVersion(null, incoming));
    }
}
