import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const notifications = readFileSync('src/components/TabNotifications.tsx', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');

const aliasStart = bridge.indexOf('alias = "contactsSms"');
const aliasEnd = bridge.indexOf('),', aliasStart);
const alias = bridge.slice(aliasStart, aliasEnd);
assert.ok(aliasStart >= 0 && aliasEnd > aliasStart, 'Legacy contacts permission alias must remain available.');
assert.ok(alias.includes('Manifest.permission.READ_CONTACTS'), 'Contact lookup must request READ_CONTACTS.');
assert.ok(!alias.includes('Manifest.permission.CALL_PHONE'), 'Contact lookup must not request CALL_PHONE.');
assert.ok(!alias.includes('Manifest.permission.SEND_SMS'), 'Contact lookup must not request SEND_SMS.');

const statusStart = bridge.indexOf('private boolean isContactsAndSmsGrantedInternal()');
const statusEnd = bridge.indexOf('private boolean isPostNotificationsGrantedInternal()', statusStart);
const status = bridge.slice(statusStart, statusEnd);
assert.ok(status.includes('Manifest.permission.READ_CONTACTS'), 'Contacts permission status must reflect READ_CONTACTS.');
assert.ok(!status.includes('Manifest.permission.CALL_PHONE') && !status.includes('Manifest.permission.SEND_SMS'), 'Contacts status must not depend on call/SMS capabilities.');

const callStart = bridge.indexOf('public static boolean dialPhoneNumberInternal(Context ctx, String phone)');
const callEnd = bridge.indexOf('public ', callStart + 15);
const directCall = bridge.slice(callStart, callEnd);
assert.ok(directCall.includes('new Intent(Intent.ACTION_DIAL'), 'Phone helper must always open the system dialer.');
assert.ok(!directCall.includes('Intent.ACTION_CALL'), 'Phone helper must never place calls directly, regardless of CALL_PHONE grant.');
assert.ok(!directCall.includes('Manifest.permission.CALL_PHONE'), 'CALL_PHONE grant must not bypass dialer confirmation.');
const smsStart = bridge.indexOf('public void sendSms(PluginCall call)');
const smsEnd = bridge.indexOf('@PluginMethod', smsStart);
const directSms = bridge.slice(smsStart, smsEnd);
assert.ok(directSms.includes('new Intent(Intent.ACTION_SENDTO'), 'Legacy sendSms bridge must open the system SMS composer.');
assert.ok(directSms.includes('ret.put("sent", false)') && directSms.includes('ret.put("composerOpened", true)'),
  'Opening the composer must never be reported as an SMS already sent.');
assert.ok(!directSms.includes('Manifest.permission.SEND_SMS') && !directSms.includes('SmsManager'),
  'SMS bridge must not send directly or require SEND_SMS permission.');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
assert.ok(!manifest.includes('android.permission.CALL_PHONE'),
  'System dialer confirmation removes the need for CALL_PHONE.');
assert.ok(!manifest.includes('android.permission.SEND_SMS'),
  'System SMS composer removes the need for SEND_SMS.');

assert.ok(notifications.includes("label: 'Danh bạ'"), 'Permission UI must describe the actual Contacts-only scope.');
assert.ok(notifications.includes('Chỉ cần quyền đọc liên hệ'), 'Permission UI must explain that calling and SMS use system apps.');
assert.ok(assistant.includes('openDeepLink(`tel:${clean}`, `tel:${clean}`)'), 'Assistant confirmation must open the system dialer instead of direct ACTION_CALL.');
assert.ok(assistant.includes('nativeOpenSmsComposer'), 'Assistant messaging must use the Android SMS composer.');
console.log('Native permission scope and call/SMS boundary: 15 assertions passed.');
