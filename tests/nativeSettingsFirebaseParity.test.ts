import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const nativeSettings = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const firebase = readFileSync('src/services/firebaseConfig.ts', 'utf8');

const screenStart = nativeSettings.indexOf('internal fun NativeSettingsScreen(uid: String)');
assert.ok(screenStart >= 0, 'Native Settings screen must exist.');
const native = nativeSettings.slice(screenStart);
const configKeys = [
  ['apiKey', 'firebaseApiKey'],
  ['authDomain', 'firebaseAuthDomain'],
  ['projectId', 'firebaseProjectId'],
  ['storageBucket', 'firebaseStorageBucket'],
  ['messagingSenderId', 'firebaseMessagingSenderId'],
  ['appId', 'firebaseAppId'],
];

assert.ok(native.includes('readNativeWebStorage(activity, "vl_firebase_web_config_v1")'), 'Native Settings must hydrate the same runtime Firebase configuration key as React.');
for (const [key, state] of configKeys) {
  assert.ok(native.includes('var ' + state + ' by remember'), 'Native Settings must keep ' + key + ' editable.');
  assert.ok(native.includes('saved.optString("' + key + '", "")'), 'Native Settings must restore ' + key + ' from the saved configuration.');
  assert.ok(native.includes('put("' + key + '", ' + state + '.trim())'), 'Native Settings must send ' + key + ' into the existing Firebase config save flow.');
}
assert.ok(native.includes('FIREBASE WEB & ANDROID'), 'Native Settings must expose a Firebase Web and Android panel.');
assert.ok(native.includes('sendSettingsAction("settings:getFirebaseDiagnostics")'), 'Native Settings must request Firebase diagnostics.');
assert.ok(native.includes('sendSettingsAction(\\n                            "settings:saveFirebaseConfig",'), 'Native Settings must save the Firebase config through the existing shell action bridge.');
assert.ok(native.includes('sendSettingsAction("settings:clearFirebaseConfig")'), 'Native Settings must expose the existing local-config clear behavior.');
assert.ok(native.includes('google-services.json'), 'Native Settings must display Android google-services.json status.');
assert.ok(native.includes('defaultWebClientIdPresent'), 'Native Settings must display Android OAuth Web Client ID status.');
assert.ok(native.includes('androidProjectId'), 'Native Settings must display Android Project ID for cross-platform mismatch checks.');
assert.ok(native.includes('firebaseConfigBusy'), 'Firebase actions must disable repeated requests until the latest response arrives.');
assert.ok(native.includes('settings:getFirebaseDiagnostics'), 'Native Settings must handle Firebase diagnostic responses.');
assert.ok(native.includes('settings:saveFirebaseConfig'), 'Native Settings must handle Firebase save responses.');
assert.ok(native.includes('settings:clearFirebaseConfig'), 'Native Settings must handle Firebase clear responses.');

assert.ok(app.includes('import {\n  clearRuntimeFirebaseConfig,\n  getFirebaseConfigDiagnostics,\n  initFirebaseConfig,\n  saveRuntimeFirebaseConfig,\n} from \'./services/firebaseConfig\';'), 'App must import the existing Firebase config service rather than creating a second store.');
assert.ok(app.includes("'settings:getFirebaseDiagnostics': () => {"), 'App must route Native diagnostic requests.');
assert.ok(app.includes("'settings:saveFirebaseConfig': (payload) => {"), 'App must route Native config saves.');
assert.ok(app.includes("'settings:clearFirebaseConfig': () => {"), 'App must route Native config clearing.');
assert.ok(app.includes('saveRuntimeFirebaseConfig(config)'), 'Native save must use the same validated Firebase config persistence/reinitialization path as React.');
assert.ok(app.includes('clearRuntimeFirebaseConfig()'), 'Native clear must use the same Firebase cleanup path as React.');
assert.ok(app.includes('getFirebaseConfigDiagnostics()'), 'Native diagnostics must report the same Web configuration source and completeness rules as React.');
assert.ok(app.includes('nativeGetFirebaseAuthDiagnostics()'), 'Native diagnostics must inspect the actual Android Firebase configuration.');
assert.ok(app.includes('googleServicesConfigured: Boolean(native.googleServicesConfigured)'), 'Native diagnostics must report google-services.json without copying credentials.');

const diagnosticStart = app.indexOf("'settings:getFirebaseDiagnostics': () => {");
const diagnosticEnd = app.indexOf("'settings:saveFirebaseConfig': (payload) => {", diagnosticStart);
const diagnosticHandler = app.slice(diagnosticStart, diagnosticEnd);
assert.ok(diagnosticHandler.includes('projectId: web.config.projectId ||'), 'Web Firebase diagnostics may expose Project ID for mismatch checks.');
assert.ok(!diagnosticHandler.includes('apiKey: web.config.apiKey'), 'Firebase diagnostics must never return the API key value to Native UI.');
assert.ok(!diagnosticHandler.includes('config: web.config'), 'Firebase diagnostics must not serialize the full config object across the shell boundary.');

const saveStart = app.indexOf("'settings:saveFirebaseConfig': (payload) => {");
const saveEnd = app.indexOf("'settings:clearFirebaseConfig': () => {", saveStart);
const saveHandler = app.slice(saveStart, saveEnd);
assert.ok(saveHandler.includes('apiKey: String(item.apiKey || \'\')'), 'Only the explicit save action may carry the user-entered API key.');
assert.ok(saveHandler.includes('saveRuntimeFirebaseConfig(config)'), 'Firebase save must go through the shared config service.');
assert.ok(saveHandler.includes('persistNativeShellActionResult'), 'Native Settings must receive a completion result for Firebase save.');

assert.ok(firebase.includes("const RUNTIME_CONFIG_STORAGE_KEY = 'vl_firebase_web_config_v1'"), 'Firebase Web config must continue using the existing storage key.');
assert.ok(firebase.includes('await Preferences.set({ key: RUNTIME_CONFIG_STORAGE_KEY, value: serialized })'), 'Firebase Web config must continue to persist with the existing Capacitor Preferences path.');
assert.ok(firebase.includes('getFirebaseAppSafe()'), 'Saving Firebase Web config must reinitialize the shared Firebase app.');
assert.ok(firebase.includes('notifyListeners()'), 'Saving Firebase config must notify existing Firebase consumers.');

console.log('Native Settings Firebase Web/Android parity: 40 assertions passed.');
