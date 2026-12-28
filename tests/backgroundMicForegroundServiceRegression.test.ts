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
assert.ok(setter.includes('Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE\n                && !ViLuongBridgePlugin.isAppInForeground()'),
  'A missing service must not be created as a microphone FGS from a hidden app on Android 14+.');
assert.ok(setter.includes('Android chưa cho phép khởi động Microphone nền từ ứng dụng đang ẩn.'),
  'The hidden-app start must return an actionable error instead of reporting success.');

const reconcileStart = service.indexOf('public static void reconcileBackgroundService');
const reconcileEnd = service.indexOf('\n    public static JSONObject getBackgroundAssistantStatusJson', reconcileStart);
const reconcile = service.slice(reconcileStart, reconcileEnd);
assert.ok(reconcile.includes('service.ensureForegroundStartedSafely(false, assistantOn ? null : ACTION_KEEP_NOTIF_ALIVE)'),
  'NotificationReader/media keep-alive must retain its independent action path.');
assert.ok(reconcile.includes('service.stopWakeAudioLoopAndReleaseMic();'),
  'When assistant listening is disabled, only the wake mic loop is released; notification reader remains independent.');

console.log('Background microphone FGS lifecycle regression: 11 assertions passed.');
