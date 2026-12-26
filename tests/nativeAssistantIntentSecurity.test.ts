import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const voice = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongVoiceInteractionService.java', 'utf8');
const foreground = readFileSync('android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java', 'utf8');
const bubble = readFileSync('android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java', 'utf8');
const nativeWake = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeWakeRouter.kt', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');

assert.ok(main.includes('public static void authorizeInternalWakeIntent(Intent intent)'), 'Internal wake authorization entry point must exist.');
assert.ok(main.includes('HmacSHA256'), 'Internal wake intents must be signed with HMAC-SHA256.');
assert.ok(main.includes('INTERNAL_WAKE_KEY_ALIAS = "ViLuongInternalWakeHmacV1"'), 'Internal wake signing key must be device-bound in Android Keystore.');
assert.ok(main.includes('MessageDigest.isEqual(expected, actual)'), 'HMAC comparison must be constant-time.');
assert.ok(main.includes('age > INTERNAL_WAKE_AUTH_TTL_MS'), 'Internal wake authorization must expire.');
assert.ok(main.includes('INTERNAL_WAKE_AUTH_TTL_MS = 24L * 60L * 60L * 1000L'), 'A deferred user-tap wake notification must remain valid for up to 24 hours.');
assert.ok(main.includes('isAuthorizedInternalWakeIntent(intent)'), 'MainActivity must verify internal wake authorization before consuming extras.');
assert.ok(main.includes('boolean wakeDetected = trustedInternalWake && !skipAutoListen'), 'Untrusted external ACTION_ASSIST must never auto-start microphone listening.');
assert.ok(main.includes('hasExternalCommandText(intent) && !trustedInternalWake'), 'Untrusted external command text must be rejected.');
assert.ok(main.includes('intent.removeExtra(EXTRA_PENDING_VOICE_COMMAND)'), 'Untrusted pending commands must be stripped.');
assert.ok(main.includes('intent.removeExtra(EXTRA_WAKE_REMAINDER)'), 'Untrusted wake remainders must be stripped.');
assert.ok(main.includes('intent.removeExtra(SearchManager.QUERY)'), 'Untrusted SearchManager query text must be stripped.');
assert.ok(main.includes('intent.removeExtra(Intent.EXTRA_TEXT)'), 'Untrusted EXTRA_TEXT must be stripped.');
assert.ok(main.includes('REJECTED_UNTRUSTED_VOICE_INTENT'), 'Rejected external voice intents must log metadata only.');
assert.ok(main.includes('isDefaultAssistantForSystemIntent()'), 'External system ASSIST entry must require the selected Android assistant role.');
assert.ok(main.includes('roles.isRoleHeld(RoleManager.ROLE_ASSISTANT)'), 'Android 10+ default assistant role must be verified.');

for (const [file, source] of [['VoiceInteractionService', voice], ['AiForegroundService', foreground], ['FloatingBubbleService', bubble]] as const) {
  assert.ok(source.includes('NativeWakeRouter.launch(') || source.includes('NativeWakeRouter.wakeEntryIntent('),
    `${file} must route internal wake requests to the native assistant queue.`);
}
assert.ok(nativeWake.includes('Mac.getInstance("HmacSHA256")')
  && nativeWake.includes('ViLuongNativeWakeHmacV1')
  && nativeWake.includes('MessageDigest.isEqual(expected, supplied)'),
  'Native wake requests must be authenticated with constant-time Android Keystore HMAC verification.');
assert.ok(nativeWake.includes('age > HMAC_TTL_MS')
  && nativeWake.includes('signature.isBlank() || !verify(item, signature)'),
  'Native wake payloads must expire and reject unsigned or modified commands.');
assert.ok(nativeWake.includes('KEY_ALGORITHM_HMAC_SHA256')
  && nativeWake.includes('KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY'),
  'Native wake HMAC keys must be hardware-backed Android Keystore signing keys.');
assert.ok(manifest.includes('android:name=".NativeWakeEntryActivity"')
  && /android:name=".NativeWakeEntryActivity"[\\s\\S]*?android:exported="false"/.test(manifest),
  'The wake notification trampoline must remain non-exported.');


const materialStart = main.indexOf('private static String buildInternalWakeMaterial(Intent intent, long timestamp)');
const materialEnd = main.indexOf('private static void appendWakeAuthField', materialStart);
const material = main.slice(materialStart, materialEnd);
for (const field of [
  'EXTRA_PENDING_VOICE_COMMAND',
  'EXTRA_WAKE_REMAINDER',
  'SearchManager.QUERY',
  'Intent.EXTRA_TEXT',
  'EXTRA_ASSISTANT_TRIGGER',
  'EXTRA_WAKE_SESSION_ID',
  'EXTRA_LOCK_SCREEN_WAKE',
  'EXTRA_WAKE_WORD_DETECTED',
  'EXTRA_SKIP_AUTO_LISTEN',
]) {
  assert.ok(material.includes(field), `Internal wake HMAC must cover ${field}.`);
}

console.log('Native assistant intent authentication: 32 assertions passed.');
