import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const defaults = readFileSync('src/data/defaults.ts', 'utf8');
const audio = readFileSync('src/services/audioTaskManager.ts', 'utf8');

assert.ok(native.includes('var mediaVolume by remember { mutableStateOf(75f) }'), 'Native Settings must use the Web default media volume.');
assert.ok(native.includes('mediaVolume = saved.optDouble("mediaVolume", 75.0)'), 'Native Settings must load the persisted media volume.');
assert.ok(native.includes('Âm lượng Media / Phát nhạc'), 'Native Settings must expose the media volume slider.');
assert.ok(native.includes('vl-native-settings-media-volume'), 'Native slider must send the volume change to the existing audio task manager.');
assert.ok(app.includes("window.addEventListener('vl-native-settings-media-volume'"), 'App must receive the Native media volume event.');
assert.ok(app.includes('audioTaskManager.setUserMediaVolume(clamped)'), 'Native media volume must update the existing two-way media volume manager.');
assert.ok(app.includes('mediaVolume: nextVolume'), 'Native media volume must stay synchronized with App settings.');
assert.ok(defaults.includes('mediaVolume: 75'), 'Default media volume must remain the Web default.');
assert.ok(audio.includes('setUserMediaVolume('), 'The existing audio task manager must remain responsible for media playback volume.');
console.log('Native Settings media volume parity: 9 assertions passed.');
