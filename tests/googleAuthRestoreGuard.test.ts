import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const auth = readFileSync('src/services/googleAuth.ts', 'utf8');

const listenerStart = auth.indexOf("FirebaseAuthentication.addListener('authStateChange'");
const listenerEnd = auth.indexOf('\n      });', listenerStart);
assert.ok(listenerStart >= 0 && listenerEnd > listenerStart, 'Firebase auth state listener must exist.');
const listener = auth.slice(listenerStart, listenerEnd);
assert.ok(listener.includes('confirmSignedOutAfterRestoreWindow()'), 'A null auth event must pass through the restore grace period.');
assert.ok(!listener.includes('clearUserDataScope()'), 'A transient null event must not immediately clear the active account scope.');
assert.ok(!listener.includes('saveGoogleProfile(null)'), 'A transient null event must not immediately erase the saved Google profile.');
assert.ok(!listener.includes('saveGoogleAccessToken(null)'), 'A transient null event must not immediately erase the encrypted Drive token.');

const confirmStart = auth.indexOf('const confirmSignedOutAfterRestoreWindow');
const confirmEnd = auth.indexOf('\n\n  const bootstrap', confirmStart);
assert.ok(confirmStart >= 0 && confirmEnd > confirmStart, 'The delayed sign-out confirmation must exist.');
const confirmation = auth.slice(confirmStart, confirmEnd);
assert.ok(confirmation.includes('}, 4000)'), 'Firebase session restoration must receive a four-second grace window.');
assert.ok(confirmation.includes('FirebaseAuthentication.getCurrentUser()'), 'Sign-out must be verified with a second native Firebase user read.');
assert.ok(confirmation.includes('if (current?.user)'), 'A restored native user must be recovered before cleanup.');
assert.ok(confirmation.indexOf('if (current?.user)') < confirmation.indexOf('clearUserDataScope()'), 'Account data may only be cleared after the second read confirms no user.');
assert.ok(confirmation.includes('.catch(() => {') && confirmation.includes('not proof of sign-out'), 'A failed user read must preserve credentials.');

assert.ok(auth.includes('cancelPendingSignOut();'), 'A subsequent signed-in event must cancel a pending sign-out cleanup.');
assert.ok(auth.includes('cancelPendingSignOut();\n    if (listenerHandle)'), 'Auth listener cleanup must cancel pending timers.');

assert.ok(auth.includes('function isUserCancelledGoogleSignIn('), 'User cancellation must be classified by a dedicated strict helper.');
assert.ok(auth.includes("normalizedCode === '12501'"), 'Google status 12501 must remain a recognized user-cancel result.');
assert.ok(auth.includes('user (?:has )?(?:cancelled|canceled|aborted)'), 'Free-text cancellation must explicitly identify the user as the actor.');
assert.ok(!auth.includes("lower.includes('cancel')"), 'Generic cancellation wording must not be reported as a user-initiated cancel.');
assert.ok(auth.includes('if (isUserCancelledGoogleSignIn(code, raw))'), 'The user-cancel message must only be shown after strict cancellation classification.');

console.log('Google auth session restore guard: 16 assertions passed.');
