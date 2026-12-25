import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java',
  'utf8',
);

assert.ok(service.includes('NOTIFICATION_HISTORY_CAPTURED: package='), 'Notification capture diagnostics must use a metadata-only event.');
assert.ok(service.includes('messageLength=" + message.length()'), 'Logcat may record message length, never notification content.');
assert.ok(service.includes('hasSender=" + !sender.isEmpty()'), 'Logcat may record sender presence, never sender identity/text.');
assert.ok(!service.includes('Log.i(TAG, logLine)'), 'Raw notification history lines must never be written to Logcat.');
assert.ok(!service.includes('Log.i(TAG, "Đã nhận thông báo: " + appName'), 'The human-readable notification body must remain private.');
assert.ok(service.includes('recordRecentNotification(') && service.includes('logLine,'), 'The complete notification line must still be retained in app History.');
assert.ok(service.includes('ViLuongBridgePlugin.emitNotificationEvent(') && service.includes('                logLine,'), 'The complete notification line must still reach the app History event, not Logcat.');
assert.ok(service.includes('String spoken = ('), 'Notification Reader speech behavior must remain intact.');
assert.ok(service.includes('coordinator.enqueueNotificationSpeech('), 'Native Notification Reader must continue speaking notifications when enabled.');

console.log('Native notification Logcat privacy: 9 assertions passed.');
