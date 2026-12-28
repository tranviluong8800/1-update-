import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const legacyRules = readFileSync('android/app/src/main/res/xml/backup_rules.xml', 'utf8');
const extractionRules = readFileSync('android/app/src/main/res/xml/data_extraction_rules.xml', 'utf8');

const deviceBoundCredentialFiles = [
  'vl_weather_widget_secret_v1.xml',
  'vl_notification_recent_private.xml',
  'vl_secure_api_vault.xml',
  'vl_secure_service_api_vault.xml',
  'viluong_google_drive_auth_v1.xml',
];

assert.ok(manifest.includes('android:allowBackup="true"'), 'Android system backup must remain enabled for user data.');
assert.ok(manifest.includes('android:fullBackupContent="@xml/backup_rules"'), 'Legacy Android backup rules must be attached to the app.');
assert.ok(manifest.includes('android:dataExtractionRules="@xml/data_extraction_rules"'), 'Android 12+ cloud and device-transfer rules must be attached to the app.');

for (const file of deviceBoundCredentialFiles) {
  assert.ok(legacyRules.includes(`domain="sharedpref" path="${file}"`), `Legacy backups must exclude device-bound credential file ${file}.`);
  assert.ok(extractionRules.includes(`domain="sharedpref" path="${file}"`), `Android 12+ backup and device transfer must exclude ${file}.`);
}

assert.ok(extractionRules.includes('<cloud-backup>'), 'Cloud backup rules must be explicit.');
assert.ok(extractionRules.includes('<device-transfer>'), 'Device-to-device transfer rules must be explicit.');
const nonPortableRoomFiles = [
  'viluong_business_native.db',
  'viluong_business_native.db-wal',
  'viluong_business_native.db-shm',
  'viluong_business_native.db-journal',
];
for (const file of nonPortableRoomFiles) {
  assert.ok(legacyRules.includes(`domain="database" path="${file}"`),
    `Legacy backup must exclude device-bound Room payload file ${file}.`);
  assert.ok((extractionRules.match(new RegExp(`domain="database" path="${file}"`, 'g')) || []).length === 2,
    `Cloud backup and device transfer must both exclude ${file}.`);
}
assert.ok(!legacyRules.includes('<exclude domain="database" />'),
  'Legacy backup must not exclude unrelated application databases.');
assert.ok(!extractionRules.includes('<exclude domain="database" />'),
  'Cloud backup and device transfer must not exclude unrelated application databases.');
assert.ok(!legacyRules.includes('<exclude domain="file" />'), 'Legacy backup must not exclude the entire app files domain.');
assert.ok(!legacyRules.includes('<exclude domain="external" />'), 'Legacy backup must not exclude the entire app external-files domain.');
// Exact Room ciphertext files are excluded above; unrelated database files remain eligible.
assert.ok(!extractionRules.includes('<exclude domain="file" />'), 'Android 12+ backup must not exclude the entire app files domain.');
assert.ok(!extractionRules.includes('<exclude domain="external" />'), 'Android 12+ backup must not exclude the entire app external-files domain.');
assert.ok(!legacyRules.includes('path="vl_weather_calendar_widget.xml"'), 'Widget style and weather cache preferences must remain eligible for backup.');
assert.ok(!extractionRules.includes('path="vl_weather_calendar_widget.xml"'), 'Shared widget display preferences must not be lost during device transfer.');
assert.ok(legacyRules.includes('domain="external" path="Download/VILUONG_BUSINESS_DB_BACKUP/"'), 'External pre-Room raw database archives must be excluded from legacy system backup.');
assert.ok(legacyRules.includes('domain="file" path="VILUONG_BUSINESS_DB_BACKUP/"'), 'Internal fallback pre-Room raw database archives must be excluded from legacy system backup.');
assert.ok(extractionRules.includes('domain="external" path="Download/VILUONG_BUSINESS_DB_BACKUP/"'), 'External pre-Room archives must be excluded from Android 12+ cloud backup and device transfer.');
assert.ok(extractionRules.includes('domain="file" path="VILUONG_BUSINESS_DB_BACKUP/"'), 'Internal fallback pre-Room archives must be excluded from Android 12+ cloud backup and device transfer.');


console.log('Android backup credential and Room-key exclusions: 35 assertions passed.');
