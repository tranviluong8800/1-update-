import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const login = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeLoginActivity.kt',
  'utf8',
);
const gradle = readFileSync('android/app/build.gradle', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');

assert.ok(login.includes('CredentialManager.create(applicationContext)'),
  'Native sign-in must initialize Android Credential Manager.');
assert.ok(login.includes('GetGoogleIdOption.Builder()'),
  'Native sign-in must request a Google ID credential.');
assert.ok(login.includes('.setServerClientId(getString(R.string.default_web_client_id))'),
  'Google sign-in must use the OAuth Web client ID generated from google-services.json.');
assert.ok(login.includes('.setFilterByAuthorizedAccounts(false)'),
  'Native sign-in must allow the user to choose a Google account not previously used on this device.');
assert.ok(login.includes('GoogleIdTokenCredential.createFrom(credential.data)'),
  'Native sign-in must validate and extract the Google ID token credential.');
assert.ok(login.includes('FirebaseAuth.getInstance()') && login.includes('GoogleAuthProvider.getCredential'),
  'The Google ID token must be exchanged for a Firebase credential.');
assert.ok(login.includes('firebaseAuth.signInWithCredential(firebaseCredential)'),
  'Firebase Authentication must own the signed-in session.');
assert.ok(login.includes('NativeShellActivity.EXTRA_FIREBASE_UID'),
  'A successful native login must open Native Shell with the active Firebase UID.');
assert.ok(login.includes('AuthorizationRequest.builder()')
  && login.includes('Identity.getAuthorizationClient(this)')
  && login.includes('getAuthorizationResultFromIntent'),
  'Native login must obtain Google API scopes through Identity AuthorizationClient.');
for (const scope of [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
]) {
  assert.ok(login.includes(scope), `Native Google authorization must request ${scope}.`);
}
assert.ok(login.includes('NativeGoogleDriveTokenVault.save(this, accessToken, expectedUid, 3500)'),
  'Google access tokens must be bound to the active Firebase UID and stored in the Keystore vault.');
assert.ok(login.includes('EXTRA_AUTH_ONLY'),
  'Settings must be able to reauthorize Google scopes without creating a second Native Shell.');
assert.doesNotMatch(login, /com\.getcapacitor|android\.webkit\.WebView/,
  'Native sign-in must not depend on Capacitor or an app WebView.');
assert.ok(gradle.includes("com.google.firebase:firebase-bom:35.3.0")
  && gradle.includes("com.google.firebase:firebase-auth")
  && gradle.includes("androidx.credentials:credentials:1.6.0")
  && gradle.includes("androidx.credentials:credentials-play-services-auth:1.6.0")
  && gradle.includes("com.google.android.libraries.identity.googleid:googleid:1.1.1")
  && gradle.includes("com.google.android.gms:play-services-auth:22.0.0"),
  'The native Firebase and Credential Manager dependencies must be present.');
const activityBlocks = manifest.split('<activity').slice(1).map(raw => {
  const closingTag = raw.indexOf('</activity>');
  const selfClosingTag = raw.indexOf('/>');
  const end = closingTag >= 0 ? closingTag + '</activity>'.length
    : selfClosingTag >= 0 ? selfClosingTag + 2 : raw.length;
  return '<activity' + raw.slice(0, end);
});
const launcherActivities = activityBlocks.filter(block =>
  block.includes('android.intent.action.MAIN') && block.includes('android.intent.category.LAUNCHER')
);
assert.equal(launcherActivities.length, 1,
  'The APK must expose exactly one MAIN/LAUNCHER Activity (ignoring <queries> intent visibility declarations).');
const launcherActivityBlock = activityBlocks.find(block =>
  block.includes('android:name=".NativeLoginActivity"')
) || '';
assert.ok(launcherActivityBlock.includes('android.intent.action.MAIN')
  && launcherActivityBlock.includes('android.intent.category.LAUNCHER')
  && launcherActivityBlock.includes('android:exported="true"'),
  'The APK must launch directly into the Native Google/Firebase sign-in Activity.');
const mainActivityBlock = activityBlocks.find(block =>
  block.includes('android:name=".MainActivity"')
) || '';
assert.ok(mainActivityBlock.includes('android.intent.action.ASSIST')
  && mainActivityBlock.includes('android.intent.action.VOICE_COMMAND')
  && !mainActivityBlock.includes('android.intent.category.LAUNCHER'),
  'The original React/Capacitor MainActivity must remain available for the existing business UI and assistant entry points.');
assert.ok(login.includes('openCompatibilityLogin')
  && login.includes('Intent(this, MainActivity::class.java)'),
  'Devices without Google Play services must retain the explicit compatibility login route.');

console.log('Native Google/Firebase sign-in source contract: launcher and compatibility checks passed.');
