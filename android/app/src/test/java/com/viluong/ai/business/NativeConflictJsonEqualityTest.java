package com.viluong.ai.business;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeConflictJsonEqualityTest {
    @Test public void jsonFieldOrderDoesNotCreateFalseConflict() throws Exception {
        JSONObject local = new JSONObject("{\"id\":\"r1\",\"version\":2,\"amount\":10,\"name\":\"Máy A\"}");
        JSONObject incoming = new JSONObject("{\"name\":\"Máy A\",\"amount\":10,\"version\":3,\"id\":\"r1\"}");
        assertFalse(NativeRecordConflictPolicy.inspect(local, incoming).conflict);
    }
}
