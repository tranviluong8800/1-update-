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
assert.ok(builder.includes('customerName, phone, address, productName, quantity (number), totalPrice'));
assert.ok(builder.includes('giá bán cho một sản phẩm, chưa nhân số lượng'));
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


const engine = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantEngine.kt',
  'utf8',
);
const assistantUi = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const salesUi = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeSalesScreens.kt',
  'utf8',
);
const nativeShell = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViluongNativeShell.kt',
  'utf8',
);

assert.ok(engine.includes('fun extractOrder('));
assert.ok(engine.includes('sourceText: String,'));
assert.ok(engine.includes('NativeAssistantOrderPromptBuilder.build('));
assert.ok(engine.includes('NativeAssistantOrderParser.parse(raw)'));
assert.ok(assistantUi.includes('historyWithUser.takeLast(12)'));
assert.ok(assistantUi.includes('quantity = extracted.optInt("quantity", 1).coerceIn(1, 9999)'));
assert.ok(salesUi.includes('val quantity: Int? = null'));
assert.ok(salesUi.includes('quantity = prefill.quantity?.coerceIn(1, 9999)?.toString() ?: "1"'));
assert.ok(engine.includes('imageBase64: String = ""'));
assert.ok(engine.includes('MAX_IMAGE_BASE64_CHARS'));
assert.ok(engine.includes('requestConfiguredProvider('));
assert.ok(engine.includes('safeImage, safeMimeType'));
assert.ok(assistantUi.includes('compressNativeOrderImage(context, uri)'));
assert.ok(assistantUi.includes('val boundsRead = context.contentResolver.openInputStream(uri)?.use'));
assert.ok(assistantUi.includes('if (!boundsRead) throw IllegalArgumentException("Không đọc được ảnh đơn hàng.")'));

assert.ok(assistantUi.includes('orderImagePicker.launch("image/*")'));
assert.ok(assistantUi.includes('NativeAssistantEngine.extractOrder('));
assert.ok(assistantUi.includes('attachedOrderImage, "image/jpeg"'));
assert.ok(assistantUi.includes('orderImageBase64.isNotBlank()'));


assert.ok(engine.includes('for (slot in enabledCandidates(context))'));
assert.ok(assistantUi.includes('result.action.optString("type") == "create_order"'));
assert.ok(assistantUi.includes('NativeAssistantEngine.extractOrder('));
assert.ok(assistantUi.includes('context, extractionContext, attachedOrderImage, "image/jpeg"'));
assert.ok(assistantUi.includes('pendingOrderPrefill = NativeCustomerPrefill('));
assert.ok(assistantUi.includes('onCreateOrderPrefill(order)'));
assert.ok(assistantUi.includes('Dữ liệu chỉ được điền vào biểu mẫu. Đơn chưa được lưu.'));
assert.ok(salesUi.includes('val totalPrice: Double? = null'));
assert.ok(salesUi.includes('val shippingFee: Double? = null'));
assert.ok(salesUi.includes('price = prefill.totalPrice?.takeIf'));
assert.ok(salesUi.includes('shipping = prefill.shippingFee?.takeIf'));
assert.ok(nativeShell.includes('NativeAssistantScreen(firebaseUid) { prefill ->'));
assert.ok(nativeShell.includes('orderPrefill = prefill'));

console.log('Native Assistant order prompt builder and confirmed Native prefill: 15 additional assertions passed.');
