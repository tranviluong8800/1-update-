import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const voice = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongVoiceInteractionService.java',
  'utf8',
);
const launchStart = voice.indexOf('public static void launchAssistantUi(');
const launchEnd = voice.indexOf('\n    }\n}', launchStart);
assert.ok(launchStart >= 0 && launchEnd > launchStart, 'VoiceInteraction lockscreen launcher must exist.');
const launch = voice.slice(launchStart, launchEnd);
const loadConfig = launch.indexOf('AiForegroundService.loadConfig(context)');
const masterGate = launch.indexOf('if (!AiForegroundService.assistantMasterEnabled)');
const keyguardLookup = launch.indexOf('getSystemService(Context.KEYGUARD_SERVICE)');
const lockGate = launch.indexOf('if (locked && !AiForegroundService.lockScreenAssistantEnabled)');
const micStart = launch.indexOf('AiForegroundService.startMicForegroundFromVoiceInteraction(context)');
assert.ok(loadConfig >= 0 && masterGate > loadConfig,
  'Cold-start lockscreen invocation must load saved assistant switches before checking master state.');
assert.ok(keyguardLookup > masterGate && lockGate > keyguardLookup,
  'Persisted lockscreen permission must be checked after reading current keyguard state.');
assert.ok(micStart > lockGate,
  'The native mic foreground service must not start before the persisted lockscreen permission gate.');
assert.ok(launch.includes('FloatingBubbleService.startWakeSession('),
  'Explicit voice invocation must continue to route through the single floating assistant session.');
assert.ok(voice.includes('onLaunchVoiceAssistFromKeyguard()'),
  'The Android system lockscreen assistant entry point must remain registered in code.');
console.log('Native VoiceInteraction cold-start keyguard config: 7 assertions passed.');
