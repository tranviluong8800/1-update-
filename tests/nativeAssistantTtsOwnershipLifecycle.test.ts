import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tts = readFileSync('src/utils/tts.ts', 'utf8');
const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);
const coordinator = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java',
  'utf8',
);

let assertions = 0;
function check(condition: boolean, message: string): void {
  assert.ok(condition, message);
  assertions += 1;
}

// Android app speech must use one Native TextToSpeech engine, not browser SpeechSynthesis.
const speakStart = tts.indexOf('export function speakVietnamese(');
const speakEnd = tts.indexOf('\nexport ', speakStart + 1);
const speak = tts.slice(speakStart, speakEnd > speakStart ? speakEnd : undefined);
check(speak.includes('const canUseUnifiedNativeTts = isNativeAndroid() && Boolean(getBridge()?.speakNativeTts)'),
  'Android must detect the existing Native unified TTS bridge.');
check(speak.includes('if (canUseUnifiedNativeTts) {'),
  'Android speech must take the Native TTS path when the bridge is present.');
check(speak.includes('window.speechSynthesis.cancel()'),
  'Chromium SpeechSynthesis must be cancelled before Native speech to prevent overlapping engines.');
check(speak.includes('nativeSpeakNativeTts(cleanText, shouldInterrupt'),
  'Assistant and notification speech must be submitted through the shared Native coordinator.');
check(speak.includes('channel,\n      snippet: cleanText'),
  'Native callbacks must retain the assistant/notification channel.');
check(speak.includes('nativeSpeechCallbacks.set(token'),
  'Every Native utterance must have a token for lifecycle completion matching.');
check(speak.includes('dynamicWatchdogMs'),
  'A watchdog must release stale JS-side state if Android TTS never returns completion.');
check(tts.includes('nativeTtsState'),
  'React must observe Native TTS lifecycle events from the coordinator.');

// Native queue owns all playback on the Android side and serializes output.
check(coordinator.includes('private final Queue<SpeechItem> assistantQueue = new ConcurrentLinkedQueue<>()'),
  'Assistant speech must use its dedicated queue.');
check(coordinator.includes('private final Queue<SpeechItem> notificationQueue = new ConcurrentLinkedQueue<>()'),
  'Notification speech must use its dedicated queue.');
check(coordinator.includes('if (nativeTtsSpeaking || jsTtsSpeaking)'),
  'The Native queue must never start a second utterance while another output owner is speaking.');
check(coordinator.includes('if (commandMicBusy || micMode == MicMode.COMMAND_LISTENING)'),
  'TTS queue drain must yield while command recognition owns the microphone.');
check(coordinator.includes('SpeechItem next = assistantQueue.poll();'),
  'Assistant queue must retain its established priority.');
check(coordinator.includes('next = notificationQueue.poll();'),
  'Notification speech must run only after assistant speech when both queues have pending items.');
check(coordinator.includes('if (wakeAudioRecordActive)'),
  'TTS must wait for the wake AudioRecord to release before acquiring audio output.');
check(coordinator.includes('ensureTtsInitializedOnMain();'),
  'The shared Native TTS engine must initialize lazily when speech is actually queued.');
check(coordinator.includes('if (ttsInitializing)'),
  'Concurrent requests must not initialize multiple TextToSpeech instances.');
check(coordinator.includes('sharedTts.shutdown()'),
  'Replacing an Android TTS engine must shut down the prior engine.');
check(coordinator.includes('ttsInitWatchdogRunnable'),
  'TTS initialization must have a watchdog for stalled vendor engines.');
check(coordinator.includes('flushCallbacksWithFailure(assistantQueue'),
  'TTS initialization failure must complete assistant callbacks rather than leaving UI state stuck.');
check(coordinator.includes('flushCallbacksWithFailure(notificationQueue'),
  'TTS initialization failure must also release notification callbacks.');
check(coordinator.includes('notificationSpeechGeneration.get()'),
  'Notification reader OFF must invalidate stale queued notification speech.');
check(coordinator.includes('notificationGeneration != notificationSpeechGeneration.get()'),
  'Stale notification items must be discarded before speaking.');

// Native plugin routes the two speech channels separately into AudioCoordinator.
check(plugin.includes('coordinator.enqueueAssistantSpeech(trimmed, interruptCurrent, token, null)'),
  'Assistant speech must enter the assistant queue.');
check(plugin.includes('coordinator.enqueueNotificationSpeech('),
  'Notification speech must enter the notification queue.');
check(plugin.includes('stopNotificationSpeechOnly'),
  'Notification reader stop must remain channel-scoped.');

console.log(`Native Assistant unified TTS ownership and queue: ${assertions} assertions passed.`);
