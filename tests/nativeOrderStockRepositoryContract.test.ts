import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java',
  'utf8',
);

function section(start: string, end: string): string {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, 'Missing Native repository method: ' + start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, 'Missing Native repository end marker: ' + end);
  return source.slice(from, to);
}

const saveOrder = section(
  'public synchronized void saveOrder(String uid, JSONObject order)',
  'public synchronized void deleteOrder(String uid, String id)',
);
const deleteOrder = section(
  'public synchronized void deleteOrder(String uid, String id)',
  'public synchronized void saveCustomer(String uid, JSONObject customer)',
);
const adjustStock = section(
  'private void adjustStock(List<JSONObject> inventory, String id, int delta)',
  'private void recalculateCustomer(',
);

assert.ok(saveOrder.includes('List<JSONObject> inventory = inventory(uid)'), 'Order save must operate against the current Room inventory snapshot.');
assert.ok(saveOrder.includes('JSONObject previous = find(orders, id)'), 'Order edit must load the previously persisted order before calculating stock deltas.');
assert.ok(saveOrder.includes('previous.optBoolean("stockDeducted", !previousInventoryId.isEmpty())'), 'Legacy order rows must infer whether stock had previously been deducted.');
assert.ok(saveOrder.includes('Math.max(1, previous.optInt("quantity", 1))'), 'Order edit must restore the quantity actually deducted by the previous version.');
assert.ok(saveOrder.includes('findInventoryForOrder(previous, inventory)'), 'Legacy orders without inventoryId must recover a unique machine link before stock restoration.');
assert.ok(saveOrder.includes('NativeInventoryNameMatcher.matches('), 'Inferred legacy machine links must only carry forward when the product name still matches.');
assert.ok(saveOrder.includes('if (inventoryId.isEmpty() && previous != null'), 'Editing an unchanged legacy order must preserve its inferred inventory link.');
assert.ok(saveOrder.includes('Math.max(1, order.optInt("quantity", 1))'), 'New order quantity must be normalized to at least one before stock deduction.');
assert.ok(saveOrder.includes('adjustStock(inventory, oldInventoryId, oldQuantity)'), 'Editing an order must first restore the old deduction.');
assert.ok(saveOrder.includes('adjustStock(inventory, inventoryId, -quantity)'), 'Saving an order must deduct the new quantity from the selected machine.');
assert.ok(saveOrder.includes('order.put("stockDeducted", !inventoryId.isEmpty())'), 'The saved order must persist whether an inventory stock deduction occurred.');
assert.ok(saveOrder.includes('recalculateCustomer(customers, orders, previous, false)'), 'Replacing an order must remove the old contribution from customer totals.');
assert.ok(saveOrder.includes('recalculateCustomer(customers, orders, order, true)'), 'Saving an order must recalculate customer totals from the new order.');
assert.ok(saveOrder.includes('persist(uid, orders, customers, inventory)'), 'Order and stock changes must publish together through the Room persistence transaction.');

assert.ok(deleteOrder.includes('old.optBoolean("stockDeducted", !oldInventoryId.isEmpty())'), 'Delete must distinguish deducted orders from orders with no inventory effect.');
assert.ok(deleteOrder.includes('Math.max(1, old.optInt("quantity", 1))'), 'Delete must restore the saved deducted quantity, not an assumed one.');
assert.ok(deleteOrder.includes('findInventoryForOrder(old, inventory)'), 'Delete must support legacy name-linked orders without inventoryId.');
assert.ok(deleteOrder.includes('if (restoreQuantity > 0 && !oldInventoryId.isEmpty())'), 'Delete must not add stock when there is no proven deduction.');
assert.ok(deleteOrder.includes('adjustStock(inventory, oldInventoryId, restoreQuantity)'), 'Delete must return deducted stock to the same inventory item.');
assert.ok(deleteOrder.includes('remove(orders, id)'), 'Delete must remove the selected order only after calculating stock restoration.');
assert.ok(deleteOrder.includes('recalculateCustomer(customers, orders, old, false)'), 'Delete must recalculate the affected customer totals.');
assert.ok(deleteOrder.includes('persist(uid, orders, customers, inventory)'), 'Delete and restored stock must publish in one Room transaction.');

assert.ok(adjustStock.includes('NativeInventoryNameMatcher.applyStockDelta(item.optDouble("stock", 0), delta)'), 'Native stock deltas must preserve fractional quantities with the shared validated matcher.');
assert.ok(adjustStock.includes('item.put("stock", stock)'), 'Native stock adjustments must be written back into the same inventory JSON row.');

console.log('Native order ↔ inventory stock lifecycle: 24 assertions passed.');
