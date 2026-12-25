import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const apiManager = readFileSync('src/services/apiKeyManager.ts', 'utf8');
const googleAuth = readFileSync('src/services/googleAuth.ts', 'utf8');
const serviceKeys = readFileSync('src/services/serviceKeys.ts', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const apiKeyCard = readFileSync('src/components/ApiKeyCard.tsx', 'utf8');
const tabSettings = readFileSync('src/components/TabSettings.tsx', 'utf8');
const nativeBridge = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);
const widgetSecretStore = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/WidgetSecretStore.java',
  'utf8',
);

const apiSaveStart = apiManager.indexOf('export function saveApiKeyManagerConfig');
const apiSaveEnd = apiManager.indexOf('if (typeof window', apiSaveStart);
assert.ok(apiSaveStart >= 0 && apiSaveEnd > apiSaveStart, 'AI-key save boundary must be present.');
const apiSave = apiManager.slice(apiSaveStart, apiSaveEnd);
const apiNativeStart = apiSave.indexOf('if (isNativeAndroid()) {');
const apiNativeEnd = apiSave.indexOf('} else {', apiNativeStart);
assert.ok(apiNativeStart >= 0 && apiNativeEnd > apiNativeStart, 'AI-key native persistence branch must be explicit.');
const apiNativeBranch = apiSave.slice(apiNativeStart, apiNativeEnd);
assert.ok(!apiNativeBranch.includes('localStorage.setItem'), 'Android AI keys must never be newly persisted in localStorage.');
assert.ok(!apiNativeBranch.includes('Preferences.set'), 'Android AI keys must never be newly persisted in unencrypted Preferences.');
assert.ok(apiManager.includes('saveSecureApiKeys({ payload })'), 'AI keys must be written through the Android secure vault.');
assert.ok(apiManager.includes('verified.payload !== payload'), 'AI vault writes must be read-back verified before legacy copies are removed.');
assert.ok(apiManager.includes('// Persist even an empty-slot config:'), 'Native routing settings must survive restart even when no API-key slot is configured.');
assert.ok(apiManager.includes('localStorage.removeItem(STORAGE_KEY)'), 'Successful AI vault migration must remove the historical localStorage copy.');
assert.ok(apiManager.includes('Preferences.remove({ key: STORAGE_KEY })'), 'Successful AI vault migration must remove the historical Preferences copy.');
assert.ok(apiManager.indexOf('verified.payload !== payload') < apiManager.indexOf('localStorage.removeItem(STORAGE_KEY)'), 'AI legacy plaintext must remain until encrypted read-back verification succeeds.');
assert.ok(apiManager.includes('secureResult?.decryptFailed'), 'A failed GCM decrypt must not trigger replacement-key generation or deletion.');
assert.ok(apiManager.includes('if (secureResult?.payload?.trim() && !secureCfg)'), 'Malformed decrypted AI vault content must not overwrite the encrypted vault or recovery copies.');
const selectionStart = apiManager.indexOf('let selected: ApiKeyManagerConfig;');
const selectionEnd = apiManager.indexOf('// If a user edit raced hydration', selectionStart);
const selectionCode = apiManager.slice(selectionStart, selectionEnd);
assert.ok(selectionCode.includes('if (secureCfg && secureResult?.encrypted === true)'), 'A verified encrypted AI vault must be authoritative over stale plaintext copies.');
assert.ok(selectionCode.indexOf('selected = secureCfg;') < selectionCode.indexOf('usableStoredKeyCount(prefsCfg)'), 'Stale Preferences must not resurrect intentionally deleted API keys after secure migration.');
assert.ok(apiManager.includes('nativeApiKeyVaultWriteQueue'), 'Concurrent AI-key saves must be serialized to keep last-write ordering.');
assert.ok(apiManager.includes('export async function flushNativeApiKeyVaultWrites()'), 'Native API-key UI must be able to await durable vault completion.');
assert.ok(apiManager.includes('if (nativeApiKeyVaultWriteError)'), 'Queued vault failures must be returned to the waiting save flow.');
assert.ok(tabSettings.includes('await flushNativeApiKeyVaultWrites()'), 'AI key save, paste and test flows must wait for encrypted persistence before reporting success or testing.');
const saveSlotHandler = tabSettings.slice(
  tabSettings.indexOf('const handleSaveSlot = async'),
  tabSettings.indexOf('const handlePasteToSlot', tabSettings.indexOf('const handleSaveSlot = async')),
);
assert.ok(saveSlotHandler.indexOf('await flushNativeApiKeyVaultWrites()') < saveSlotHandler.indexOf("severity: 'success'"), 'AI slot save success must be shown only after the Keystore write succeeds.');
const pasteSlotHandler = tabSettings.slice(
  tabSettings.indexOf('const handlePasteToSlot'),
  tabSettings.indexOf('const handleTestSlot'),
);
assert.ok(pasteSlotHandler.indexOf('await flushNativeApiKeyVaultWrites()') < pasteSlotHandler.indexOf("severity: 'success'"), 'Clipboard-paste success must wait for the Keystore write.');
const testSlotHandler = tabSettings.slice(tabSettings.indexOf('const handleTestSlot'), tabSettings.indexOf('useEffect(() => {', tabSettings.indexOf('const handleTestSlot')));
assert.ok(testSlotHandler.indexOf('await flushNativeApiKeyVaultWrites()') < testSlotHandler.indexOf('testApiKeySlot(target)'), 'Live API testing must not run before the key is durably stored.');
const addSlotHandler = tabSettings.slice(
  tabSettings.indexOf('const handleAddKeySlot = async'),
  tabSettings.indexOf('const handleSlotFieldChange'),
);
assert.ok(addSlotHandler.includes('await flushApiKeyManagerChange'), 'Adding an API slot must await durable vault storage.');
const deleteSlotHandler = tabSettings.slice(
  tabSettings.indexOf('const handleDeleteKeySlot'),
  tabSettings.indexOf('const handleSlotFieldChange'),
);
assert.ok(deleteSlotHandler.indexOf('await flushApiKeyManagerChange') < deleteSlotHandler.indexOf('dispatchActionTtsEvent'), 'Delete success feedback must follow durable vault storage.');
const resetStatusHandler = tabSettings.slice(tabSettings.indexOf('const handleResetKeyStatuses'), tabSettings.indexOf('const handleSlotFieldChange'));
assert.ok(resetStatusHandler.indexOf('await flushApiKeyManagerChange') < resetStatusHandler.indexOf('onSpeakText'), 'Reset-status voice confirmation must follow durable vault storage.');
assert.ok(tabSettings.includes('setKeyManagerConfig(upsertApiKeySlot(nextSlot));\n                            void flushApiKeyManagerChange'), 'Toggling an API slot must flush its encrypted configuration.');
assert.ok(tabSettings.includes("void flushApiKeyManagerChange('Cấu hình định tuyến AI')"), 'Routing and cooldown settings must be flushed to the encrypted vault.');

assert.ok(apiManager.includes('apiKeyVaultInitialization'), 'Concurrent API-vault hydration calls must share one initialization promise.');
assert.ok(apiManager.includes('ứng dụng sẽ thử lại khi cầu nối sẵn sàng'), 'A temporarily unavailable Capacitor bridge must not permanently suppress later vault hydration retries.');

const serviceSaveStart = serviceKeys.indexOf('export async function saveServiceApiKeys');
const serviceSave = serviceKeys.slice(serviceSaveStart);
const serviceNativeStart = serviceSave.indexOf('if (isNativeAndroid()) {');
const serviceNativeEnd = serviceSave.indexOf('} else {', serviceNativeStart);
assert.ok(serviceNativeStart >= 0 && serviceNativeEnd > serviceNativeStart, 'Service-key native persistence branch must be explicit.');
const serviceNativeBranch = serviceSave.slice(serviceNativeStart, serviceNativeEnd);
assert.ok(!serviceNativeBranch.includes('localStorage.setItem'), 'Android service keys must never be persisted in localStorage.');
assert.ok(!serviceNativeBranch.includes('Preferences.set'), 'Android service keys must never be persisted in unencrypted Preferences.');
assert.ok(serviceKeys.includes('saveSecureServiceApiKeys({ payload })'), 'Service keys must use the dedicated encrypted Android vault.');
assert.ok(serviceKeys.includes('verified.payload !== payload'), 'Service-key vault writes must be read-back verified.');
assert.ok(serviceKeys.includes('notifyNativeVaultError(error instanceof Error ? error.message'), 'Native service-key save failures must emit a visible vault warning.');
assert.ok(serviceKeys.includes('secure?.decryptFailed'), 'Service-key decrypt failure must preserve the existing vault and legacy recovery data.');
assert.ok(serviceKeys.includes("if (!parsedValue || typeof parsedValue !== 'object' || Array.isArray(parsedValue))"), 'Malformed decrypted service vault content must not trigger a destructive migration.');
assert.ok(serviceKeys.includes('await initApiKeyManagerVault()'), 'Service-key migration must wait for AI-key vault hydration before synchronizing Gemini.');
assert.ok(serviceKeys.includes('if (isNativeAndroid()) await initApiKeyManagerVault();'), 'Saving a service Gemini key must wait for AI vault hydration to avoid a stale overwrite.');
assert.ok(serviceKeys.includes('Preferences.remove({ key: SERVICE_KEYS_STORAGE_KEY })'), 'Service-key migration must clear the legacy Preferences mirror after verification.');
assert.ok(serviceKeys.indexOf('verified.payload !== payload') < serviceKeys.indexOf('localStorage.removeItem(SERVICE_KEYS_STORAGE_KEY)'), 'Service-key legacy plaintext must remain until encrypted read-back verification succeeds.');

assert.ok(bridge.includes('saveSecureServiceApiKeys'), 'Capacitor bridge must expose encrypted service-key writes.');
assert.ok(bridge.includes('loadSecureServiceApiKeys'), 'Capacitor bridge must expose encrypted service-key reads.');
assert.ok(bridge.includes('decryptFailed?: boolean'), 'Bridge types must expose vault decryption failure.');
assert.ok(app.includes('await initApiKeyManagerVault();') && app.includes('await initServiceApiKeys();'), 'Application startup must hydrate the two vaults in order.');
assert.ok(app.includes("window.addEventListener('vl-native-api-vault-error', handleApiVaultError)"), 'Vault migration and persistence warnings must be visible even when Settings is not mounted.');
assert.ok(app.includes('void saveServiceApiKeys(patch).catch(() =>'), 'Native event persistence failures must be handled without unhandled promise rejections.');
assert.ok(apiKeyCard.includes('catch (error)'), 'API key UI must surface persistence failures instead of showing a false success.');

assert.ok(nativeBridge.includes('public void saveSecureServiceApiKeys(PluginCall call)'), 'Android bridge must implement service-key vault writes.');
assert.ok(nativeBridge.includes('public void loadSecureServiceApiKeys(PluginCall call)'), 'Android bridge must implement service-key vault reads.');
assert.ok(nativeBridge.includes('ViLuongServiceApiVaultAesKey'), 'Service keys must use a Keystore alias separate from AI keys.');
assert.ok(nativeBridge.includes('getOrCreateServiceVaultSecretKey()'), 'Service-key writes must use the dedicated isolated Keystore key.');
assert.ok(nativeBridge.includes('getExistingServiceVaultSecretKey()'), 'Service-key reads must require the original dedicated Keystore key.');
assert.ok(nativeBridge.includes('Could not decrypt the existing service API vault entry'), 'Service vault decrypt errors must leave ciphertext untouched.');
assert.ok(nativeBridge.includes('Android did not stage the encrypted service-key vault'), 'Service vault writes must durably stage ciphertext before publishing it.');
assert.ok(nativeBridge.includes('Android did not publish the verified encrypted API-key vault'), 'AI vault must publish only after staged ciphertext is decrypted and verified.');
assert.ok(nativeBridge.includes('Android did not publish the verified encrypted service-key vault'), 'Service vault must publish only after staged ciphertext is decrypted and verified.');
assert.ok(nativeBridge.includes('API_VAULT_KEY + "_staging"'), 'AI vault must stage writes without overwriting the previous active ciphertext.');
assert.ok(nativeBridge.includes('SERVICE_API_VAULT_KEY + "_staging"'), 'Service vault must stage writes without overwriting the previous active ciphertext.');
assert.ok(nativeBridge.includes('getExistingVaultSecretKey(), new GCMParameterSpec(128, stagedIv)'), 'AI staging verification must require the existing Keystore key.');
assert.ok(nativeBridge.includes('getExistingServiceVaultSecretKey(), new GCMParameterSpec(128, stagedIv)'), 'Service staging verification must require its existing isolated Keystore key.');
assert.ok(nativeBridge.includes('Android did not stage the encrypted API-key vault'), 'AI vault writes must durably stage ciphertext before publishing it.');
assert.ok(nativeBridge.includes('WidgetSecretStore.save(getContext(), key);') && nativeBridge.includes('call.reject("Không thể lưu khóa thời tiết an toàn cho widget."'), 'Widget-key save failures must not report success.');
assert.ok(widgetSecretStore.includes('private static SecretKey existingKey()'), 'Widget reads must require the original Keystore key.');
const widgetReadStart = widgetSecretStore.indexOf('static String read(Context context)');
const widgetRead = widgetSecretStore.slice(widgetReadStart);
assert.ok(widgetSecretStore.includes('cipher.init(Cipher.DECRYPT_MODE, existingKey(),'), 'Widget decryption must use the existing device Keystore key.');
assert.ok(!widgetRead.includes('getOrCreateKey()'), 'Widget reads must not generate replacement keys that invalidate old ciphertext.');
assert.ok(widgetSecretStore.includes('.commit()'), 'Widget secret changes must use a committed encrypted write.');

const googleSaveStart = googleAuth.indexOf('export async function saveGoogleAccessToken(');
const googleSaveEnd = googleAuth.indexOf('function formatGoogleSignInError', googleSaveStart);
assert.ok(googleSaveStart >= 0 && googleSaveEnd > googleSaveStart, 'Google access token save boundary must be present.');
const googleSave = googleAuth.slice(googleSaveStart, googleSaveEnd);
const googleNativeStart = googleSave.indexOf('if (Capacitor.isNativePlatform()) {');
const googleNativeEnd = googleSave.indexOf('  try {\n    localStorage.setItem(TOKEN_STORAGE_KEY, token);', googleNativeStart);
assert.ok(googleNativeStart >= 0 && googleNativeEnd > googleNativeStart, 'Native Google token persistence branch must be explicit.');
const googleNativeBranch = googleSave.slice(googleNativeStart, googleNativeEnd);
assert.ok(!googleNativeBranch.includes('localStorage.setItem'), 'New Android Google access tokens must never be persisted to plaintext localStorage.');
assert.ok(googleNativeBranch.includes('nativeSaveGoogleDriveAccessToken'), 'Android Google access tokens must use the encrypted Native Keystore bridge.');
assert.ok(googleNativeBranch.includes('notifyNativeCredentialVaultError'), 'Google token Keystore failures must be visible to the user.');
const googleRestoreStart = googleAuth.indexOf('async function restoreNativeGoogleAccessToken');
const googleRestoreEnd = googleAuth.indexOf('async function activateAccountScope', googleRestoreStart);
const googleRestore = googleAuth.slice(googleRestoreStart, googleRestoreEnd);
assert.ok(googleRestore.includes('legacyProfile?.uid === uid'), 'Legacy token migration must only apply to the same Firebase UID.');
const legacyMigrationStart = googleRestore.indexOf('const legacyProfile = getStoredGoogleProfile();');
const legacyMigration = googleRestore.slice(legacyMigrationStart);
const encryptedSaveStart = legacyMigration.indexOf('if (saved)');
const encryptedSaveEnd = legacyMigration.indexOf('notifyNativeCredentialVaultError(', encryptedSaveStart);
assert.ok(encryptedSaveStart >= 0 && encryptedSaveEnd > encryptedSaveStart, 'Legacy token migration must have a separate encrypted-save success branch.');
assert.ok(legacyMigration.slice(encryptedSaveStart, encryptedSaveEnd).includes('clearLegacyGoogleAccessToken();'), 'Legacy Google tokens must be cleared after successful encrypted migration.');
const migrationFailure = legacyMigration.slice(encryptedSaveEnd);
assert.ok(legacyMigration.includes('retain its existing copy for a later migration'), 'A failed migration must preserve existing recovery data without writing a fresh plaintext token.');
const migrationFailureEnd = migrationFailure.indexOf('return legacyToken.token;');
const migrationFailureBranch = migrationFailure.slice(0, migrationFailureEnd);
assert.ok(migrationFailureEnd >= 0 && !migrationFailureBranch.includes('clearLegacyGoogleAccessToken();'), 'Failed encrypted migration must not delete the legacy Google token.');


console.log('Android API-key vault security and migration: 76 assertions passed.');
