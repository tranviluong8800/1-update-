import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const drive = readFileSync('src/services/googleDriveSync.ts', 'utf8');

assert.ok(native.includes('Sao lưu tự động lúc 23:00'), 'Native Settings must expose the existing daily auto-backup schedule.');
assert.ok(native.includes('saveWebSettings(JSONObject().put("autoBackupEnabled", next))'), 'The Native switch must update the shared App scheduler setting.');
assert.ok(native.includes('autoBackupEnabled = saved.optBoolean("autoBackupEnabled", true)'), 'The Native switch must reflect the persisted auto-backup setting.');
assert.ok(native.includes('Tải danh sách bản sao Drive'), 'Native Settings must expose Drive backup listing.');
assert.ok(native.includes('vl-native-settings-drive-action'), 'Native Settings must dispatch Drive actions through the shared App bridge.');
assert.ok(native.includes('pendingDriveFile?.let'), 'Drive restore/delete must require an explicit confirmation dialog.');
assert.ok(native.includes('pendingDriveAction = "restore"'), 'Native Settings must allow restoring a listed backup.');
assert.ok(native.includes('pendingDriveAction = "delete"'), 'Native Settings must allow deleting a listed backup.');
assert.ok(native.includes('vl_native_settings_drive_files'), 'Native Settings must read the current Drive file list.');
assert.ok(app.includes("window.addEventListener('vl-native-settings-drive-action'"), 'The App must handle Native Drive actions.');
assert.ok(app.includes('await listDriveBackups(DEFAULT_DRIVE_FOLDER_NAME)'), 'Drive listing must reuse the existing Drive service.');
assert.ok(app.includes('await fetchDriveBackupPayload(fileId)'), 'Restore must reuse the validated Drive backup parser.');
assert.ok(app.includes('await handleRestoreBackupFromSettings(snapshot)'), 'Restore must use the Room-first merge/restore path.');
assert.ok(app.includes('await deleteDriveBackup(fileId)'), 'Delete must reuse the existing Drive service.');
assert.ok(drive.includes('export async function listDriveBackups('), 'The existing Drive list API must remain authoritative.');
assert.ok(drive.includes('export async function fetchDriveBackupPayload('), 'The existing Drive download/validation API must remain authoritative.');
assert.ok(drive.includes('export async function deleteDriveBackup('), 'The existing Drive delete API must remain authoritative.');
console.log('Native Settings Google Drive list/restore/delete parity: 14 assertions passed.');
