import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'android/app/src/main/java/com/viluong/ai/business/';
const coordinator = readFileSync(root + 'AudioCoordinator.java', 'utf8');
const foreground = readFileSync(root + 'AiForegroundService.java', 'utf8');
const interaction = readFileSync(root + 'ViLuongVoiceInteractionService.java', 'utf8');
const recognition = readFileSync(root + 'ViLuongRecognitionService.java', 'utf8');
const plugin = readFileSync(root + 'ViLuongBridgePlugin.java', 'utf8');

let assertions = 0;
function check(condition: boolean, message: string): void {
  assert.ok(condition, message);
  assertions += 1;
}

// The VoiceInteraction entry point must reuse the app's existing FGS and shared coordinator.
check(interaction.includes('AiForegroundService.startMicForegroundFromVoiceInteraction(context)'),
  'VoiceInteraction must promote the existing microphone foreground service.');
check(interaction.includes('NEVER start a duplicate SpeechRecognizer or AudioRecord loop'),
  'VoiceInteraction must not create a second recognition or capture engine.');
check(interaction.includes('FloatingBubbleService.startWakeSession('),
  'VoiceInteraction must hand off into the existing bubble session.');
check(interaction.includes('AiForegroundService.startMicForegroundFromVoiceInteraction(this)'),
  'The active default assistant must use the dedicated Android microphone-FGS exemption path on service ready.');
check(interaction.indexOf('AiForegroundService.loadConfig(context);') < interaction.indexOf('boolean locked = km != null && km.isKeyguardLocked();'),
  'Persisted lock-screen preference must be loaded before evaluating keyguard access.');
check(recognition.includes('AudioCoordinator.getInstance(this).startSystemRecognitionBridge('),
  'RecognitionService must delegate through the single AudioCoordinator.');
check(!recognition.includes('SpeechRecognizer.createSpeechRecognizer('),
  'RecognitionService must not create a second SpeechRecognizer directly.');

// All SpeechRecognizer ownership is serialized on AudioCoordinator's main thread.
const commandStart = coordinator.indexOf('private void startCommandRecognitionInternal(\n        CommandSpeechCallback callback,');
const commandEnd = coordinator.indexOf('public void stopSystemRecognitionListening()', commandStart);
const command = coordinator.slice(commandStart, commandEnd);
check(command.includes('mainHandler.post(() -> {'),
  'Command recognition ownership must be serialized on the main thread.');
check(command.includes('if (systemRecognitionBridgePendingOrActive)'),
  'Command recognition must reject while system recognition reserves the mic.');
check(command.includes('if (commandMicBusy || micMode == MicMode.COMMAND_LISTENING)'),
  'Tab and floating-bubble command requests must not open concurrent recognizers.');
check(command.includes('if (wakeAudioRecordActive && waitRetries < MAX_WAKE_MIC_RELEASE_RETRIES)'),
  'Command recognition must wait for the wake AudioRecord to release.');
check(command.includes('wakeReleasePendingForSpeech = false;'),
  'Mic handoff must clear its pending-release latch.');
check(command.includes('destroyActiveRecognizerOnMain();'),
  'The prior recognizer must be destroyed before the new one starts.');

// System RecognitionService reserves the mic before it invalidates or releases wake listening.
const systemStart = coordinator.indexOf('public void startSystemRecognitionBridge(');
const systemEnd = coordinator.indexOf('private void startSystemRecognitionBridgeWhenMicIdle(', systemStart);
const system = coordinator.slice(systemStart, systemEnd);
check(system.includes('systemRecognitionBridgePendingOrActive = true;'),
  'System recognition must reserve the microphone before waiting for release.');
check(system.includes('wakeSessionCounter.incrementAndGet();'),
  'A stale software wake callback must be invalidated before system recognition takes ownership.');
check(system.includes('if (micMode == MicMode.WAKE_LISTENING)'),
  'The previous wake SpeechRecognizer must be destroyed before system ownership.');
check(coordinator.includes('if (wakeAudioRecordActive || AiForegroundService.isWakeAudioRecordActive())'),
  'System recognition must wait until AudioRecord is fully released.');
check(coordinator.includes('stableIdleChecks < 3'),
  'System recognition must verify stable idle intervals before opening the recognizer.');
check(coordinator.includes('systemRecognitionBridgePendingOrActive'),
  'Wake capture suppression must include pending and active system recognition.');

// AudioRecord is single-owner: synchronized startup, worker-owned release and fail-closed crash latch.
const loopStart = foreground.indexOf('private synchronized void startLowPowerNoiseGateLoop()');
const loopEnd = foreground.indexOf('private Notification buildPersistentNotification()', loopStart);
const loop = foreground.slice(loopStart, loopEnd);
check(loop.includes('monitoringAudio || (audioMonitorThread != null && audioMonitorThread.isAlive())'),
  'Repeated lifecycle/config callbacks must not start a second AudioRecord worker.');
check(loop.includes('activeWakeRecorder.set(recorder);'),
  'The running AudioRecord must be published as the single active recorder.');
check(loop.includes('finally'),
  'The capture worker must always execute its cleanup path.');
check(loop.includes('releaseAudioRecordSafely(recorder)'),
  'The capture worker must release its own AudioRecord in finally.');
check(foreground.includes('AudioRecord has exactly one release owner: the capture worker\'s finally.'),
  'Lifecycle callers must not race-release a recorder during a blocking read.');
check(foreground.includes('if (t == null || !t.isAlive())'),
  'The service may only release a recorder itself after its worker has stopped.');
check(foreground.includes('KEY_AUDIO_ENGINE_ACTIVE'),
  'A persisted crash latch must detect an unclean native mic/KWS shutdown.');
check(foreground.includes('Lần chạy trước kết thúc bất thường khi AudioRecord/KWS đang hoạt động'),
  'An unclean exit must fail closed instead of automatically restarting unstable hardware.');
check(foreground.includes('audioRecordDisabled || !isWakeWordListeningActive()'),
  'A failed mic engine must remain disabled until the explicit recovery gesture.');
check(foreground.includes('private void disableAudioRecordEngine(String reason)'),
  'Hardware failures must use the centralized safe shutdown path.');
check(foreground.includes('kws.release()'),
  'A failed AudioRecord path must release the dependent offline KWS engine.');

// Android 14+ microphone FGS constraints and teardown are kept explicit.
check(foreground.includes('Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE'),
  'Android 14+ microphone FGS policy must remain enforced.');
check(foreground.includes('!micFgsActive\n                && !ViLuongBridgePlugin.isAppInForeground()'),
  'The wake loop must refuse illegal background microphone capture.');
const destroyStart = foreground.indexOf('public void onDestroy()');
const destroyEnd = foreground.indexOf('public IBinder onBind(', destroyStart);
const destroy = foreground.slice(destroyStart, destroyEnd);
check(destroy.includes('stopWakeAudioLoopAndReleaseMic();'),
  'Service teardown must stop and release the microphone capture loop.');
check(destroy.includes('audioMonitorThread.interrupt();'),
  'Service teardown must interrupt the capture worker.');
check(destroy.includes('setWakeListenerPaused(true);'),
  'Service teardown must prevent wake capture from restarting during destruction.');

// Notification reader TTS remains separate from the assistant speech channel.
check(plugin.includes('coordinator.enqueueAssistantSpeech(trimmed, interruptCurrent, token, null)'),
  'Assistant speech must continue through the assistant queue.');
check(plugin.includes('coordinator.enqueueNotificationSpeech('),
  'Notification speech must continue through the independent notification queue.');

console.log(`Native Assistant microphone ownership/lifecycle: ${assertions} assertions passed.`);
