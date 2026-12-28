import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tab = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const nativeBridge = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8'
);

// The assistant header keeps its original tap action, while a 500ms hold starts listening.
assert.match(tab, /onPointerDown=\{handleAssistantHeaderPointerDown\}/);
assert.match(tab, /onPointerUp=\{handleAssistantHeaderPointerEnd\}/);
assert.match(tab, /onPointerCancel=\{handleAssistantHeaderPointerEnd\}/);
assert.match(tab, /onClick=\{handleAssistantHeaderClick\}/);
assert.match(tab, /\}, 500\);[\s\S]*?void startListeningWithAnimation\(\)/);
assert.match(tab, /if \(suppressAssistantHeaderClickRef\.current\)[\s\S]*?return;[\s\S]*?toggleAssistantControlsBubble\(\)/);
assert.match(tab, /nhấn giữ để gọi trợ lý nghe lệnh/i);

// Native Android uses the dedicated SpeechRecognizer bridge, not a second JS mic engine.
assert.match(tab, /createUnifiedSpeechRecCtor\(\)/);
assert.match(bridge, /ViLuongBridge\.startNativeSpeechRecognition\(\)/);
const nativeStart = nativeBridge.slice(
  nativeBridge.indexOf('public void startNativeSpeechRecognition(PluginCall call)'),
  nativeBridge.indexOf('public void stopNativeSpeechRecognition(PluginCall call)')
);
assert.ok(nativeStart.indexOf('AiForegroundService.setWakeListenerPaused(true)') >= 0);
assert.ok(
  nativeStart.indexOf('AiForegroundService.setWakeListenerPaused(true)') <
  nativeStart.indexOf('AudioCoordinator.getInstance(getContext()).startCommandRecognition'),
  'Wake AudioRecord must be paused before command SpeechRecognizer starts'
);

const coordinator = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java',
  'utf8'
);
assert.match(coordinator, /boolean wakeCaptureStillActive = wakeAudioRecordActive[\s\S]*?AiForegroundService\.isWakeAudioRecordActive\(\)[\s\S]*?AiForegroundService\.isAudioMonitorThreadAlive\(\)/);
assert.match(coordinator, /if \(wakeCaptureStillActive && waitRetries < MAX_WAKE_MIC_RELEASE_RETRIES\)/);
assert.match(coordinator, /Wake AudioRecord\/worker still active after/);

console.log('Assistant header tap/long-press routing and exclusive native mic handoff tests passed.');

// Notification-reader TTS is a separate engine, but its playback must suppress
// the wake-word capture loop and remain suppressed briefly after playback ends.
const notificationTts = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NotificationTtsQueue.kt',
  'utf8'
);
assert.match(notificationTts, /@Volatile private var speaking = false/);
assert.match(notificationTts, /fun isSpeakingOrEchoCooldown\(\): Boolean/);
assert.match(notificationTts, /System\.currentTimeMillis\(\) - lastFinishedAtMs < 1400L/);
assert.match(notificationTts, /lastFinishedAtMs = System\.currentTimeMillis\(\)/);
assert.match(coordinator, /isAnyTtsSpeaking\(\) \|\| NotificationTtsQueue\.isSpeakingOrEchoCooldown\(\)/);
