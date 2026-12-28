import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java',
  'utf8',
);
const repository = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java',
  'utf8',
);
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');

const nativeMethods = [
  ['getNativeBusinessSnapshot', 'repository.orders(uid)', 'repository.customers(uid)', 'repository.inventory(uid)'],
  ['saveNativeOrder', 'repository.saveOrder(uid, order)', 'findNativeSalesRecord(repository.orders(uid)'],
  ['recordNativeOrderPayment', 'repository.recordPayment(uid, orderId.trim()', 'receipt.toString()'],
  ['deleteNativeOrder', 'repository.deleteOrder(uid, id.trim(), expectedVersion == null ? -1L : expectedVersion.longValue())'],
  ['saveNativeCustomer', 'repository.saveCustomer(uid, customer)', 'repository.customers(uid)'],
  ['deleteNativeCustomer', 'repository.deleteCustomer(uid, id.trim(), expectedVersion == null ? -1L : expectedVersion.longValue())'],
  ['saveNativeInventoryItem', 'repository.saveInventory(uid, item)', 'repository.inventory(uid)'],
  ['deleteNativeInventoryItem', 'repository.deleteInventory(uid, id.trim(), expectedVersion == null ? -1L : expectedVersion.longValue())'],
] as const;

for (const [method, ...required] of nativeMethods) {
  const signature = `public void ${method}(PluginCall call)`;
  const start = plugin.indexOf(signature);
  assert.ok(start >= 0, `Missing Native Capacitor endpoint: ${method}`);
  const end = plugin.indexOf('\n    @PluginMethod', start + signature.length);
  const body = plugin.slice(start, end < 0 ? undefined : end);
  assert.ok(body.includes('normalizedUid(call)'), `${method} must validate UID against native FirebaseAuth`);
  assert.ok(body.includes('runDatabaseTask(call'), `${method} must use the serialized Room executor`);
  for (const token of required) assert.ok(body.includes(token), `${method} must delegate to NativeSalesRepository: ${token}`);
}

for (const method of nativeMethods.map(([name]) => name)) {
  assert.ok(bridge.includes(`${method}: (`), `Capacitor TypeScript contract must expose ${method}`);
  assert.ok(bridge.includes(`NativeDataMigration.${method}(`), `Typed bridge must call ${method}`);
}
for (const fn of [
  'nativeGetBusinessSnapshotFromRoom',
  'nativeSaveOrderToRoom',
  'nativeRecordOrderPaymentInRoom',
  'nativeDeleteOrderFromRoom',
  'nativeSaveCustomerToRoom',
  'nativeDeleteCustomerFromRoom',
  'nativeSaveInventoryItemToRoom',
  'nativeDeleteInventoryItemFromRoom',
]) {
  assert.ok(bridge.includes(`export async function ${fn}(`), `Missing public Native bridge wrapper: ${fn}`);
}

assert.ok(repository.includes('adjustStock(inventory, oldInventoryId, oldQuantity)'),
  'Native order edits must return previously deducted stock before reapplying the new order.');
assert.ok(repository.includes('recalculateCustomer(customers, orders, order, true)'),
  'Native order saves must recalculate linked customer totals.');
assert.ok(repository.includes('NativeDriveSyncScheduler.requestSync'),
  'Native sales writes must enqueue a Room-based Drive backup.');

console.log('Native sales CRUD Capacitor bridge contract: 24 assertions passed.');
