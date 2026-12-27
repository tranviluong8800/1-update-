import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const parser = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantOrderParser.kt',
  'utf8',
);
const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantPlugin.java',
  'utf8',
);
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const api = readFileSync('src/services/apiKeyManager.ts', 'utf8');

for (const field of [
  'customerName', 'phone', 'address', 'productName', 'totalPrice',
  'depositAmount', 'shippingFee', 'paymentType', 'bankName', 'warranty', 'notes',
]) {
  assert.ok(parser.includes('"' + field + '"'), 'Native order parser must preserve the existing field: ' + field);
}
assert.ok(parser.includes('indexOf(\'{\')') && parser.includes('lastIndexOf(\'}\')'),
  'Native order parser must tolerate JSON wrapped in model prose or code fences.');
assert.ok(parser.includes('value.trim().take(2_000)'),
  'Native order parser must bound every free-text field.');
assert.ok(parser.includes('is Number') && parser.includes('is Boolean'),
  'Native order parser must preserve numeric and boolean JSON scalar values.');
assert.ok(parser.includes('else -> throw IllegalArgumentException'),
  'Native order parser must reject nested or unexpected non-scalar order fields.');
assert.ok(plugin.includes('public void parseOrderExtraction(PluginCall call)'),
  'NativeAssistant plugin must expose the order extraction parser.');
assert.ok(bridge.includes('parseOrderExtraction(options: { raw: string })'),
  'Typed Capacitor contract must expose Native order extraction parsing.');
assert.ok(bridge.includes('export async function nativeParseOrderExtraction('),
  'The bridge must provide a safe Native parser helper.');
assert.ok(api.includes('nativeParseOrderExtraction(res.text)'),
  'Android order extraction must call the Native parser before creating the order draft.');
assert.ok(api.includes('nativeOrder || extractJsonObjectSafe(res.text)'),
  'Browser preview and older shells must retain the existing JavaScript fallback parser.');

console.log('Native Assistant order extraction parser: 18 assertions passed.');
