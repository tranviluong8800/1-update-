import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java',
  'utf8',
);
const worker = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeDriveBackupWorker.java',
  'utf8',
);
const tokenReader = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeGoogleDriveTokenReader.java',
  'utf8',
);
const mediaWorkflow = readFileSync(
  '.github/workflows/media3-emulator-tests.yml',
  'utf8',
);

assert.ok(service.includes('item.put("id", uniqueKey)'), 'Each captured notification must expose a stable ID for backup/restore validation.');
assert.ok(service.includes('persistRecentNotificationsToRoom(next)'), 'Captured notifications must be mirrored into Native Room after the legacy cache is updated.');
assert.ok(service.includes('private void persistRecentNotificationsToRoom(JSONArray notifications)'), 'Notification Reader must own a dedicated Room persistence path.');
assert.ok(service.includes('NativeGoogleDriveTokenReader.currentFirebaseUid()'), 'Notification snapshots must be partitioned by the currently authenticated Firebase UID.');
assert.ok(tokenReader.includes('static String currentFirebaseUid()'), 'Notification persistence must use the shared Firebase UID resolver.');
assert.ok(service.includes('NativeSalesRepository.sharedExecutor().execute'), 'Notification Room writes must use the shared serial Room executor, not block the listener callback.');
assert.ok(service.includes('NativePayloadCipher.encryptForStore('), 'Notification snapshots must be encrypted before Room persistence.');
assert.ok(service.includes('!database.hasEncryptedPayloadRows()'), 'Room key initialization must remain fail-closed when encrypted payloads already exist.');
assert.ok(service.includes('record.recordKey = "vl_recent_notifications"'), 'Recent Notification Listener history must use its own Room key.');
assert.ok(!service.includes('record.recordKey = "vl_notifications"'), 'Recent listener history must not overwrite the notification inbox/read-state snapshot.');
assert.ok(service.includes('record.payloadJson = ""') && service.includes('record.payloadIv = encrypted[0]') && service.includes('record.payloadCiphertext = encrypted[1]'), 'Notification bodies must not be written to the plaintext Room payload column.');
assert.ok(service.includes('database.runInTransaction('), 'Notification snapshot writes must commit atomically in Room.');
assert.ok(service.indexOf('database.runInTransaction(') < service.indexOf('NativeDriveSyncScheduler.requestSync(appContext)'), 'Drive backup must only be scheduled after the Room transaction commits.');
assert.ok(worker.includes('generic.put(row.recordKey, safeValue)'), 'Native Drive backup must preserve the separate recent-notification Room record in generic records.');
const recordNotification = service.indexOf('private void recordRecentNotification(');
const cacheWriteStart = service.indexOf('prefs.edit()', recordNotification);
const roomPersist = service.indexOf('persistRecentNotificationsToRoom(next)', recordNotification);
const cacheWrite = service.slice(cacheWriteStart, roomPersist);
assert.ok(cacheWriteStart > recordNotification && roomPersist > cacheWriteStart
  && cacheWrite.includes('KEY_RECENT_NOTIF_JSON') && cacheWrite.includes('next.toString()')
  && service.indexOf('next.toString()', cacheWriteStart) < roomPersist,
  'The existing local notification cache must remain updated before the encrypted Room mirror for immediate reads and backward compatibility.');
assert.ok(mediaWorkflow.includes('NativeMedia3PlaybackInstrumentedTest.java') && mediaWorkflow.includes('LiquidMediaPlayer.tsx'), 'Media3 emulator tests must run when Media3/player source changes.');
assert.ok(!mediaWorkflow.includes('NotificationReaderService.java'), 'Unrelated Notification Reader changes must not launch an Android emulator job.');
assert.ok(mediaWorkflow.includes('cancel-in-progress: true'), 'Only one Media3 emulator run per branch should occupy the CI runner at a time.');

console.log('Native Notification encrypted Room mirror and CI isolation: 17 assertions passed.');
