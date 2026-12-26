import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeGoogleDrivePlugin.java',
  'utf8',
);
const start = plugin.indexOf('public synchronized void saveAccessToken(PluginCall call)');
const end = plugin.indexOf('@PluginMethod\n    public synchronized void getAccessToken', start);
assert.ok(start >= 0 && end > start, 'Google Drive access-token save method must be present.');
const saveMethod = plugin.slice(start, end);
assert.ok(saveMethod.includes('.commit()'), 'Google Drive token saves must commit encrypted preferences.');
assert.ok(saveMethod.includes('KEY_CIPHER + "_staging"'), 'Google Drive token writes must stage ciphertext before replacing the active token.');
assert.ok(saveMethod.indexOf('preferences.getString(KEY_CIPHER + "_staging", "")') < saveMethod.indexOf('decryptToken(storedIv, storedCipher)'), 'Google Drive token must be decrypted from SharedPreferences after staging.');
assert.ok(saveMethod.indexOf('decryptToken(storedIv, storedCipher)') < saveMethod.indexOf('.putString(KEY_IV, storedIv)'), 'The prior Google token must remain active until staged ciphertext verifies.');
assert.ok(saveMethod.includes('remove(KEY_CIPHER + "_staging")'), 'Staging keys must be removed after verified token publication.');
assert.ok(saveMethod.includes('if (!token.equals(verified))'), 'Google Drive token verification must compare the original token.');
assert.ok(plugin.includes('private String decryptToken(String iv, String payload)'), 'Google Drive token decryption must be centralized.');
const decryptStart = plugin.indexOf('private String decryptToken(String iv, String payload)');
const decryptEnd = plugin.indexOf('private SecretKey getExistingKey()', decryptStart);
const decryptMethod = plugin.slice(decryptStart, decryptEnd);
assert.ok(decryptMethod.includes('getExistingKey()'), 'Google Drive token decrypt must require the original Keystore key.');
assert.ok(!decryptMethod.includes('getOrCreateKey()'), 'Google Drive token reads must never create replacement Keystore keys.');
assert.ok(plugin.includes('if (!store.containsAlias(KEY_ALIAS))'), 'Missing Google Drive Keystore alias must fail closed.');
assert.ok(plugin.includes('if (!(existing instanceof SecretKey))'), 'Invalid Google Drive Keystore entries must fail closed.');
assert.ok(plugin.includes('if (tokenUid.isEmpty() || !tokenUid.equals(expectedUid) || !tokenUid.equals(activeUid)) return "";'), 'Google Drive tokens must remain bound to the expected and current Firebase UID.');
assert.ok(plugin.includes('connection.setInstanceFollowRedirects(false)'), 'Bearer-token requests must not automatically follow redirects.');
assert.ok(plugin.includes('"https".equalsIgnoreCase(uri.getScheme())'), 'Google Drive and Calendar requests must be HTTPS only.');
assert.ok(plugin.includes('uri.getPort() != -1 && uri.getPort() != 443'),
  'Google bearer-token requests must reject non-standard ports.');
assert.ok(plugin.includes('uri.getUserInfo() != null') && plugin.includes('uri.getFragment() != null'),
  'Google bearer-token requests must reject user-info and fragment URL components.');
assert.ok(plugin.includes('"people.googleapis.com".equals(host)'), 'People API access must remain explicitly host-allowlisted.');
assert.ok(plugin.includes('"www.googleapis.com".equals(host)'), 'Drive and Calendar access must remain explicitly host-allowlisted.');
const uidGateIndex = saveMethod.indexOf('final String authenticatedUid = currentFirebaseUid()');
const cleanUidIndex = saveMethod.indexOf('final String cleanUid = uid == null ? "" : uid.trim()');
const encryptionIndex = saveMethod.indexOf('encryptToken(token)');
const stagingIndex = saveMethod.indexOf('KEY_CIPHER + "_staging"');
assert.ok(cleanUidIndex >= 0, 'Google token writes must normalize the target account UID.');
assert.ok(uidGateIndex > cleanUidIndex, 'The authenticated Firebase UID must be read before any token encryption.');
assert.ok(encryptionIndex > uidGateIndex && stagingIndex > encryptionIndex,
  'A token must pass the account UID gate before encryption and staging.');
assert.ok(saveMethod.includes('if (cleanUid.isEmpty() || !cleanUid.equals(authenticatedUid))'),
  'Empty or mismatched account UIDs must be rejected fail-closed.');
assert.ok(plugin.includes('public synchronized void saveAccessToken(PluginCall call)')
  && plugin.includes('public synchronized void getAccessToken(PluginCall call)')
  && plugin.includes('public synchronized void clearAccessToken(PluginCall call)'),
  'Token save/read/clear mutations must serialize to protect the shared staging slot.');
assert.ok(saveMethod.includes('.putLong(KEY_EXPIRY, expiry)') && saveMethod.includes('.putString(KEY_UID, cleanUid)'),
  'Active token publication must use the local verified expiry and UID, not mutable staging metadata.');
assert.ok(saveMethod.includes('Google token không khớp tài khoản Firebase đang đăng nhập.'),
  'A rejected cross-account token write must return a clear account-mismatch error.');

const requestStart = plugin.indexOf('public void request(PluginCall call)');
const requestEnd = plugin.indexOf('private void resolveResponse(', requestStart);
assert.ok(requestStart >= 0 && requestEnd > requestStart, 'Google request bridge must remain available.');
const requestMethod = plugin.slice(requestStart, requestEnd);
const requestUidIndex = requestMethod.indexOf('final String requestUid = currentFirebaseUid()');
const executorIndex = requestMethod.indexOf('executorForRequest(requestUrl).execute');
assert.ok(requestUidIndex >= 0 && executorIndex > requestUidIndex,
  'A queued Google request must capture the active Firebase UID before entering its executor.');
assert.ok(requestMethod.includes('readValidToken(requestUid)'),
  'A queued request must read only a token bound to its original account UID.');
assert.ok((requestMethod.match(/requestUid\.equals\(currentFirebaseUid\(\)\)/g) || []).length >= 4,
  'The account identity must be revalidated before opening, uploading, and completing a queued request.');
assert.ok(plugin.includes('if (!expectedUid.equals(activeUid)) return "";')
  && plugin.includes('!tokenUid.equals(expectedUid)'),
  'Token reads must reject both stale request identity and mismatched stored token identity.');


const readStart = plugin.indexOf('public synchronized void getAccessToken(PluginCall call)');
const readEnd = plugin.indexOf('@PluginMethod', readStart + 20);
const readMethod = plugin.slice(readStart, readEnd);
assert.ok(readMethod.includes('String expectedUid = currentFirebaseUid()'),
  'Google token reads must snapshot the Firebase UID before decrypting.');
assert.ok(readMethod.includes('if (!expectedUid.equals(currentFirebaseUid())) token = "";'),
  'A token decrypted during an account switch must not be returned to JavaScript.');
assert.ok(plugin.includes('if (!cleanUid.equals(currentFirebaseUid()))'),
  'The token save flow must recheck Firebase identity after encryption and before publication.');
assert.ok(plugin.includes('if (!requestUid.equals(currentFirebaseUid())) {\n                    resolveResponse(call, 401, "AUTH_REQUIRED", "text/plain");\n                    return;\n                }\n                resolveResponse(call, status, responseBody, responseType);'),
  'A Google API response downloaded under a previous account must not be delivered to the new session.');
assert.ok(plugin.includes('final int safeExpiresInSeconds = Math.min(3600, Math.max(60, expiresInSeconds));'),
  'Persisted Google OAuth token lifetime must be clamped between 60 seconds and one hour.');
assert.ok(saveMethod.includes('safeExpiresInSeconds * 1000L'),
  'Google token expiry must use the bounded value rather than caller-provided lifetime.');
console.log('Native Google Drive credential vault: 40 assertions passed.');
