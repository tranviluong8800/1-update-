import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const secretStore = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/WidgetSecretStore.java',
  'utf8',
);
const widgetProvider = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/WeatherCalendarWidgetProvider.java',
  'utf8',
);

assert.ok(secretStore.includes('private static final String PREF = "vl_weather_widget_secret_v1"'), 'Widget weather key must use a dedicated credential preference file.');
assert.ok(secretStore.includes('private static final String LEGACY_PREF = "vl_weather_calendar_widget"'), 'Legacy widget preferences must remain available for migration.');
assert.ok(widgetProvider.includes('private static final String PREFS = "vl_weather_calendar_widget"'), 'Widget appearance/cache must keep its original preference file.');
assert.ok(secretStore.includes('private static String migrateLegacyCiphertext(Context context, String raw)'), 'Legacy encrypted widget credentials must have an explicit migration path.');
const migrationStart = secretStore.indexOf('private static String migrateLegacyCiphertext(Context context, String raw)');
const migrationEnd = secretStore.indexOf('static void save(Context context, String value)', migrationStart);
const migration = secretStore.slice(migrationStart, migrationEnd);
assert.ok(migration.indexOf('String expected = decrypt(raw)') < migration.indexOf('if (!target.edit()'), 'Legacy ciphertext must decrypt before it is copied into the isolated vault.');
assert.ok(migration.indexOf('.putString(FIELD, raw)') < migration.indexOf('verified = decrypt(target.getString(FIELD, ""))'), 'Migrated widget ciphertext must be read back and decrypted.');
assert.ok(migration.indexOf('verified = decrypt(target.getString(FIELD, ""))') < migration.indexOf('removeLegacySecretBestEffort(context)'), 'The old widget preference may be cleared only after verification.');
const widgetReadStart = secretStore.indexOf('static String read(Context context)');
const widgetRead = secretStore.slice(widgetReadStart);
assert.ok(widgetRead.includes('existingKey()') || widgetRead.includes('migrateLegacyCiphertext(context, legacyCiphertext)'), 'Widget credential reads must use the existing device Keystore key.');
assert.ok(!widgetRead.includes('getOrCreateKey()'), 'Widget credential reads must never generate a replacement key.');
const saveStart = secretStore.indexOf('static void save(Context context, String value)');
const saveEnd = secretStore.indexOf('static String read(Context context)', saveStart);
const saveMethod = secretStore.slice(saveStart, saveEnd);
assert.ok(saveMethod.includes('.putString(FIELD, encoded)'), 'New widget credentials must be written to the dedicated vault.');
assert.ok(saveMethod.includes('.commit()'), 'New widget credentials must be committed durably.');
assert.ok(secretStore.includes('if (!clean.equals(verified))'), 'New widget credential writes must be read-back verified.');
assert.ok(secretStore.includes('removeLegacySecret(context);'), 'Verified migration/save must remove the old mixed-preference secret.');
assert.ok(secretStore.includes('putBoolean(CLEARED_FIELD, true)'), 'Clearing a widget key must persist a tombstone before legacy cleanup.');
assert.ok(secretStore.includes('if (target.getBoolean(CLEARED_FIELD, false))'), 'A tombstone must prevent an uncleared legacy credential from being resurrected.');
assert.ok(secretStore.includes('return expected;'), 'A readable legacy key must remain usable if writing the new vault fails.');
assert.ok(secretStore.includes('removeLegacySecretBestEffort(Context context)'), 'Legacy cleanup failures must not make a verified new or legacy key unusable.');

console.log('Native widget secret isolation and migration: 17 assertions passed.');
