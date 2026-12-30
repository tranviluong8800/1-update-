import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'android/app/src/main/java/com/viluong/ai/business/';
const repository = readFileSync(root + 'NativeSalesRepository.java', 'utf8');
const plugin = readFileSync(root + 'NativeDataMigrationPlugin.java', 'utf8');
const screens = readFileSync(root + 'NativeSalesScreens.kt', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');

assert.ok(repository.includes('ensureVersionBaseline(value)'), 'Native Room reads must expose a baseline revision for legacy records.');
assert.ok(repository.includes('value.put("version", 1L)'), 'Legacy Room rows must begin at a stable virtual revision one.');
assert.ok(repository.includes('value.put("baseVersion", value.optLong("version", 1L))'), 'Every returned record must carry the revision it was read from.');
assert.ok(repository.includes('applyRevisionMetadata(uid, "orders"'), 'Order writes must receive optimistic version checks.');
assert.ok(repository.includes('applyRevisionMetadata(uid, "customers"'), 'Customer writes must receive optimistic version checks.');
assert.ok(repository.includes('applyRevisionMetadata(uid, "inventory"'), 'Inventory writes must receive optimistic version checks.');
assert.ok(repository.includes('expectedVersion != currentVersion'), 'Stale record edits must be rejected instead of silently replacing newer Room data.');
assert.ok(repository.includes('persistVersionConflict(uid, type, id, reason, current, incoming)'), 'Rejected stale edits must be preserved in the Room conflict ledger.');
assert.ok(repository.includes('"base_version_mismatch"'), 'Conflict ledger must identify stale base revisions.');
assert.ok(repository.includes('incoming.put("version", nextVersion)'), 'Successful writes must advance the stored record revision.');
assert.ok(repository.includes('incoming.put("baseVersion", nextVersion)'), 'The returned/saved revision must become the next edit baseline.');
assert.ok(repository.includes('NativeDriveSyncScheduler.requestSync'), 'Versioned Room mutations must keep background Drive backup scheduling.');
assert.ok(repository.includes('assertExpectedDeleteVersion(uid, "orders", id, expectedVersion)'), 'Order deletion must compare the UI revision with current Room.');
assert.ok(repository.includes('assertExpectedDeleteVersion(uid, "customers", id, expectedVersion)'), 'Customer deletion must compare the UI revision with current Room.');
assert.ok(repository.includes('assertExpectedDeleteVersion(uid, "inventory", id, expectedVersion)'), 'Inventory deletion must compare the UI revision with current Room.');

for (const [method, repoCall] of [
  ['deleteNativeOrder', 'repository.deleteOrder(uid, id.trim(), expectedVersion == null ? -1L : expectedVersion.longValue())'],
  ['deleteNativeCustomer', 'repository.deleteCustomer(uid, id.trim(), expectedVersion == null ? -1L : expectedVersion.longValue())'],
  ['deleteNativeInventoryItem', 'repository.deleteInventory(uid, id.trim(), expectedVersion == null ? -1L : expectedVersion.longValue())'],
]) {
  const start = plugin.indexOf(`public void ${method}(PluginCall call)`);
  assert.ok(start >= 0, `Missing ${method} plugin method`);
  const end = plugin.indexOf('\\n    @PluginMethod', start);
  const body = plugin.slice(start, end < 0 ? undefined : end);
  assert.ok(body.includes('call.getLong("expectedVersion")'), `${method} must accept an expected version`);
  assert.ok(body.includes(repoCall), `${method} must forward the expected version to Room`);
}

assert.ok(plugin.includes('ensureVersionBaseline(value)'), 'Room-to-React hydration must expose baseline revisions too.');
for (const call of [
 'repo.deleteOrder(uid,orderId,order.optLong("version",1L))',
 'repo.deleteCustomer(uid,id,target.optLong("version",1L))',
 'repo.deleteInventory(uid,item.string("id"),item.optLong("version",1L))',
 'repo.deleteInventory(uid, itemId, selectedInventoryDetail.optLong("version",1L))',
]) assert.ok(screens.includes(call), `Native UI deletion must pass its displayed revision: ${call}`);

for (const fn of ['nativeDeleteOrderFromRoom','nativeDeleteCustomerFromRoom','nativeDeleteInventoryItemFromRoom']) {
 assert.ok(bridge.includes(`export async function ${fn}(uid: string, id: string, expectedVersion?: number)`), `Bridge wrapper must accept expected version: ${fn}`);
}
console.log('Native Room optimistic concurrency and delete guards: 24 assertions passed.');
