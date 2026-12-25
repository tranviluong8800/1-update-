import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeSalesScreens.kt',
  'utf8',
);
const start = source.indexOf('internal fun NativeInventoryScreen(uid: String)');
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
assert.ok(inventory.includes('imageUrls = (imageUrls + converted).distinct().take(8)'), 'Image selection must remain capped at eight unique images.');
assert.ok(inventory.includes('val row=JSONObject(editing?.toString()?: "{}")'), 'Inventory edits must start from the original JSON row to retain fields not yet exposed in Native UI.');
assert.ok(inventory.includes('repo.saveInventory(uid,row)'), 'Native inventory edits must persist through the Room repository.');

console.log('Native inventory parity regression: 20 assertions passed.');
