import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const auth = readFileSync('src/services/googleAuth.ts', 'utf8');

assert.ok(native.includes('Kết nối Google Drive / Calendar'), 'Native Settings must expose Google Drive authentication.');
assert.ok(native.includes('vl-native-settings-google-connect'), 'Native Settings must dispatch the existing Google sign-in flow.');
assert.ok(native.includes('vl_native_settings_google_auth_result'), 'Native Settings must receive Google sign-in completion status.');
assert.ok(native.includes('googleEmail = saved.optString("googleEmail", "")'), 'Native Settings must display the stored Google account email.');
assert.ok(app.includes("window.addEventListener('vl-native-settings-google-connect'"), 'The App must handle the Native Google connect event.');
assert.ok(app.includes('const result = await googleSignIn();'), 'Native Google connect must reuse the existing Google authentication service.');
assert.ok(app.includes('const driveReady = Boolean(result.accessToken || getGoogleAccessToken());'), 'The UI must distinguish a Google login from a usable Drive/Calendar token.');
assert.ok(app.includes('setGoogleAccessReady(driveReady)'), 'The existing Google access state must be updated after sign-in.');
assert.ok(auth.includes('export async function googleSignIn()'), 'The existing googleSignIn API must remain authoritative.');
console.log('Native Settings Google Drive authentication parity: 9 assertions passed.');
