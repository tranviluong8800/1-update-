import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java',
  'utf8',
);
const start = plugin.indexOf('public void resolveDataConflict(PluginCall call)');
const end = plugin.indexOf('private String nativeDeviceId()', start);
assert.ok(start >= 0 && end > start, 'Native conflict resolution endpoint must exist.');
const body = plugin.slice(start, end);
const txStart = body.indexOf('db.runInTransaction(() -> {');
const conflictRead = body.indexOf('readRawArrayRecord(uid, "vl_data_conflicts")', txStart);
const repositorySave = body.indexOf('repository.saveOrder(uid, incoming)', txStart);
const ledgerWrite = body.indexOf('upsertRawRecord(uid, "vl_data_conflicts", conflicts.toString())', txStart);
const txClose = body.indexOf('});', ledgerWrite);
assert.ok(txStart >= 0 && conflictRead > txStart,
  'Conflict ledger must be read inside the same Room transaction as resolution.');
assert.ok(repositorySave > conflictRead && ledgerWrite > repositorySave && txClose > ledgerWrite,
  'Accepted data and resolved conflict ledger must commit in one Room transaction.');
assert.ok(body.includes('incoming.put("baseVersion", currentVersion)')
  && body.includes('incoming.remove("version")'),
  'Accepted incoming data must use the latest Room revision as its repository baseline.');
assert.ok(body.includes('repository.saveOrder(uid, incoming)')
  && body.includes('repository.saveCustomer(uid, incoming)')
  && body.includes('repository.saveInventory(uid, incoming)'),
  'Each accepted conflict must use the normal Native CRUD business rules for its entity type.');
assert.ok(!body.includes('upsertTypedRow(uid, type, incoming)'),
  'Conflict acceptance must not bypass stock/debt/customer aggregate recalculation.');
assert.ok(body.indexOf('NativeDriveSyncScheduler.requestSync(getContext())') > txClose,
  'Drive backup must be requested only after the conflict resolution transaction commits.');
assert.ok(body.includes('if (!found) throw new IllegalArgumentException'),
  'Unknown conflict IDs must never be reported as resolved.');

console.log('Native multi-device conflict resolution: 8 assertions passed.');
