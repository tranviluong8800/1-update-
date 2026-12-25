import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const nativeSettings = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const tts = readFileSync('src/utils/tts.ts', 'utf8');

const start = nativeSettings.indexOf('internal fun NativeSettingsScreen(uid: String)');
assert.ok(start >= 0, 'Native Settings screen must exist.');
const native = nativeSettings.slice(start);
const options = [
  ['gentle_girl', 'Nữ miền Nam nhẹ nhàng', '1.12f'],
  ['northern_standard', 'Nữ miền Bắc chuẩn', '1.02f'],
  ['deep_male', 'Nam trầm ấm', '0.78f'],
  ['stephen_chow', 'Hài hước · Năng lượng', '1.24f'],
  ['kid_cheerful', 'Em bé dễ thương', '1.48f'],
];

assert.ok(native.includes('var voicePersona by remember'), 'Native Settings must keep the selected voice persona in Compose state.');
assert.ok(native.includes('var voicePitch by remember'), 'Native Settings must keep the user pitch adjustment in Compose state.');
assert.ok(native.includes('saved.optString("voicePersona", "gentle_girl")'), 'Native Settings must restore the saved voice persona from vl_settings.');
assert.ok(native.includes('saved.optDouble("voicePitch", 1.12)'), 'Native Settings must restore the saved voice pitch from vl_settings.');
assert.ok(native.includes('DropdownMenu(') && native.includes('expanded = voicePersonaMenuExpanded'), 'Native Settings must expose a native picker for the available voice personas.');
assert.ok(native.includes('saveWebSettings('), 'Voice settings must save through the shared vl_settings bridge.');
assert.ok(native.includes('.put("voicePersona", voicePersona)'), 'Selecting a voice must persist the persona ID used by the existing TTS engine.');
assert.ok(native.includes('.put("voicePitch", voicePitch.toDouble())'), 'Selecting and tuning a voice must persist its pitch ratio.');
assert.ok(native.includes('valueRange = 0.6f..1.6f'), 'Native pitch range must match the supported TTS runtime limits.');
assert.ok(native.includes('OutlinedButton('), 'Native Settings must include a direct system-settings action.');
assert.ok(native.includes('Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS'), 'Native Settings must open Android battery optimization settings.');
assert.ok(native.includes('Settings.ACTION_APPLICATION_DETAILS_SETTINGS'), 'Battery settings must fall back to the app details screen if the OEM settings page cannot open.');
assert.ok(native.includes('Mở cài đặt tối ưu pin'), 'Native Settings must expose a clear battery management action to the user.');

for (const [id, label, pitch] of options) {
  assert.ok(native.includes('Triple("' + id + '", "' + label + '", ' + pitch + ')'), 'Native picker must include the existing React persona ' + id + '.');
  assert.ok(tts.includes("id: '" + id + "'"), 'The Native persona ID must match the shared TTS engine catalogue.');
}

assert.ok(app.includes('persona: settings.voicePersona'), 'App must propagate the Native-selected persona to the shared TTS runtime.');
assert.ok(app.includes('const customPitch = settings.voicePitch ?? 0;') && app.includes('customPitch,'), 'App must propagate the Native-selected pitch to the shared TTS runtime and NotificationReaderService.');
assert.ok(app.includes('nativeSyncNotificationTtsConfig({'), 'App must synchronize changed voice configuration into NotificationReaderService.');
assert.ok(app.includes('nativeVoiceName,') && app.includes('ttsEngine: nativeTtsEngine'), 'Existing native engine/voice selection must remain preserved when persona changes.');
assert.ok(tts.includes('setGlobalTtsMeta({'), 'The TTS runtime must continue to use the single shared metadata configuration.');
assert.ok(tts.includes('persona: opts.persona || globalTtsMeta.persona'), 'Voice playback must fall back to the shared configured persona.');

console.log('Native Settings voice persona and pitch parity: 27 assertions passed.');
