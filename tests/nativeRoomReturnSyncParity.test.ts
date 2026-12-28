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
assert.ok(repository.includes('NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization)'), 'Native CRUD snapshots must keep using DB-guarded Room payload encryption.');
assert.ok(repository.includes('appendDeletionSnapshot(uid, rawRows, "vl_orders", "vl_deleted_orders", orders, allowKeyInitialization)'), 'Native order deletions must persist a tombstone to prevent stale React rows from returning.');
assert.ok(repository.includes('appendDeletionSnapshot(uid, rawRows, "vl_customers", "vl_deleted_customers", customers, allowKeyInitialization)'), 'Native customer deletions must persist a tombstone.');
assert.ok(repository.includes('appendDeletionSnapshot(uid, rawRows, "vl_inventory", "vl_deleted_inventory", inventory, allowKeyInitialization)'), 'Native inventory deletions must persist a tombstone.');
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
const settingsSnapshotStart = settings.indexOf('internal fun requestNativeBackupSnapshot(');
const settingsSnapshotEnd = settings.indexOf('private fun parseNativeChatMessages(', settingsSnapshotStart);
assert.ok(settingsSnapshotStart >= 0 && settingsSnapshotEnd > settingsSnapshotStart, 'Native Settings must build a complete JSON backup snapshot.');
const settingsSnapshot = settings.slice(settingsSnapshotStart, settingsSnapshotEnd);
assert.ok(settingsSnapshot.includes("clearedHabitKeys: read('vl_cleared_habit_keys', [])"), 'Native JSON export must include cleared habit keys.');
assert.ok(settingsSnapshot.includes("classification: read('vl_classification_config', null)"), 'Native JSON export must include custom customer and inventory classification.');
assert.ok(settingsSnapshot.includes("learnedHabits: read('vl_learned_habits', null)"), 'Native JSON export must include learned assistant habits.');
assert.ok(settingsSnapshot.includes("calendarReminders: read('vl_calendar_reminders', null)"), 'Native JSON export must include calendar reminders.');
assert.ok(settingsSnapshot.includes('stripBackupCredentials(read(\'vl_settings\', null))'), 'Native JSON export must recursively scrub secret-shaped settings fields.');

const importStart = settings.indexOf('val openBackupLauncher = rememberLauncherForActivityResult(');
const importEnd = settings.indexOf('fun sendSettingsAction(', importStart);
assert.ok(importStart >= 0 && importEnd > importStart, 'Native JSON import must use the app document picker.');
const importFlow = settings.slice(importStart, importEnd);
assert.ok(importFlow.includes('val snapshot = JSONObject(raw)'), 'Native JSON import must parse the whole backup object.');
assert.ok(importFlow.includes('pendingRestoreJson = snapshot'), 'Native JSON import must retain all metadata fields until the user confirms.');
const confirmationStart = settings.indexOf('pendingRestoreJson?.let { snapshot ->', importStart);
assert.ok(confirmationStart > importStart, 'Native import must show a confirmation dialog before applying the backup.');
const confirmationFlow = settings.slice(confirmationStart);
assert.ok(confirmationFlow.includes('val restoreSnapshot = JSONObject(snapshot.toString())'), 'Restore confirmation must clone the complete snapshot, not only its business arrays.');
assert.ok(confirmationFlow.includes('.put("payload", restoreSnapshot)'), 'Native JSON restore must forward classification and cleared habit metadata with its business records.');



const snapshotSyncStart = migration.indexOf('public void syncLocalStorageToRoom(PluginCall call)');
const snapshotSyncEnd = migration.indexOf('public void syncRoomToLocalStorage(PluginCall call)', snapshotSyncStart);
assert.ok(snapshotSyncStart >= 0 && snapshotSyncEnd > snapshotSyncStart,
  'Native WebView snapshot sync endpoint must exist.');
const snapshotSync = migration.slice(snapshotSyncStart, snapshotSyncEnd);
const snapshotTx = snapshotSync.indexOf('db.runInTransaction(() -> {');
const snapshotConflictCheck = snapshotSync.indexOf('collectSnapshotConflicts(uid, "orders"', snapshotTx);
const snapshotConflictPersist = snapshotSync.indexOf('persistUniqueConflicts(uid, pendingConflicts)', snapshotTx);
const snapshotFirstWrite = snapshotSync.indexOf('dao.clearOrders(uid)', snapshotTx);
const snapshotTxClose = snapshotSync.indexOf('            });', snapshotConflictPersist);
const snapshotBlockedReturn = snapshotSync.indexOf('if (blockedConflicts[0] != null)', snapshotTxClose);
const snapshotBlockedResolve = snapshotSync.indexOf('call.resolve(blocked)', snapshotBlockedReturn);
const snapshotBackupSchedule = snapshotSync.indexOf('NativeDriveSyncScheduler.requestSync(getContext())', snapshotTx);
assert.ok(snapshotTx >= 0 && snapshotConflictCheck > snapshotTx
  && snapshotConflictPersist > snapshotConflictCheck && snapshotFirstWrite > snapshotConflictPersist,
  'Snapshot conflict preflight and all Room writes must share one transaction/write lock.');
assert.ok(snapshotTxClose > snapshotConflictPersist && snapshotBlockedReturn > snapshotTxClose
  && snapshotBlockedResolve > snapshotBlockedReturn,
  'A detected snapshot conflict must return only after the transaction commits its conflict ledger without business writes.');
assert.ok(snapshotBackupSchedule > snapshotBlockedResolve,
  'Drive backup must be scheduled only after an accepted snapshot transaction commits.');
assert.ok(!snapshotSync.slice(snapshotTx, snapshotTxClose).includes('call.resolve('),
  'No plugin response may be resolved while the Room transaction is open.');


console.log('Native Room ↔ React ↔ localStorage return-sync regression: 59 assertions passed.');
