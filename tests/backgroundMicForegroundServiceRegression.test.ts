import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java',
  'utf8'
);
const start = service.indexOf('private synchronized void ensureForegroundStartedSafely');
const end = service.indexOf('\n    @Override\n    public int onStartCommand', start);
assert.ok(start >= 0 && end > start, 'Foreground promotion policy must exist.');
const promotion = service.slice(start, end);

assert.ok(
  promotion.includes('micFgsActive\n                || startedByVoiceInteraction'),
  'An already-active microphone FGS or an explicit VoiceInteraction invocation must retain microphone type.'
);
assert.ok(
  promotion.includes('&& (inForeground\n                        || (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE'),
  'On Android 14+, a visible app may promote a wake-word service to microphone FGS even when the start action is KEEP_NOTIF_ALIVE.'
);
assert.ok(
  promotion.includes('&& !ACTION_KEEP_NOTIF_ALIVE.equals(action)'),
  'On older Android versions, notification-only keep-alive must remain media-only unless microphone is already active.'
);
assert.ok(
  promotion.includes('startForeground(1001, notification, fgsType)'),
  'The service must explicitly pass the combined mediaPlayback|microphone type when microphone is eligible.'
);
assert.ok(
  promotion.includes('micFgsActive = false;'),
  'If microphone promotion fails, the state must remain honestly false rather than claim mic FGS is active.'
);

const setterStart = service.indexOf('public static boolean setBackgroundAssistantEnabled');
const setterEnd = service.indexOf('\n    public static void reconcileBackgroundService', setterStart);
assert.ok(setterStart >= 0 && setterEnd > setterStart, 'Background assistant toggle lifecycle must exist.');
const setter = service.slice(setterStart, setterEnd);
assert.ok(setter.includes('boolean canPromoteMicNow = Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE'),
  'Android 14+ foreground-start gating must be explicit when a service instance already exists.');
assert.ok(setter.includes('|| ViLuongBridgePlugin.isAppInForeground()\n                    || svc.micFgsActive'),
  'An active service can promote mic only while the app is visible or the mic FGS is already active.');
assert.ok(setter.includes('startedOk = false;'),
  'A background start that cannot legally promote microphone FGS must return failure to the caller.');
assert.ok(setter.includes('Cần mở ứng dụng để Android cấp quyền chạy dịch vụ Microphone nền.'),
  'The user must receive an honest explanation instead of a false enabled state.');

// Long screen-off sessions can make the vendor AudioRecord stream return ERROR_DEAD_OBJECT
// or zero-length reads. The old implementation permanently latched the mic OFF.
const recoveryStart = service.indexOf('private void recoverAudioRecordEngine(String reason)');
const recoveryEnd = service.indexOf('private static void releaseAudioRecordSafely', recoveryStart);
assert.ok(recoveryStart >= 0 && recoveryEnd > recoveryStart,
  'AudioRecord runtime failures must use the dedicated recovery path.');
const recovery = service.slice(recoveryStart, recoveryEnd);
assert.ok(recovery.includes('audioRecordDisabled = false;'),
  'Recoverable AudioRecord failures must not permanently disable microphone listening.');
assert.ok(recovery.includes('.putBoolean(KEY_AUDIO_RECORD_DISABLED, false)'),
  'The recoverable failure path must clear the legacy persistent OFF latch.');
assert.ok(recovery.includes('scheduleAudioRecoveryAfterWorkerExit(audioRecoveryDelayMs)'),
  'The existing capture worker must exit before a replacement AudioRecord is opened.');
assert.ok(recovery.includes('AUDIO_RECOVERY_MAX_DELAY_MS'),
  'Repeated recoverable errors must use bounded backoff instead of a tight restart loop.');

const zeroReadStart = service.indexOf('} else if (read == 0) {');
const negativeReadStart = service.indexOf('} else if (read < 0) {', zeroReadStart);
assert.ok(zeroReadStart >= 0 && negativeReadStart > zeroReadStart,
  'AudioRecord read result handling must preserve distinct zero and negative error paths.');
const zeroReadBranch = service.slice(zeroReadStart, negativeReadStart);
assert.ok(zeroReadBranch.includes('audioRecordZeroReadCount++'),
  'Transient zero-length reads must remain observable in diagnostics.');
assert.ok(!zeroReadBranch.includes('recoverAudioRecordEngine('),
  'A zero-length read must not close/reopen the microphone; keep the same recorder alive.');
assert.ok(zeroReadBranch.includes('Thread.sleep(100)'),
  'The zero-read path must yield briefly without cycling the recorder.');

const schedulerStart = service.indexOf('private void scheduleAudioRecoveryAfterWorkerExit');
const schedulerEnd = service.indexOf('private static void releaseAudioRecordSafely', schedulerStart);
const scheduler = service.slice(schedulerStart, schedulerEnd);
assert.ok(scheduler.includes('worker.isAlive()'),
  'Recovery must wait for the old recorder worker to finish before opening another.');
assert.ok(scheduler.includes('startLowPowerNoiseGateLoop()'),
  'After cleanup, recovery must restart the existing single microphone loop.');
assert.ok(service.includes('forceNoiseGateFallbackAfterUncleanExit = true;'),
  'An unclean process restart must avoid re-entering native Vosk/JNI on its first recovery attempt.');
assert.ok(service.includes('boolean kwsInitAttempted = forceNoiseGateFallbackAfterUncleanExit;'),
  'The unclean-exit fallback must use the existing Pre-VAD Noise Gate instead of initializing Vosk again.');

const reconcileStart = service.indexOf('public static void reconcileBackgroundService');
const reconcileEnd = service.indexOf('\n    public static JSONObject getBackgroundAssistantStatusJson', reconcileStart);
const reconcile = service.slice(reconcileStart, reconcileEnd);
assert.ok(reconcile.includes('service.ensureForegroundStartedSafely(false, assistantOn ? null : ACTION_KEEP_NOTIF_ALIVE)'),
  'NotificationReader/media keep-alive must retain its independent action path.');
assert.ok(reconcile.includes('service.stopWakeAudioLoopAndReleaseMic();'),
  'When assistant listening is disabled, only the wake mic loop is released; notification reader remains independent.');

console.log('Background microphone FGS lifecycle regression: 11 assertions passed.');
