import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeGoogleDrivePlugin.java',
  'utf8',
);
const start = plugin.indexOf('public void saveAccessToken(PluginCall call)');
const end = plugin.indexOf('@PluginMethod\n    public void getAccessToken', start);
assert.ok(start >= 0 && end > start, 'Google Drive access-token save method must be present.');
const saveMethod = plugin.slice(start, end);
assert.ok(saveMethod.includes('.commit()'), 'Google Drive token saves must commit encrypted preferences.');
assert.ok(saveMethod.indexOf('if (saved)') < saveMethod.indexOf('decryptToken(encrypted[0], encrypted[1])'), 'Google Drive token persistence must be read-back verified after commit.');
assert.ok(saveMethod.includes('if (!token.equals(verified))'), 'Google Drive token verification must compare the original token.');
assert.ok(plugin.includes('private String decryptToken(String iv, String payload)'), 'Google Drive token decryption must be centralized.');
const decryptStart = plugin.indexOf('private String decryptToken(String iv, String payload)');
const decryptEnd = plugin.indexOf('private SecretKey getExistingKey()', decryptStart);
const decryptMethod = plugin.slice(decryptStart, decryptEnd);
assert.ok(decryptMethod.includes('getExistingKey()'), 'Google Drive token decrypt must require the original Keystore key.');
assert.ok(!decryptMethod.includes('getOrCreateKey()'), 'Google Drive token reads must never create replacement Keystore keys.');
assert.ok(plugin.includes('if (!store.containsAlias(KEY_ALIAS))'), 'Missing Google Drive Keystore alias must fail closed.');
assert.ok(plugin.includes('if (!(existing instanceof SecretKey))'), 'Invalid Google Drive Keystore entries must fail closed.');
assert.ok(plugin.includes('if (tokenUid.isEmpty() || !tokenUid.equals(currentFirebaseUid())) return "";'), 'Google Drive tokens must remain bound to the current Firebase UID.');
assert.ok(plugin.includes('connection.setInstanceFollowRedirects(false)'), 'Bearer-token requests must not automatically follow redirects.');
assert.ok(plugin.includes('"https".equalsIgnoreCase(uri.getScheme())'), 'Google Drive and Calendar requests must be HTTPS only.');
assert.ok(plugin.includes('"people.googleapis.com".equals(host)'), 'People API access must remain explicitly host-allowlisted.');
assert.ok(plugin.includes('"www.googleapis.com".equals(host)'), 'Drive and Calendar access must remain explicitly host-allowlisted.');
console.log('Native Google Drive credential vault: 13 assertions passed.');
