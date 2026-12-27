import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationActivity.kt',
  'utf8',
);
const vaultMigration = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeLegacySecureVaultMigration.kt',
  'utf8',
);
const login = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeLoginActivity.kt',
  'utf8',
);
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const browserMigration = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeShellOverlayHost.kt',
  'utf8',
);
const router = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeShellActionRouter.kt',
  'utf8',
);
const credentialGuard = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeCredentialFieldGuard.java',
  'utf8',
);

assert.ok(migration.includes('class NativeDataMigrationActivity : Activity()')
  && migration.includes('WebView(this)')
  && migration.includes('loadDataWithBaseURL(\n                "\$LEGACY_ORIGIN/"'),
  'The one-time migration must use a minimal same-origin Android WebView, without loading the old React/Capacitor UI.');
assert.ok(migration.includes('LEGACY_ORIGIN = "https://localhost"')
  && migration.includes("origin !== 'https://localhost'"),
  'The migration must only read the trusted legacy app origin.');
assert.ok(migration.includes('vl_orders') && migration.includes('vl_customers')
  && migration.includes('vl_inventory') && migration.includes('vl_settings'),
  'The migration must include the business data sets and user settings.');
assert.ok(migration.includes('repository.restoreSnapshot(')
  && migration.includes('if (currentOrders.isEmpty()) oldOrders else null')
  && migration.includes('if (currentCustomers.isEmpty()) oldCustomers else null')
  && migration.includes('if (currentInventory.isEmpty()) oldInventory else null'),
  'Legacy business data must only fill empty Room tables and never overwrite existing native records.');

const webViewCallbackAt = migration.indexOf('webView.evaluateJavascript(LEGACY_STORAGE_EXPORT_SCRIPT)');
const executorAt = migration.indexOf('migrationExecutor.execute {', webViewCallbackAt);
const roomImportAt = migration.indexOf('val result = importLegacyPayload(payload)', executorAt);
const migrationCompleteCommitAt = migration.indexOf('.putBoolean(KEY_COMPLETE, true)', roomImportAt);
const returnToUiAt = migration.indexOf('handler.post {', migrationCompleteCommitAt);
assert.ok(migration.includes('Executors.newSingleThreadExecutor'),
  'Legacy Room import must use a dedicated background executor.');
assert.ok(webViewCallbackAt >= 0 && executorAt > webViewCallbackAt && roomImportAt > executorAt,
  'WebView JavaScript callback must dispatch the Room migration instead of running DAO operations on the main thread.');
assert.ok(migrationCompleteCommitAt > roomImportAt && migration.includes('check(committed)'),
  'Migration completion must be persisted and checked only after the Room import succeeds.');
assert.ok(returnToUiAt > migrationCompleteCommitAt,
  'Native shell navigation must return to the Android main thread after durable import completion.');
assert.ok(migration.includes('migrationExecutor.shutdown()'),
  'The migration executor must be shut down cleanly without interrupting an already-running import.');

const onCreateAt = migration.indexOf('override fun onCreate(savedInstanceState: Bundle?)');
const captureExecutorAt = migration.indexOf('migrationExecutor.execute {', onCreateAt);
const preRoomCaptureAt = migration.indexOf('NativeDatabaseBackupPlugin.captureBeforeRoomOpen(applicationContext)', captureExecutorAt);
const captureUiPostAt = migration.indexOf('handler.post {', preRoomCaptureAt);
const legacyReaderAt = migration.indexOf('private fun startLegacyStorageWebView()', onCreateAt);
assert.ok(onCreateAt >= 0 && captureExecutorAt > onCreateAt
  && preRoomCaptureAt > captureExecutorAt && captureUiPostAt > preRoomCaptureAt,
  'Pre-Room database capture must run in the background and return to the UI only after capture.');
assert.ok(legacyReaderAt > captureUiPostAt,
  'The legacy storage reader must not be opened before the pre-Room database snapshot completes.');
assert.ok(migration.includes('NativeRoomRecordStore.writeArray')
  && migration.includes('NativeSettingsStore.put'),
  'History, notifications and settings must be copied into native storage.');
assert.ok(migration.includes('KEY_COMPLETE')
  && migration.includes('getBoolean(KEY_COMPLETE, false)'),
  'The data migration must be idempotent and run only once after success.');
assert.ok(migration.includes('window.location.origin')
  && migration.includes('document.readyState'),
  'The migration must verify the local app origin and wait for a ready document.');
assert.ok(migration.includes('NativeDataMigrationActivity.EXTRA_MIGRATION_MESSAGE') === false,
  'The migration must not depend on a UI return channel to save business data.');

const browserMigrationStart = browserMigration.indexOf(
  'fun migrateLegacyBrowserData(context: android.content.Context, payload: JSONObject)',
);
const browserMigrationEnd = browserMigration.indexOf(
  'private fun parseLegacyBoolean(',
  browserMigrationStart,
);
assert.ok(browserMigrationStart >= 0 && browserMigrationEnd > browserMigrationStart,
  'Native browser data migration must expose its standalone Context overload.');
const browserMigrationBody = browserMigration.slice(browserMigrationStart, browserMigrationEnd);
for (const [preference, label] of [
  ['historyPrefs', 'browser history'],
  ['bookmarkPrefs', 'browser bookmarks'],
  ['customPrefs', 'custom search sources'],
]) {
  assert.ok(browserMigrationBody.includes('check(' + preference + '.edit().putString(')
    && browserMigrationBody.includes(').commit())'),
    'One-time migration must verify durable writes for ' + label + '.');
}
assert.ok(browserMigrationBody.includes('check(editor.commit())'),
  'Legacy browser settings must be durably written before migration completion.');
assert.ok(!browserMigrationBody.includes('catch ('),
  'Browser migration storage failures must propagate so the migration remains retryable.');

assert.ok(migration.includes('NativeCredentialFieldGuard.isSensitiveKey(key)'),
  'Legacy setting migration must use the shared credential field guard.');
assert.ok(router.includes('NativeCredentialFieldGuard.isSensitiveKey(key)'),
  'Native JSON restore must use the same credential field guard.');
assert.ok(credentialGuard.includes('key.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "")'),
  'Credential names must be lowercased before punctuation is stripped, preserving camelCase letters.');
assert.ok(credentialGuard.includes('normalized.contains("apikey")')
  && credentialGuard.includes('normalized.endsWith("token")')
  && credentialGuard.includes('normalized.endsWith("secret")')
  && credentialGuard.includes('normalized.endsWith("password")'),
  'The shared credential guard must reject API keys, tokens, secrets and passwords.');

assert.ok(vaultMigration.includes('vl_secure_api_vault')
  && vaultMigration.includes('ViLuongApiVaultAesKey')
  && vaultMigration.includes('api_slots_enc'),
  'The AI API key vault migration must read the existing encrypted key and preferences.');
assert.ok(vaultMigration.includes('vl_secure_service_api_vault')
  && vaultMigration.includes('ViLuongServiceApiVaultAesKey')
  && vaultMigration.includes('service_keys_enc'),
  'The service API key vault migration must read the existing encrypted key and preferences.');
assert.ok(vaultMigration.includes('getExistingKey(alias)')
  && !vaultMigration.includes('KeyGenerator.getInstance'),
  'Legacy vault migration must never generate a replacement key for old ciphertext.');
assert.ok(vaultMigration.includes('NativeSettingsStore.put(context, vault.targetKey, plaintext)')
  && vaultMigration.includes('readBack == plaintext'),
  'Secrets must be re-encrypted and read-back verified by the native secure store.');
assert.ok(!vaultMigration.includes('.clear()') && !vaultMigration.includes('.remove(vault.entry)'),
  'The legacy secure vault must remain intact after migration.');

assert.ok(login.includes('NativeDataMigrationActivity::class.java'),
  'A native login must run the legacy data migration before opening the Compose shell.');
assert.ok(manifest.includes('android:name=".NativeDataMigrationActivity"')
  && manifest.includes('android:exported="false"'),
  'The migration activity must be internal and non-exported.');

console.log('Native legacy data and secure vault migration contracts passed.');
