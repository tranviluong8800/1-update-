import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const pluginPath = resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java',
);
const daoPath = resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/NativeMigrationDao.java',
);
const plugin = readFileSync(pluginPath, 'utf8');
const dao = readFileSync(daoPath, 'utf8');

let assertions = 0;
function check(condition: boolean, label: string): void {
  assert.ok(condition, label);
  assertions += 1;
}

function methodBody(signature: string): string {
  const start = plugin.indexOf(signature);
  assert.notEqual(start, -1, `Missing Native migration method: ${signature}`);
  const next = plugin.indexOf('\n    private ', start + signature.length);
  return plugin.slice(start, next < 0 ? plugin.length : next);
}

const parserContracts = [
  {
    name: 'orders',
    signature: 'private void parseOrders(',
    guard: 'NativeBusinessRecordGuard.requireUniqueId(seenIds, value.optString("id", ""), "đơn hàng", i);',
  },
  {
    name: 'customers',
    signature: 'private void parseCustomers(',
    guard: 'NativeBusinessRecordGuard.requireUniqueId(seenIds, value.optString("id", ""), "khách hàng", i);',
  },
  {
    name: 'inventory',
    signature: 'private void parseInventory(',
    guard: 'NativeBusinessRecordGuard.requireUniqueId(seenIds, value.optString("id", ""), "hàng kho", i);',
  },
];

for (const parserContract of parserContracts) {
  const body = methodBody(parserContract.signature);
  const guardPosition = body.indexOf(parserContract.guard);
  const addPosition = body.indexOf('output.add(row)');
  check(body.includes('Set<String> seenIds = new HashSet<>();'),
    `${parserContract.name} parser must create a fresh per-table ID set`);
  check(guardPosition >= 0,
    `${parserContract.name} parser must reject duplicate and malformed IDs`);
  check(addPosition >= 0 && guardPosition < addPosition,
    `${parserContract.name} ID validation must occur before adding a Room entity`);
}

// The legacy snapshot builder must send each completed array through the guarded parsers.
const completedRecord = methodBody('private void addCompletedRecord(');
for (const key of ['vl_orders', 'vl_customers', 'vl_inventory']) {
  check(completedRecord.includes(key),
    `Legacy snapshot dispatch must retain the ${key} data key`);
}
for (const parser of ['parseOrders(uid, raw, orders, allowKeyInitialization)', 'parseCustomers(uid, raw, customers, allowKeyInitialization)', 'parseInventory(uid, raw, inventory, allowKeyInitialization)']) {
  check(completedRecord.includes(parser),
    `Legacy snapshot must validate through ${parser}`);
}

// Full React/backup sync must validate all three payloads before opening the Room transaction.
const syncBody = methodBody('public void syncLocalStorageToRoom(');
const transactionPosition = syncBody.indexOf('db.runInTransaction(');
check(transactionPosition >= 0, 'Full sync must retain its Room transaction');
for (const parser of ['parseOrders(uid, ordersJson, orders, allowKeyInitialization)', 'parseCustomers(uid, customersJson, customers, allowKeyInitialization)', 'parseInventory(uid, inventoryJson, inventory, allowKeyInitialization)']) {
  const parserPosition = syncBody.indexOf(parser);
  check(parserPosition >= 0 && parserPosition < transactionPosition,
    `Full sync must run ${parser} before the Room write transaction`);
}

// Document the reason these pre-insert checks are required: the DAO uses REPLACE.
check(dao.includes('@Insert(onConflict = OnConflictStrategy.REPLACE) void insertOrders('),
  'Order inserts still use REPLACE and must be guarded before writing');
check(dao.includes('@Insert(onConflict = OnConflictStrategy.REPLACE) void insertCustomers('),
  'Customer inserts still use REPLACE and must be guarded before writing');
check(dao.includes('@Insert(onConflict = OnConflictStrategy.REPLACE) void insertInventory('),
  'Inventory inserts still use REPLACE and must be guarded before writing');

console.log(`Native Room duplicate-ID guard wiring: ${assertions} assertions passed.`);
