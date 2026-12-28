import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const client = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeGoogleDriveClient.kt',
  'utf8',
);
const vault = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeGoogleDriveTokenVault.kt',
  'utf8',
);
const router = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeShellActionRouter.kt',
  'utf8',
);
const login = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeLoginActivity.kt',
  'utf8',
);
const credentialGuard = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeCredentialFieldGuard.java',
  'utf8',
);

for (const operation of ['listBackups', 'uploadBackup', 'downloadBackup', 'deleteBackup']) {
  assert.ok(client.includes(`fun ${operation}(`), `Native Drive must implement ${operation}.`);
}
assert.ok(client.includes('ViLuongBUSINESS/Backup'),
  'Native Drive must preserve the established ViLuongBUSINESS/Backup folder path.');
assert.ok(client.includes('VĨ LƯƠNG BUSINESS Backups'),
  'Native Drive must continue to inspect the legacy backup folder when the main folder is empty.');
assert.ok(client.includes('setRequestProperty("Authorization", "Bearer $token")') || client.includes('setRequestProperty("Authorization", "Bearer ' + token + '")'),
  'Drive requests must use the access token in the Authorization header.');
assert.ok(client.includes('"www.googleapis.com".equals(uri.host, true)')
  && client.includes('"https".equals(uri.scheme, true)'),
  'Google access tokens must only be sent to the HTTPS Google API host.');

assert.ok(client.includes('instanceFollowRedirects = false'),
  'Drive bearer-token requests must never forward credentials through redirects.');
assert.ok(client.includes('uri.port == -1 || uri.port == 443')
  && client.includes('uri.userInfo == null')
  && client.includes('uri.fragment == null'),
  'Drive bearer-token requests must reject non-standard ports and ambiguous URL components.');
assert.ok(client.includes('nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink)')
  && client.includes('pageToken=${Uri.encode(pageToken)}')
  && client.includes('MAX_LIST_PAGES = 20'),
  'Drive backup listing must paginate safely instead of silently hiding backups after the first 100.');
assert.ok(client.includes('seenIds.add(id)'),
  'Drive backup listing must de-duplicate files returned across pages.');
assert.ok(client.includes('MAX_JSON_BYTES = 24 * 1024 * 1024'),
  'Native backup downloads and uploads must enforce a size ceiling.');
assert.ok(client.includes('JSONObject(jsonContent)'),
  'Native Drive upload must parse and validate its backup JSON before overwriting a file.');

assert.ok(vault.includes('AndroidKeyStore')
  && vault.includes('AES/GCM/NoPadding')
  && vault.includes('viluong_google_drive_token_v1'),
  'Google Drive OAuth tokens must use the existing Android Keystore AES-GCM key.');
assert.ok(vault.includes('cleanUid == currentUid()')
  && !vault.includes('tokenUid'),
  'The token vault must reject tokens that do not match the active Firebase UID.');

assert.ok(router.includes('"vl-native-settings-google-connect"')
  && router.includes('NativeLoginActivity.EXTRA_AUTH_ONLY'),
  'Native Settings must be able to refresh Google authorization without leaving its screen.');
assert.ok(router.includes('"vl-native-settings-drive-action"')
  && router.includes('runDriveAction'),
  'Native Settings Drive list/restore/delete actions must route to the native client.');
assert.ok(router.includes('"settings:smartBackup"')
  && router.includes('NativeGoogleDriveClient.uploadBackup'),
  'Smart backup must upload a Native Room snapshot to Google Drive.');
assert.ok(router.includes('"settings:restoreBackup"')
  && router.includes('restoreNativeSnapshot'),
  'JSON and Drive restores must both enter the native Room restore path.');
assert.ok(router.includes('sanitizeBackupSettings')
  && router.includes('NativeCredentialFieldGuard.isSensitiveKey(key)')
  && credentialGuard.includes('normalized.contains("apikey")')
  && credentialGuard.includes('normalized.endsWith("token")'),
  'Backup settings must use the shared case-normalized API key and OAuth token guard.');

const sanitizeStart = router.indexOf('private fun sanitizeBackupSettings(input: JSONObject)');
const sanitizeEnd = router.indexOf('private fun runHistoryAction(', sanitizeStart);
assert.ok(sanitizeStart >= 0 && sanitizeEnd > sanitizeStart,
  'Native Drive backup must retain a bounded settings sanitizer.');
const sanitizer = router.slice(sanitizeStart, sanitizeEnd);
assert.ok(sanitizer.includes('sanitizeBackupValue(input.get(key))')
  && sanitizer.includes('is JSONObject -> sanitizeBackupSettings(value)')
  && sanitizer.includes('is JSONArray -> JSONArray()')
  && sanitizer.includes('sanitizeBackupValue(value.opt(index))'),
  'Native Drive backup credential removal must recursively inspect nested objects and arrays.');

assert.ok(login.includes('NativeGoogleDriveTokenVault.save')
  && login.includes('NativeGoogleDriveTokenVault.get'),
  'Native login must verify and store the account-bound token before opening Native Shell.');

console.log('Native Google Drive client and secure token vault contracts passed.');
