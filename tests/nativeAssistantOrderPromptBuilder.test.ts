import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const builder = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantOrderPromptBuilder.kt',
  'utf8',
);
const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantPlugin.java',
  'utf8',
);
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const api = readFileSync('src/services/apiKeyManager.ts', 'utf8');

assert.ok(builder.includes('MAX_ORDER_TEXT_CHARS = 24_000'));
assert.ok(builder.includes('sourceText.length <= MAX_ORDER_TEXT_CHARS'));
assert.ok(builder.includes('sourceText.isNotBlank() || hasImage'));
assert.ok(builder.includes('customerName, phone, address, productName, totalPrice'));
assert.ok(builder.includes('Phân tích đơn hàng sau thành JSON:'));
assert.ok(builder.includes('Trích xuất thông tin đơn hàng từ hình ảnh đính kèm thành JSON.'));
assert.ok(plugin.includes('public void buildOrderExtractionPrompt(PluginCall call)'));
assert.ok(plugin.includes('NativeAssistantOrderPromptBuilder.build(request)'));
assert.ok(bridge.includes('buildOrderExtractionPrompt(options: { text?: string; hasImage: boolean })'));
assert.ok(bridge.includes('export async function nativeBuildOrderExtractionPrompt('));
assert.ok(api.includes('nativeBuildOrderExtractionPrompt({'));
assert.ok(api.includes('nativePrompt?.systemPrompt ??'));
assert.ok(api.includes('nativePrompt?.userPrompt ??'));
assert.ok(api.includes('imageBase64: params.imageBase64'));
assert.ok(api.includes('nativeOrder || extractJsonObjectSafe(res.text)'));

console.log('Native Assistant order prompt builder: 15 assertions passed.');
