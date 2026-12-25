import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const start = source.indexOf('val script = """', source.indexOf('internal fun requestNativeBackupSnapshot'));
assert.ok(start >= 0, 'Native JSON backup must keep its explicit WebView snapshot script.');
const bodyStart = source.indexOf('"""', start) + 3;
const bodyEnd = source.indexOf('""".trimIndent()', bodyStart);
assert.ok(bodyStart >= 3 && bodyEnd > bodyStart, 'Native JSON backup script block must be complete.');
const rawScript = source.slice(bodyStart, bodyEnd);
const nonEmptyIndent = rawScript.split('\n')
  .filter(line => line.trim().length > 0)
  .map(line => line.match(/^\s*/)?.[0].length ?? 0);
const indent = Math.min(...nonEmptyIndent);
const script = rawScript.split('\n').map(line => line.slice(Math.min(indent, line.length))).join('\n').trim();

const secretValues = [
  'native-json-test-api-key-secret',
  'native-json-test-openai-token-secret',
  'native-json-test-weather-key-secret',
  'native-json-test-client-secret-value',
  'native-json-test-password-value',
  'native-json-test-firebase-api-key',
  'native-json-test-nested-access-token',
  'native-json-test-private-key',
];
const localValues = new Map<string, string>([
  ['vl_orders', JSON.stringify([{ id: 'room-order-1', totalPrice: 100 }])],
  ['vl_customers', JSON.stringify([{ id: 'room-customer-1', name: 'Khách an toàn' }])],
  ['vl_inventory', JSON.stringify([{ id: 'room-machine-1', name: 'Máy an toàn' }])],
  ['vl_settings', JSON.stringify({
    businessName: 'Vĩ Lương',
    ownerName: 'Chủ cửa hàng',
    googlePasswordMasked: '••••••',
    apiKey: secretValues[0],
    accessToken: secretValues[1],
    openWeatherApiKey: secretValues[2],
    clientSecret: secretValues[3],
    password: secretValues[4],
    firebaseConfig: { apiKey: secretValues[5] },
    nested: {
      accessToken: secretValues[6],
      privateKey: secretValues[7],
      safePreference: 'preserve-native-backup-setting',
    },
  })],
  ['vl_saved_bank', JSON.stringify({ bankName: 'Vietcombank', bankId: 'vcb', accountNumber: '0123456789' })],
  ['vl_api_key_manager_v1', JSON.stringify({ slots: [{ apiKey: secretValues[0] }] })],
  ['vl_service_api_keys_v1', JSON.stringify({ weather: secretValues[2] })],
]);

const mockStorage = {
  getItem(key: string): string | null {
    return localValues.get(key) ?? null;
  },
};
const evaluateSnapshot = new Function('localStorage', 'return ' + script) as
  (storage: typeof mockStorage) => string;
const serialized = evaluateSnapshot(mockStorage);
assert.equal(typeof serialized, 'string', 'Native snapshot script must return a JSON string.');
const snapshot = JSON.parse(serialized) as Record<string, unknown>;
const json = JSON.stringify(snapshot);

for (const secret of secretValues) {
  assert.ok(!json.includes(secret), 'Native JSON backup must exclude credential value: ' + secret);
}
assert.ok(json.includes('room-order-1'), 'Native JSON backup must retain business order data.');
assert.ok(json.includes('room-customer-1'), 'Native JSON backup must retain customer data.');
assert.ok(json.includes('room-machine-1'), 'Native JSON backup must retain inventory data.');
assert.ok(json.includes('businessName'), 'Native JSON backup must retain safe application settings.');
assert.ok(json.includes('preserve-native-backup-setting'), 'Native JSON backup must retain safe nested preferences.');
assert.ok(json.includes('••••••'), 'Native JSON backup must preserve the explicitly masked password label.');
assert.ok(json.includes('Vietcombank'), 'Native JSON backup must retain the saved bank account settings.');

console.log('Native JSON backup credential scrub: 20 assertions passed.');
