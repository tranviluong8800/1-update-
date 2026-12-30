import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tab = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const nativeBridge = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8'
);

// Chat auto-scroll must stay inside its own scroll pane; scrollIntoView can move
// ancestor WebView/tab viewports and cause the whole Assistant screen to jump.
assert.match(tab, /const chatScrollContainerRef = useRef<HTMLDivElement>\(null\)/);
assert.match(tab, /shouldAutoScrollChatRef\.current =\s*pane\.scrollHeight - pane\.scrollTop - pane\.clientHeight <= 72/);
assert.match(tab, /pane\.scrollTop = pane\.scrollHeight/);
assert.doesNotMatch(tab, /chatEndRef\.current\?\.scrollIntoView/);
assert.doesNotMatch(tab, /scrollIntoView\(\{ behavior: 'smooth' \}\)/);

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
assert.match(notificationTts, /ConcurrentLinkedDeque<String>/);
assert.match(notificationTts, /@Volatile private var speaking = false/);
assert.match(notificationTts, /fun isSpeakingOrEchoCooldown\(\): Boolean/);
assert.match(notificationTts, /System\.currentTimeMillis\(\) - lastFinishedAtMs < 1400L/);
assert.match(notificationTts, /lastFinishedAtMs = System\.currentTimeMillis\(\)/);
assert.match(coordinator, /isAnyTtsSpeaking\(\) \|\| isNotificationAudioBlockingMicrophone\(\)/);

// Manual and system SpeechRecognizer sessions must wait for the dedicated
// NotificationTtsQueue as well as AudioCoordinator's shared notification queue.
assert.match(coordinator, /private boolean isNotificationAudioBlockingMicrophone\(\)/);
assert.match(coordinator, /NotificationTtsQueue\.getQueueSize\(\)/);
assert.match(coordinator, /NotificationTtsQueue\.isSpeakingOrEchoCooldown\(\)/);
assert.match(coordinator, /notification_tts_mic_gate/);
assert.match(coordinator, /MAX_NOTIFICATION_TTS_WAIT_RETRIES/);
const manualCommandStart = coordinator.slice(
  coordinator.indexOf('private void startCommandRecognitionInternal(\n        CommandSpeechCallback callback,\n        boolean ownedByBackgroundBubble,\n        int waitRetries,\n        long diagnosticSessionId,\n        int notificationTtsWaitRetries'),
  coordinator.indexOf('public void stopSystemRecognitionListening()')
);
assert.ok(
  manualCommandStart.indexOf('isNotificationAudioBlockingMicrophone()') >= 0 &&
  manualCommandStart.indexOf('isNotificationAudioBlockingMicrophone()') < manualCommandStart.indexOf('activeRecognizer.startListening(recIntent)'),
  'Manual command recognition must wait until notification TTS and echo cooldown are over'
);
const systemBridgeStart = coordinator.slice(
  coordinator.indexOf('private void startSystemRecognitionBridgeWhenMicIdle('),
  coordinator.indexOf('private void finishSystemRecognitionBridgeOnMain(')
);
assert.ok(
  systemBridgeStart.indexOf('isNotificationAudioBlockingMicrophone()') >= 0 &&
  systemBridgeStart.indexOf('isNotificationAudioBlockingMicrophone()') < systemBridgeStart.indexOf('activeRecognizer.startListening(recIntent)'),
  'System VoiceInteraction recognition must wait until notification TTS and echo cooldown are over'
);


// Wake activation is intentionally limited to explicit assistant phrases.
// Casual conversation such as "chào Vĩ Lương" or "Vĩ Lương ơi" must not
// open the floating bubble in the background.
const wakeMatcher = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java',
  'utf8'
);
const offlineKws = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/OfflineKwsEngine.java',
  'utf8'
);
const exactWakeMatcher = wakeMatcher.slice(
  wakeMatcher.indexOf('public static boolean isExactWakeWord(String transcript)'),
  wakeMatcher.indexOf('public static String extractAfterWakeWord(String transcript)')
);
const wakeExtractor = wakeMatcher.slice(
  wakeMatcher.indexOf('public static String extractAfterWakeWord(String transcript)'),
  wakeMatcher.indexOf('private static String stripAccentsLower')
);
const offlineGrammar = offlineKws.slice(
  offlineKws.indexOf('private String buildGrammarJson('),
  offlineKws.indexOf('public synchronized KwsMatchResult feedAudio(')
);
assert.match(exactWakeMatcher, /hey vi luong/);
assert.match(exactWakeMatcher, /ok tro ly/);
assert.doesNotMatch(exactWakeMatcher, /chao vi luong|vi luong oi/);
assert.doesNotMatch(wakeExtractor, /chào\\s\+vĩ|chao\\s\+vi|vi\\s\+luong\\s\+oi/);
assert.doesNotMatch(offlineGrammar, /chào vĩ lương|vĩ lương ơi/);
