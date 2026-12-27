import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'android/app/src/main/java/com/viluong/ai/business/';
const vault = readFileSync(root + 'NativeApiKeyVault.java', 'utf8');
const engine = readFileSync(root + 'NativeAssistantEngine.kt', 'utf8');
const plugin = readFileSync(root + 'NativeAssistantPlugin.java', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const apiManager = readFileSync('src/services/apiKeyManager.ts', 'utf8');
const mainActivity = readFileSync(root + 'MainActivity.java', 'utf8');
const legacyBridge = readFileSync(root + 'ViLuongBridgePlugin.java', 'utf8');
const tabAssistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');

for (const value of ['vl_secure_api_vault', 'api_slots_enc', 'ViLuongApiVaultAesKey']) {
  assert.ok(vault.includes(value), 'Native transport must read the existing encrypted API vault: ' + value);
  assert.ok(legacyBridge.includes(value), 'Vault contract must match the existing React bridge: ' + value);
}
assert.ok(vault.includes('getExisting') === false, 'Read-only vault access must not create or rotate Keystore keys.');
assert.ok(vault.includes('KeyStore.getInstance("AndroidKeyStore")'));
assert.ok(vault.includes('import java.security.KeyStoreException;'));
assert.ok(!vault.includes('import android.security.keystore.KeyStoreException;'));
assert.ok(vault.includes('Cipher.DECRYPT_MODE'));
assert.ok(!vault.includes('.edit()') && !vault.includes('putString(') && !vault.includes('remove('),
  'Native API vault reader must never mutate or clear saved credentials.');

assert.ok(plugin.includes('@CapacitorPlugin(name = "NativeAssistant")'));
assert.ok(plugin.includes('IO_EXECUTOR.execute'), 'Provider HTTP must not execute on the Android UI thread.');
assert.ok(plugin.includes('NativeAssistantEngine.completeConfiguredSlot'));
assert.ok(mainActivity.includes('registerPlugin(NativeAssistantPlugin.class)'));

assert.ok(bridge.includes("registerPlugin<NativeAssistantPlugin>('NativeAssistant')"));
assert.ok(bridge.includes('slotId: string'));
assert.ok(!bridge.slice(bridge.indexOf('export interface NativeAssistantPlugin'), bridge.indexOf('export interface NativeGoogleDrivePlugin'))
  .includes('apiKey:'), 'React bridge options must not contain an API Key.');
assert.ok(engine.includes('NativeApiKeyVault.readConfig(context)'));
assert.ok(engine.includes('instanceFollowRedirects = false'));
assert.ok(engine.includes('NativeAssistantHttpException(status'));
assert.ok(engine.includes('responseMimeType'), 'Gemini JSON response mode must be preserved.');
assert.ok(engine.includes('inlineData') && engine.includes('image_url'),
  'Native transport must preserve Gemini and OpenAI-compatible image payloads.');
assert.ok(engine.includes('import java.util.LinkedHashMap'));
assert.ok(engine.includes('fallbackEndpoint') && engine.includes('gemini-2.5-flash'),
  'Native Gemini transport must retain the configured-model 404 fallback.');
const endpointGuard = readFileSync(root + 'NativeAssistantEndpointGuard.java', 'utf8');
assert.ok(engine.includes('NativeAssistantEndpointGuard.requireAllowed(normalizeChatEndpoint(base))'),
  'Native provider endpoints must pass through the strict Native allowlist before API credentials are attached.');
assert.ok(endpointGuard.includes('"http".equals(normalizedScheme) && isLoopbackHost(host)')
  && endpointGuard.includes('"localhost".equals(normalized)'),
  'Custom development HTTP is allowed only for exact loopback hosts.');

const directStart = apiManager.indexOf('async function callProviderDirectHttps(');
const nativeStart = apiManager.indexOf('nativeExecuteAssistantProvider({', directStart);
const browserFetch = apiManager.indexOf('const resp = await fetch(url', directStart);
assert.ok(directStart >= 0 && nativeStart > directStart && browserFetch > nativeStart);
const nativeCall = apiManager.slice(nativeStart, browserFetch);
const providerBlockEnd = apiManager.indexOf('\nasync function callProviderViaProxyOrDirect', directStart);
const providerBlock = apiManager.slice(directStart, providerBlockEnd > directStart ? providerBlockEnd : browserFetch);
assert.ok(nativeCall.includes('slotId: slot.id'));
assert.ok(providerBlock.indexOf('flushNativeApiKeyVaultWrites()') < providerBlock.indexOf('nativeExecuteAssistantProvider({'));
assert.ok(!nativeCall.includes('apiKey:'), 'The React layer must not forward the API Key to NativeAssistant.');

assert.ok(vault.includes('vl_secure_service_api_vault'));
assert.ok(vault.includes('service_keys_enc'));
assert.ok(vault.includes('ViLuongServiceApiVaultAesKey'));
assert.ok(engine.includes('NativeApiKeyVault.readServiceConfig(context)'));
assert.ok(engine.includes('completeGeminiServiceFallback'));
assert.ok(plugin.includes('executeGeminiFallback'));
assert.ok(bridge.includes('nativeExecuteGeminiServiceFallback'));
assert.ok(tabAssistant.includes('nativeExecuteGeminiServiceFallback({'));
assert.ok(!tabAssistant.includes('getEffectiveGeminiKey'));
assert.ok(!tabAssistant.includes('generativelanguage.googleapis.com'),
  'TabAssistant must not send Gemini API requests directly from WebView.');
assert.ok(!tabAssistant.includes('encodeURIComponent(directGeminiKey)'),
  'The Android Gemini service key must never be serialized into a WebView URL.');

console.log('Native Assistant Bridge contract: API vault isolation, registration, JSON/image transport and React routing assertions passed.');
