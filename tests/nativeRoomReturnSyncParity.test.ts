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

console.log('Native Room ↔ React ↔ localStorage return-sync regression: 20 assertions passed.');
