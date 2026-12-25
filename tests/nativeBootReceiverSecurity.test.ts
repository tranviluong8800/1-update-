import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const receiver = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/BootCompletedReceiver.java',
  'utf8',
);
const start = manifest.indexOf('android:name=".BootCompletedReceiver"');
const end = manifest.indexOf('</receiver>', start);
const declaration = manifest.slice(start, end);
assert.ok(start >= 0 && end > start, 'Boot recovery receiver must remain registered.');
assert.ok(declaration.includes('android:exported="false"'), 'Boot recovery receiver must not accept broadcasts from arbitrary third-party apps.');
assert.ok(declaration.includes('android:enabled="true"'), 'Boot recovery must remain enabled.');
for (const action of [
  'android.intent.action.BOOT_COMPLETED',
  'android.intent.action.LOCKED_BOOT_COMPLETED',
  'android.intent.action.MY_PACKAGE_REPLACED',
  'android.intent.action.QUICKBOOT_POWERON',
]) {
  assert.ok(declaration.includes(action), `System boot/update action ${action} must remain supported.`);
  assert.ok(receiver.includes(`"${action}"`) || receiver.includes(`Intent.ACTION_${action.split('.').pop()}`), `Receiver must explicitly validate ${action}.`);
}
assert.ok(receiver.includes('if (context == null || intent == null) return;'), 'Receiver must reject malformed broadcasts safely.');
assert.ok(receiver.includes('goAsync()'), 'Boot recovery work must continue safely beyond onReceive.');
assert.ok(receiver.includes('pending.finish()'), 'Boot recovery must always finish its async broadcast result.');
assert.ok(receiver.includes('shouldRunForegroundServiceOnBoot(safeContext)'), 'Foreground assistant service must still honor its saved boot preference.');
assert.ok(receiver.includes('NotificationReaderService.migrateLegacyRecentNotificationPrefs(safeContext);'), 'Package replacement must run the notification cache migration regardless of foreground-service auto-start preference.');
assert.ok(receiver.indexOf('NotificationReaderService.migrateLegacyRecentNotificationPrefs(safeContext);') < receiver.indexOf('if (!AiForegroundService.shouldRunForegroundServiceOnBoot(safeContext)) return;'), 'Package replacement migration must run before the foreground-service preference can return early.');
console.log('Native boot receiver export boundary: 17 assertions passed.');
