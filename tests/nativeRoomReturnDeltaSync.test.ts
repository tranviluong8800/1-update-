import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const start = app.indexOf('const refreshFromNativeRoom = async () => {');
const end = app.indexOf("window.addEventListener('vl:native-shell-open'", start);
assert.ok(start >= 0 && end > start, 'Native Shell return refresh handler must exist.');
const refresh = app.slice(start, end);
assert.ok(refresh.includes('nativeApplyBusinessDelta(uid, {'),
  'Native Shell return must merge only changed React rows into Room.');
assert.ok(refresh.includes('deltaBase = before'),
  'Changes arriving during a Room write must be rebased to the just-submitted local snapshot.');
assert.ok(refresh.includes('buildNativeBusinessDeltaBucket(deltaBase.orders, before.orders'),
  'Order edits must be compared against the correct pre-write revision baseline.');
assert.ok(refresh.includes('nativeBusinessBaselineRef.current = { uid, ...authoritative }'),
  'Native Shell return must publish the authoritative Room snapshot and revisions.');
assert.ok(!refresh.includes('nativeSyncBusinessRecordsToRoom(uid, {'),
  'Native Shell return must never replace all three Room tables with a possibly stale React snapshot.');
assert.ok(refresh.includes('clearBusinessDeletionMarkers(uid)'),
  'Local deletion markers must clear only after the delta has committed.');
assert.ok(refresh.includes('setBusinessHydrationReady(true)'),
  'React screens must resume only after Room readback is reconciled.');
console.log('Native Shell changed-row return sync: 7 assertions passed.');
