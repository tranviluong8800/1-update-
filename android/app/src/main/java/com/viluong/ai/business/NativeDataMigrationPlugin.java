package com.viluong.ai.business;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;

@CapacitorPlugin(name = "NativeDataMigration")
public class NativeDataMigrationPlugin extends Plugin {
    private final ExecutorService databaseExecutor = NativeSalesRepository.sharedExecutor();
    private NativeBusinessDatabase database;

    private NativeBusinessDatabase database() {
        if (database == null) database = NativeBusinessDatabase.getInstance(getContext().getApplicationContext());
        return database;
    }

    private void runDatabaseTask(PluginCall call, DatabaseTask task) {
        databaseExecutor.execute(() -> {
            try { task.run(); }
            catch (Exception error) { call.reject("Native Room database error: " + error.getMessage(), error); }
        });
    }

    @PluginMethod
    public void saveLegacySnapshot(PluginCall call) {
        String uid = normalizedUid(call);
        JSObject records = call.getObject("records");
        if (uid == null || records == null) { call.reject("Thiếu UID Google hoặc dữ liệu cần chuyển."); return; }
        runDatabaseTask(call, () -> {
            NativeMigrationDao dao = database().migrationDao();
            assertRoomHasNoPublishedData(uid);
            NativeSnapshotImportGuard.requireNoPendingStaging(dao.countStaging(uid));
            dao.insertStaging(toStagingRows(uid, records));
            call.resolve(finishSnapshot(uid));
        });
    }

    @PluginMethod
    public void beginLegacySnapshot(PluginCall call) {
        String uid = normalizedUid(call);
        if (uid == null) { call.reject("Thiếu UID Google."); return; }
        runDatabaseTask(call, () -> {
            NativeMigrationDao dao = database().migrationDao();
            assertRoomHasNoPublishedData(uid);
            // Staging may be a partial previous transfer. The caller has already
            // collected the complete, still-untouched WebView snapshot before begin.
            // It is safe to replace staging only while no Room data/state is published.
            int staleStagingCount = dao.countStaging(uid);
            if (staleStagingCount > 0) dao.clearStaging(uid);
            JSObject result = new JSObject();
            result.put("started", true);
            result.put("replacedStagingCount", staleStagingCount);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void appendLegacySnapshot(PluginCall call) {
        String uid = normalizedUid(call);
        JSObject records = call.getObject("records");
        if (uid == null || records == null) { call.reject("Thiếu UID Google hoặc lô dữ liệu."); return; }
        runDatabaseTask(call, () -> {
            // A batch is accepted only while this UID has no published Room
            // snapshot. finishSnapshot repeats this check under the publication
            // transaction, closing the race with concurrent Native CRUD.
            assertRoomHasNoPublishedData(uid);
            List<NativeStagingRecordEntity> rows = toStagingRows(uid, records);
            database().migrationDao().insertStaging(rows);
            JSObject result = new JSObject();
            result.put("appended", rows.size());
            call.resolve(result);
        });
    }

    @PluginMethod
    public void finishLegacySnapshot(PluginCall call) {
        String uid = normalizedUid(call);
        if (uid == null) { call.reject("Thiếu UID Google."); return; }
        runDatabaseTask(call, () -> call.resolve(finishSnapshot(uid)));
    }

    @PluginMethod
    public void readLegacySnapshot(PluginCall call) {
        String uid = normalizedUid(call);
        if (uid == null) { call.reject("Thiếu UID Google."); return; }
        runDatabaseTask(call, () -> {
            List<NativeRecordEntity> rows = database().migrationDao().getRecords(uid);
            JSObject records = new JSObject();
            for (NativeRecordEntity row : rows) {
                String raw = row.payloadIv == null || row.payloadIv.isEmpty()
                    ? row.payloadJson
                    : NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
                records.put(row.recordKey, raw);
            }
            JSObject result = new JSObject();
            result.put("records", records);
            result.put("count", rows.size());
            result.put("checksum", checksumFromRecords(records));
            call.resolve(result);
        });
    }

    /**
     * CRUD APIs operate on one record at a time. The full JSON payload is encrypted
     * exactly like snapshot migration; no unrelated record or UID data is replaced.
     */
    @PluginMethod
    public void getBusinessRecords(PluginCall call) {
        String uid = normalizedUid(call);
        String type = normalizedType(call);
        if (uid == null || type == null) { call.reject("Thiếu UID hoặc loại dữ liệu hợp lệ."); return; }
        runDatabaseTask(call, () -> {
            JSONArray result = readTypedRows(uid, type);
            JSObject response = new JSObject();
            response.put("type", type);
            response.put("records", result);
            response.put("count", result.length());
            call.resolve(response);
        });
    }

    @PluginMethod
    public void getBusinessRecordById(PluginCall call) {
        String uid = normalizedUid(call);
        String type = normalizedType(call);
        String id = call.getString("id");
        if (uid == null || type == null || id == null || id.trim().isEmpty()) {
            call.reject("Thiếu UID, loại dữ liệu hoặc ID."); return;
        }
        runDatabaseTask(call, () -> {
            JSONObject record = readTypedRowById(uid, type, id.trim());
            JSObject response = new JSObject();
            response.put("found", record != null);
            if (record != null) response.put("record", record);
            call.resolve(response);
        });
    }

    @PluginMethod
    public void upsertBusinessRecord(PluginCall call) {
        String uid = normalizedUid(call);
        String type = normalizedType(call);
        JSObject value = call.getObject("record");
        if (uid == null || type == null || value == null) {
            call.reject("Thiếu UID, loại dữ liệu hoặc bản ghi."); return;
        }
        runDatabaseTask(call, () -> {
            JSONObject record = new JSONObject(value.toString());
            String id = requiredId(record, 0, type);
            JSONObject current = readTypedRowById(uid, type, id);
            NativeRecordConflictPolicy.Decision decision = NativeRecordConflictPolicy.inspect(current, record);
            if (decision.conflict) {
                JSONObject conflict = new JSONObject();
                String conflictId = java.util.UUID.randomUUID().toString();
                conflict.put("conflictId", conflictId);
                conflict.put("uid", uid);
                conflict.put("type", type);
                conflict.put("recordId", id);
                conflict.put("reason", decision.reason);
                conflict.put("localRecord", current);
                conflict.put("incomingRecord", record);
                conflict.put("deviceId", nativeDeviceId());
                conflict.put("detectedAt", System.currentTimeMillis());
                conflict.put("status", "pending");
                JSONArray conflicts = readRawArrayRecord(uid, "vl_data_conflicts");
                conflicts.put(conflict);
                upsertRawRecord(uid, "vl_data_conflicts", conflicts.toString());
                JSObject response = new JSObject();
                response.put("saved", false);
                response.put("conflict", true);
                response.put("conflictId", conflictId);
                response.put("reason", decision.reason);
                response.put("id", id);
                call.resolve(response);
                return;
            }
            record.put("version", NativeRecordConflictPolicy.nextVersion(current, record));
            record.put("updatedAt", System.currentTimeMillis());
            record.put("updatedBy", nativeDeviceId());
            record.remove("baseVersion");
            upsertTypedRow(uid, type, record);
            JSObject response = new JSObject();
            response.put("saved", true);
            response.put("conflict", false);
            response.put("id", id);
            response.put("record", record);
            call.resolve(response);
        });
    }

    @PluginMethod
    public void deleteBusinessRecord(PluginCall call) {
        String uid = normalizedUid(call);
        String type = normalizedType(call);
        String id = call.getString("id");
        if (uid == null || type == null || id == null || id.trim().isEmpty()) {
            call.reject("Thiếu UID, loại dữ liệu hoặc ID."); return;
        }
        runDatabaseTask(call, () -> {
            int deleted = deleteTypedRow(uid, type, id.trim());
            JSObject response = new JSObject();
            response.put("deleted", deleted > 0);
            response.put("id", id.trim());
            call.resolve(response);
        });
    }

    /**
     * JS passes the complete current localStorage arrays for this UID. When
     * replaceExisting is true, replace only these three UID-scoped datasets so
     * deletes stay consistent; otherwise retain the safe ID-based upsert behavior.
     */
    @PluginMethod
    public void syncLocalStorageToRoom(PluginCall call) {
        String uid = normalizedUid(call);
        JSObject records = call.getObject("records");
        if (uid == null || records == null) { call.reject("Thiếu UID hoặc dữ liệu localStorage."); return; }
        runDatabaseTask(call, () -> {
            NativeBusinessDatabase db = database();
            NativeMigrationDao dao = db.migrationDao();
            boolean allowKeyInitialization = !db.hasEncryptedPayloadRows();
            boolean replaceExisting = Boolean.TRUE.equals(call.getBoolean("replaceExisting"));
            String ordersJson = records.getString("vl_orders");
            String customersJson = records.getString("vl_customers");
            String inventoryJson = records.getString("vl_inventory");
            if (ordersJson == null || customersJson == null || inventoryJson == null) {
                throw new IllegalArgumentException("Cần gửi đủ vl_orders, vl_customers và vl_inventory.");
            }
            List<NativeOrderEntity> orders = new ArrayList<>();
            List<NativeCustomerEntity> customers = new ArrayList<>();
            List<NativeInventoryEntity> inventory = new ArrayList<>();
            parseOrders(uid, ordersJson, orders, allowKeyInitialization);
            parseCustomers(uid, customersJson, customers, allowKeyInitialization);
            parseInventory(uid, inventoryJson, inventory, allowKeyInitialization);
            List<NativeRecordEntity> rawRows = new ArrayList<>();
            rawRows.add(createRawRecord(uid, "vl_orders", ordersJson));
            rawRows.add(createRawRecord(uid, "vl_customers", customersJson));
            rawRows.add(createRawRecord(uid, "vl_inventory", inventoryJson));
            if (replaceExisting) {
                // A full React snapshot/backup restore is authoritative and may
                // intentionally recreate IDs that were previously deleted.
                rawRows.add(createRawRecord(uid, "vl_deleted_orders", "[]"));
                rawRows.add(createRawRecord(uid, "vl_deleted_customers", "[]"));
                rawRows.add(createRawRecord(uid, "vl_deleted_inventory", "[]"));
            }

            // The compare and the writes must share Room's transaction/write lock.
            // Otherwise a Native CRUD commit can land after this preflight and then
            // be overwritten by a stale WebView snapshot before the next read.
            final JSONArray[] blockedConflicts = new JSONArray[1];
            db.runInTransaction(() -> {
                try {
                    if (!replaceExisting) {
                        JSONArray pendingConflicts = new JSONArray();
                        collectSnapshotConflicts(uid, "orders", ordersJson, pendingConflicts);
                        collectSnapshotConflicts(uid, "customers", customersJson, pendingConflicts);
                        collectSnapshotConflicts(uid, "inventory", inventoryJson, pendingConflicts);
                        if (pendingConflicts.length() > 0) {
                            persistUniqueConflicts(uid, pendingConflicts);
                            blockedConflicts[0] = pendingConflicts;
                            return;
                        }
                    }
                    if (replaceExisting) dao.clearOrders(uid);
                    dao.insertOrders(orders);
                    if (replaceExisting) dao.clearCustomers(uid);
                    dao.insertCustomers(customers);
                    if (replaceExisting) dao.clearInventory(uid);
                    dao.insertInventory(inventory);
                    dao.insertRecords(rawRows);
                } catch (Exception error) {
                    throw new IllegalStateException("Không thể đồng bộ snapshot Room một cách nguyên tử.", error);
                }
            });
            if (blockedConflicts[0] != null) {
                JSObject blocked = new JSObject();
                blocked.put("synced", false);
                blocked.put("conflict", true);
                blocked.put("conflicts", blockedConflicts[0]);
                blocked.put("conflictCount", blockedConflicts[0].length());
                blocked.put("message", "Có dữ liệu được sửa trên thiết bị khác. Đã giữ nguyên Room và lưu bản xung đột để xử lý.");
                call.resolve(blocked);
                return;
            }
            NativeDriveSyncScheduler.requestSync(getContext());
            JSObject response = new JSObject();
            response.put("synced", true);
            response.put("orderCount", orders.size());
            response.put("customerCount", customers.size());
            response.put("inventoryCount", inventory.size());
            response.put("checksum", checksumFromRecords(records));
            call.resolve(response);
        });
    }
    /**
     * Returns Room's current three arrays. The JS bridge must write each returned
     * JSON array back to localStorage under its matching vl_* key.
     */
    @PluginMethod
    public void syncRoomToLocalStorage(PluginCall call) {
        String uid = normalizedUid(call);
        if (uid == null) { call.reject("Thiếu UID Google."); return; }
        runDatabaseTask(call, () -> {
            NativeMigrationDao dao = database().migrationDao();
            JSObject records = new JSObject();
            records.put("vl_orders", readTypedRows(uid, "orders"));
            records.put("vl_customers", readTypedRows(uid, "customers"));
            records.put("vl_inventory", readTypedRows(uid, "inventory"));

            // Read tombstones and typed rows on the same serialized database task,
            // so a Native mutation cannot slip between the two halves of hydration.
            JSObject deletedIds = new JSObject();
            deletedIds.put("orders", readRawArrayRecord(uid, "vl_deleted_orders"));
            deletedIds.put("customers", readRawArrayRecord(uid, "vl_deleted_customers"));
            deletedIds.put("inventory", readRawArrayRecord(uid, "vl_deleted_inventory"));

            JSObject response = new JSObject();
            response.put("records", records);
            response.put("businessDeletedIds", deletedIds);
            response.put("businessSnapshotReady",
                dao.getRecordByKey(uid, "vl_orders") != null
                    && dao.getRecordByKey(uid, "vl_customers") != null
                    && dao.getRecordByKey(uid, "vl_inventory") != null);
            response.put("orderCount", ((JSONArray) records.get("vl_orders")).length());
            response.put("customerCount", ((JSONArray) records.get("vl_customers")).length());
            response.put("inventoryCount", ((JSONArray) records.get("vl_inventory")).length());
            call.resolve(response);
        });
    }

    private JSONArray readRawArrayRecord(String uid, String key) throws Exception {
        NativeRecordEntity row = database().migrationDao().getRecordByKey(uid, key);
        if (row == null) return new JSONArray();
        String raw = row.payloadIv == null || row.payloadIv.isEmpty()
            ? row.payloadJson
            : NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
        NativeBusinessRecordGuard.requireArrayJsonText(raw, key);
        return new JSONArray(raw);
    }

    private String normalizedType(PluginCall call) {
        String type = call.getString("type");
        if (type == null) return null;
        switch (type.trim().toLowerCase(Locale.US)) {
            case "order": case "orders": return "orders";
            case "customer": case "customers": return "customers";
            case "inventory": case "machine": case "machines": return "inventory";
            default: return null;
        }
    }

    private JSONArray readTypedRows(String uid, String type) throws Exception {
        JSONArray out = new JSONArray();
        NativeMigrationDao dao = database().migrationDao();
        if ("orders".equals(type)) {
            for (NativeOrderEntity row : dao.getOrders(uid)) {
                JSONObject value = new JSONObject(decryptPayload(row.payloadIv, row.payloadCiphertext, row.payloadJson));
                ensureVersionBaseline(value);
                out.put(value);
            }
        } else if ("customers".equals(type)) {
            for (NativeCustomerEntity row : dao.getCustomers(uid)) {
                JSONObject value = new JSONObject(decryptPayload(row.payloadIv, row.payloadCiphertext, row.payloadJson));
                ensureVersionBaseline(value);
                out.put(value);
            }
        } else {
            for (NativeInventoryEntity row : dao.getInventory(uid)) {
                JSONObject value = new JSONObject(decryptPayload(row.payloadIv, row.payloadCiphertext, row.payloadJson));
                ensureVersionBaseline(value);
                out.put(value);
            }
        }
        return out;
    }

    private void ensureVersionBaseline(JSONObject value) throws Exception {
        if (!value.has("version")) value.put("version", 1L);
        if (!value.has("baseVersion")) value.put("baseVersion", value.optLong("version", 1L));
    }

    private JSONObject readTypedRowById(String uid, String type, String id) throws Exception {
        NativeMigrationDao dao = database().migrationDao();
        if ("orders".equals(type)) {
            NativeOrderEntity row = dao.getOrderById(uid, id);
            return row == null ? null : new JSONObject(decryptPayload(row.payloadIv, row.payloadCiphertext, row.payloadJson));
        }
        if ("customers".equals(type)) {
            NativeCustomerEntity row = dao.getCustomerById(uid, id);
            return row == null ? null : new JSONObject(decryptPayload(row.payloadIv, row.payloadCiphertext, row.payloadJson));
        }
        NativeInventoryEntity row = dao.getInventoryById(uid, id);
        return row == null ? null : new JSONObject(decryptPayload(row.payloadIv, row.payloadCiphertext, row.payloadJson));
    }

    private String decryptPayload(String iv, String ciphertext, String legacyJson) throws Exception {
        return iv == null || iv.isEmpty() ? (legacyJson == null || legacyJson.isEmpty() ? "{}" : legacyJson)
            : NativePayloadCipher.decrypt(iv, ciphertext);
    }

    private void persistUniqueConflicts(String uid, JSONArray incoming) throws Exception {
        JSONArray stored = readRawArrayRecord(uid, "vl_data_conflicts");
        boolean changed = false;
        for (int i = 0; i < incoming.length(); i++) {
            JSONObject candidate = incoming.optJSONObject(i);
            if (candidate == null) continue;
            boolean duplicate = false;
            for (int j = 0; j < stored.length(); j++) {
                JSONObject existing = stored.optJSONObject(j);
                if (existing == null || !"pending".equals(existing.optString("status", "pending"))) continue;
                if (!candidate.optString("type").equals(existing.optString("type"))
                        || !candidate.optString("recordId").equals(existing.optString("recordId"))
                        || !candidate.optString("reason").equals(existing.optString("reason"))) continue;
                JSONObject candidatePayload = candidate.optJSONObject("incomingRecord");
                JSONObject existingPayload = existing.optJSONObject("incomingRecord");
                if (candidatePayload != null && existingPayload != null
                        && NativeJsonComparator.areEqual(candidatePayload, existingPayload)) {
                    duplicate = true;
                    break;
                }
            }
            if (!duplicate) {
                stored.put(candidate);
                changed = true;
            }
        }
        if (changed) upsertRawRecord(uid, "vl_data_conflicts", stored.toString());
    }

    private void collectSnapshotConflicts(String uid, String type, String raw, JSONArray out) throws Exception {
        JSONArray incomingRows = new JSONArray(raw);
        for (int i = 0; i < incomingRows.length(); i++) {
            JSONObject incoming = incomingRows.optJSONObject(i);
            if (incoming == null) continue;
            String id = requiredId(incoming, i, type);
            JSONObject current = readTypedRowById(uid, type, id);
            NativeRecordConflictPolicy.Decision decision = NativeRecordConflictPolicy.inspectSnapshot(current, incoming);
            if (!decision.conflict) continue;
            JSONObject conflict = new JSONObject();
            conflict.put("conflictId", java.util.UUID.randomUUID().toString());
            conflict.put("uid", uid);
            conflict.put("type", type);
            conflict.put("recordId", id);
            conflict.put("reason", decision.reason);
            conflict.put("localRecord", current);
            conflict.put("incomingRecord", incoming);
            conflict.put("deviceId", nativeDeviceId());
            conflict.put("detectedAt", System.currentTimeMillis());
            conflict.put("status", "pending");
            out.put(conflict);
        }
    }

    private void upsertTypedRow(String uid, String type, JSONObject value) throws Exception {
        NativeBusinessDatabase db = database();
        boolean allowKeyInitialization = !db.hasEncryptedPayloadRows();
        db.runInTransaction(() -> {
            try {
                List<NativeOrderEntity> orders = new ArrayList<>();
                List<NativeCustomerEntity> customers = new ArrayList<>();
                List<NativeInventoryEntity> inventory = new ArrayList<>();
                JSONArray one = new JSONArray().put(value);
                if ("orders".equals(type)) {
                    parseOrders(uid, one.toString(), orders, allowKeyInitialization);
                    db.migrationDao().upsertOrder(orders.get(0));
                } else if ("customers".equals(type)) {
                    parseCustomers(uid, one.toString(), customers, allowKeyInitialization);
                    db.migrationDao().upsertCustomer(customers.get(0));
                } else {
                    parseInventory(uid, one.toString(), inventory, allowKeyInitialization);
                    db.migrationDao().upsertInventoryItem(inventory.get(0));
                }
                upsertRawRecord(uid, "vl_" + type, readTypedRows(uid, type).toString());
                updateDeletionMarker(uid, type, value.optString("id", "").trim(), false);
            } catch (Exception error) {
                throw new IllegalStateException("Không thể cập nhật đồng bộ bản ghi Native.", error);
            }
        });
    }

    private int deleteTypedRow(String uid, String type, String id) throws Exception {
        NativeBusinessDatabase db = database();
        final int[] deleted = new int[1];
        db.runInTransaction(() -> {
            try {
                NativeMigrationDao dao = db.migrationDao();
                if ("orders".equals(type)) deleted[0] = dao.deleteOrderById(uid, id);
                else if ("customers".equals(type)) deleted[0] = dao.deleteCustomerById(uid, id);
                else deleted[0] = dao.deleteInventoryById(uid, id);
                if (deleted[0] > 0) {
                    upsertRawRecord(uid, "vl_" + type, readTypedRows(uid, type).toString());
                    updateDeletionMarker(uid, type, id, true);
                }
            } catch (Exception error) {
                throw new IllegalStateException("Không thể cập nhật đồng bộ sau khi xóa bản ghi Native.", error);
            }
        });
        return deleted[0];
    }

    private void upsertRawRecord(String uid, String key, String raw) throws Exception {
        database().migrationDao().insertRecords(Collections.singletonList(createRawRecord(uid, key, raw)));
    }

    private void updateDeletionMarker(String uid, String type, String id, boolean deleted) throws Exception {
        if (id == null || id.trim().isEmpty()) return;
        String key = "vl_deleted_" + type;
        JSONArray existing = readRawArrayRecord(uid, key);
        java.util.LinkedHashSet<String> ids = new java.util.LinkedHashSet<>();
        for (int index = 0; index < existing.length(); index++) {
            String existingId = existing.optString(index, "").trim();
            if (!existingId.isEmpty()) ids.add(existingId);
        }
        if (deleted) ids.add(id); else ids.remove(id);
        upsertRawRecord(uid, key, new JSONArray(new ArrayList<>(ids)).toString());
    }

    private NativeRecordEntity createRawRecord(String uid, String key, String raw) throws Exception {
        boolean allowKeyInitialization = !database().hasEncryptedPayloadRows();
        String[] encrypted = NativePayloadCipher.encryptForStore(raw, allowKeyInitialization);
        NativeRecordEntity row = new NativeRecordEntity();
        row.uid = uid;
        row.recordKey = key;
        row.payloadJson = "";
        row.payloadIv = encrypted[0];
        row.payloadCiphertext = encrypted[1];
        row.updatedAt = System.currentTimeMillis();
        return row;
    }


    /**
     * Native sales CRUD facade used by the retained React screens.
     * Business rules (stock, customer aggregates, payment ledger and deletion
     * guards) stay in NativeSalesRepository; React remains the presentation layer.
     */
    private JSONObject findNativeSalesRecord(List<JSONObject> rows, String id) {
        if (rows == null || id == null) return null;
        for (JSONObject row : rows) {
            if (row != null && id.equals(row.optString("id", "").trim())) return row;
        }
        return null;
    }

    @PluginMethod
    public void getNativeBusinessSnapshot(PluginCall call) {
        String uid = normalizedUid(call);
        if (uid == null) { call.reject("Thiếu UID tài khoản Firebase hợp lệ."); return; }
        runDatabaseTask(call, () -> {
            NativeSalesRepository repository = new NativeSalesRepository(database());
            JSObject response = new JSObject();
            response.put("orders", new JSONArray(repository.orders(uid)));
            response.put("customers", new JSONArray(repository.customers(uid)));
            response.put("inventory", new JSONArray(repository.inventory(uid)));
            response.put("uid", uid);
            call.resolve(response);
        });
    }

    @PluginMethod
    public void saveNativeOrder(PluginCall call) {
        String uid = normalizedUid(call);
        JSObject value = call.getObject("record");
        if (uid == null || value == null) { call.reject("Thiếu UID hoặc đơn hàng."); return; }
        runDatabaseTask(call, () -> {
            NativeSalesRepository repository = new NativeSalesRepository(database());
            JSONObject order = new JSONObject(value.toString());
            repository.saveOrder(uid, order);
            JSONObject saved = findNativeSalesRecord(repository.orders(uid), order.optString("id", ""));
            JSObject response = new JSObject();
            response.put("saved", saved != null);
            if (saved != null) response.put("record", saved);
            call.resolve(response);
        });
    }

    @PluginMethod
    public void recordNativeOrderPayment(PluginCall call) {
        String uid = normalizedUid(call);
        String orderId = call.getString("orderId");
        JSObject receipt = call.getObject("receipt");
        if (uid == null || orderId == null || orderId.trim().isEmpty() || receipt == null) {
            call.reject("Thiếu UID, mã đơn hoặc khoản thu."); return;
        }
        runDatabaseTask(call, () -> {
            NativeSalesRepository repository = new NativeSalesRepository(database());
            JSONObject saved = repository.recordPayment(uid, orderId.trim(), new JSONObject(receipt.toString()));
            JSObject response = new JSObject();
            response.put("saved", true);
            response.put("record", saved);
            call.resolve(response);
        });
    }

    @PluginMethod
    public void deleteNativeOrder(PluginCall call) {
        String uid = normalizedUid(call);
        String id = call.getString("id");
        if (uid == null || id == null || id.trim().isEmpty()) {
            call.reject("Thiếu UID hoặc mã đơn hàng."); return;
        }
        runDatabaseTask(call, () -> {
            NativeSalesRepository repository = new NativeSalesRepository(database());
            boolean found = findNativeSalesRecord(repository.orders(uid), id.trim()) != null;
            Long expectedVersion = call.getLong("expectedVersion");
            repository.deleteOrder(uid, id.trim(), expectedVersion == null ? -1L : expectedVersion.longValue());
            JSObject response = new JSObject();
            response.put("deleted", found);
            response.put("id", id.trim());
            call.resolve(response);
        });
    }

    @PluginMethod
    public void saveNativeCustomer(PluginCall call) {
        String uid = normalizedUid(call);
        JSObject value = call.getObject("record");
        if (uid == null || value == null) { call.reject("Thiếu UID hoặc khách hàng."); return; }
        runDatabaseTask(call, () -> {
            NativeSalesRepository repository = new NativeSalesRepository(database());
            JSONObject customer = new JSONObject(value.toString());
            repository.saveCustomer(uid, customer);
            JSONObject saved = findNativeSalesRecord(repository.customers(uid), customer.optString("id", ""));
            JSObject response = new JSObject();
            response.put("saved", saved != null);
            if (saved != null) response.put("record", saved);
            call.resolve(response);
        });
    }

    @PluginMethod
    public void deleteNativeCustomer(PluginCall call) {
        String uid = normalizedUid(call);
        String id = call.getString("id");
        if (uid == null || id == null || id.trim().isEmpty()) {
            call.reject("Thiếu UID hoặc mã khách hàng."); return;
        }
        runDatabaseTask(call, () -> {
            NativeSalesRepository repository = new NativeSalesRepository(database());
            boolean found = findNativeSalesRecord(repository.customers(uid), id.trim()) != null;
            Long expectedVersion = call.getLong("expectedVersion");
            repository.deleteCustomer(uid, id.trim(), expectedVersion == null ? -1L : expectedVersion.longValue());
            JSObject response = new JSObject();
            response.put("deleted", found);
            response.put("id", id.trim());
            call.resolve(response);
        });
    }

    @PluginMethod
    public void saveNativeInventoryItem(PluginCall call) {
        String uid = normalizedUid(call);
        JSObject value = call.getObject("record");
        if (uid == null || value == null) { call.reject("Thiếu UID hoặc sản phẩm kho."); return; }
        runDatabaseTask(call, () -> {
            NativeSalesRepository repository = new NativeSalesRepository(database());
            JSONObject item = new JSONObject(value.toString());
            repository.saveInventory(uid, item);
            JSONObject saved = findNativeSalesRecord(repository.inventory(uid), item.optString("id", ""));
            JSObject response = new JSObject();
            response.put("saved", saved != null);
            if (saved != null) response.put("record", saved);
            call.resolve(response);
        });
    }

    @PluginMethod
    public void deleteNativeInventoryItem(PluginCall call) {
        String uid = normalizedUid(call);
        String id = call.getString("id");
        if (uid == null || id == null || id.trim().isEmpty()) {
            call.reject("Thiếu UID hoặc mã sản phẩm kho."); return;
        }
        runDatabaseTask(call, () -> {
            NativeSalesRepository repository = new NativeSalesRepository(database());
            boolean found = findNativeSalesRecord(repository.inventory(uid), id.trim()) != null;
            Long expectedVersion = call.getLong("expectedVersion");
            repository.deleteInventory(uid, id.trim(), expectedVersion == null ? -1L : expectedVersion.longValue());
            JSObject response = new JSObject();
            response.put("deleted", found);
            response.put("id", id.trim());
            call.resolve(response);
        });
    }


    private JSONObject findBusinessRow(List<JSONObject> rows, String id) {
        if (rows == null || id == null) return null;
        for (JSONObject row : rows) {
            if (row != null && id.equals(row.optString("id", "").trim())) return row;
        }
        return null;
    }

    private boolean sameBusinessFieldsExcept(JSONObject current, JSONObject incoming, String... ignored) {
        try {
            JSONObject left = new JSONObject(current.toString());
            JSONObject right = new JSONObject(incoming.toString());
            for (String key : ignored) { left.remove(key); right.remove(key); }
            for (String key : new String[] {"version", "baseVersion", "updatedAt", "updatedBy"}) {
                left.remove(key); right.remove(key);
            }
            return NativeJsonComparator.areEqual(left, right);
        } catch (Exception error) {
            return false;
        }
    }

    private JSONArray deltaArray(JSObject delta, String type, String key) throws Exception {
        JSObject bucket = delta == null ? null : delta.getJSObject(type);
        JSONArray rows = bucket == null ? null : bucket.getJSONArray(key);
        return rows == null ? new JSONArray() : rows;
    }

    /**
     * Applies only changed Room rows. A full localStorage snapshot is never
     * treated as an authoritative multi-device write. Order mutations run first;
     * their stock/customer aggregates are then kept from NativeSalesRepository.
     */
    private void collectDeltaWriteConflict(String uid, String type, JSONObject incoming, JSONArray conflicts) throws Exception {
        String id = requiredId(incoming, 0, type);
        JSONObject current = readTypedRowById(uid, type, id);
        if (current == null) return;
        JSONObject currentPayload = new JSONObject(current.toString());
        JSONObject incomingPayload = new JSONObject(incoming.toString());
        for (String key : new String[] {"baseVersion", "version", "updatedAt", "updatedBy"}) {
            currentPayload.remove(key);
            incomingPayload.remove(key);
        }
        if (NativeJsonComparator.areEqual(currentPayload, incomingPayload)) return;

        long currentVersion = Math.max(1L, current.optLong("version", 1L));
        boolean hasBaseline = incoming.has("baseVersion") || incoming.has("version");
        long expectedVersion = incoming.has("baseVersion")
            ? incoming.optLong("baseVersion", -1L)
            : incoming.optLong("version", -1L);
        String reason = null;
        if (currentVersion > 1L && !hasBaseline) reason = "missing_base_version";
        else if (hasBaseline && expectedVersion != currentVersion) reason = "base_version_mismatch";
        if (reason == null) return;

        JSONObject conflict = new JSONObject();
        conflict.put("conflictId", java.util.UUID.randomUUID().toString());
        conflict.put("uid", uid);
        conflict.put("type", type);
        conflict.put("recordId", id);
        conflict.put("reason", reason);
        conflict.put("localRecord", current);
        conflict.put("incomingRecord", incoming);
        conflict.put("deviceId", nativeDeviceId());
        conflict.put("detectedAt", System.currentTimeMillis());
        conflict.put("status", "pending");
        conflicts.put(conflict);
    }

    private void collectDeltaDeleteConflict(String uid, String type, JSONObject request, JSONArray conflicts) throws Exception {
        String id = request.optString("id", "").trim();
        if (id.isEmpty()) throw new IllegalArgumentException("Thiếu mã bản ghi cần xóa: " + type + ".");
        long expected = request.optLong("expectedVersion", request.optLong("version", -1L));
        if (expected < 0L) return;
        JSONObject current = readTypedRowById(uid, type, id);
        if (current == null) return;
        long currentVersion = Math.max(1L, current.optLong("version", 1L));
        if (expected == currentVersion) return;

        JSONObject requested = new JSONObject().put("id", id).put("baseVersion", expected);
        JSONObject conflict = new JSONObject();
        conflict.put("conflictId", java.util.UUID.randomUUID().toString());
        conflict.put("uid", uid);
        conflict.put("type", type);
        conflict.put("recordId", id);
        conflict.put("reason", "delete_base_version_mismatch");
        conflict.put("localRecord", current);
        conflict.put("incomingRecord", requested);
        conflict.put("deviceId", nativeDeviceId());
        conflict.put("detectedAt", System.currentTimeMillis());
        conflict.put("status", "pending");
        conflicts.put(conflict);
    }

    /**
     * Applies only changed Room rows. The complete delta is preflighted first,
     * then committed as one Room transaction. Conflicts are persisted before the
     * write transaction so a rejected batch never loses its conflict ledger.
     */
    @PluginMethod
    public void applyNativeBusinessDelta(PluginCall call) {
        String uid = normalizedUid(call);
        JSObject delta = call.getObject("delta");
        if (uid == null || delta == null) {
            call.reject("Thiếu UID Firebase hoặc dữ liệu thay đổi Native.");
            return;
        }
        runDatabaseTask(call, () -> {
            NativeBusinessDatabase db = database();
            NativeSalesRepository repository = new NativeSalesRepository(db);
            JSONArray orderUpserts = deltaArray(delta, "orders", "upserts");
            JSONArray orderDeletes = deltaArray(delta, "orders", "deletes");
            JSONArray customerUpserts = deltaArray(delta, "customers", "upserts");
            JSONArray customerDeletes = deltaArray(delta, "customers", "deletes");
            JSONArray inventoryUpserts = deltaArray(delta, "inventory", "upserts");
            JSONArray inventoryDeletes = deltaArray(delta, "inventory", "deletes");
            // Reject ambiguous batches before opening the transaction: one entity may
            // be mutated only once per delta, and cannot be both upserted and deleted.
            validateDeltaMutationIds("orders", orderUpserts, orderDeletes);
            validateDeltaMutationIds("customers", customerUpserts, customerDeletes);
            validateDeltaMutationIds("inventory", inventoryUpserts, inventoryDeletes);
            boolean orderMutated = orderUpserts.length() > 0 || orderDeletes.length() > 0;

            // Preflight and writes share one Room transaction/lock. A conflicting
            // batch persists only its conflict ledger and commits no business rows.
            final JSObject[] blockedResult = new JSObject[1];
            db.runInTransaction(() -> {
                try {
                    JSONArray pendingConflicts = new JSONArray();
                    collectDeltaUpsertConflicts(uid, "orders", orderUpserts, pendingConflicts);
                    collectDeltaDeleteConflicts(uid, "orders", orderDeletes, pendingConflicts);
                    collectDeltaUpsertConflicts(uid, "customers", customerUpserts, pendingConflicts);
                    collectDeltaDeleteConflicts(uid, "customers", customerDeletes, pendingConflicts);
                    collectDeltaUpsertConflicts(uid, "inventory", inventoryUpserts, pendingConflicts);
                    collectDeltaDeleteConflicts(uid, "inventory", inventoryDeletes, pendingConflicts);
                    if (pendingConflicts.length() > 0) {
                        persistUniqueConflicts(uid, pendingConflicts);
                        JSObject blocked = new JSObject();
                        blocked.put("uid", uid);
                        blocked.put("applied", false);
                        blocked.put("conflict", true);
                        blocked.put("conflicts", pendingConflicts);
                        blocked.put("conflictCount", pendingConflicts.length());
                        blocked.put("message", "Delta có bản ghi đã thay đổi trên thiết bị khác. Không có thay đổi nào trong lô được áp dụng.");
                        blockedResult[0] = blocked;
                        return;
                    }

                    // Business validation can still fail (stock underflow, duplicate phone,
                    // linked deletes, invalid values); the outer transaction rolls back all rows.
                    // Publish customer identities before their new orders. saveOrder() validates
                    // customerId against the current Room rows and otherwise creates a fallback
                    // profile; writing the order first would create a second profile and make the
                    // subsequent customer upsert fail its unique-phone guard, rolling back both.
                    if (orderMutated) {
                        List<JSONObject> currentCustomers = repository.customers(uid);
                        for (int i = 0; i < customerUpserts.length(); i++) {
                            JSONObject incoming = customerUpserts.optJSONObject(i);
                            if (incoming == null) throw new IllegalArgumentException("Bản ghi khách hàng không hợp lệ.");
                            JSONObject current = findBusinessRow(currentCustomers, incoming.optString("id", ""));
                            if (current != null && current.optLong("version", 1L) > incoming.optLong("baseVersion", incoming.optLong("version", 1L))
                                && sameBusinessFieldsExcept(current, incoming,
                                    "totalSpent", "totalDebt", "orderCount", "lastProduct", "lastOrderCode", "lastOrderDate")) {
                                continue;
                            }
                            repository.saveCustomer(uid, incoming);
                        }
                    }

                    for (int i = 0; i < orderUpserts.length(); i++) {
                        JSONObject row = orderUpserts.optJSONObject(i);
                        if (row == null) throw new IllegalArgumentException("Bản ghi đơn hàng không hợp lệ.");
                        repository.saveOrder(uid, row);
                    }
                    for (int i = 0; i < orderDeletes.length(); i++) {
                        JSONObject row = orderDeletes.optJSONObject(i);
                        if (row == null) throw new IllegalArgumentException("Yêu cầu xóa đơn hàng không hợp lệ.");
                        String id = row.optString("id", "").trim();
                        long expected = row.optLong("expectedVersion", row.optLong("version", -1L));
                        if (id.isEmpty()) throw new IllegalArgumentException("Thiếu mã đơn hàng cần xóa.");
                        repository.deleteOrder(uid, id, expected);
                    }

                    if (orderMutated) {
                        List<JSONObject> currentInventory = repository.inventory(uid);
                        for (int i = 0; i < inventoryUpserts.length(); i++) {
                            JSONObject incoming = inventoryUpserts.optJSONObject(i);
                            if (incoming == null) throw new IllegalArgumentException("Bản ghi kho hàng không hợp lệ.");
                            JSONObject current = findBusinessRow(currentInventory, incoming.optString("id", ""));
                            if (current != null && current.optLong("version", 1L) > incoming.optLong("baseVersion", incoming.optLong("version", 1L))
                                && sameBusinessFieldsExcept(current, incoming, "stock")) {
                                continue;
                            }
                            repository.saveInventory(uid, incoming);
                        }
                    } else {
                        for (int i = 0; i < customerUpserts.length(); i++) {
                            JSONObject row = customerUpserts.optJSONObject(i);
                            if (row == null) throw new IllegalArgumentException("Bản ghi khách hàng không hợp lệ.");
                            repository.saveCustomer(uid, row);
                        }
                        for (int i = 0; i < inventoryUpserts.length(); i++) {
                            JSONObject row = inventoryUpserts.optJSONObject(i);
                            if (row == null) throw new IllegalArgumentException("Bản ghi kho hàng không hợp lệ.");
                            repository.saveInventory(uid, row);
                        }
                    }

                    for (int i = 0; i < customerDeletes.length(); i++) {
                        JSONObject row = customerDeletes.optJSONObject(i);
                        if (row == null) throw new IllegalArgumentException("Yêu cầu xóa khách hàng không hợp lệ.");
                        String id = row.optString("id", "").trim();
                        long expected = row.optLong("expectedVersion", row.optLong("version", -1L));
                        if (id.isEmpty()) throw new IllegalArgumentException("Thiếu mã khách hàng cần xóa.");
                        repository.deleteCustomer(uid, id, expected);
                    }
                    for (int i = 0; i < inventoryDeletes.length(); i++) {
                        JSONObject row = inventoryDeletes.optJSONObject(i);
                        if (row == null) throw new IllegalArgumentException("Yêu cầu xóa máy trong kho không hợp lệ.");
                        String id = row.optString("id", "").trim();
                        long expected = row.optLong("expectedVersion", row.optLong("version", -1L));
                        if (id.isEmpty()) throw new IllegalArgumentException("Thiếu mã máy cần xóa.");
                        repository.deleteInventory(uid, id, expected);
                    }
                } catch (Exception error) {
                    throw new IllegalStateException("Delta Native thất bại; toàn bộ giao dịch đã bị hủy.", error);
                }
            });
            if (blockedResult[0] != null) {
                call.resolve(blockedResult[0]);
                return;
            }

            JSObject response = new JSObject();
            response.put("uid", uid);
            response.put("applied", true);
            response.put("orders", new JSONArray(repository.orders(uid)));
            response.put("customers", new JSONArray(repository.customers(uid)));
            response.put("inventory", new JSONArray(repository.inventory(uid)));
            response.put("appliedOrderUpserts", orderUpserts.length());
            response.put("appliedOrderDeletes", orderDeletes.length());
            response.put("appliedCustomerUpserts", customerUpserts.length());
            response.put("appliedCustomerDeletes", customerDeletes.length());
            response.put("appliedInventoryUpserts", inventoryUpserts.length());
            response.put("appliedInventoryDeletes", inventoryDeletes.length());
            call.resolve(response);
        });
    }

    private void validateDeltaMutationIds(String type, JSONArray upserts, JSONArray deletes) throws Exception {
        Set<String> mutatedIds = new HashSet<>();
        for (int i = 0; i < upserts.length(); i++) {
            JSONObject row = upserts.optJSONObject(i);
            if (row == null) throw new IllegalArgumentException("Bản ghi " + type + " không hợp lệ.");
            String id = requiredId(row, i, type);
            if (!mutatedIds.add(id)) {
                throw new IllegalArgumentException("Delta " + type + " chứa ID bị thay đổi nhiều lần: " + id);
            }
        }
        for (int i = 0; i < deletes.length(); i++) {
            JSONObject row = deletes.optJSONObject(i);
            if (row == null) throw new IllegalArgumentException("Yêu cầu xóa " + type + " không hợp lệ.");
            String id = row.optString("id", "").trim();
            if (id.isEmpty()) throw new IllegalArgumentException("Thiếu mã bản ghi cần xóa: " + type + ".");
            if (!mutatedIds.add(id)) {
                throw new IllegalArgumentException("Delta " + type + " vừa cập nhật vừa xóa hoặc lặp ID: " + id);
            }
        }
    }

    private void collectDeltaUpsertConflicts(String uid, String type, JSONArray rows, JSONArray conflicts) throws Exception {
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row == null) throw new IllegalArgumentException("Bản ghi " + type + " không hợp lệ.");
            collectDeltaWriteConflict(uid, type, row, conflicts);
        }
    }

    private void collectDeltaDeleteConflicts(String uid, String type, JSONArray rows, JSONArray conflicts) throws Exception {
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row == null) throw new IllegalArgumentException("Yêu cầu xóa " + type + " không hợp lệ.");
            collectDeltaDeleteConflict(uid, type, row, conflicts);
        }
    }

    @PluginMethod
    public void getLegacySnapshotStatus(PluginCall call) {
        String uid = normalizedUid(call);
        if (uid == null) { call.reject("Thiếu UID Google."); return; }
        runDatabaseTask(call, () -> {
            NativeMigrationDao dao = database().migrationDao();
            NativeMigrationStateEntity state = dao.getMigrationState(uid);
            int stagingCount = dao.countStaging(uid);
            int roomRecordCount = dao.countMigrationRecords(uid);
            int roomTotalRecordCount = dao.countRecords(uid);
            int roomOrderCount = dao.countOrders(uid);
            int roomCustomerCount = dao.countCustomers(uid);
            int roomInventoryCount = dao.countInventory(uid);
            JSObject result = new JSObject();
            result.put("found", state != null);
            result.put("count", state == null ? 0 : state.recordCount);
            result.put("orderCount", state == null ? 0 : state.orderCount);
            result.put("customerCount", state == null ? 0 : state.customerCount);
            result.put("inventoryCount", state == null ? 0 : state.inventoryCount);
            result.put("checksum", state == null ? "" : state.checksum);
            // A previous successful snapshot must not mask an incomplete newer import.
            result.put("verified", state != null && state.verified && stagingCount == 0);
            result.put("stagingCount", stagingCount);
            result.put("hasPendingStaging", stagingCount > 0);
            result.put("roomRecordCount", roomRecordCount);
            result.put("roomTotalRecordCount", roomTotalRecordCount);
            result.put("roomOrderCount", roomOrderCount);
            result.put("roomCustomerCount", roomCustomerCount);
            result.put("roomInventoryCount", roomInventoryCount);
            result.put("schemaVersion", state == null ? 0 : state.schemaVersion);
            result.put("updatedAt", state == null ? 0 : state.updatedAt);
            call.resolve(result);
        });
    }

    /** Preflight a Drive/backup restore against current Room before React replaces local data. */
    @PluginMethod
    public void checkIncomingSnapshotConflicts(PluginCall call) {
        final String uid = currentFirebaseUid();
        JSObject records = call.getObject("records");
        if (uid.isEmpty() || records == null) {
            call.reject("Cần đăng nhập Firebase và gửi snapshot để kiểm tra xung đột."); return;
        }
        runDatabaseTask(call, () -> {
            String orders = records.getString("vl_orders");
            String customers = records.getString("vl_customers");
            String inventory = records.getString("vl_inventory");
            if (orders == null || customers == null || inventory == null) {
                throw new IllegalArgumentException("Snapshot thiếu đơn hàng, khách hàng hoặc kho.");
            }
            JSONArray conflicts = new JSONArray();
            collectSnapshotConflicts(uid, "orders", orders, conflicts);
            collectSnapshotConflicts(uid, "customers", customers, conflicts);
            collectSnapshotConflicts(uid, "inventory", inventory, conflicts);
            if (conflicts.length() > 0) persistUniqueConflicts(uid, conflicts);
            JSObject result = new JSObject();
            result.put("safeToRestore", conflicts.length() == 0);
            result.put("conflict", conflicts.length() > 0);
            result.put("conflicts", conflicts);
            result.put("conflictCount", conflicts.length());
            call.resolve(result);
        });
    }

    /** Returns pending and resolved multi-device conflicts for the signed-in UID. */
    @PluginMethod
    public void getDataConflicts(PluginCall call) {
        String uid = normalizedUid(call);
        if (uid == null) { call.reject("Thiếu UID."); return; }
        runDatabaseTask(call, () -> {
            JSONArray conflicts = readRawArrayRecord(uid, "vl_data_conflicts");
            JSONArray pending = new JSONArray();
            for (int i = 0; i < conflicts.length(); i++) {
                JSONObject item = conflicts.optJSONObject(i);
                if (item != null && "pending".equals(item.optString("status", "pending"))) pending.put(item);
            }
            JSObject result = new JSObject();
            result.put("conflicts", conflicts);
            result.put("pending", pending);
            result.put("count", conflicts.length());
            result.put("pendingCount", pending.length());
            call.resolve(result);
        });
    }

    /** Explicitly keep the local copy or accept the incoming copy; no silent winner. */
    @PluginMethod
    public void resolveDataConflict(PluginCall call) {
        String uid = normalizedUid(call);
        String conflictId = call.getString("conflictId");
        String resolution = call.getString("resolution");
        if (uid == null || conflictId == null || conflictId.trim().isEmpty()
                || !("keep_local".equals(resolution) || "accept_incoming".equals(resolution))) {
            call.reject("Thiếu UID, mã xung đột hoặc lựa chọn xử lý hợp lệ."); return;
        }
        runDatabaseTask(call, () -> {
            NativeBusinessDatabase db = database();
            db.runInTransaction(() -> {
                JSONArray conflicts = readRawArrayRecord(uid, "vl_data_conflicts");
                boolean found = false;
                for (int i = 0; i < conflicts.length(); i++) {
                    JSONObject item = conflicts.optJSONObject(i);
                    if (item == null || !conflictId.equals(item.optString("conflictId"))) continue;
                    if (!"pending".equals(item.optString("status", "pending"))) {
                        throw new IllegalStateException("Xung đột này đã được xử lý trước đó.");
                    }
                    if ("accept_incoming".equals(resolution)) {
                        String type = item.optString("type", "");
                        String id = item.optString("recordId", "").trim();
                        JSONObject storedIncoming = item.optJSONObject("incomingRecord");
                        if (storedIncoming == null || id.isEmpty()
                                || !id.equals(storedIncoming.optString("id", "").trim())) {
                            throw new IllegalStateException("Bản ghi chờ nhận không hợp lệ.");
                        }
                        JSONObject current = readTypedRowById(uid, type, id);
                        JSONObject incoming = new JSONObject(storedIncoming.toString());
                        long currentVersion = current == null ? 0L : Math.max(1L, current.optLong("version", 1L));
                        // The user's explicit decision accepts this exact conflict against
                        // the latest Room version. Normal repository validation then
                        // recalculates stock, customer aggregates and payment balances.
                        incoming.put("baseVersion", currentVersion);
                        incoming.remove("version");
                        NativeSalesRepository repository = new NativeSalesRepository(db);
                        if ("orders".equals(type)) {
                            repository.saveOrder(uid, incoming);
                        } else if ("customers".equals(type)) {
                            repository.saveCustomer(uid, incoming);
                        } else if ("inventory".equals(type)) {
                            repository.saveInventory(uid, incoming);
                        } else {
                            throw new IllegalArgumentException("Loại dữ liệu xung đột không hợp lệ.");
                        }
                    }
                    item.put("status", "resolved");
                    item.put("resolution", resolution);
                    item.put("resolvedAt", System.currentTimeMillis());
                    item.put("resolvedBy", nativeDeviceId());
                    found = true;
                    break;
                }
                if (!found) throw new IllegalArgumentException("Không tìm thấy mã xung đột.");
                // The accepted business mutation and conflict-ledger status commit or
                // roll back together; never show a resolved conflict for unapplied data.
                upsertRawRecord(uid, "vl_data_conflicts", conflicts.toString());
                return null;
            });
            try {
                NativeDriveSyncScheduler.requestSync(getContext());
            } catch (Throwable error) {
                android.util.Log.w("ViLuongDriveSync", "Conflict resolution committed; Drive backup enqueue deferred.", error);
            }
            JSObject result = new JSObject();
            result.put("resolved", true);
            result.put("conflictId", conflictId);
            result.put("resolution", resolution);
            call.resolve(result);
        });
    }

    private String nativeDeviceId() {
        android.content.SharedPreferences prefs = getContext().getSharedPreferences("vl_native_device_identity", android.content.Context.MODE_PRIVATE);
        String id = prefs.getString("device_id", "");
        if (id == null || id.trim().isEmpty()) {
            id = java.util.UUID.randomUUID().toString();
            if (!prefs.edit().putString("device_id", id).commit()) {
                throw new IllegalStateException("Không lưu được mã định danh thiết bị.");
            }
        }
        return id;
    }

    private String normalizedUid(PluginCall call) {
        String uid = call.getString("uid");
        if (uid == null || uid.trim().isEmpty()) return null;
        String requestedUid = uid.trim();
        String authenticatedUid = currentFirebaseUid();
        if (authenticatedUid.isEmpty() || !authenticatedUid.equals(requestedUid)) return null;
        return requestedUid;
    }

    /** Caller-supplied Room UID must match the native Firebase session, not merely a JS value. */
    private String currentFirebaseUid() {
        try {
            Class<?> authClass = Class.forName("com.google.firebase.auth.FirebaseAuth");
            Object auth = authClass.getMethod("getInstance").invoke(null);
            Object user = authClass.getMethod("getCurrentUser").invoke(auth);
            Object value = user == null ? null : user.getClass().getMethod("getUid").invoke(user);
            return value instanceof String ? ((String) value).trim() : "";
        } catch (Throwable ignored) {
            return "";
        }
    }

    private List<NativeStagingRecordEntity> toStagingRows(String uid, JSObject records) throws Exception {
        boolean allowKeyInitialization = !database().hasEncryptedPayloadRows();
        List<NativeStagingRecordEntity> rows = new ArrayList<>();
        Iterator<String> iterator = records.keys();
        while (iterator.hasNext()) {
            String transferKey = iterator.next();
            String key = transferKey;
            int chunkIndex = 0;
            int chunkCount = 1;
            if (transferKey.startsWith("__vl_chunk__")) {
                int countSeparator = transferKey.lastIndexOf("__");
                int indexSeparator = transferKey.lastIndexOf("__", countSeparator - 1);
                if (countSeparator <= 12 || indexSeparator <= 12) {
                    throw new IllegalArgumentException("Khóa lô dữ liệu không hợp lệ.");
                }
                String encodedKey = transferKey.substring(12, indexSeparator);
                chunkIndex = Integer.parseInt(transferKey.substring(indexSeparator + 2, countSeparator));
                chunkCount = Integer.parseInt(transferKey.substring(countSeparator + 2));
                key = new String(Base64.decode(encodedKey, Base64.DEFAULT), StandardCharsets.UTF_8);
                if (chunkCount < 1 || chunkIndex < 0 || chunkIndex >= chunkCount) {
                    throw new IllegalArgumentException("Chỉ số lô dữ liệu không hợp lệ.");
                }
            }
            String[] encrypted = NativePayloadCipher.encryptForStore(records.optString(transferKey, ""), allowKeyInitialization);
            NativeStagingRecordEntity row = new NativeStagingRecordEntity();
            row.uid = uid;
            row.recordKey = key;
            row.payloadJson = "";
            row.chunkIndex = chunkIndex;
            row.chunkCount = chunkCount;
            row.payloadIv = encrypted[0];
            row.payloadCiphertext = encrypted[1];
            rows.add(row);
        }
        return rows;
    }

    private boolean isPreMigrationSideRecordKey(String key) {
        return "vl_notifications".equals(key)
            || "vl_notification_logs".equals(key)
            || "vl_proactive_notifs_v1".equals(key)
            || "vl_proactive_suggestions".equals(key)
            || "vl_recent_notifications".equals(key);
    }

    private int countMigrationRecords(List<NativeRecordEntity> records) {
        int count = 0;
        if (records == null) return count;
        for (NativeRecordEntity row : records) {
            if (row != null && !isPreMigrationSideRecordKey(row.recordKey)) count++;
        }
        return count;
    }

    private void assertRoomHasNoPublishedData(String uid) {
        NativeMigrationDao dao = database().migrationDao();
        NativeMigrationStateEntity state = dao.getMigrationState(uid);
        NativeSnapshotImportGuard.requireNoPublishedRoomData(
            state != null,
            dao.countMigrationRecords(uid),
            dao.countOrders(uid),
            dao.countCustomers(uid),
            dao.countInventory(uid)
        );
    }

    private JSObject finishSnapshot(String uid) throws Exception {
        NativeBusinessDatabase db = database();
        NativeMigrationDao dao = db.migrationDao();
        // Re-check immediately before publishing. Native CRUD may have started
        // while a multi-batch legacy snapshot was being transferred.
        assertRoomHasNoPublishedData(uid);
        List<NativeStagingRecordEntity> staging = dao.getStaging(uid);
        if (staging.isEmpty()) {
            throw new IllegalStateException("Không có dữ liệu staging để hoàn tất snapshot; giữ nguyên dữ liệu Room hiện có.");
        }
        Collections.sort(staging, (left, right) -> left.recordKey.compareTo(right.recordKey));

        boolean allowKeyInitialization = !database().hasEncryptedPayloadRows();
        List<NativeRecordEntity> records = new ArrayList<>();
        List<NativeOrderEntity> orders = new ArrayList<>();
        List<NativeCustomerEntity> customers = new ArrayList<>();
        List<NativeInventoryEntity> inventory = new ArrayList<>();
        MessageDigest digest = MessageDigest.getInstance("SHA-256");

        String activeKey = null;
        StringBuilder activeValue = new StringBuilder();
        int expectedChunks = 0;
        int nextChunk = 0;
        for (NativeStagingRecordEntity staged : staging) {
            if (!staged.recordKey.equals(activeKey)) {
                if (activeKey != null) {
                    if (nextChunk != expectedChunks) {
                        throw new IllegalStateException("Thiếu chunk trước khi chuyển khóa dữ liệu: " + activeKey);
                    }
                    addCompletedRecord(uid, activeKey, activeValue.toString(), records, orders, customers, inventory, digest, allowKeyInitialization);
                }
                activeKey = staged.recordKey;
                activeValue = new StringBuilder();
                expectedChunks = staged.chunkCount;
                nextChunk = 0;
            }
            if (staged.chunkCount != expectedChunks || staged.chunkIndex != nextChunk) {
                throw new IllegalStateException("Thiếu hoặc trùng lô dữ liệu tại khóa: " + staged.recordKey);
            }
            String chunk = staged.payloadIv == null || staged.payloadIv.isEmpty()
                ? staged.payloadJson
                : NativePayloadCipher.decrypt(staged.payloadIv, staged.payloadCiphertext);
            activeValue.append(chunk);
            nextChunk++;
        }
        if (activeKey != null) {
            if (nextChunk != expectedChunks) throw new IllegalStateException("Thiếu lô cuối tại khóa: " + activeKey);
            addCompletedRecord(uid, activeKey, activeValue.toString(), records, orders, customers, inventory, digest, allowKeyInitialization);
        }

        String checksum = toHex(digest.digest());
        int migrationRecordCount = countMigrationRecords(records);
        NativeMigrationStateEntity state = new NativeMigrationStateEntity();
        state.uid = uid;
        state.schemaVersion = 2;
        state.recordCount = migrationRecordCount;
        state.orderCount = orders.size();
        state.customerCount = customers.size();
        state.inventoryCount = inventory.size();
        state.checksum = checksum;
        state.updatedAt = System.currentTimeMillis();
        // verified remains false until encrypted Room rows have been read back
        // and the complete snapshot checksum and typed row counts match.

        db.runInTransaction(() -> {
            // Re-check under the same Room write lock as publication. Native CRUD
            // may have committed after the earlier staging preflight; never let a
            // legacy snapshot clear business data that was published in the meantime.
            assertRoomHasNoPublishedData(uid);
            List<NativeRecordEntity> retainedSideRecords = new ArrayList<>();
            for (NativeRecordEntity existing : dao.getRecords(uid)) {
                if (existing != null && isPreMigrationSideRecordKey(existing.recordKey)) {
                    // Preserve the already-encrypted Native notification/history copy.
                    // A staged legacy alias must never overwrite a newer Native row.
                    if (existing.payloadIv != null && !existing.payloadIv.isEmpty()) {
                        try {
                            NativePayloadCipher.decrypt(existing.payloadIv, existing.payloadCiphertext);
                        } catch (Exception cryptoError) {
                            throw new IllegalStateException(
                                "Cannot authenticate retained Native side record before migration.",
                                cryptoError
                            );
                        }
                    }
                    retainedSideRecords.add(existing);
                }
            }
            dao.clearRecords(uid);
            dao.insertRecords(records);
            if (!retainedSideRecords.isEmpty()) dao.insertRecords(retainedSideRecords);
            dao.clearOrders(uid); dao.insertOrders(orders);
            dao.clearCustomers(uid); dao.insertCustomers(customers);
            dao.clearInventory(uid); dao.insertInventory(inventory);
            try {
                verifyPublishedSnapshot(uid, dao, migrationRecordCount, orders.size(),
                    customers.size(), inventory.size(), checksum);
            } catch (Exception verificationError) {
                throw new IllegalStateException(
                    "Room read-back verification failed; migration transaction rolled back.",
                    verificationError
                );
            }
            state.verified = true;
            dao.saveMigrationState(state);
            dao.clearStaging(uid);
        });
        NativeDriveSyncScheduler.requestSync(getContext());

        JSObject result = new JSObject();
        result.put("saved", true);
        result.put("count", migrationRecordCount);
        result.put("orderCount", orders.size());
        result.put("customerCount", customers.size());
        result.put("inventoryCount", inventory.size());
        result.put("checksum", checksum);
        result.put("updatedAt", state.updatedAt);
        return result;
    }

    /**
     * Verify encrypted Room rows before marking the one-time migration complete.
     * A successful insert/transaction alone does not prove that payloads decrypt
     * or that the published snapshot is complete.
     */
    private void verifyPublishedSnapshot(
        String uid,
        NativeMigrationDao dao,
        int expectedRecordCount,
        int expectedOrderCount,
        int expectedCustomerCount,
        int expectedInventoryCount,
        String expectedChecksum
    ) throws Exception {
        List<NativeRecordEntity> published = dao.getRecords(uid);
        List<NativeRecordEntity> migrationRecords = new ArrayList<>();
        for (NativeRecordEntity row : published) {
            if (row != null && !isPreMigrationSideRecordKey(row.recordKey)) migrationRecords.add(row);
        }
        if (migrationRecords.size() != expectedRecordCount
                || dao.countOrders(uid) != expectedOrderCount
                || dao.countCustomers(uid) != expectedCustomerCount
                || dao.countInventory(uid) != expectedInventoryCount) {
            throw new IllegalStateException("Số lượng bản ghi Room sau ghi không khớp snapshot nguồn.");
        }

        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        String previousKey = null;
        for (NativeRecordEntity row : migrationRecords) {
            if (row == null || row.recordKey == null || row.recordKey.trim().isEmpty()
                    || row.recordKey.equals(previousKey)) {
                throw new IllegalStateException("Room read-back chứa khóa dữ liệu rỗng hoặc trùng.");
            }
            String raw = row.payloadIv == null || row.payloadIv.isEmpty()
                ? row.payloadJson
                : NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
            digest.update(row.recordKey.getBytes(StandardCharsets.UTF_8));
            digest.update((byte) 0);
            digest.update(raw.getBytes(StandardCharsets.UTF_8));
            digest.update((byte) 0);
            previousKey = row.recordKey;
        }
        if (!expectedChecksum.equals(toHex(digest.digest()))) {
            throw new IllegalStateException("Checksum Room read-back không khớp snapshot nguồn.");
        }

        // Authenticate every typed business payload as well, not only its generic
        // snapshot copy, so a corrupt typed ciphertext rolls back the transaction.
        for (NativeOrderEntity row : dao.getOrders(uid)) {
            NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
        }
        for (NativeCustomerEntity row : dao.getCustomers(uid)) {
            NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
        }
        for (NativeInventoryEntity row : dao.getInventory(uid)) {
            NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
        }
    }

    private void addCompletedRecord(String uid, String key, String raw,
                                    List<NativeRecordEntity> records,
                                    List<NativeOrderEntity> orders,
                                    List<NativeCustomerEntity> customers,
                                    List<NativeInventoryEntity> inventory,
                                    MessageDigest digest, boolean allowKeyInitialization) throws Exception {
        String[] encrypted = NativePayloadCipher.encryptForStore(raw, allowKeyInitialization);
        NativeRecordEntity record = new NativeRecordEntity();
        record.uid = uid;
        record.recordKey = key;
        record.payloadJson = "";
        record.payloadIv = encrypted[0];
        record.payloadCiphertext = encrypted[1];
        record.updatedAt = System.currentTimeMillis();
        records.add(record);

        if (!isPreMigrationSideRecordKey(key)) {
            digest.update(key.getBytes(StandardCharsets.UTF_8));
            digest.update((byte) 0);
            digest.update(raw.getBytes(StandardCharsets.UTF_8));
            digest.update((byte) 0);
        }

        if ("vl_orders".equals(key)) parseOrders(uid, raw, orders, allowKeyInitialization);
        else if ("vl_customers".equals(key)) parseCustomers(uid, raw, customers, allowKeyInitialization);
        else if ("vl_inventory".equals(key)) parseInventory(uid, raw, inventory, allowKeyInitialization);
    }

    private void parseOrders(String uid, String json, List<NativeOrderEntity> output, boolean allowKeyInitialization) throws Exception {
        Set<String> seenIds = new HashSet<>();
        JSONArray array = parseArray(json);
        for (int i = 0; i < array.length(); i++) {
            JSONObject value = array.getJSONObject(i);
            NativeOrderEntity row = new NativeOrderEntity();
            row.uid = uid; NativeBusinessRecordGuard.requireUniqueId(seenIds, value.optString("id", ""), "đơn hàng", i);
            row.id = requiredId(value, i, "đơn hàng");
            row.orderCode = value.optString("orderCode", "");
            row.productName = value.optString("productName", "");
            row.totalPrice = value.optDouble("totalPrice", 0);
            row.depositAmount = value.optDouble("depositAmount", 0);
            row.remainingAmount = value.optDouble("remainingAmount", 0);
            row.status = value.optString("status", "");
            row.deliveryDate = value.optString("deliveryDate", "");
            row.createdAt = value.optString("createdAt", "");
            row.payloadJson = "";
            String[] encrypted = NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization);
            row.customerName = NativeRoomPiiProjection.summaryValue(value.optString("customerName", ""), encrypted[0], encrypted[1]);
            row.phone = NativeRoomPiiProjection.summaryValue(value.optString("phone", ""), encrypted[0], encrypted[1]);
            row.payloadIv = encrypted[0]; row.payloadCiphertext = encrypted[1];
            output.add(row);
        }
    }

    private void parseCustomers(String uid, String json, List<NativeCustomerEntity> output, boolean allowKeyInitialization) throws Exception {
        Set<String> seenIds = new HashSet<>();
        JSONArray array = parseArray(json);
        for (int i = 0; i < array.length(); i++) {
            JSONObject value = array.getJSONObject(i);
            NativeCustomerEntity row = new NativeCustomerEntity();
            row.uid = uid; NativeBusinessRecordGuard.requireUniqueId(seenIds, value.optString("id", ""), "khách hàng", i);
            row.id = requiredId(value, i, "khách hàng");
            row.totalSpent = value.optDouble("totalSpent", 0);
            row.totalDebt = value.optDouble("totalDebt", 0);
            row.orderCount = value.optInt("orderCount", 0);
            row.payloadJson = "";
            String[] encrypted = NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization);
            row.name = NativeRoomPiiProjection.summaryValue(value.optString("name", ""), encrypted[0], encrypted[1]);
            row.phone = NativeRoomPiiProjection.summaryValue(value.optString("phone", ""), encrypted[0], encrypted[1]);
            row.address = NativeRoomPiiProjection.summaryValue(value.optString("address", ""), encrypted[0], encrypted[1]);
            row.payloadIv = encrypted[0]; row.payloadCiphertext = encrypted[1];
            output.add(row);
        }
    }

    private void parseInventory(String uid, String json, List<NativeInventoryEntity> output, boolean allowKeyInitialization) throws Exception {
        Set<String> seenIds = new HashSet<>();
        JSONArray array = parseArray(json);
        for (int i = 0; i < array.length(); i++) {
            JSONObject value = array.getJSONObject(i);
            NativeInventoryEntity row = new NativeInventoryEntity();
            row.uid = uid; NativeBusinessRecordGuard.requireUniqueId(seenIds, value.optString("id", ""), "hàng kho", i);
            row.id = requiredId(value, i, "hàng kho");
            row.name = value.optString("name", "");
            row.price = value.optDouble("price", 0);
            row.stock = value.optDouble("stock", 0);
            row.createdAt = value.optString("createdAt", "");
            row.payloadJson = "";
            String[] encrypted = NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization);
            row.payloadIv = encrypted[0]; row.payloadCiphertext = encrypted[1];
            output.add(row);
        }
    }

    private JSONArray parseArray(String json) throws JSONException {
        // Native must enforce this independently of the TypeScript Capacitor bridge:
        // a direct plugin call carrying "null" must never clear a Room business table.
        NativeBusinessRecordGuard.requireArrayJsonText(json, "dữ liệu nghiệp vụ");
        return new JSONArray(json);
    }

    private String requiredId(JSONObject value, int index, String type) throws JSONException {
        String id = value.optString("id", "").trim();
        if (id.isEmpty()) throw new JSONException("Bản ghi " + type + " tại vị trí " + index + " không có ID.");
        return id;
    }

    private String checksumFromRecords(JSObject records) throws Exception {
        List<String> keys = new ArrayList<>();
        Iterator<String> iterator = records.keys();
        while (iterator.hasNext()) keys.add(iterator.next());
        Collections.sort(keys);
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        for (String key : keys) {
            digest.update(key.getBytes(StandardCharsets.UTF_8));
            digest.update((byte) 0);
            digest.update(records.optString(key, "").getBytes(StandardCharsets.UTF_8));
            digest.update((byte) 0);
        }
        return toHex(digest.digest());
    }

    private String toHex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) out.append(String.format(Locale.US, "%02x", value & 0xff));
        return out.toString();
    }

    private interface DatabaseTask { void run() throws Exception; }
}
