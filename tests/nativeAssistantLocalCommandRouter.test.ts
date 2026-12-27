import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'android/app/src/main/java/com/viluong/ai/business/';
const router = readFileSync(root + 'NativeAssistantLocalCommandRouter.kt', 'utf8');
const plugin = readFileSync(root + 'NativeAssistantPlugin.java', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');

for (const phrase of [
  'dung doc thong bao', 'doc thong bao', 'thong bao hom nay',
  'tam dung nhac', 'tiep tuc phat', 'bai tiep', 'bai truoc',
  'tat trinh phat', 'mo bang youtube',
]) {
  assert.ok(router.includes(phrase), 'Native router must cover the existing deterministic phrase: ' + phrase);
}
assert.ok(router.includes('Normalizer.normalize') && router.includes('Normalizer.Form.NFD'),
  'Native command routing must normalize accented and unaccented Vietnamese transcripts.');
assert.ok(router.includes('JSONObject().put("kind", "stop_notification_reading")')
  && router.includes('JSONObject().put("kind", "read_today_notifications")'),
  'Notification read and stop commands must remain separate Native intents.');
assert.ok(router.includes('.put("kind", "media_control")')
  && router.includes('.put("action", mediaAction)'),
  'Media commands must return a typed action without taking over React media presentation.');
assert.ok(router.includes('flashlight_on') && router.includes('flashlight_off')
  && router.includes('ringer_silent') && router.includes('bluetooth_settings'),
  'Native router must classify supported flashlight, ringer and Bluetooth commands.');
assert.ok(router.includes('.put("kind", "device_control")')
  && router.includes('.put("kind", "system_screen")'),
  'Device controls and Android settings navigation must remain distinct Native intent types.');
assert.ok(router.includes('command == "mo cai dat" || command == "vao cai dat"'),
  'Generic Settings must not swallow specific Wi-Fi, Bluetooth or device settings commands.');
assert.ok(router.includes('.put("kind", "open_app")')
  && router.includes('.put("appName", appName.take(120))'),
  'Native router must extract bounded app-launch targets for the existing Android app opener.');
assert.ok(router.includes('val isMediaLaunch = command.startsWith("mo nhac")')
  && router.includes('command.startsWith("mo phim")'),
  'Native app-launch routing must not steal music or movie playback commands.');
assert.ok(bridge.includes("{ kind: 'open_app'; appName: string }")
  && bridge.includes("return { kind: 'open_app', appName: result.appName };"),
  'The app-launch intent must retain its typed target through the Native Bridge.');
assert.ok(plugin.includes('public void matchLocalCommand(PluginCall call)')
  && plugin.includes('NativeAssistantLocalCommandRouter.match('),
  'The existing NativeAssistant Capacitor plugin must expose the local command router.');
assert.ok(bridge.includes('nativeMatchAssistantLocalCommand(command: string)')
  && bridge.includes('NativeAssistantLocalIntent'),
  'The Native command bridge must return a typed, bounded intent contract.');
assert.ok(assistant.includes('await nativeMatchAssistantLocalCommand(text)')
  && assistant.includes('detectLocalIntent(text, customers)'),
  'Android must try Native command classification first and preserve the existing React fallback for unsupported commands.');
assert.ok(router.includes('val volumeStream = when')
  && router.includes('.put("kind", "device_volume")')
  && router.includes('.put("volumeValue",'),
  'Native router must classify ring/notification/alarm/call and media volume commands with bounded values.');
assert.ok(bridge.includes("{ kind: 'device_volume'; stream:")
  && bridge.includes("kind: 'media_control',\n        action: result.action,\n        volumeValue:"),
  'Native volume command details must survive the typed Capacitor bridge.');
assert.ok(router.includes('if (messageMatch != null) {')
  && !router.includes('if (messageMatch != null || command.startsWith("nhan tin")')
  && !router.includes('ifBlank { "Anh Sơn" }')
  && !router.includes('ifBlank { "Chào bạn, nhắn từ Vĩ Lương Business" }'),
  'Native message routing must never invent a recipient or message body when the user did not provide one.');
assert.ok(router.includes('nh[ắa]n') && router.includes('so[ạa]n'),
  'Native message routing must recognize both accented and unaccented Vietnamese commands.');
assert.ok(router.includes('if (body.isBlank()) return null'),
  'A recipient without an explicit message body must fall back to conversation instead of opening an empty composer.');
assert.ok(router.includes('.put("kind", "send_message")')
  && router.includes('.put("kind", "call_contact")')
  && router.includes('.put("messageText", body.take(1000))'),
  'Native router must parse call and message intents with bounded message content.');
assert.ok(router.indexOf('val messagePattern = Regex(') < router.indexOf('val isMediaLaunch ='),
  'Explicit call/message intents must take priority over generic app-launch commands.');
assert.ok(bridge.includes("{ kind: 'call_contact'; contactName: string; phone: string }")
  && bridge.includes("{ kind: 'send_message'; contactName: string; phone?: string; channel:"),
  'Native call and message commands must retain their typed targets and channels.');
assert.ok(assistant.includes("localIntent?.kind === 'send_message'")
  && assistant.includes("localIntent?.kind === 'call_contact'"),
  'Existing Android contact lookup and user confirmation flows must remain the action executors.');


console.log('Native assistant deterministic command routing contract: 20 assertions passed.');
