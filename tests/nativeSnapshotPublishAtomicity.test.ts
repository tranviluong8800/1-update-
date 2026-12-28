import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java',
), 'utf8');

const start = source.indexOf('private JSObject finishSnapshot(String uid)');
assert.notEqual(start, -1, 'finishSnapshot must exist');
const end = source.indexOf('\n    private ', start + 1);
assert.notEqual(end, -1, 'finishSnapshot end marker must exist');
const body = source.slice(start, end);

const transaction = body.indexOf('db.runInTransaction(() -> {');
assert.ok(transaction >= 0, 'Snapshot publication must remain transactional');
const guard = body.indexOf('assertRoomHasNoPublishedData(uid);', transaction);
const firstClear = body.indexOf('dao.clearRecords(uid)', transaction);
assert.ok(guard > transaction, 'Published-data guard must run inside the write transaction');
assert.ok(firstClear > guard, 'Guard must run before the first table clear');
assert.ok(body.indexOf('assertRoomHasNoPublishedData(uid);') < transaction,
  'Keep the early preflight guard before expensive staging assembly');
assert.ok(body.includes('dao.clearOrders(uid); dao.insertOrders(orders);'),
  'Atomic publication must still replace orders together');
assert.ok(body.includes('dao.clearCustomers(uid); dao.insertCustomers(customers);'),
  'Atomic publication must still replace customers together');
assert.ok(body.includes('dao.clearInventory(uid); dao.insertInventory(inventory);'),
  'Atomic publication must still replace inventory together');
assert.ok(body.indexOf('dao.saveMigrationState(state)') > firstClear,
  'Migration state must publish in the same transaction as business rows');
assert.ok(body.indexOf('dao.clearStaging(uid)') > firstClear,
  'Staging must clear only after all validated data has been published');


const appendStart = source.indexOf('public void appendLegacySnapshot(PluginCall call)');
const appendEnd = source.indexOf('\n    @PluginMethod', appendStart + 1);
assert.ok(appendStart >= 0 && appendEnd > appendStart,
  'Legacy chunk append endpoint must exist');
const appendBody = source.slice(appendStart, appendEnd);
assert.ok(appendBody.includes('assertRoomHasNoPublishedData(uid)'),
  'Chunk append must refuse to stage legacy data after Room has published business records');

console.log('Native snapshot publication race guard: 11 assertions passed.');
