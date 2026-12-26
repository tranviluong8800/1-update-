import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const engine = readFileSync('src/utils/assistantEngine.ts', 'utf8');
const tab = readFileSync('src/components/TabNotifications.tsx', 'utf8');
const publicLookup = readFileSync('src/services/publicWebLookup.ts', 'utf8');
const receiver = readFileSync('android/app/src/main/java/com/viluong/ai/business/WeatherAlertReceiver.java', 'utf8');
const bridge = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const boot = readFileSync('android/app/src/main/java/com/viluong/ai/business/BootCompletedReceiver.java', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');

assert.match(app, /return \{ \.\.\.cached, fromCache: true, dataNote:/, 'Cached weather must be explicitly marked stale.');
assert.match(app, /setWeatherAlertSchedule\(/, 'App must configure the native background weather alarm.');
assert.match(app, /setWeatherError\(message\);\s*setWeatherLoading\(false\)/, 'No-location startup must stop loading and show an actionable status.');
assert.match(app, /settings\.weatherAlertEnabled !== false && settings\.stormAlertEnabled !== false/, 'Turning off the weather alert switch must disable the scheduler.');
assert.match(engine, /const DEFAULT_CURRENT_WEATHER_LOCATION = '';/, 'No hardcoded default city may be reported as current location.');
assert.match(engine, /const cleaned = \(locationLabel \|\| ''\)\.trim\(\);\s*if \(!cleaned\) return null;/, 'Weather lookup without GPS or a selected location must fail closed.');
assert.match(engine, /cacheTtlMs: 0/, 'Weather forecast endpoints must be live-only.');
assert.match(publicLookup, /options\?\.cacheTtlMs === 0\s*\?\s*null\s*:\s*readPublicLookupCache/, 'Live-only weather requests must bypass cache without pruning other app caches.');
assert.match(tab, /DỮ LIỆU CŨ/, 'The weather tab must label cached readings as old.');
assert.match(receiver, /setAndAllowWhileIdle/, 'Native alarm must wake during Doze within Android policy.');
assert.match(receiver, /CHECK_INTERVAL_MS = 15L \* 60L \* 1000L/, 'Weather checks must be re-armed periodically.');
assert.match(receiver, /eventAt > now \+ 60L \* 60L \* 1000L/, 'Only weather events within the next hour qualify.');
assert.match(receiver, /KEY_LAST_EVENT/, 'A persisted event signature must prevent repeated alerts.');
assert.match(receiver, /enqueueNotificationSpeech\(message, false\)/, 'Background weather warning must enter the Notification TTS queue.');
assert.match(bridge, /public void speakNotificationTts\(PluginCall call\)/, 'Foreground weather test must expose Notification TTS.');
assert.match(app, /speakWeatherNotification\(forecast\.speechMessage\)/, 'Foreground weather warning must use Notification TTS, not Assistant Work.');
assert.doesNotMatch(receiver, /enqueueAssistantSpeech/, 'Weather warning must never enter the Assistant Work speech queue.');
assert.match(boot, /WeatherAlertReceiver\.restoreSchedule\(safeContext\)/, 'The alarm must be restored after boot or app replacement.');
assert.match(manifest, /android:name="\.WeatherAlertReceiver"/, 'The native alarm receiver must be registered.');

const assistantTab = readFileSync('src/components/TabAssistant.tsx', 'utf8');
assert.match(assistantTab, /const nativeGps = await nativeGetCurrentGps\(\)/, 'Assistant weather must prefer the actual Android GPS location.');
assert.match(assistantTab, /fetchLiveWeatherVietnam\(/, 'Assistant weather must call the live weather data source directly.');
assert.doesNotMatch(assistantTab, /OpenWeather Key trong Cài đặt/, 'Weather failures must not misleadingly claim an API key is required.');
assert.match(engine, /fetchPublicJsonWithMeta[\s\S]*?cacheTtlMs: 0/, 'Live weather must bypass cached forecasts.');
console.log('Live weather no-key, native GPS and no-stale-data guards passed.');
