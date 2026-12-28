package com.viluong.ai.business;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeSnapshotVersionGuardTest {
    @Test public void rejectsUnversionedDivergentSnapshotWhenRoomHasNoRevision() throws Exception {
        JSONObject current = new JSONObject("{\"id\":\"order-3\",\"amount\":100}");
        JSONObject incoming = new JSONObject("{\"id\":\"order-3\",\"amount\":150}");
        NativeRecordConflictPolicy.Decision result = NativeRecordConflictPolicy.inspectSnapshot(current, incoming);
        assertTrue(result.conflict);
        assertEquals("legacy_unversioned_divergence", result.reason);
    }

    @Test public void rejectsSnapshotMissingVersionForVersionedRoomRecord() throws Exception {
        JSONObject current = new JSONObject("{\"id\":\"order-3\",\"version\":4,\"updatedAt\":1000,\"amount\":100}");
        JSONObject incoming = new JSONObject("{\"id\":\"order-3\",\"amount\":150}");
        NativeRecordConflictPolicy.Decision result = NativeRecordConflictPolicy.inspectSnapshot(current, incoming);
        assertTrue(result.conflict);
        assertEquals("incoming_missing_version", result.reason);
    }

    @Test public void identicalLegacySnapshotRemainsSafe() throws Exception {
        JSONObject current = new JSONObject("{\"id\":\"order-3\",\"amount\":100}");
        JSONObject incoming = new JSONObject("{\"id\":\"order-3\",\"amount\":100}");
        assertFalse(NativeRecordConflictPolicy.inspectSnapshot(current, incoming).conflict);
    }
}
