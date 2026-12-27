import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const login = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeLoginActivity.kt',
  'utf8',
);
const router = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeShellActionRouter.kt',
  'utf8',
);

const onCreateStart = login.indexOf('override fun onCreate(savedInstanceState: Bundle?)');
const signInStart = login.indexOf('private fun beginGoogleSignIn()', onCreateStart);
assert.ok(onCreateStart >= 0 && signInStart > onCreateStart,
  'Native launcher must expose a bounded onCreate startup flow.');
const startup = login.slice(onCreateStart, signInStart);
assert.ok(startup.includes('continueAfterFirebaseSignIn(currentUser.uid)'),
  'An existing Firebase session must open the normal Native launcher path.');
assert.ok(!startup.includes('ensureGoogleApiScopes('),
  'Opening the offline-first Native shell must not be blocked by Google API OAuth.');

const authenticateStart = login.indexOf('private fun authenticateFirebase(credential: Credential)');
const continuationStart = login.indexOf('private fun continueAfterFirebaseSignIn(uid: String)', authenticateStart);
assert.ok(authenticateStart >= 0 && continuationStart > authenticateStart,
  'Firebase authentication and post-login routing must be separate.');
const authenticate = login.slice(authenticateStart, continuationStart);
assert.ok(authenticate.includes('continueAfterFirebaseSignIn(uid)'),
  'A successful Firebase sign-in must continue into the Native app without requiring Drive scopes.');
assert.ok(!authenticate.includes('ensureGoogleApiScopes('),
  'Normal app sign-in must not call Google Drive/Calendar/Contacts authorization directly.');

const continuationEnd = login.indexOf('private fun ensureGoogleApiScopes(uid: String)', continuationStart);
assert.ok(continuationEnd > continuationStart,
  'The Native login must keep a dedicated optional Google authorization flow.');
const continuation = login.slice(continuationStart, continuationEnd);
assert.ok(continuation.includes('if (authorizationOnly)'),
  'Only the settings-only Google connection flow may request API scopes.');
assert.ok(continuation.includes('ensureGoogleApiScopes(uid)'),
  'Google Drive/Calendar/Contacts scopes must remain connectable from Settings.');
assert.ok(continuation.includes('openNativeShell(uid)'),
  'A Firebase-authenticated user must be routed to the Native shell without Google OAuth.');

assert.ok(router.includes('NativeLoginActivity.EXTRA_AUTH_ONLY, true'),
  'Native Settings must retain the explicit opt-in flow for connecting Google API scopes.');
assert.ok(login.includes('NativeGoogleDriveTokenVault.save(this, accessToken, expectedUid, 3500)'),
  'The optional Google integration must continue to store its UID-bound access token securely.');

console.log('Native Firebase login / optional Google OAuth contract: 12 assertions passed.');
