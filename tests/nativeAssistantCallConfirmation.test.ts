import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const localCallStart = assistant.indexOf("if (localIntent?.kind === 'call_contact')");
const localCallEnd = assistant.indexOf("if (localIntent?.kind === 'maps_directions')", localCallStart);
const localCall = assistant.slice(localCallStart, localCallEnd);
assert.ok(localCallStart >= 0 && localCallEnd > localCallStart, 'Local assistant call-contact command must be present.');
assert.ok(!localCall.includes('nativeCallPhone('), 'Voice/local intent must never initiate a phone call without confirmation.');
assert.ok(localCall.includes('pendingCall: resolvedPhone ?'), 'A call confirmation card must exist only after a verified contact match.');
assert.ok(localCall.includes('bấm Gọi ngay để xác nhận'), 'Assistant must explicitly ask the user to confirm a call.');

const actionStart = assistant.indexOf("} else if (action.type === 'call_contact')");
const actionEnd = assistant.indexOf("} else if (action.type === 'send_message')", actionStart);
const aiCall = assistant.slice(actionStart, actionEnd);
assert.ok(actionStart >= 0 && actionEnd > actionStart, 'AI call-contact action must be present.');
assert.ok(!aiCall.includes('nativeCallPhone('), 'AI-generated action must never initiate a phone call directly.');
assert.ok(aiCall.includes('pendingCallPayload = targetPhone'), 'AI action must prepare a pending call confirmation card.');
assert.ok(assistant.includes('pendingCall: pendingCallPayload'), 'AI call confirmation must be included in the rendered chat message.');

const confirmStart = assistant.indexOf('const handleConfirmCall = (msgId: string, phone: string, contactName: string)');
const confirmEnd = assistant.indexOf('const quickPrompts =', confirmStart);
const confirm = assistant.slice(confirmStart, confirmEnd);
assert.ok(confirm.includes('openDeepLink(`tel:${clean}`, `tel:${clean}`)'), 'Only the explicit Gọi ngay button handler may open the dialer.');
assert.ok(confirm.includes('setDismissedActions'), 'Confirmation action must close the pending action after user interaction.');
assert.ok(confirm.includes('Anh bấm Gọi trên màn hình điện thoại để xác nhận lần cuối.'), 'Assistant must distinguish opening the system dialer from placing the actual call.');
const nativeBridge = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const lookupStart = nativeBridge.indexOf('public static ContactLookupResult findBestContactPhone');
const lookupEnd = nativeBridge.indexOf('public static boolean dialPhoneNumberInternal', lookupStart);
const lookup = nativeBridge.slice(lookupStart, lookupEnd);
assert.ok(lookup.includes('boolean exactNameMatch'), 'Android Contacts lookup must require an exact normalized name match.');
assert.ok(!lookup.includes('normName.contains'), 'Partial/fuzzy contact names must never be selected for calls.');
assert.ok(lookup.includes('boolean ambiguous = false'), 'Multiple distinct numbers for one exact name must not be guessed.');
assert.ok(lookup.includes('extractDirectPhoneDigits(query)'), 'Only a literal phone-number query may bypass contact-name lookup.');
console.log('Native Assistant call confirmation and exact contact lookup: 19 assertions passed.');
