import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const mainJava = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/MainActivity.java',
  'utf8',
);
const shell = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeShellActivity.kt',
  'utf8',
);
const wakeRouter = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeWakeRouter.kt',
  'utf8',
);
const login = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeLoginActivity.kt',
  'utf8',
);
const migration = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationActivity.kt',
  'utf8',
);
const host = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeEmbeddedBrowserHost.java',
  'utf8',
);
const browserManager = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java',
  'utf8',
);

assert.ok(shell.includes('class NativeShellActivity : ComponentActivity(), NativeEmbeddedBrowserHost'),
  'The native migration/navigation trampoline must remain a standalone Android ComponentActivity.');

const shellOnCreateAt = shell.indexOf('override fun onCreate(savedInstanceState: Bundle?)');
const shellStartAt = shell.indexOf('private fun startNativeShell(', shellOnCreateAt);
const shellOnCreate = shell.slice(shellOnCreateAt, shellStartAt);
const startNativeShell = shell.slice(shellStartAt, shell.indexOf('private fun dispatchPendingAssistantWake()', shellStartAt));
assert.ok(shellOnCreate.includes('NativeSalesRepository.sharedExecutor().execute')
  && shellOnCreate.includes('NativeDatabaseBackupPlugin.captureBeforeRoomOpen(appContext)')
  && shellOnCreate.includes('NativeLegacySecureVaultMigration.migrate(appContext)')
  && shellOnCreate.includes('runOnUiThread'),
  'Native Shell must finish pre-Room snapshot and secure-vault migration off the UI thread before opening Room.');
assert.ok(startNativeShell.includes('Intent(this, MainActivity::class.java)')
  && startNativeShell.includes('startActivity(launch)')
  && startNativeShell.includes('finish()')
  && !startNativeShell.includes('setContent {')
  && !shellOnCreate.includes('setContent {'),
  'After off-main-thread Room backup/import, the native trampoline must launch the original React/Capacitor MainActivity instead of rendering a parallel Compose UI.');
assert.ok(!shell.includes('BridgeActivity') && !shell.includes('getBridge()')
  && !shell.includes('evaluateJavascript'),
  'NativeShellActivity must not instantiate or call a Capacitor WebView bridge.');
assert.ok(login.includes('CredentialManager.create(applicationContext)')
  && login.includes('FirebaseAuth.getInstance()'),
  'Native launcher sign-in must use Android Credential Manager and Firebase Authentication.');
assert.ok(login.includes('NativeDataMigrationActivity::class.java')
  && login.includes('NativeShellActivity::class.java'),
  'Native login must choose the one-time data migration or the trampoline that opens the original React UI.');
assert.ok(migration.includes('class NativeDataMigrationActivity : Activity()')
  && migration.includes('LEGACY_ORIGIN = "https://localhost"')
  && migration.includes('loadDataWithBaseURL')
  && migration.includes('KEY_COMPLETE'),
  'Legacy data migration must use a minimal same-origin Android WebView, not Capacitor or the old React UI.');
assert.ok(!migration.includes('BridgeActivity')
  && !migration.includes('registerPlugin(')
  && !migration.includes('getBridge()'),
  'The one-time data migration must not boot Capacitor or register the old React bridge.');
assert.ok(manifest.includes('android:name=".NativeLoginActivity"')
  && manifest.includes('android:name=".NativeShellActivity"')
  && manifest.includes('android:name=".NativeDataMigrationActivity"'),
  'Manifest must register the native launcher, shell and one-time migration Activities.');
const activityBlocks = manifest.match(/<activity\b[^>]*(?:\/>|>[\s\S]*?<\/activity>)/g) || [];
const launchers = activityBlocks.filter(block =>
  block.includes('android.intent.action.MAIN') && block.includes('android.intent.category.LAUNCHER')
);
assert.equal(launchers.length, 1, 'Only one Activity may be an Android launcher.');
assert.ok(launchers[0].includes('android:name=".NativeLoginActivity"'),
  'Native Google/Firebase sign-in must be the single APK launcher.');
const mainActivity = activityBlocks.find(block => block.includes('android:name=".MainActivity"')) || '';
assert.ok(mainActivity.includes('android:exported="true"')
  && !mainActivity.includes('android.intent.category.LAUNCHER'),
  'The original React/Capacitor Activity must remain internally launchable after native authentication, without being a second launcher.');
const nativeLoginActivity = activityBlocks.find(block => block.includes('android:name=".NativeLoginActivity"')) || '';
assert.ok(nativeLoginActivity.includes('android.intent.category.LAUNCHER')
  && nativeLoginActivity.includes('android:exported="true"'),
  'The native Google/Firebase sign-in Activity must own the single exported launcher entry point.');
const openTabAt = shell.indexOf('fun openMainAppTab(');
const openTabEnd = shell.indexOf('\n    }', openTabAt);
const openTab = shell.slice(openTabAt, openTabEnd);
assert.ok(openTab.includes('else MainActivity::class.java')
  && !openTab.includes('else NativeLoginActivity::class.java'),
  'Unauthenticated notification/deep-link entry must open React login/onboarding instead of the parallel Compose login UI.');
const migrationActivity = activityBlocks.find(block => block.includes('android:name=".NativeDataMigrationActivity"')) || '';
assert.ok(migrationActivity.includes('android:exported="false"'),
  'The legacy data migration trampoline must remain non-exported.');

const shellNewIntentAt = shell.indexOf('override fun onNewIntent(intent: Intent)');
const shellPermissionAt = shell.indexOf('override fun requestEmbeddedBrowserPermissions', shellNewIntentAt);
const shellNewIntent = shell.slice(shellNewIntentAt, shellPermissionAt);
assert.ok(shellNewIntent.includes('setIntent(intent)')
  && !shellNewIntent.includes('dispatchPendingAssistantWake()')
  && !shellNewIntent.includes('NativeWakeRouter.consume(this)'),
  'The migration trampoline must not consume assistant wake payloads; React MainActivity owns delivery after appReady.');

assert.ok(wakeRouter.includes('@JvmStatic\n    fun consume(context: Context)')
  && wakeRouter.includes('@JvmStatic\n    fun hasPending(context: Context)'),
  'Native wake queue methods called from Java must expose stable static JVM entry points.');
assert.ok(mainJava.includes('NativeWakeRouter.hasPending(this)')
  && mainJava.includes('dispatchPendingNativeAssistantWake();')
  && mainJava.includes('ViLuongBridgePlugin.emitNativeVoiceCommand(sessionId, command, locked, trigger)')
  && mainJava.includes('ViLuongBridgePlugin.emitLockScreenWakeEvent(locked, shouldListen, "", trigger)')
  && mainJava.includes('private void dispatchPendingNativeAssistantWake()'),
  'Authenticated native assistant wake requests must be consumed by the React/Capacitor host after appReady, not stranded in the retired Compose wake bus.');

assert.ok(host.includes('interface NativeEmbeddedBrowserHost')
  && browserManager.includes('act instanceof NativeEmbeddedBrowserHost')
  && !browserManager.includes('((MainActivity) act).requestEmbeddedBrowserPermissions'),
  'Embedded browser permission and file selection must work through an Activity contract, not a MainActivity cast.');
assert.ok(shell.includes('AiForegroundService.reconcileBackgroundService(this, "native_shell_resume")'),
  'The native launcher must restore the shared background service after the native UI resumes.');

console.log('Standalone Native Shell entry and lifecycle contracts passed.');
