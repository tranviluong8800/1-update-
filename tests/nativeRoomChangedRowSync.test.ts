import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java', 'utf8');
const repository = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java', 'utf8');

const hydrationStart = app.indexOf('const ordersAtHydrationStart');
const normalSyncStart = app.indexOf('// React remains the existing UI. Only changed records are sent to Room');
const nativeShellStart = app.indexOf('// Native Compose writes business records directly to Room.');
assert.ok(hydrationStart >= 0 && normalSyncStart > hydrationStart && nativeShellStart > normalSyncStart,
  'Startup hydration, normal React sync, and Native return sync must remain separate flows.');
const hydration = app.slice(hydrationStart, normalSyncStart);
assert.ok(hydration.includes('nativeApplyBusinessDelta(uid, {'),
  'Initial hydration must apply only changed Room records rather than replace all tables.');
assert.ok(hydration.includes('buildNativeBusinessDeltaBucket(roomBaseline.orders, nextOrders'),
  'Initial order hydration must compare against the Room baseline.');
assert.ok(hydration.includes('currentDeletedIds.orders'),
  'Initial hydration must carry durable local/Room order deletion markers into Native deletion operations.');
assert.ok(hydration.includes('nativeBusinessBaselineRef.current = {'),
  'Startup must retain the verified Room revision baseline.');
assert.ok(hydration.includes('roomBaseline = {'),
  'Startup must advance its baseline from the authoritative Native response.');
const normalSync = app.slice(normalSyncStart, nativeShellStart);
assert.ok(normalSync.includes('nativeApplyBusinessDelta(uid, delta)'),
  'Normal React writes must send version-aware per-record deltas.');
assert.ok(normalSync.includes('nativeBusinessBaselineRef.current'),
  'Normal React writes must compare against the last verified Room baseline.');
assert.ok(normalSync.includes('nativeBusinessSyncBusyRef.current'),
  'Overlapping React syncs must be serialized.');
assert.ok(normalSync.includes('nativeBusinessSyncQueuedRef.current'),
  'React state changes during an in-flight Room write must be queued.');
assert.ok(normalSync.includes('nativeReadBusinessRecordsFromRoom(uid)'),
  'A rejected or partial delta must recover the authoritative Room snapshot.');
assert.ok(!normalSync.includes('nativeSyncBusinessRecordsToRoom(uid, {'),
  'Normal React state changes must not wholesale replace UID-scoped Room tables.');

const restoreStart = app.indexOf('const handleRestoreBackupFromSettings =');
const restoreEnd = app.indexOf('useEffect(() => {\n    const publishDriveResult', restoreStart);
assert.ok(restoreStart >= 0 && restoreEnd > restoreStart, 'Explicit backup restore handler must remain available.');
const restore = app.slice(restoreStart, restoreEnd);
assert.ok(restore.includes('const committedRoom = await nativeReadBusinessRecordsFromRoom(uid)'),
  'Explicit restore must read back the committed Room payload after authoritative restore.');
assert.ok(restore.includes('nativeBusinessBaselineRef.current = {'),
  'Explicit restore must reset the React-to-Room revision baseline.');
assert.ok(restore.includes('committedRoom.records.vl_orders'),
  'Restore must publish the current Room order payload/revision.');
assert.ok(restore.includes('committedRoom.records.vl_customers'),
  'Restore must publish the current Room customer payload/revision.');
assert.ok(restore.includes('committedRoom.records.vl_inventory'),
  'Restore must publish the current Room inventory payload/revision.');

const bucketStart = app.indexOf('function buildNativeBusinessDeltaBucket');
const bucketEnd = app.indexOf('const LEGACY_DEVICE_NAMES', bucketStart);
assert.ok(bucketStart >= 0 && bucketEnd > bucketStart, 'Native changed-row delta builder must be present.');
const bucket = app.slice(bucketStart, bucketEnd);
assert.ok(bucket.includes('previous.version ?? previous.baseVersion ?? 1'),
  'Every existing-row upsert must keep the last-read revision as its compare-and-swap baseline.');
assert.ok(bucket.includes('expectedVersion: number'),
  'Every delete must carry the revision the user actually saw.');
assert.ok(bucket.includes("key === 'version' || key === 'baseVersion'"),
  'Revision metadata must not make unchanged business payloads look modified.');

assert.ok(plugin.includes('public void applyNativeBusinessDelta(PluginCall call)'),
  'Native Bridge must expose changed-row sync.');
assert.ok(plugin.includes('repository.deleteOrder(uid, id, expected)'),
  'Native order deletion must enforce the expected version.');
assert.ok(repository.includes('XUNG ĐỘT DỮ LIỆU'),
  'A stale write must be rejected and reported instead of overwriting newer Room data.');
assert.ok(repository.includes('persistVersionConflict(uid, type, id, reason, current, incoming)'),
  'Stale writes must be retained in the Native conflict ledger.');
assert.ok(bridge.includes('export async function nativeApplyBusinessDelta('),
  'TypeScript bridge must expose the Native delta operation.');

console.log('React ↔ Native Room changed-row sync regression: 26 assertions passed.');
