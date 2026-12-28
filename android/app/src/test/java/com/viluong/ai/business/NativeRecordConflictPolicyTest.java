package com.viluong.ai.business;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeRecordConflictPolicyTest {
    @Test public void detectsBaseVersionMismatch() throws Exception {
        JSONObject local = new JSONObject("{\"id\":\"o1\",\"version\":4,\"amount\":100}");
        JSONObject incoming = new JSONObject("{\"id\":\"o1\",\"version\":5,\"baseVersion\":3,\"amount\":120}");
        NativeRecordConflictPolicy.Decision result = NativeRecordConflictPolicy.inspect(local, incoming);
        assertTrue(result.conflict);
        assertEquals("base_version_mismatch", result.reason);
    }

    @Test public void rejectsOlderDeviceSnapshot() throws Exception {
        JSONObject local = new JSONObject("{\"id\":\"o1\",\"updatedAt\":2000,\"amount\":100}");
        JSONObject incoming = new JSONObject("{\"id\":\"o1\",\"updatedAt\":1000,\"amount\":120}");
        NativeRecordConflictPolicy.Decision result = NativeRecordConflictPolicy.inspect(local, incoming);
        assertTrue(result.conflict);
        assertEquals("incoming_timestamp_older", result.reason);
    }

    @Test public void detectsOlderIsoTimestamp() throws Exception {
        JSONObject local = new JSONObject("{\"id\":\"o1\",\"updatedAt\":\"2026-12-28T03:00:00Z\",\"amount\":100}");
        JSONObject incoming = new JSONObject("{\"id\":\"o1\",\"updatedAt\":\"2026-12-27T03:00:00Z\",\"amount\":120}");
        NativeRecordConflictPolicy.Decision result = NativeRecordConflictPolicy.inspect(local, incoming);
        assertTrue(result.conflict);
        assertEquals("incoming_timestamp_older", result.reason);
    }

    @Test public void allowsNewerNonConflictingSnapshot() throws Exception {
        JSONObject local = new JSONObject("{\"id\":\"o1\",\"version\":2,\"updatedAt\":1000,\"amount\":100}");
        JSONObject incoming = new JSONObject("{\"id\":\"o1\",\"version\":3,\"baseVersion\":2,\"updatedAt\":2000,\"amount\":120}");
        NativeRecordConflictPolicy.Decision result = NativeRecordConflictPolicy.inspect(local, incoming);
        assertFalse(result.conflict);
    }

    @Test public void incrementsVersionMonotonically() throws Exception {
        JSONObject local = new JSONObject("{\"version\":7}");
        JSONObject incoming = new JSONObject("{\"version\":8}");
        assertEquals(9L, NativeRecordConflictPolicy.nextVersion(local, incoming));
    }
}
