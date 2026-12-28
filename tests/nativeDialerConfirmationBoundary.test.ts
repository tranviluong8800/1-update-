import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const start = bridge.indexOf('public static boolean dialPhoneNumberInternal');
const end = bridge.indexOf('\n    /**', start);
assert.ok(start >= 0 && end > start, 'Native phone dial helper must be present.');
const dial = bridge.slice(start, end);
assert.ok(dial.includes('new Intent(Intent.ACTION_DIAL'), 'Phone actions must always open the system dialer.');
assert.ok(!dial.includes('Intent.ACTION_CALL'), 'Native helper must never place a call directly.');
assert.ok(!dial.includes('Manifest.permission.CALL_PHONE'), 'CALL_PHONE grant must not bypass the system dialer confirmation.');
assert.ok(dial.includes('startActivity(intent)'), 'Dialer handoff must remain available after explicit user confirmation.');
console.log('Native dialer confirmation boundary: 4 assertions passed.');
