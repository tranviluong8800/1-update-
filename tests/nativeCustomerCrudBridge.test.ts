import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const androidRoot = resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business');
const plugin = readFileSync(resolve(androidRoot, 'NativeDataMigrationPlugin.java'), 'utf8');
const repository = readFileSync(resolve(androidRoot, 'NativeSalesRepository.java'), 'utf8');
const bridge = readFileSync(resolve(process.cwd(), 'src/utils/capacitorBridge.ts'), 'utf8');
const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
const customerUi = readFileSync(resolve(process.cwd(), 'src/components/TabCustomers.tsx'), 'utf8');

function section(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, 'Missing source section: ' + start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, 'Missing section end: ' + end);
  return source.slice(from, to);
}

// Native customer writes are authenticated and share the same serial Room executor
// and sales repository as Native order/inventory business logic.
const saveNative = section(plugin, 'public void saveCustomerItem(', 'public void deleteCustomerItem(');
assert.ok(saveNative.includes('normalizedUid(call)'), 'Customer save must verify the Firebase session UID.');
assert.ok(saveNative.includes('runDatabaseTask(call'), 'Customer save must execute on the shared database executor.');
assert.ok(saveNative.includes('requiredId(record, 0, "khách hàng")'), 'Customer save must require a stable record ID.');
assert.ok(saveNative.includes('repository.saveCustomer(uid, record)'), 'Customer save must use the canonical NativeSalesRepository.');
assert.ok(saveNative.includes('repository.customers(uid)'), 'Customer save must read back the authoritative Room row.');
assert.ok(saveNative.includes('response.put("record", saved)'), 'Bridge response must include recalculated Room customer values.');

const deleteNative = section(plugin, 'public void deleteCustomerItem(', 'public void saveInventoryItem(');
assert.ok(deleteNative.includes('normalizedUid(call)'), 'Customer delete must verify the Firebase session UID.');
assert.ok(deleteNative.includes('runDatabaseTask(call'), 'Customer delete must use the shared database executor.');
assert.ok(deleteNative.includes('repository.customers(uid)'), 'Customer delete must verify that the row exists.');
assert.ok(deleteNative.includes('repository.deleteCustomer(uid, safeId)'), 'Customer delete must use the order-link protection rule.');
assert.ok(deleteNative.includes('response.put("deleted", exists)'), 'Customer delete must report the actual result.');

const saveRepository = section(repository, 'public synchronized void saveCustomer(', 'public synchronized void deleteCustomer(');
assert.ok(saveRepository.includes('hasRealCustomerPhone(newPhone)'), 'Native customer save must retain duplicate real-phone protection.');
assert.ok(saveRepository.includes('addCustomerPhoneAlias(saved, previousPhone)'), 'Native customer save must preserve the previous phone as an alias.');
assert.ok(saveRepository.includes('recalculateCustomer(customers, orders, saved, false)'), 'Native customer save must recalculate order totals, debt and order count.');
assert.ok(saveRepository.includes('persist(uid, orders, customers, inventory(uid))'), 'Customer aggregates and snapshots must commit transactionally.');

const deleteRepository = section(repository, 'public synchronized void deleteCustomer(', 'public synchronized void saveInventory(');
assert.ok(deleteRepository.includes('orderCustomerId'), 'Native customer delete must inspect stable order/customer links.');
assert.ok(deleteRepository.includes('legacyContactLink'), 'Native customer delete must inspect legacy phone/name links too.');
assert.ok(deleteRepository.includes('throw new IllegalStateException'), 'Native customer delete must refuse a delete that could orphan order history.');
assert.ok(deleteRepository.includes('persist(uid, orders, customers, inventory(uid))'), 'Successful customer delete must persist the complete Room business snapshot.');

// The React bridge exposes explicit Native methods and fails closed on Android
// when the expected plugin API is missing.
const contract = section(bridge, 'interface NativeDataMigrationPlugin {', 'export async function nativeConsumePendingNativeShellTab');
assert.ok(contract.includes('saveCustomerItem:'), 'Capacitor interface must expose customer save.');
assert.ok(contract.includes('deleteCustomerItem:'), 'Capacitor interface must expose customer delete.');
const saveWrapper = section(bridge, 'export async function nativeSaveCustomerItem(', 'export async function nativeDeleteCustomerItem(');
assert.ok(saveWrapper.includes('NativeDataMigration.saveCustomerItem'), 'Customer save wrapper must call the native method.');
assert.ok(saveWrapper.includes('throw new Error'), 'Missing native customer save must not silently fall back on Android.');
assert.ok(saveWrapper.includes('return result.record'), 'Customer save wrapper must return the authoritative Room row.');
const deleteWrapper = section(bridge, 'export async function nativeDeleteCustomerItem(', 'export async function nativeSaveInventoryItem(');
assert.ok(deleteWrapper.includes('NativeDataMigration.deleteCustomerItem'), 'Customer delete wrapper must call the native method.');
assert.ok(deleteWrapper.includes('throw new Error'), 'Missing native customer delete must fail closed.');

// App uses native Room before publishing changes to React, and only after all
// three business collections have completed the UID-scoped hydration.
const customerRoute = section(app, '<TabCustomers', 'onSyncCustomerCalendar={async (customer, options) => {');
const deleteHandler = section(customerRoute, 'onDeleteCustomer={async (customer) => {', 'onUpdateCustomer={async (customerId, updates) => {');
assert.ok(deleteHandler.includes('!businessHydrationReady'), 'Customer delete must wait for the complete Room snapshot.');
assert.ok(deleteHandler.includes('await nativeDeleteCustomerItem(uid, targetCustomer.id)'), 'Customer delete must pass through Room first on Android.');
assert.ok(deleteHandler.indexOf('await nativeDeleteCustomerItem') < deleteHandler.indexOf('persistBusinessDeletionMarker'), 'Local deletion marker must be written only after Native confirms deletion.');
assert.ok(deleteHandler.includes('await nativeSaveCustomerItem(uid, targetCustomer)'), 'Failed local marker storage must roll back the just-deleted Room customer.');
assert.ok(deleteHandler.includes("title: 'Chưa xóa khách hàng'"), 'Customer delete failures must keep the record and report failure.');

const updateHandler = section(customerRoute, 'onUpdateCustomer={async (customerId, updates) => {', 'onSpeakAction={speakAction}');
assert.ok(updateHandler.includes('!businessHydrationReady'), 'Customer edits must wait for the complete Room snapshot.');
assert.ok(updateHandler.includes('await nativeSaveCustomerItem(uid, updatedCustomer)'), 'Customer edits must commit through Room before updating React.');
assert.ok(updateHandler.indexOf('await nativeSaveCustomerItem') < updateHandler.indexOf('setCustomers('), 'React must not publish an edit before Room confirms it.');
assert.ok(updateHandler.includes('normalizeCustomerRecords([saved as unknown as Customer])'), 'React must consume the customer values recalculated by Native Room.');

// The original React customer edit form and confirmation dialog remain in place;
// only the callbacks wait for the asynchronous Native result.
assert.ok(customerUi.includes('Promise<boolean | void>'), 'Customer callbacks must accept asynchronous completion.');
const saveForm = section(customerUi, 'const saveCustomerEdit = async (customerId: string): Promise<boolean> => {', 'useEffect(() => {');
assert.ok(saveForm.includes('await onUpdateCustomer('), 'The existing edit form must await Native customer save.');
assert.ok(saveForm.includes('if (updated === false) return false;'), 'A rejected Native save must leave the edit form open.');
const deleteConfirm = section(customerUi, 'const deleted = await onDeleteCustomer?.(targetCustomer);', 'setConfirmDeleteCustomerId(null);');
assert.ok(deleteConfirm.includes('if (deleted === false) return;'), 'A rejected Native delete must leave the confirmation dialog open.');
assert.ok(customerUi.includes('Sửa thông tin khách hàng'), 'Original React customer edit UI must remain.');
assert.ok(customerUi.includes('Xác nhận xóa'), 'Original React customer delete UI must remain.');
assert.ok(customerUi.includes('customer-detail'), 'Original customer detail layout must remain.');

console.log('Native-first React customer CRUD bridge: all assertions passed.');
