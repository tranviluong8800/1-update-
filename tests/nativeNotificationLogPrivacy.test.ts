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


const audio = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java',
  'utf8',
);

assert.ok(service.includes('SPOKEN_NOTIFICATION_TTL_MS'), 'Read-once ledger must expire old notification identities.');
assert.ok(service.includes('KEY_SPOKEN_NOTIFICATION_KEYS'), 'Read-once ledger must persist across service/process restarts.');
assert.ok(service.includes('notificationIdentityPrefix(pkg, sbn.getTag(), notifId)'), 'Dedupe key must include package, tag and notification ID.');
assert.ok(service.includes('sha256NotificationContent(sender, message)'), 'Dedupe key must include a content hash.');
assert.ok(service.includes('if (willSpeakNative && !markNotificationReadOnce(readOnceKey, now))'), 'Only notifications actually queued for Native TTS are marked read-once.');
assert.ok(service.includes('onNotificationRemoved(StatusBarNotification sbn)'), 'Notification dismiss callback must be handled.');
assert.ok(service.includes('Never clear the read-once ledger on dismissal, click, timeout or repost.'), 'Dismissal/repost must not reset the 24-hour read-once key.');
assert.ok(service.includes('pkg.equals(getPackageName())'), 'The app must ignore its own notifications.');
assert.ok(service.includes('isProgressOnlyNotification(notification)'), 'Progress-only status cards must be ignored.');
assert.ok(service.includes('!extras.containsKey(Notification.EXTRA_MESSAGES)'), 'Progress filter must preserve messaging-style notifications.');
assert.ok(audio.includes('utteranceId != null && utteranceId.equals(activeUtteranceId)'), 'TTS callbacks must match the active utterance ID.');
assert.ok(audio.includes('!activeUtteranceFinished.get()'), 'TTS callbacks must finish an utterance only once.');
assert.ok(audio.includes('if (item.retryCount < 1)'), 'A failed speak() call may retry at most once.');
assert.ok(audio.includes('finishActiveUtteranceOnMain();'), 'TTS callbacks finish/advance the queue without recursively speaking the same utterance.');

console.log('Native notification read-once and TTS loop guards: 14 assertions passed.');

console.log('Native notification Logcat privacy and TTS loop guards passed.');
