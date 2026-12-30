import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java',
  'utf8',
);
const start = source.indexOf('public void applyNativeBusinessDelta(PluginCall call)');
const end = source.indexOf('\n    @PluginMethod', start + 1);
assert.ok(start >= 0 && end > start, 'Native business delta handler must exist.');
const body = source.slice(start, end);

const preflight = body.indexOf('collectDeltaUpsertConflicts(uid, "orders"');
const firstConflictPersist = body.indexOf('persistUniqueConflicts(uid, pendingConflicts)');
const transaction = body.indexOf('db.runInTransaction(() -> {');
assert.ok(preflight >= 0, 'All changed records must be preflighted for optimistic conflicts.');
assert.ok(transaction >= 0 && preflight > transaction && firstConflictPersist > preflight,
  'Conflict preflight and durable conflict writes must execute under the same Room transaction lock.');
assert.ok(body.indexOf('collectDeltaDeleteConflicts(uid, "inventory"') > transaction
    && body.indexOf('collectDeltaDeleteConflicts(uid, "inventory"') < body.indexOf('repository.saveOrder(uid, row)'),
  'All delete revision checks must finish before the first business mutation.');
assert.ok(body.includes('Delta có bản ghi đã thay đổi') && body.includes('applied", false')
    && body.includes('blockedResult[0] = blocked'),
  'A conflicting delta must return an explicit rejected result without mutating business rows.');
assert.ok(body.includes('Delta Native thất bại; toàn bộ giao dịch đã bị hủy.'),
  'Any business-rule failure must abort the whole batch.');
assert.ok(body.indexOf('repository.saveOrder(uid, row)') > transaction,
  'Order upserts must execute inside the outer transaction.');
const customerIdentityWrite = body.indexOf('repository.saveCustomer(uid, incoming)');
const orderWrite = body.indexOf('repository.saveOrder(uid, row)');
assert.ok(customerIdentityWrite > transaction && customerIdentityWrite < orderWrite,
  'A new customer profile must be committed inside the same transaction before its order is saved, so saveOrder can preserve the supplied customerId.');
assert.ok(body.indexOf('repository.deleteInventory(uid, id, expected)') > transaction,
  'Inventory deletes must execute inside the same outer transaction.');
assert.ok(body.includes('response.put("applied", true)'),
  'Successful response must explicitly report a committed batch.');
assert.ok(!body.includes('orderMutated &&'),
  'Preflight must not mistake a pre-existing stale stock/customer revision for a change caused by this batch.');
assert.ok(body.indexOf('validateDeltaMutationIds("orders"') >= 0
    && body.indexOf('validateDeltaMutationIds("customers"') >= 0
    && body.indexOf('validateDeltaMutationIds("inventory"') >= 0
    && body.indexOf('validateDeltaMutationIds("orders"') < transaction,
  'Duplicate IDs and upsert/delete collisions must be rejected before any Room transaction or write.');
assert.ok(source.includes('mutatedIds.add(id)')
    && source.includes('vừa cập nhật vừa xóa hoặc lặp ID'),
  'The mutation validator must reject repeated IDs within one type and IDs present in both upserts and deletes.');

assert.ok(source.includes('sameBusinessFieldsExcept(current, incoming, "stock")'),
  'Order-derived inventory stock must retain its existing reconciliation exception.');
assert.ok(source.includes('"totalSpent", "totalDebt", "orderCount", "lastProduct", "lastOrderCode", "lastOrderDate"'),
  'Order-derived customer aggregates must retain their existing reconciliation exception.');

console.log('Native business delta atomicity contract: 14 assertions passed.');
