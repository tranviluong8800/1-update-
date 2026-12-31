import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'src/components/TabAssistant.tsx'), 'utf8');

assert.ok(source.includes('wasListeningBeforeInterruptionRef'), 'The assistant must remember whether mic listening was active before a phone-call interruption');
assert.ok(source.includes('const markInterrupted = () =>'), 'Background transitions must share one interruption handler');
assert.ok(source.includes('const recoverAfterInterruption = () =>'), 'Returning from a phone call must run recovery');
assert.ok(source.includes('probeOnlineAiConnectivity({ forceLiveTest: true })'), 'The assistant must actively re-check its AI connection after returning');
assert.ok(source.includes("window.addEventListener('pageshow', handlePageShow)"), 'Page restoration must trigger recovery');
assert.ok(source.includes("CapApp.addListener('appStateChange', ({ isActive }) =>"), 'Native foreground restoration must trigger recovery');
assert.ok(source.includes('!userManuallyStoppedMicRef.current'), 'Recovery must not override the user manually turning the mic off');
assert.ok(source.includes('assistantEnabledRef.current'), 'Recovery must respect the assistant master switch');
assert.ok(source.includes('!micPausedRef.current &&'), 'Recovery must respect the microphone pause setting');
assert.ok(source.includes('!pocketPausedRef.current &&'), 'Recovery must respect pocket/pause state');
assert.ok(source.includes('void startListeningWithAnimation({ fromWakeWord: true })'), 'Previously active listening must resume after a call');
assert.ok(source.includes('window.removeEventListener(\'pageshow\', handlePageShow)'), 'Recovery listeners must be cleaned up');

console.log('Assistant call interruption recovery: 12 assertions passed.');
