import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const start = bridge.indexOf('export async function nativeGetAdaptiveVoiceDiagnostics');
const end = bridge.indexOf('\nexport async function nativeTestOfflineKws', start);
assert.ok(start >= 0 && end > start, 'Native voice diagnostics adapter must exist.');
const adapter = bridge.slice(start, end);

assert.ok(adapter.includes('ViLuongBridge.getAdaptiveVoiceDiagnostics()'),
  'The adapter must read the passive native diagnostic snapshot.');
assert.ok(adapter.includes('ViLuongBridge.getBackgroundAssistantStatus?.()'),
  'The adapter must read authoritative foreground-service status separately.');
assert.ok(adapter.includes('raw.activeEngineReason'),
  'Native activeEngineReason must map to the UI activeEngineDetail field.');
assert.ok(adapter.includes('raw.transitionLog'),
  'Native transitionLog must be read instead of silently discarded.');
assert.ok(adapter.includes('timestamp: number; fromMode?: string; toMode?: string; reason?: string'),
  'The native transition log schema must be declared.');
assert.ok(adapter.includes('ts: Number(entry.timestamp || 0)'),
  'Native transition timestamps must map to UI transition timestamps.');
assert.ok(adapter.includes('mode: String(entry.toMode || entry.fromMode || \'UNKNOWN\')'),
  'Native transition modes must map to UI transition modes.');
assert.ok(adapter.includes('serviceRunning: backgroundStatus?.serviceRunning ?? raw.serviceRunning ?? false'),
  'Service-running status must come from the background service status endpoint.');
assert.ok(adapter.includes('micFgsActive: backgroundStatus?.micFgsActive ?? raw.micFgsActive ?? false'),
  'Microphone FGS status must come from the background service status endpoint.');
assert.ok(adapter.includes('voiceInteractionServiceConnected: raw.voiceInteractionServiceConnected ?? raw.voiceInteractionServiceActive ?? false'),
  'VoiceInteractionService connection status must be normalized.');
assert.ok(adapter.includes('activeEngineDetail: raw.activeEngineDetail || raw.activeEngineReason'),
  'The diagnostic reason must never be rendered as undefined when the native reason exists.');
assert.ok(adapter.includes('kwsAvailable: raw.kwsAvailable ?? raw.offlineKwsAvailable ?? false'),
  'Native offlineKwsAvailable must map to the UI KWS readiness field.');
assert.ok(adapter.includes('kwsStatusReason: raw.kwsStatusReason || raw.offlineKwsStatusReason || \'\''),
  'Native offlineKwsStatusReason must map to the UI KWS reason.');
assert.ok(adapter.includes('kwsEngineDetail: raw.kwsEngineDetail || raw.offlineKwsEngineDetail || \'\''),
  'Native offlineKwsEngineDetail must map to the UI KWS engine detail.');

console.log('Adaptive voice diagnostics normalization: 14 assertions passed.');
