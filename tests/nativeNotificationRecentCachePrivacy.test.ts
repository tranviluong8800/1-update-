import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java',
  'utf8',
);
const legacyBackup = readFileSync('android/app/src/main/res/xml/backup_rules.xml', 'utf8');
const extractionBackup = readFileSync('android/app/src/main/res/xml/data_extraction_rules.xml', 'utf8');

assert.ok(service.includes('RECENT_PREFS_NAME = "vl_notification_recent_private"'), 'Raw notification cache must use a separate private preferences file.');
assert.ok(service.includes('migrateLegacyRecentNotificationPrefs(Context context)'), 'Existing installations must migrate the old cache without dropping History.');
assert.ok(service.includes('public static synchronized boolean migrateLegacyRecentNotificationPrefs(Context context)'), 'MainActivity must be able to run the migration before the WebView starts.');
const mainActivity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const createStart = mainActivity.indexOf('public void onCreate(Bundle savedInstanceState)');
const createEnd = mainActivity.indexOf('super.onCreate(savedInstanceState);', createStart);
assert.ok(createStart >= 0 && createEnd > createStart && mainActivity.slice(createStart, createEnd).includes('NotificationReaderService.migrateLegacyRecentNotificationPrefs(getApplicationContext())'), 'Legacy notification text migration must run before BridgeActivity/WebView startup.');
const bootReceiver = readFileSync('android/app/src/main/java/com/viluong/ai/business/BootCompletedReceiver.java', 'utf8');
assert.ok(bootReceiver.includes('if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action))') && bootReceiver.includes('NotificationReaderService.migrateLegacyRecentNotificationPrefs(safeContext);'), 'Package replacement must trigger the legacy cache migration even when auto-start is disabled.');
assert.ok(bootReceiver.indexOf('NotificationReaderService.migrateLegacyRecentNotificationPrefs(safeContext);') < bootReceiver.indexOf('pending.finish()'), 'Package replacement migration must complete before the async system broadcast is finished.');
const migrationStart = service.indexOf('public static synchronized boolean migrateLegacyRecentNotificationPrefs');
const migrationEnd = service.indexOf('public static void replayLastNotificationTenTimes', migrationStart);
const migration = service.slice(migrationStart, migrationEnd);
assert.ok(migration.indexOf('editor.commit()') < migration.indexOf('legacy.edit()'), 'Legacy notification cache must be removed only after the new cache commits.');
assert.ok(migration.indexOf('sourceJson.equals(currentJson)') < migration.indexOf('legacy.edit()'), 'The migrated JSON must be read back and verified before legacy cleanup.');
assert.ok(migration.includes('return false;'), 'A failed migration must keep the legacy file as the active read/write fallback.');
assert.ok(migration.includes('legacy.edit()') && migration.includes('.remove(KEY_RECENT_NOTIF_JSON)'), 'Verified migration must remove the old notification body copy from the mixed settings file.');
assert.ok(migration.includes('.remove(KEY_LAST_NOTIFICATION_SPOKEN)'), 'Verified migration must also remove the old last-spoken text copy.');
assert.ok(migration.includes('mergeRecentNotificationJson(currentJson, legacyJson)'), 'Migration must merge both caches after a rollback instead of discarding legacy-only History.');
assert.ok(migration.indexOf('mergedJson.equals(currentJson)') < migration.indexOf('legacy.edit()'), 'Rollback-merged History must be read back and verified before removing the legacy copy.');
assert.ok(migration.includes('else if (hasLegacyJson && isValidRecentNotificationsJson(legacyJson))'), 'A corrupt legacy cache must not shadow a valid private History cache.');
assert.ok(migration.includes('if (!hasLegacyJson || isValidRecentNotificationsJson(legacyJson))'), 'Corrupt legacy notification text must be retained for recovery instead of being silently deleted.');
const mergeStart = service.indexOf('private static String mergeRecentNotificationJson(');
const mergeEnd = service.indexOf('public static synchronized boolean migrateLegacyRecentNotificationPrefs', mergeStart);
const merge = service.slice(mergeStart, mergeEnd);
assert.ok(merge.includes('item.optString("uniqueKey", "")'), 'History merge must deduplicate notifications by their stable unique key.');
assert.ok(merge.includes('right.optLong("timestamp", 0L)') && merge.includes('MAX_STORED_RECENT'), 'History merge must retain the newest bounded set of notifications.');

for (const [method, signature] of [
  ['replayLastNotificationTenTimes', 'public static void replayLastNotificationTenTimes('],
  ['recordRecentNotification', 'private void recordRecentNotification('],
  ['getStoredRecentNotifications', 'public static List<JSONObject> getStoredRecentNotifications('],
] as const) {
  const start = service.indexOf(signature);
  const end = service.indexOf('\n    }', start);
  const body = service.slice(start, end);
  assert.ok(body.includes('migrateLegacyRecentNotificationPrefs('), `${method} must migrate before accessing recent notification text.`);
  assert.ok(body.includes('usePrivateRecentPrefs ? RECENT_PREFS_NAME : PREFS_NAME'), `${method} must fall back to the legacy file if migration fails.`);
}

assert.ok(legacyBackup.includes('path="vl_notification_recent_private.xml"'), 'Legacy Android backup must exclude the private notification cache.');
assert.ok(extractionBackup.split('<cloud-backup>')[1]?.split('</cloud-backup>')[0].includes('path="vl_notification_recent_private.xml"'), 'Android cloud backup must exclude the private notification cache.');
assert.ok(extractionBackup.split('<device-transfer>')[1]?.split('</device-transfer>')[0].includes('path="vl_notification_recent_private.xml"'), 'Android device transfer must exclude the private notification cache.');
assert.ok(!legacyBackup.includes('path="vl_bridge_prefs.xml"'), 'Mixed reader settings must remain eligible for backup; only the migrated private cache is excluded.');

console.log('Native notification recent-cache privacy and migration: 29 assertions passed.');
