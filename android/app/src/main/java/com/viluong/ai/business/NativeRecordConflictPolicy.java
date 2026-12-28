package com.viluong.ai.business;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Optimistic concurrency policy for records edited on more than one device.
 * Missing legacy version metadata is tolerated; timestamp/version regressions
 * are treated as conflicts instead of silently replacing the newer payload.
 */
final class NativeRecordConflictPolicy {
    private NativeRecordConflictPolicy() {}

    static final class Decision {
        final boolean conflict;
        final String reason;
        Decision(boolean conflict, String reason) {
            this.conflict = conflict;
            this.reason = reason;
        }
    }

    static Decision inspect(JSONObject current, JSONObject incoming) throws JSONException {
        if (current == null || incoming == null) return new Decision(false, "new_record");

        long currentVersion = number(current, "version", 0L);
        long incomingVersion = number(incoming, "version", 0L);
        long baseVersion = number(incoming, "baseVersion", -1L);
        long currentUpdatedAt = timestamp(current, "updatedAt");
        long incomingUpdatedAt = timestamp(incoming, "updatedAt");

        if (baseVersion >= 0L && currentVersion != baseVersion && !samePayload(current, incoming)) {
            return new Decision(true, "base_version_mismatch");
        }
        if (currentVersion > 0L && incomingVersion > 0L
                && incomingVersion <= currentVersion && !samePayload(current, incoming)) {
            return new Decision(true, "incoming_version_not_newer");
        }
        if (currentUpdatedAt > 0L && incomingUpdatedAt > 0L
                && incomingUpdatedAt < currentUpdatedAt && !samePayload(current, incoming)) {
            return new Decision(true, "incoming_timestamp_older");
        }
        return new Decision(false, "safe_to_apply");
    }

    /** Strict mode for bulk restores: unversioned snapshots cannot replace known Room state. */
    static Decision inspectSnapshot(JSONObject current, JSONObject incoming) throws JSONException {
        Decision normal = inspect(current, incoming);
        if (normal.conflict || current == null || samePayload(current, incoming)) return normal;
        long currentVersion = number(current, "version", 0L);
        long incomingVersion = number(incoming, "version", 0L);
        long currentUpdatedAt = timestamp(current, "updatedAt");
        long incomingUpdatedAt = timestamp(incoming, "updatedAt");
        if (currentVersion > 0L && incomingVersion <= 0L) {
            return new Decision(true, "incoming_missing_version");
        }
        if (currentUpdatedAt > 0L && incomingUpdatedAt <= 0L) {
            return new Decision(true, "incoming_missing_timestamp");
        }
        if (currentVersion <= 0L && incomingVersion <= 0L
                && currentUpdatedAt <= 0L && incomingUpdatedAt <= 0L) {
            return new Decision(true, "legacy_unversioned_divergence");
        }
        return normal;
    }

    static long nextVersion(JSONObject current, JSONObject incoming) {
        long currentVersion = current == null ? 0L : number(current, "version", 0L);
        long requestedVersion = incoming == null ? 0L : number(incoming, "version", 0L);
        return Math.max(currentVersion, requestedVersion) + 1L;
    }

    private static boolean samePayload(JSONObject a, JSONObject b) {
        try {
            JSONObject left = new JSONObject(a.toString());
            JSONObject right = new JSONObject(b.toString());
            // Concurrency metadata describes the write, not business content.
            // Ignoring it lets an explicitly accepted incoming version pass the
            // next restore preflight without hiding real field-level differences.
            for (String key : new String[] {"baseVersion", "version", "updatedAt", "updatedBy"}) {
                left.remove(key);
                right.remove(key);
            }
            return NativeJsonComparator.areEqual(left, right);
        } catch (Exception ignored) {
            return false;
        }
    }

    private static long timestamp(JSONObject object, String key) {
        Object value = object.opt(key);
        if (value instanceof Number) return ((Number) value).longValue();
        if (value instanceof String) {
            String text = ((String) value).trim();
            if (text.isEmpty()) return 0L;
            try { return Long.parseLong(text); } catch (NumberFormatException ignored) {
                try { return java.time.Instant.parse(text).toEpochMilli(); }
                catch (java.time.format.DateTimeParseException invalidInstant) {
                    try { return java.time.OffsetDateTime.parse(text).toInstant().toEpochMilli(); }
                    catch (java.time.format.DateTimeParseException invalidOffset) { return 0L; }
                }
            }
        }
        return 0L;
    }

    private static long number(JSONObject object, String key, long fallback) {
        Object value = object.opt(key);
        if (value instanceof Number) return ((Number) value).longValue();
        if (value instanceof String) {
            try { return Long.parseLong(((String) value).trim()); }
            catch (NumberFormatException ignored) { return fallback; }
        }
        return fallback;
    }
}
