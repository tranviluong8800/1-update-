import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java','utf8');
const repository = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java','utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts','utf8');

const start = plugin.indexOf('public void applyNativeBusinessDelta(PluginCall call)');
const end = plugin.indexOf('public void getLegacySnapshotStatus(PluginCall call)',start);
assert.ok(start>=0 && end>start,'Native delta endpoint must exist before legacy migration APIs');
const body = plugin.slice(start,end);
assert.ok(body.includes('normalizedUid(call)'),'Delta writes must match current native Firebase UID');
assert.ok(body.includes('runDatabaseTask(call'),'Delta operations must run through Room serialized executor');
assert.ok(body.includes('repository.saveOrder(uid, row)'),'Order updates must use native business rules');
assert.ok(body.includes('repository.deleteOrder(uid, id, expected)'),'Order deletes must use optimistic version');
assert.ok(body.includes('repository.saveCustomer(uid, row)'),'Customer-only changes must use Native repository');
assert.ok(body.includes('repository.saveInventory(uid, row)'),'Inventory-only changes must use Native repository');
assert.ok(body.includes('repository.deleteCustomer(uid, id, expected)'),'Customer deletes must use optimistic version');
assert.ok(body.includes('repository.deleteInventory(uid, id, expected)'),'Inventory deletes must use optimistic version');
assert.ok(body.indexOf('repository.saveCustomer(uid, incoming)') < body.indexOf('repository.saveOrder(uid, row)'),
 'Customer identities must be present in Room before their new orders are saved; the repository then recalculates order-derived customer totals from the committed order set.');
assert.ok(body.includes('"totalSpent", "totalDebt", "orderCount", "lastProduct", "lastOrderCode", "lastOrderDate"'),
 'Native delta must preserve order-derived customer aggregates');
assert.ok(body.includes('sameBusinessFieldsExcept(current, incoming, "stock")'),
 'Native order stock adjustments must not be overwritten by the React snapshot');
assert.ok(body.includes('new JSONArray(repository.orders(uid))') && body.includes('new JSONArray(repository.customers(uid))') && body.includes('new JSONArray(repository.inventory(uid))'),
 'Delta response must return the authoritative Room snapshot');
assert.ok(repository.includes('applyRevisionMetadata(uid, "orders"') && repository.includes('applyRevisionMetadata(uid, "customers"') && repository.includes('applyRevisionMetadata(uid, "inventory"'),
 'All per-row writes must use optimistic revision checks');
assert.ok(bridge.includes('applyNativeBusinessDelta: (options:') && bridge.includes('NativeDataMigration.applyNativeBusinessDelta('),
 'Typed Capacitor bridge must expose the delta endpoint');
assert.ok(bridge.includes('export async function nativeApplyBusinessDelta('),
 'React must use a public wrapper, not directly invoke plugin internals');
console.log('Native Room changed-row delta contract: 16 assertions passed.');
