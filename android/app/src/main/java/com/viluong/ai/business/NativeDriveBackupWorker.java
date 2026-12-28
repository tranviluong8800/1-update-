package com.viluong.ai.business;

import android.content.Context;
import android.net.Uri;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Uploads the latest UID-scoped Room snapshot to the app-owned Drive backup folder.
 * It never downloads into or overwrites Room; restore remains an explicit user action.
 */
public final class NativeDriveBackupWorker extends Worker {
    private static final String TAG = "ViLuongDriveSync";
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 30000;
    private static final int MAX_BACKUP_BYTES = 24 * 1024 * 1024;
    private static final String DRIVE_FILES = "https://www.googleapis.com/drive/v3/files";
    private static final String DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
    // One process-wide gate prevents one-time and periodic workers from racing to create
    // duplicate same-day Drive files. Existing duplicate files are never deleted.
    private static final ReentrantLock BACKUP_LOCK = new ReentrantLock();

    public NativeDriveBackupWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        if (!BACKUP_LOCK.tryLock()) return Result.retry();
        try {
            return runBackup();
        } finally {
            BACKUP_LOCK.unlock();
        }
    }

    private Result runBackup() {
        String uid = NativeGoogleDriveTokenReader.currentFirebaseUid();
        if (uid.isEmpty()) {
            Log.i(TAG, "Skipping background backup: no Firebase account is signed in.");
            return authRequiredResult();
        }
        try {
            String token = NativeGoogleDriveTokenReader.readValidToken(getApplicationContext(), uid);
            if (token.isEmpty()) {
                Log.i(TAG, "Background backup needs a fresh Google authorization for the active Firebase account.");
                return authRequiredResult();
            }

            NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(getApplicationContext());
            NativeMigrationDao dao = database.migrationDao();
            NativeSalesRepository repository = new NativeSalesRepository(database);
            // Notification/history side records can arrive before the first complete
            // business snapshot. Never upload a partial backup or treat that state as
            // a permanent failure; the first complete migration/CRUD write will enqueue
            // a fresh worker, while WorkManager retries this request safely.
            final JSONObject[] snapshotHolder = new JSONObject[1];
            final boolean[] snapshotNotReady = new boolean[] { false };
            database.runInTransaction(() -> {
                List<NativeRecordEntity> records = dao.getRecords(uid);
                if (!hasCompleteBusinessSnapshot(records, dao, uid)) {
                    snapshotNotReady[0] = true;
                    return;
                }
                try {
                    snapshotHolder[0] = buildSnapshot(uid, repository, records);
                } catch (Exception error) {
                    throw new IllegalStateException("Could not create a consistent Room backup snapshot.", error);
                }
            });
            if (snapshotNotReady[0]) {
                Log.i(TAG, "Drive backup deferred until Room has complete orders, customers and inventory snapshots.");
                return Result.retry();
            }
            JSONObject snapshot = snapshotHolder[0];
            if (snapshot == null) throw new IllegalStateException("Room backup snapshot was not created.");
            byte[] bytes = snapshot.toString().getBytes(StandardCharsets.UTF_8);
            if (bytes.length == 0 || bytes.length > MAX_BACKUP_BYTES) {
                Log.w(TAG, "Background backup skipped: snapshot is empty or exceeds the 24 MB limit.");
                return Result.failure();
            }

            String folderId = ensureFolder(token, uid, "ViLuongBUSINESS", "");
            folderId = ensureFolder(token, uid, "Backup", folderId);
            String date = localBackupDate();
            String fileName = "ViLuongBUSINESS backup " + date + ".json";
            String fileId = findFile(token, uid, folderId, fileName);
            if (fileId.isEmpty()) {
                JSONObject metadata = new JSONObject();
                metadata.put("name", fileName);
                metadata.put("mimeType", "application/json");
                JSONArray parents = new JSONArray();
                parents.put(folderId);
                metadata.put("parents", parents);
                JSONObject created = requestJson(token, uid, DRIVE_FILES, "POST",
                    metadata.toString(), "application/json; charset=utf-8");
                fileId = created.optString("id", "");
                if (fileId.isEmpty()) throw new java.io.IOException("Google Drive did not return a backup file ID.");
            }

            // Never replace a known larger same-day backup with a smaller snapshot.
            // This is a fail-safe against partial Room migrations or incomplete native data.
            if (!fileId.isEmpty()) {
                JSONObject existing = requestJson(token, uid,
                    DRIVE_FILES + "/" + Uri.encode(fileId) + "?fields=id,size",
                    "GET", null, null);
                long existingSize = existing.optLong("size", 0L);
                if (existingSize > bytes.length) {
                    Log.w(TAG, "Native backup rejected: new snapshot is smaller than the existing same-day Drive backup; existing file preserved.");
                    return Result.failure();
                }
            }

            String uploadUrl = DRIVE_UPLOAD + "/" + Uri.encode(fileId) + "?uploadType=media";
            requestBytes(token, uid, uploadUrl, "PATCH", bytes, "application/json; charset=utf-8");
            Log.i(TAG, "Native Room backup uploaded successfully; bytes=" + bytes.length);
            return Result.success();
        } catch (AuthRequiredException error) {
            Log.w(TAG, "Background backup paused until Google authorization is refreshed.");
            return authRequiredResult();
        } catch (RetryableSyncException error) {
            Log.w(TAG, "Temporary Drive backup failure; WorkManager will retry.", error);
            return Result.retry();
        } catch (Throwable error) {
            Log.e(TAG, "Native Drive backup failed.", error);
            return Result.failure();
        }
    }

    private Result authRequiredResult() {
        // Periodic work remains eligible after the user reauthorizes.
        return getTags().contains("vl-native-drive-backup-periodic") ? Result.retry() : Result.failure();
    }

    private boolean hasCompleteBusinessSnapshot(
        List<NativeRecordEntity> records,
        NativeMigrationDao dao,
        String uid
    ) {
        return hasSnapshotRecord(records, "vl_orders") || dao.countOrders(uid) > 0
            ? (hasSnapshotRecord(records, "vl_customers") || dao.countCustomers(uid) > 0)
                && (hasSnapshotRecord(records, "vl_inventory") || dao.countInventory(uid) > 0)
            : false;
    }

    private boolean hasSnapshotRecord(List<NativeRecordEntity> records, String key) {
        if (records == null || key == null) return false;
        for (NativeRecordEntity record : records) {
            if (record != null && key.equals(record.recordKey)) return true;
        }
        return false;
    }

    private JSONObject buildSnapshot(
        String uid,
        NativeSalesRepository repository,
        List<NativeRecordEntity> records
    ) throws Exception {
        JSONObject root = new JSONObject();
        root.put("app", "VĨ LƯƠNG BUSINESS");
        root.put("version", "1.0.3");
        root.put("exportedAt", new java.text.SimpleDateFormat(
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US
        ) {{ setTimeZone(TimeZone.getTimeZone("UTC")); }}.format(new Date()));
        List<JSONObject> typedOrders = repository.orders(uid);
        List<JSONObject> typedCustomers = repository.customers(uid);
        List<JSONObject> typedInventory = repository.inventory(uid);

        JSONObject generic = new JSONObject();
        JSONObject rawRecords = new JSONObject();
        Object canonicalProactiveSuggestions = null;
        Object legacyProactiveSuggestions = null;
        boolean hasCanonicalProactiveSuggestions = false;
        boolean hasLegacyProactiveSuggestions = false;
        for (NativeRecordEntity row : records) {
            String raw = row.payloadIv == null || row.payloadIv.isEmpty()
                ? (row.payloadJson == null ? "" : row.payloadJson)
                : NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
            if (raw.isEmpty()) continue;
            Object value;
            try { value = new JSONTokener(raw).nextValue(); }
            catch (Exception ignored) { value = raw; }
            Object safeValue = sanitize(value);
            generic.put(row.recordKey, safeValue);
            rawRecords.put(row.recordKey, value);

            // The canonical Native History key always wins over the legacy alias,
            // regardless of DAO ordering when both records survive an upgrade.
            if ("vl_proactive_notifs_v1".equals(row.recordKey)) {
                canonicalProactiveSuggestions = safeValue;
                hasCanonicalProactiveSuggestions = true;
            } else if ("vl_proactive_suggestions".equals(row.recordKey)) {
                legacyProactiveSuggestions = safeValue;
                hasLegacyProactiveSuggestions = true;
            } else {
                String field = snapshotField(row.recordKey);
                if (!field.isEmpty()) root.put(field, safeValue);
            }
        }
        if (hasCanonicalProactiveSuggestions) {
            root.put("proactiveSuggestions", canonicalProactiveSuggestions);
        } else if (hasLegacyProactiveSuggestions) {
            root.put("proactiveSuggestions", legacyProactiveSuggestions);
        }

        // The restore contract requires all three business arrays. Prefer the canonical
        // encrypted vl_* snapshots (also populated during legacy migration); typed Room
        // tables may legitimately be empty on an upgraded device that has not yet
        // completed its first native CRUD write. If both stores contain rows, counts
        // must agree or the backup is rejected rather than publishing a partial copy.
        root.put("orders", sanitize(validatedBusinessArray(rawRecords, "vl_orders", typedOrders, "đơn hàng")));
        root.put("customers", sanitize(validatedBusinessArray(rawRecords, "vl_customers", typedCustomers, "khách hàng")));
        root.put("inventory", sanitize(validatedBusinessArray(rawRecords, "vl_inventory", typedInventory, "kho hàng")));
        root.put("records", generic);
        return root;
    }

    private JSONArray validatedBusinessArray(JSONObject rawRecords, String key,
                                              List<JSONObject> typedRows, String label) throws Exception {
        if (!rawRecords.has(key) || rawRecords.isNull(key)) {
            if (typedRows == null || typedRows.isEmpty()) {
                throw new IllegalStateException("Thiếu snapshot Room đầy đủ cho " + label + ". Từ chối tải bản sao lưu.");
            }
            return new JSONArray(typedRows);
        }
        Object raw = rawRecords.get(key);
        if (!(raw instanceof JSONArray)) {
            throw new IllegalStateException("Snapshot " + key + " không phải JSON array hợp lệ.");
        }
        JSONArray source = (JSONArray) raw;
        if (typedRows != null && !typedRows.isEmpty() && typedRows.size() != source.length()) {
            throw new IllegalStateException("Số lượng " + label + " giữa Room typed và snapshot không khớp; từ chối tải bản sao lưu thiếu dữ liệu.");
        }
        java.util.HashSet<String> ids = new java.util.HashSet<>();
        for (int i = 0; i < source.length(); i++) {
            JSONObject item = source.optJSONObject(i);
            if (item == null) throw new IllegalStateException("Bản ghi " + label + " không hợp lệ tại vị trí " + i + ".");
            String id = item.optString("id", "").trim();
            if (id.isEmpty() || !ids.add(id)) {
                throw new IllegalStateException("ID " + label + " bị thiếu hoặc trùng; từ chối tải bản sao lưu.");
            }
        }
        return source;
    }

    private String snapshotField(String key) {
        if (key == null) return "";
        switch (key) {
            case "vl_settings": return "settings";
            case "vl_saved_bank": return "savedBank";
            case "vl_monitored_apps": return "monitoredApps";
            case "vl_notifications": return "notifications";
            case "vl_notification_logs": return "notificationLogs";
            case "vl_chat_messages": return "chatMessages";
            case "vl_learned_habits": return "learnedHabits";
            case "vl_cleared_habit_keys": return "clearedHabitKeys";
            case "vl_calendar_reminders": return "calendarReminders";
            case "vl_classification_config": return "classification";
            // Native History writes to this canonical key. Keep the legacy alias for older Room snapshots.
            case "vl_proactive_notifs_v1":
            case "vl_proactive_suggestions": return "proactiveSuggestions";
            default: return "";
        }
    }

    private Object sanitize(Object value) throws JSONException {
        if (value instanceof JSONObject) {
            JSONObject source = (JSONObject) value;
            JSONObject clean = new JSONObject();
            java.util.Iterator<String> keys = source.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                if (isCredentialField(key)) continue;
                clean.put(key, sanitize(source.get(key)));
            }
            return clean;
        }
        if (value instanceof JSONArray) {
            JSONArray source = (JSONArray) value;
            JSONArray clean = new JSONArray();
            for (int i = 0; i < source.length(); i++) clean.put(sanitize(source.get(i)));
            return clean;
        }
        return value;
    }

    private boolean isCredentialField(String key) {
        String normalized = key == null ? "" : key.replaceAll("[^A-Za-z0-9]", "").toLowerCase(Locale.US);
        if ("googlepasswordmasked".equals(normalized) || "passwordmasked".equals(normalized)
            || "maskedpassword".equals(normalized)) return false;
        return normalized.contains("apikey") || normalized.endsWith("token")
            || normalized.equals("firebaseconfig") || normalized.equals("credential")
            || normalized.equals("credentials") || normalized.equals("secret")
            || normalized.endsWith("secret") || normalized.endsWith("password")
            || normalized.equals("privatekey");
    }

    private String ensureFolder(String token, String uid, String name, String parentId) throws Exception {
        String query = "name='" + name.replace("'", "\\'") + "'"
            + " and mimeType='application/vnd.google-apps.folder' and trashed=false";
        if (!parentId.isEmpty()) query += " and '" + parentId + "' in parents";
        String url = DRIVE_FILES + "?q=" + URLEncoder.encode(query, "UTF-8")
            + "&pageSize=10&fields=files(id,name,mimeType)";
        JSONObject response = requestJson(token, uid, url, "GET", null, null);
        JSONArray files = response.optJSONArray("files");
        if (files != null && files.length() > 0) {
            String id = files.getJSONObject(0).optString("id", "");
            if (!id.isEmpty()) return id;
        }

        JSONObject metadata = new JSONObject();
        metadata.put("name", name);
        metadata.put("mimeType", "application/vnd.google-apps.folder");
        if (!parentId.isEmpty()) {
            JSONArray parents = new JSONArray();
            parents.put(parentId);
            metadata.put("parents", parents);
        }
        JSONObject created = requestJson(token, uid, DRIVE_FILES, "POST",
            metadata.toString(), "application/json; charset=utf-8");
        String id = created.optString("id", "");
        if (id.isEmpty()) throw new java.io.IOException("Google Drive did not return a folder ID.");
        return id;
    }

    private String findFile(String token, String uid, String parentId, String name) throws Exception {
        String query = "name='" + name.replace("'", "\\'") + "' and '" + parentId + "' in parents and trashed=false";
        String url = DRIVE_FILES + "?q=" + URLEncoder.encode(query, "UTF-8")
            + "&pageSize=100&fields=files(id,name,size,modifiedTime)";
        JSONObject response = requestJson(token, uid, url, "GET", null, null);
        JSONArray files = response.optJSONArray("files");
        if (files == null || files.length() == 0) return "";
        // If older app versions already created duplicate same-day names, reuse the
        // largest existing file so a tiny partial backup cannot displace the fuller copy.
        String selectedId = "";
        long selectedSize = -1L;
        for (int i = 0; i < files.length(); i++) {
            JSONObject file = files.optJSONObject(i);
            if (file == null) continue;
            long size = file.optLong("size", 0L);
            if (size > selectedSize) {
                selectedSize = size;
                selectedId = file.optString("id", "");
            }
        }
        return selectedId;
    }

    private JSONObject requestJson(
        String token, String uid, String url, String method, String body, String contentType
    ) throws Exception {
        byte[] bytes = body == null ? null : body.getBytes(StandardCharsets.UTF_8);
        byte[] response = requestBytes(token, uid, url, method, bytes, contentType);
        return response.length == 0 ? new JSONObject() : new JSONObject(new String(response, StandardCharsets.UTF_8));
    }

    private byte[] requestBytes(
        String token, String uid, String url, String method, byte[] body, String contentType
    ) throws Exception {
        if (!uid.equals(NativeGoogleDriveTokenReader.currentFirebaseUid())) throw new AuthRequiredException();
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            // Android HttpURLConnection may reject PATCH directly; Google APIs accept method override.
            boolean overridePatch = "PATCH".equalsIgnoreCase(method);
            connection.setRequestMethod(overridePatch ? "POST" : method);
            if (overridePatch) connection.setRequestProperty("X-HTTP-Method-Override", "PATCH");
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Accept", "application/json");
            if (body != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", contentType == null ? "application/json" : contentType);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream output = connection.getOutputStream()) { output.write(body); }
            }
            int status = connection.getResponseCode();
            if (status == 401 || status == 403) throw new AuthRequiredException();
            if (status == 408 || status == 429 || status >= 500) {
                throw new RetryableSyncException("Google Drive HTTP " + status);
            }
            if (status < 200 || status >= 300) {
                throw new IllegalStateException("Google Drive HTTP " + status);
            }
            if (!uid.equals(NativeGoogleDriveTokenReader.currentFirebaseUid())) throw new AuthRequiredException();
            try (java.io.InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                    if (output.size() > 1024 * 1024) {
                        throw new IllegalStateException("Google Drive response exceeded the 1 MB limit.");
                    }
                }
                return output.toByteArray();
            }
        } catch (java.io.IOException error) {
            throw new RetryableSyncException("Google Drive network error.", error);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String localBackupDate() {
        // Match googleDriveSync.ts so the existing Drive backup list and restore UI
        // recognize the same per-day backup rather than a parallel archive.
        return new SimpleDateFormat("ddMMyyyy", Locale.US).format(new Date());
    }

    private static final class AuthRequiredException extends Exception {}
    private static final class RetryableSyncException extends Exception {
        RetryableSyncException(String message) { super(message); }
        RetryableSyncException(String message, Throwable cause) { super(message, cause); }
    }
}
