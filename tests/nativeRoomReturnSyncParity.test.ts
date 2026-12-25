import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const repository = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java',
  'utf8',
);
const migration = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java',
  'utf8',
);
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const overlay = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeShellOverlayHost.kt',
  'utf8',
);

for (const key of ['vl_orders', 'vl_customers', 'vl_inventory']) {
  assert.ok(repository.includes('"'+key+'"'), 'Native mutations must republish the ' + key + ' snapshot.');
}
assert.ok(repository.includes('NativePayloadCipher.encrypt(value.toString())'), 'Native CRUD snapshots must keep using the existing encrypted Room payload path.');
assert.ok(repository.includes('appendDeletionSnapshot(uid, rawRows, "vl_orders", "vl_deleted_orders", orders)'), 'Native order deletions must persist a tombstone to prevent stale React rows from returning.');
assert.ok(repository.includes('appendDeletionSnapshot(uid, rawRows, "vl_customers", "vl_deleted_customers", customers)'), 'Native customer deletions must persist a tombstone.');
assert.ok(repository.includes('appendDeletionSnapshot(uid, rawRows, "vl_inventory", "vl_deleted_inventory", inventory)'), 'Native inventory deletions must persist a tombstone.');
assert.ok(repository.includes('db.runInTransaction(() ->'), 'Typed Room rows and raw snapshots must be committed transactionally.');

assert.ok(migration.includes('public void syncRoomToLocalStorage(PluginCall call)'), 'Native bridge must expose Room-to-WebView readback.');
assert.ok(migration.includes('response.put("businessDeletedIds", deletedIds)'), 'Room readback must return durable deletion markers with the records.');
assert.ok(migration.includes('readTypedRows(uid, "orders")'), 'Room readback must decrypt current orders.');
assert.ok(migration.includes('readTypedRows(uid, "customers")'), 'Room readback must decrypt current customers.');
assert.ok(migration.includes('readTypedRows(uid, "inventory")'), 'Room readback must decrypt current inventory.');
assert.ok(bridge.includes('NativeDataMigration.syncRoomToLocalStorage({ uid: normalizedUid })'), 'TypeScript bridge must call the Native Room readback API.');

assert.ok(overlay.includes("window.dispatchEvent(new Event('vl:native-business-data-refresh'))"), 'Closing Native Shell must request React refresh from Room.');
assert.ok(app.includes("window.addEventListener('vl:native-business-data-refresh', refreshFromNativeRoom)"), 'React App must subscribe to Native Shell return.');
assert.ok(app.includes('nativeReadBusinessRecordsFromRoom(uid)'), 'React must read the current Room snapshot after Native CRUD.');
assert.ok(app.includes('nativeSyncBusinessRecordsToRoom(uid, {'), 'Merged React/Room state must be written back to Room after reconciliation.');
for (const key of ['vl_orders', 'vl_customers', 'vl_inventory']) {
  assert.ok(app.includes("saveStorageSafe('" + key + "', next"), 'React must persist the reconciled ' + key + ' array to localStorage.');
}
assert.ok(app.includes('clearBusinessDeletionMarkers(uid)'), 'Deletion markers must only be cleared after successful reconciliation.');
assert.ok(app.includes("window.addEventListener('vl:native-shell-open', handleNativeShellOpen)"), 'React must capture a baseline before Native takes ownership.');
const restoreStart = app.indexOf('const handleRestoreBackupFromSettings =');
const backupStart = app.indexOf('const handleRunSmartBackup =', restoreStart);
assert.ok(restoreStart >= 0 && backupStart > restoreStart, 'Native Settings restore and smart-backup handlers must exist.');
const restore = app.slice(restoreStart, backupStart);
assert.ok(restore.includes('nativeReadBusinessRecordsFromRoom(uid)'), 'JSON/Drive restore must read the existing Room state before reconciling partial backup arrays.');
assert.ok(restore.includes('room.businessDeletedIds?.orders'), 'Restore must include Room deletion tombstones.');
assert.ok(restore.includes('nativeSyncBusinessRecordsToRoom(uid, {'), 'Restore must commit the merged result back to Room.');
assert.ok(restore.includes('}, true);'), 'Restore must replace the complete UID-scoped Room snapshot transactionally.');
assert.ok(restore.indexOf('if (!synced)') < restore.indexOf('overwriteLocalDatabase(mergedSnapshot)'), 'Restore must reject a failed Room write before changing localStorage.');
assert.ok(restore.includes('clearBusinessDeletionMarkers(uid)'), 'Restore must clear local deletion markers only after the Room/local commit.');

const smartBackup = app.slice(backupStart, app.indexOf('  // Part 4: Daily 23:00 Automatic Backup Scheduler', backupStart));
assert.ok(smartBackup.includes('if (nativeShellSessionBaselineRef.current)'), 'Smart backup must detect when Native Compose still owns the live business UI.');
assert.ok(smartBackup.includes('const room = await nativeReadBusinessRecordsFromRoom(uid)'), 'Smart backup from Native Settings must read the latest Room snapshot.');
assert.ok(smartBackup.includes('deletionSets(room.businessDeletedIds)'), 'Smart backup must exclude Room deletion tombstones.');
assert.ok(smartBackup.includes('room.records.vl_orders'), 'Smart backup must take orders from Room while Native Shell is open.');
assert.ok(smartBackup.includes('room.records.vl_customers'), 'Smart backup must take customers from Room while Native Shell is open.');
assert.ok(smartBackup.includes('room.records.vl_inventory'), 'Smart backup must take inventory from Room while Native Shell is open.');
assert.ok(smartBackup.includes('snapshot: backupSnapshot'), 'Google Drive backup must receive the reconciled point-in-time Room snapshot.');
assert.ok(!smartBackup.includes('nativeSyncBusinessRecordsToRoom(uid, {'), 'Smart backup must not write an older merged snapshot back over live Room edits.');

const settings = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const nativeExportStart = settings.indexOf('fun exportJsonBackup()');
const nativeExportEnd = settings.indexOf('\n    fun saveServiceKeys()', nativeExportStart);
const nativeExport = settings.slice(nativeExportStart, nativeExportEnd < 0 ? undefined : nativeExportEnd);
assert.ok(nativeExport.includes('backupRepository.orders(uid)'), 'Native JSON export must read orders from Room.');
assert.ok(nativeExport.includes('backupRepository.customers(uid)'), 'Native JSON export must read customers from Room.');
assert.ok(nativeExport.includes('backupRepository.inventory(uid)'), 'Native JSON export must read inventory from Room.');
assert.ok(nativeExport.includes('snapshot.put("orders", toJsonArray(roomOrders))'), 'Native JSON export must replace stale WebView order data with Room data.');
assert.ok(nativeExport.includes('snapshot.put("customers", toJsonArray(roomCustomers))'), 'Native JSON export must replace stale WebView customer data with Room data.');
assert.ok(nativeExport.includes('snapshot.put("inventory", toJsonArray(roomInventory))'), 'Native JSON export must replace stale WebView inventory data with Room data.');


console.log('Native Room ↔ React ↔ localStorage return-sync regression: 42 assertions passed.');
