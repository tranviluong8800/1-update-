import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const receiver = readFileSync('android/app/src/main/java/com/viluong/ai/business/HourlyAnnouncementReceiver.java', 'utf8');
const boot = readFileSync('android/app/src/main/java/com/viluong/ai/business/BootCompletedReceiver.java', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const tab = readFileSync('src/components/TabNotifications.tsx', 'utf8');

assert.match(app, /setHourlyAnnouncementSchedule\(\{\s*hours: settings\.hourlyAnnouncementHours/,
  'Selected hours must be synced to the native scheduler.');
assert.match(app, /if \(isNativeAndroid\(\)\) return;/,
  'Android must not depend on a throttled WebView interval.');
assert.doesNotMatch(app, /if \(!settings\.assistantEnabled \|\| settings\.hourlyAnnouncementHours\.length === 0\)/,
  'Hourly announcements must not be disabled by the general assistant switch.');
assert.match(app, /enabled: true,\s*interrupt: false/,
  'Browser fallback must speak independently without interrupting current speech.');
assert.match(bridge, /setHourlyAnnouncementSchedule\?: \(options: \{ hours: number\[\] \}\)/,
  'The Capacitor bridge must expose the hourly scheduler.');
assert.match(plugin, /public void setHourlyAnnouncementSchedule\(PluginCall call\)/,
  'Native bridge must accept selected hours.');
assert.match(receiver, /setAndAllowWhileIdle\(AlarmManager\.RTC_WAKEUP/,
  'Native scheduling must wake during Doze within Android alarm policy.');
assert.match(receiver, /AudioCoordinator\.getInstance\(app\)\.enqueueAssistantSpeech\(speech, false, \(\)\s*->/,
  'Native receiver must enqueue the hourly announcement through the shared assistant speech queue.');
assert.match(receiver, /final PendingResult pending = goAsync\(\)/,
  'The receiver must remain alive while native TTS is being queued and spoken.');
assert.match(receiver, /pending\.finish\(\)/,
  'The receiver must release its async broadcast hold after TTS completion or timeout.');
assert.match(receiver, /KEY_LAST_FIRED|KEY_LAST_FIRED/,
  'Receiver must persist the last fired hour to prevent duplicates.');
assert.match(receiver, /scheduleNext\(app\);/,
  'Receiver must re-arm the next selected hour before speaking.');
assert.match(boot, /HourlyAnnouncementReceiver\.restoreSchedule\(safeContext\)/,
  'Selected hourly announcements must be restored after reboot and app replacement.');
assert.match(manifest, /android:name="\.HourlyAnnouncementReceiver"/,
  'The hourly alarm receiver must be registered in the manifest.');
assert.match(tab, /Đọc Giờ 24h tự động/,
  'The existing 24-hour selection UI must remain present.');
assert.match(tab, /onClick=\{\(\) => toggleHour\(h\)\}/,
  'The existing 24-hour selection interaction must remain intact.');

console.log('Hourly announcement native scheduling guards passed.');
