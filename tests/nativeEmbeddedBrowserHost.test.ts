import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const host = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeEmbeddedBrowserHost.java',
  'utf8',
);
const shell = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeShellActivity.kt',
  'utf8',
);
const manager = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java',
  'utf8',
);

assert.ok(host.includes('interface NativeEmbeddedBrowserHost')
  && host.includes('requestEmbeddedBrowserPermissions')
  && host.includes('launchEmbeddedBrowserFileChooser')
  && host.includes('setVideoOrientationMode'),
  'The embedded browser must depend on a host contract instead of MainActivity.');
assert.ok(shell.includes('class NativeShellActivity : ComponentActivity(), NativeEmbeddedBrowserHost'),
  'The standalone Compose Activity must implement the browser host contract.');
assert.ok(shell.includes('ActivityResultContracts.RequestMultiplePermissions()')
  && shell.includes('browserPermissionLauncher.launch(permissions)'),
  'Embedded web pages must request microphone/camera permission through Android Activity Result APIs.');
assert.ok(shell.includes('ActivityResultContracts.StartActivityForResult()')
  && shell.includes('browserFileChooserLauncher.launch(intent)'),
  'Website file upload must use the standalone Activity file picker.');
assert.ok(shell.includes('setVideoOrientationMode(mode: String)')
  && shell.includes('SCREEN_ORIENTATION_LANDSCAPE'),
  'Native fullscreen browser video must lock orientation through the current native Activity.');
assert.ok(manager.includes('act instanceof NativeEmbeddedBrowserHost')
  && !manager.includes('((MainActivity) act).requestEmbeddedBrowserPermissions')
  && !manager.includes('((MainActivity) act).launchEmbeddedBrowserFileChooser'),
  'The browser manager must not require a MainActivity instance for native browser features.');

console.log('Native embedded browser Activity host contracts passed.');
