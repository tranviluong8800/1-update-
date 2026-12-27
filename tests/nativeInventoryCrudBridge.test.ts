import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business');
const plugin = readFileSync(resolve(root, 'NativeDataMigrationPlugin.java'), 'utf8');
const repository = readFileSync(resolve(root, 'NativeSalesRepository.java'), 'utf8');
const bridge = readFileSync(resolve(process.cwd(), 'src/utils/capacitorBridge.ts'), 'utf8');
const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
const inventoryUi = readFileSync(resolve(process.cwd(), 'src/components/TabInventory.tsx'), 'utf8');

function section(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, 'Missing source section: ' + start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, 'Missing section end: ' + end);
  return source.slice(from, to);
}

// Native plugin must authenticate the Firebase UID and execute the repository on
// the shared Room executor, rather than writing a parallel/raw table directly.
const saveNative = section(plugin, 'public void saveInventoryItem(', 'public void deleteInventoryItem(');
assert.ok(saveNative.includes('normalizedUid(call)'), 'Inventory save must use the authenticated Firebase UID.');
assert.ok(saveNative.includes('runDatabaseTask(call'), 'Inventory save must run off the UI thread on the shared database executor.');
assert.ok(saveNative.includes('requiredId(record, 0, "máy trong kho")'), 'Inventory save must reject records without a stable ID.');
assert.ok(saveNative.includes('new NativeSalesRepository(database()).saveInventory(uid, record)'), 'Inventory save must use the production Room sales repository.');
assert.ok(saveNative.includes('response.put("saved", true)'), 'Inventory save must report success only after the Room operation returns.');

const deleteNative = section(plugin, 'public void deleteInventoryItem(', 'public void syncLocalStorageToRoom(');
assert.ok(deleteNative.includes('normalizedUid(call)'), 'Inventory delete must use the authenticated Firebase UID.');
assert.ok(deleteNative.includes('runDatabaseTask(call'), 'Inventory delete must run on the shared database executor.');
assert.ok(deleteNative.includes('repository.inventory(uid)'), 'Inventory delete must verify the selected row exists.');
assert.ok(deleteNative.includes('repository.deleteInventory(uid, safeId)'), 'Inventory delete must use the repository link-protection rules.');
assert.ok(deleteNative.includes('response.put("deleted", exists)'), 'Inventory delete must return the actual delete result.');

const saveRepository = section(repository, 'public synchronized void saveInventory(', 'public synchronized void deleteInventory(');
assert.ok(saveRepository.includes('required(item, "id")'), 'Room inventory updates must require a stable ID.');
assert.ok(saveRepository.includes('persist(uid, orders(uid), customers(uid), inventory)'), 'Inventory saves must commit the typed and generic Room snapshots together.');

const deleteRepository = section(repository, 'public synchronized void deleteInventory(', 'private JSONObject findInventoryForOrder(');
assert.ok(deleteRepository.includes('id.equals(linkedInventoryId) || linkedByLegacyName'), 'Inventory delete must detect both stable-ID and legacy name-linked orders.');
assert.ok(deleteRepository.includes('throw new IllegalStateException'), 'Inventory delete must refuse removal while any order references the machine.');
assert.ok(deleteRepository.includes('persist(uid, orders, customers(uid), inventory)'), 'Successful inventory deletion must update Room snapshots transactionally.');

// Capacitor contract and exported helpers must be wired to the exact native methods.
const migrationContract = section(bridge, 'interface NativeDataMigrationPlugin {', 'export async function nativeConsumePendingNativeShellTab');
assert.ok(migrationContract.includes('saveInventoryItem:'), 'Bridge contract must expose native inventory save.');
assert.ok(migrationContract.includes('deleteInventoryItem:'), 'Bridge contract must expose native inventory delete.');
const saveWrapper = section(bridge, 'export async function nativeSaveInventoryItem(', 'export async function nativeDeleteInventoryItem(');
assert.ok(saveWrapper.includes('isNativeAndroid()') && saveWrapper.includes('NativeDataMigration.saveInventoryItem'), 'Save wrapper must call Native Room only on Android.');
assert.ok(saveWrapper.includes('throw new Error'), 'A missing native save plugin must fail closed instead of silently claiming success.');
const deleteWrapper = section(bridge, 'export async function nativeDeleteInventoryItem(', 'export async function nativeSyncBusinessRecordsToRoom(');
assert.ok(deleteWrapper.includes('NativeDataMigration.deleteInventoryItem'), 'Delete wrapper must call the Native Room delete method.');
assert.ok(deleteWrapper.includes('throw new Error'), 'A missing native delete plugin must fail closed.');

// React remains the UI. Android writes must finish in Room before React publishes
// the corresponding state mutation. The existing form, detail and confirmation UI
// are retained; only their callbacks are allowed to be asynchronous.
const inventoryRoute = section(app, "{salesSection === 'inventory' && (", "{salesSection === 'customers' && (");
const addHandler = section(inventoryRoute, 'onAddItem={async (item) => {', 'onUpdateItem={async (id, item) => {');
assert.ok(addHandler.includes('await nativeSaveInventoryItem(uid, createdItem)'), 'New inventory rows must be saved to Room before publishing React state.');
assert.ok(addHandler.indexOf('await nativeSaveInventoryItem') < addHandler.indexOf('setInventory('), 'React must not show a saved row before the Room write succeeds.');
assert.ok(addHandler.includes('!businessHydrationReady') && addHandler.indexOf('!businessHydrationReady') < addHandler.indexOf('await nativeSaveInventoryItem'), 'Inventory creation must be blocked until the full Room snapshot is hydrated.');
const updateHandler = section(inventoryRoute, 'onUpdateItem={async (id, item) => {', 'onDeleteItem={async (id) => {');
assert.ok(updateHandler.includes('await nativeSaveInventoryItem(uid, updatedItem)'), 'Inventory edits must be saved to Room before React state changes.');
assert.ok(updateHandler.indexOf('await nativeSaveInventoryItem') < updateHandler.indexOf('setInventory('), 'React must not publish an inventory edit before Room confirms it.');
assert.ok(updateHandler.includes('!businessHydrationReady') && updateHandler.indexOf('!businessHydrationReady') < updateHandler.indexOf('await nativeSaveInventoryItem'), 'Inventory edits must be blocked until the full Room snapshot is hydrated.');
const deleteHandler = section(inventoryRoute, 'onDeleteItem={async (id) => {', 'onQuickCreateOrder=');
assert.ok(deleteHandler.includes('await nativeDeleteInventoryItem(uid, id)'), 'Android deletion must be executed through Native Room.');
assert.ok(deleteHandler.indexOf('await nativeDeleteInventoryItem') < deleteHandler.indexOf('persistBusinessDeletionMarker'), 'The local deletion marker is written only after Native Room accepts the delete.');
assert.ok(deleteHandler.includes('!businessHydrationReady') && deleteHandler.indexOf('!businessHydrationReady') < deleteHandler.indexOf('await nativeDeleteInventoryItem'), 'Inventory deletion must be blocked until the full Room snapshot is hydrated.');
assert.ok(deleteHandler.includes('await nativeSaveInventoryItem(uid, targetItem)'), 'Failed local tombstone persistence must restore the just-deleted Room row.');
assert.ok(deleteHandler.includes("title: 'Chưa xóa máy'") && deleteHandler.includes('return false;'), 'Rejected or rolled-back deletion must not close the React confirmation as a success.');

assert.ok(inventoryUi.includes('Promise<void | boolean>'), 'Inventory React callbacks must support Native asynchronous completion.');
const submit = section(inventoryUi, 'const handleSubmit = async (e: React.FormEvent) => {', 'const filtered = inventory.filter(');
assert.ok(submit.includes('await onUpdateItem(') && submit.includes('await onAddItem('), 'Original inventory form must await Native-first writes.');
assert.ok(submit.includes('if (saveResult === false) return;'), 'Failed Native writes must keep the form open and preserve user input.');
const deleteUi = section(inventoryUi, 'const deleted = await onDeleteItem(target.id);', 'setConfirmDeleteItemId(null);');
assert.ok(deleteUi.includes('if (deleted === false) return;'), 'Delete confirmation must remain open when the Native operation fails.');

// UI styling and the original Vietnamese labels remain in this React component.
for (const marker of [
  'Kho máy (',
  'Tên máy / Model',
  'Giá bán (VNĐ)',
  'Xác nhận xóa',
  'vl-inventory-detail-overlay',
]) {
  assert.ok(inventoryUi.includes(marker), 'Original React inventory UI marker must remain: ' + marker);
}

console.log('Native-first React inventory CRUD bridge: all assertions passed.');
