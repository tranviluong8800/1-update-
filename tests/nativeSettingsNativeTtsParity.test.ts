import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);

assert.ok(native.includes('Quét giọng đọc Android'), 'Native Settings must allow scanning the installed Android TTS engines and voices.');
assert.ok(native.includes('vl-native-settings-tts-catalog'), 'Native Settings must request the live TTS catalog.');
assert.ok(native.includes('nativeTtsEngine = saved.optString("nativeTtsEngine", "")'), 'Native Settings must load the persisted preferred engine.');
assert.ok(native.includes('nativeTtsVoiceName = saved.optString("nativeTtsVoiceName", "")'), 'Native Settings must load the persisted voice name.');
assert.ok(native.includes('ttsEngines.forEach'), 'Native Settings must provide an installed engine selector.');
assert.ok(native.includes('ttsVoices.take(60)'), 'Native Settings must provide a bounded installed voice selector.');
assert.ok(native.includes('Áp dụng giọng hệ thống'), 'Native Settings must provide an explicit apply action.');
assert.ok(app.includes('nativeGetNativeTtsVoices'), 'App must reuse the existing native TTS catalog API.');
assert.ok(app.includes('nativeSetNativeTtsVoiceConfig'), 'App must reuse the existing native TTS voice config API.');
assert.ok(app.includes("window.addEventListener('vl-native-settings-tts-catalog'"), 'App must handle native TTS catalog requests.');
assert.ok(app.includes("window.addEventListener('vl-native-settings-tts-apply'"), 'App must handle native TTS apply requests.');
assert.ok(bridge.includes('export async function nativeGetNativeTtsVoices()'), 'The existing bridge must provide the native voice catalog.');
assert.ok(bridge.includes('export async function nativeSetNativeTtsVoiceConfig('), 'The existing bridge must provide voice/engine updates.');
assert.ok(plugin.includes('public void getNativeTtsVoices(PluginCall call)'), 'The existing Android plugin must expose installed TTS engines and voices.');
assert.ok(plugin.includes('public void setNativeTtsVoiceConfig(PluginCall call)'), 'The existing Android plugin must persist and apply TTS voice settings.');
console.log('Native Settings Android TTS engine/voice parity: 15 assertions passed.');
