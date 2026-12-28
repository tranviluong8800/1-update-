import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cipher = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativePayloadCipher.java',
  'utf8',
);
const bridge = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);

const roomDecrypt = cipher.slice(
  cipher.indexOf('public static String decrypt('),
  cipher.indexOf('private static SecretKey getExistingKey('),
);
assert.ok(roomDecrypt.includes('getExistingKey()'), 'Room decrypt must only use an already-existing Keystore key.');
assert.ok(!roomDecrypt.includes('getOrCreateKey()'), 'Room decrypt must never create a replacement key.');
const roomExistingKey = cipher.slice(
  cipher.indexOf('private static SecretKey getExistingKey('),
  cipher.indexOf('private static SecretKey getOrCreateKey('),
);
assert.ok(roomExistingKey.includes('store.containsAlias(KEY_ALIAS)'), 'Room decrypt must detect a missing key alias.');
assert.ok(roomExistingKey.includes('throw new KeyStoreException'), 'Room decrypt must fail closed when the original key is unavailable.');

const apiSave = bridge.slice(
  bridge.indexOf('public void saveSecureApiKeys('),
  bridge.indexOf('public void loadSecureApiKeys('),
);
assert.ok(apiSave.includes('call.reject('), 'API vault encryption failure must be reported to the caller.');
assert.ok(!apiSave.includes('putString(API_VAULT_KEY, payload)'), 'API vault must never write a plaintext fallback.');
assert.ok(!apiSave.includes('putBoolean("is_enc", false)'), 'API vault must never label plaintext as an accepted secure save.');

const apiLoad = bridge.slice(
  bridge.indexOf('public void loadSecureApiKeys('),
  bridge.indexOf('public void clearSecureApiKeys('),
);
assert.ok(apiLoad.includes('getExistingVaultSecretKey()'), 'Encrypted API vault load must use an existing Keystore key.');
assert.ok(!apiLoad.includes('getOrCreateVaultSecretKey()'), 'Encrypted API vault load must not generate a replacement key.');
assert.ok(apiLoad.includes('decryptFailed'), 'API vault must expose a non-destructive decrypt failure signal.');
assert.ok(apiLoad.includes('was left unchanged'), 'API vault decrypt failure must preserve the stored ciphertext.');

console.log('Keystore restore guard: 10 assertions passed.');
