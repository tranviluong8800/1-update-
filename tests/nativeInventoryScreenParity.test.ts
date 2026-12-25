import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeSalesScreens.kt',
  'utf8',
);
const start = source.indexOf('internal fun NativeInventoryScreen(uid: String, onQuickCreateOrder: (NativeInventoryPrefill) -> Unit)');
assert.ok(start >= 0, 'Native inventory screen must exist.');
const inventory = source.slice(start);

assert.ok(inventory.includes('repo.inventory(uid)'), 'Native inventory must read the Room inventory table.');
assert.ok(inventory.includes('repo.orders(uid)'), 'Native inventory templates must also read existing Room orders.');
assert.ok(inventory.includes('NativeInventoryNameMatcher.normalize(cleanName)'), 'Machine templates must merge names accent-insensitively.');
assert.ok(inventory.includes('source = "Kho"'), 'Template list must identify inventory-origin entries.');
assert.ok(inventory.includes('source = "Đơn hàng"'), 'Template list must include products previously sold.');
assert.ok(inventory.includes('imageUrls = template.imageUrls.take(8)'), 'Applying a learned template must restore its image set within the eight-image limit.');
assert.ok(inventory.includes('videoUrl = template.videoUrl'), 'Applying a learned template must restore its linked video.');
assert.ok(inventory.includes('productionYear = template.productionYear'), 'Applying a learned template must restore production year.');
assert.ok(inventory.includes('warranty = template.warranty'), 'Applying a learned template must restore warranty.');
assert.ok(inventory.includes('NativeInventoryNameMatcher.normalize(it).contains(searchKey)'), 'Inventory search must ignore Vietnamese accents.');
for (const field of ['name', 'condition', 'productionYear', 'warranty']) {
  assert.ok(inventory.includes('item.string("' + field + '")'), 'Inventory search must include ' + field + '.');
}
assert.ok(inventory.includes('adjustInventoryStock(item.string("id"),-1)'), 'Inventory cards must decrement stock.');
assert.ok(inventory.includes('adjustInventoryStock(item.string("id"),1)'), 'Inventory cards must increment stock.');
assert.ok(inventory.includes('current.put("stock", nextStock)'), 'Stock adjustment must write the latest Room value, not a stale card snapshot.');
assert.ok(inventory.includes('(currentStock + delta).coerceIn(0.0, 999999.0)'), 'Quick stock changes must preserve fractional values and clamp to valid bounds.');
assert.ok(inventory.includes('imageUrls.filterIndexed { imageIndex, _ -> imageIndex != index }'), 'Users must be able to remove one image without clearing the whole image set.');
assert.ok(inventory.includes('ActivityResultContracts.OpenDocument()'), 'Native inventory video selection must use the document picker.');
assert.ok(inventory.includes('takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)'), 'Native inventory must retain read permission for the selected video after process restart.');
assert.ok(inventory.includes('videoUrl = uri.toString()'), 'The persistent document URI must be written into the existing inventory JSON field.');
assert.ok(source.includes('.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)'), 'The external video player must receive explicit read access to the selected document.');

assert.ok(inventory.includes('imageUrls = (imageUrls + converted).distinct().take(8)'), 'Image selection must remain capped at eight unique images.');
assert.ok(inventory.includes('val row=JSONObject(editing?.toString()?:"{}")'), 'Inventory edits must start from the original JSON row to retain fields not yet exposed in Native UI.');
assert.ok(inventory.includes('repo.saveInventory(uid,row)'), 'Native inventory edits must persist through the Room repository.');
assert.ok(source.includes('private fun decodeNativeInventoryBitmap(context: Context, rawValue: String)'), 'Native inventory must decode its stored image URLs for the detail view.');
assert.ok(inventory.includes('NativeInventoryImagePreview('), 'Inventory cards and details must render actual image previews where supported.');
assert.ok(source.includes('bitmap = decodedBitmap.asImageBitmap()'), 'Native previews must render decoded Android bitmaps without delegated-state smart-cast errors.');
assert.ok(source.includes('produceState<android.graphics.Bitmap?>(initialValue = null, key1 = imageUrl)'), 'Native image decoding must be keyed by the selected image so stale previews are cleared.');
assert.ok(source.includes('withContext(Dispatchers.IO)'), 'Base64 and image URI decoding must run off the Android UI thread.');
assert.ok(source.includes('import kotlinx.coroutines.Dispatchers'), 'Native inventory must use the IO dispatcher for decoding.');
assert.ok(source.includes('import kotlinx.coroutines.withContext'), 'Native inventory must switch coroutine context around bitmap decoding.');
assert.ok(inventory.includes('var imageProcessing by remember'), 'Native inventory must expose image-processing state for its form.');
assert.ok(inventory.includes('val imageScope = rememberCoroutineScope()'), 'Image selection must use a lifecycle-aware Compose coroutine.');
assert.ok(inventory.includes('val converted = withContext(Dispatchers.IO)'), 'Selected images must be opened, decoded and JPEG-compressed on the IO dispatcher.');
assert.ok(inventory.includes('takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)'), 'Selected image URIs must retain read access until background compression finishes.');
assert.ok(inventory.includes('enabled=!imageProcessing'), 'The image picker must prevent overlapping compression batches.');
assert.ok(inventory.includes('Đang xử lý ảnh...'), 'The Native form must show progress while images are being compressed.');

assert.ok(!source.includes('remember(imageUrl) { decodeNativeInventoryBitmap(context, imageUrl) }'), 'Native image previews must not decode large Base64 payloads synchronously during composition.');

assert.ok(inventory.includes('val selectedInventoryDetail = inventory.firstOrNull'), 'Inventory cards must open a detail view for the selected Room item.');
assert.ok(inventory.includes('detailImages.take(8).forEachIndexed'), 'The detail view must show all saved image slots up to the eight-image limit.');
assert.ok(inventory.includes('selectedInventoryDetail.string("productionYear")'), 'The detail view must show production year.');
assert.ok(inventory.includes('selectedInventoryDetail.string("warranty")'), 'The detail view must show warranty.');
assert.ok(inventory.includes('openNativeInventoryVideo(context, selectedInventoryDetail.string("videoUrl"))'), 'The detail view must keep the linked video playable.');
assert.ok(inventory.includes('Text("Tạo đơn nhanh")'), 'The detail view must offer quick order creation.');

assert.ok(inventory.includes('onQuickCreateOrder(NativeInventoryPrefill('), 'Inventory cards must offer a direct handoff to create an order.');
assert.ok(inventory.includes('inventoryId=item.string("id")'), 'Quick-created orders must keep the exact inventory ID link.');
assert.ok(inventory.includes('price=item.number("price")'), 'Quick-created orders must use the stored inventory price.');
const orderScreen = source.slice(0, start);
assert.ok(orderScreen.includes('LaunchedEffect(inventoryPrefill)'), 'The Native order form must consume the inventory handoff.');
assert.ok(orderScreen.includes('inventoryId = selected.inventoryId'), 'The order form must preselect the original inventory row.');
assert.ok(orderScreen.includes('productImage = selected.imageUrls.firstOrNull().orEmpty()'), 'The order form must prefill the first stored product image.');
const shell = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViluongNativeShell.kt',
  'utf8',
);
assert.ok(shell.includes('VlSalesSection.INVENTORY -> NativeInventoryScreen(uid, onQuickCreateOrder)'), 'The Sales shell must wire the inventory action into navigation.');
assert.ok(shell.includes('orderInventoryPrefill = item'), 'The shell must retain the selected inventory prefill until the order form consumes it.');

console.log('Native inventory parity regression: 55 assertions passed.');
