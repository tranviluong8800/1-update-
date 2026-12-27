import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const androidRoot = resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business');
const repository = readFileSync(resolve(androidRoot, 'NativeSalesRepository.java'), 'utf8');
const plugin = readFileSync(resolve(androidRoot, 'NativeDataMigrationPlugin.java'), 'utf8');
const bridge = readFileSync(resolve(process.cwd(), 'src/utils/capacitorBridge.ts'), 'utf8');
const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
const ordersUi = readFileSync(resolve(process.cwd(), 'src/components/TabOrders.tsx'), 'utf8');
const actionBubble = readFileSync(resolve(process.cwd(), 'src/components/OrderActionBubble.tsx'), 'utf8');

function section(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, 'Missing source section: ' + start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, 'Missing section end: ' + end);
  return source.slice(from, to);
}

// The existing repository entry point stays backward compatible for old callers;
// only the React form opts into profile contact parity.
const saveOrderPublic = section(
  repository,
  'public synchronized void saveOrder(String uid, JSONObject order)',
  'public synchronized void saveOrderForReact(',
);
assert.ok(saveOrderPublic.includes('saveOrderInternal(uid, order, false, false)'), 'Legacy Native save callers must retain the original customer-contact behavior.');

const saveOrderForReact = section(
  repository,
  'public synchronized void saveOrderForReact(',
  'private void saveOrderInternal(',
);
assert.ok(saveOrderForReact.includes('saveOrderInternal(uid, order, true, updateCustomerContact)'), 'React order saves must enable aggregate and contact projection parity.');

const saveOrderInternal = section(
  repository,
  'private void saveOrderInternal(',
  'private void syncCustomerContactFromOrder(',
);
assert.ok(saveOrderInternal.includes('JSONObject previous = find(orders, id)'), 'Native order update must load the existing Room order before stock reconciliation.');
assert.ok(saveOrderInternal.includes('adjustStock(inventory, oldInventoryId, oldQuantity)'), 'Order edits must restore the previously deducted quantity.');
assert.ok(saveOrderInternal.includes('adjustStock(inventory, inventoryId, -quantity)'), 'Order saves must deduct the new quantity from the selected machine.');
assert.ok(saveOrderInternal.includes('recalculateCustomer(customers, orders, previous, false)'), 'Order edits must remove the previous order contribution from customer totals.');
assert.ok(saveOrderInternal.includes('recalculateCustomer(customers, orders, order, true)'), 'Order writes must recalculate the target customer from the complete order list.');
assert.ok(saveOrderInternal.includes('syncCustomerContactFromOrder(customers, order, updateCustomerPhone)'), 'React order writes must synchronize profile contact fields when requested.');
assert.ok(saveOrderInternal.includes('persist(uid, orders, customers, inventory)'), 'Order, stock, and customer projection must persist through one Room transaction.');

const contactProjection = section(
  repository,
  'private void syncCustomerContactFromOrder(',
  'public synchronized void deleteOrder(',
);
assert.ok(contactProjection.includes('find(customers, customerId)'), 'Customer projection must update only the stable customer ID linked to the order.');
assert.ok(contactProjection.includes('customer.put("name", nextName)'), 'Order save must retain React customer-name parity.');
assert.ok(contactProjection.includes('customer.put("address", nextAddress)'), 'Order save must retain React customer-address parity.');
assert.ok(contactProjection.includes('if (!updatePhone) return;'), 'Creating an order must not overwrite an existing customer phone number.');
assert.ok(contactProjection.includes('matchesCustomerPhone(other, nextPhone)'), 'Order edits must reject a real phone number already owned by another customer.');
assert.ok(contactProjection.includes('addCustomerPhoneAlias(customer, previousPhone)'), 'Changing a customer phone through order edit must preserve the previous phone as an alias.');
assert.ok(contactProjection.indexOf('customer.put("phone", nextPhone)') < contactProjection.indexOf('addCustomerPhoneAlias(customer, previousPhone)'), 'The new primary phone must be stored before appending the previous phone alias.');

const deleteOrder = section(
  repository,
  'public synchronized void deleteOrder(String uid, String id)',
  'public synchronized void saveCustomer(String uid, JSONObject customer)',
);
assert.ok(deleteOrder.includes('old.optBoolean("stockDeducted", !oldInventoryId.isEmpty())'), 'Order deletion must distinguish orders that actually deducted stock.');
assert.ok(deleteOrder.includes('Math.max(1, old.optInt("quantity", 1))'), 'Deletion must restore the exact saved quantity rather than assuming one unit.');
assert.ok(deleteOrder.includes('findInventoryForOrder(old, inventory)'), 'Deletion must retain safe legacy unique-name inventory matching.');
assert.ok(deleteOrder.includes('adjustStock(inventory, oldInventoryId, restoreQuantity)'), 'Deleted order stock must return to the same Room inventory record.');
assert.ok(deleteOrder.includes('remove(orders, id)'), 'Native delete must remove only the requested order.');
assert.ok(deleteOrder.includes('recalculateCustomer(customers, orders, old, false)'), 'Native delete must recalculate spent, debt, count and latest-order fields.');
assert.ok(deleteOrder.includes('persist(uid, orders, customers, inventory)'), 'Order deletion, stock return, and customer recalculation must commit together.');

// Both bridge methods authenticate and mutate through the serialized Native
// database executor. Complete snapshots are read before returning to JS.
const nativeSave = section(plugin, 'public void saveOrderItem(', 'public void deleteOrderItem(');
assert.ok(nativeSave.includes('normalizedUid(call)'), 'Native order save must validate the active Firebase UID.');
assert.ok(nativeSave.includes('getBoolean("updateCustomerContact", false)'), 'Native order save must carry the explicit edit-contact policy.');
assert.ok(nativeSave.includes('requiredId(record, 0, "đơn hàng")'), 'Native order save must require a stable order ID.');
assert.ok(nativeSave.includes('runDatabaseTask(call'), 'Native order save must use the shared database executor.');
assert.ok(nativeSave.includes('repository.saveOrderForReact(uid, record, updateCustomerContact)'), 'Native order save must call the canonical stock/customer repository.');
assert.ok(nativeSave.includes('findRecordById(readTypedRows(uid, "orders"), id)'), 'Native order save must read back the authoritative order.');
assert.ok(nativeSave.includes('salesSnapshot(uid)'), 'Native order save must return a full post-commit snapshot.');

const nativeDelete = section(plugin, 'public void deleteOrderItem(', 'private JSONObject findRecordById(');
assert.ok(nativeDelete.includes('normalizedUid(call)'), 'Native order delete must validate the active Firebase UID.');
assert.ok(nativeDelete.includes('repository.orders(uid)'), 'Native order delete must verify the row exists in Room.');
assert.ok(nativeDelete.includes('repository.deleteOrder(uid, safeId)'), 'Native order delete must use the stock-restoring repository method.');
assert.ok(nativeDelete.includes('salesSnapshot(uid)'), 'Native order delete must return the full post-delete snapshot.');
const snapshotReader = section(plugin, 'private JSObject salesSnapshot(', 'public void saveCustomerItem(');
assert.ok(snapshotReader.includes('readTypedRows(uid, "orders")'), 'Native snapshot must include orders.');
assert.ok(snapshotReader.includes('readTypedRows(uid, "customers")'), 'Native snapshot must include customers.');
assert.ok(snapshotReader.includes('readTypedRows(uid, "inventory")'), 'Native snapshot must include inventory.');

const bridgeContract = section(bridge, 'export interface NativeDataMigrationPlugin {', 'export async function nativeConsumePendingNativeShellTab');
assert.ok(bridgeContract.includes('saveOrderItem:'), 'Capacitor interface must expose Native order save.');
assert.ok(bridgeContract.includes('deleteOrderItem:'), 'Capacitor interface must expose Native order delete.');
const saveWrapper = section(bridge, 'export async function nativeSaveOrderItem(', 'export async function nativeDeleteOrderItem(');
assert.ok(saveWrapper.includes('NativeDataMigration.saveOrderItem'), 'Order save wrapper must call the native endpoint.');
assert.ok(saveWrapper.includes('updateCustomerContact'), 'Order save wrapper must pass the edit-contact policy.');
assert.ok(saveWrapper.includes('Array.isArray(result.orders)') && saveWrapper.includes('Array.isArray(result.inventory)'), 'Order save wrapper must reject an incomplete Room snapshot.');
const deleteWrapper = section(bridge, 'export async function nativeDeleteOrderItem(', 'export async function nativeSaveCustomerItem(');
assert.ok(deleteWrapper.includes('NativeDataMigration.deleteOrderItem'), 'Order delete wrapper must call the native endpoint.');
assert.ok(deleteWrapper.includes('Array.isArray(result.orders)') && deleteWrapper.includes('Array.isArray(result.customers)'), 'Order delete wrapper must reject an incomplete Room snapshot.');

// App uses the UID-hydrated Room path for the React order screen only. Each write
// is committed in Native before React state/refs are replaced by the returned rows.
const applySnapshot = section(app, 'const applyNativeSalesSnapshot = (snapshot: NativeSalesSnapshot) => {', 'const handleSaveOrderFromTab = async (');
assert.ok(applySnapshot.includes('ordersRef.current = nextOrders'), 'Room snapshot must update the live orders ref.');
assert.ok(applySnapshot.includes('customersRef.current = nextCustomers'), 'Room snapshot must update the live customers ref.');
assert.ok(applySnapshot.includes('inventoryRef.current = nextInventory'), 'Room snapshot must update the live inventory ref.');
const nativeCreate = section(app, 'const handleSaveOrderFromTab = async (', 'const handleUpdateOrderFromTab = async (');
assert.ok(nativeCreate.includes('!businessHydrationReady'), 'Order creation must wait for the complete Room snapshot.');
assert.ok(nativeCreate.includes('await nativeSaveOrderItem(uid, order, false)'), 'React order creation must persist in Native Room first.');
assert.ok(nativeCreate.indexOf('await nativeSaveOrderItem') < nativeCreate.indexOf('applyNativeSalesSnapshot'), 'React state must be published only after Native confirms the order save.');
assert.ok(nativeCreate.includes('syncWarrantyIfConfigured(savedOrder)'), 'Native order creation must retain local delivery/warranty reminder synchronization.');
const nativeUpdate = section(app, 'const handleUpdateOrderFromTab = async (', 'const handleDeleteOrderFromTab = async (');
assert.ok(nativeUpdate.includes('!businessHydrationReady'), 'Order edit must wait for the complete Room snapshot.');
assert.ok(nativeUpdate.includes('await nativeSaveOrderItem(uid, updatedOrder, true)'), 'React order edit must use Native Room with customer contact synchronization.');
assert.ok(nativeUpdate.indexOf('await nativeSaveOrderItem') < nativeUpdate.indexOf('applyNativeSalesSnapshot'), 'React must not publish an order edit before Native confirms it.');
assert.ok(nativeUpdate.includes('getReturnedOrderStockQuantity'), 'React edit preflight must use the existing tested legacy stock reconciliation helper.');
const nativeDeleteHandler = section(app, 'const handleDeleteOrderFromTab = async (', 'const handleEditOrderFromList =');
assert.ok(nativeDeleteHandler.includes('!businessHydrationReady'), 'Order deletion must wait for the complete Room snapshot.');
assert.ok(nativeDeleteHandler.includes('await nativeDeleteOrderItem(uid, orderId)'), 'React order delete must run in Native Room first.');
assert.ok(nativeDeleteHandler.indexOf('await nativeDeleteOrderItem') < nativeDeleteHandler.indexOf('persistBusinessDeletionMarker'), 'Local deletion marker must be persisted only after Native confirms the delete.');
assert.ok(nativeDeleteHandler.includes('await nativeSaveOrderItem(uid, targetOrder, false)'), 'If the local deletion marker fails, the Room order must be restored.');
assert.ok(nativeDeleteHandler.includes('removeOrderCalendarReminders'), 'Order deletion must continue removing local calendar reminders.');
assert.ok(app.includes('onSaveOrder={handleSaveOrderFromTab}'), 'TabOrders must use Native-first save.');
assert.ok(app.includes('onUpdateOrder={handleUpdateOrderFromTab}'), 'TabOrders must use Native-first update.');
assert.ok(app.includes('onDeleteOrder={handleDeleteOrderFromTab}'), 'TabOrders must use Native-first delete.');
assert.ok(app.includes('edited = await handleUpdateOrderFromTab('), 'Voice-driven order edits must also commit through Native Room.');
assert.ok(app.includes('rec.onresult = async (event) => {'), 'Voice-driven order edit callback must be async before awaiting Native Room.');
assert.ok(app.includes('const updated = await handleUpdateOrderFromTab('), 'Bank-transfer deposit matching must also commit through Native Room.');
assert.ok(app.includes('const handleApplyDepositToExistingOrder = async ('), 'Transfer matching must wait for a confirmed Native save before clearing the alert.');

// Existing React screens remain in place: only callback timing changes. This
// protects the draft invoice preview that another change added to TabOrders.
assert.ok(ordersUi.includes('Promise<Order>'), 'TabOrders save callback must support Native asynchronous completion.');
assert.ok(ordersUi.includes('await onSaveOrder(orderPayload'), 'TabOrders must await Native save before resetting the form.');
assert.ok(ordersUi.includes('await onUpdateOrder(editingOrderId, orderPayload'), 'TabOrders must await Native update before resetting the form.');
assert.ok(ordersUi.includes('executeOrderSave = async'), 'Order form execution must be asynchronous.');
assert.ok(ordersUi.includes('handlePreviewDraftOrder'), 'Existing unsaved-order draft preview must remain present.');
assert.ok(ordersUi.includes('Xem trước / In đơn'), 'Existing draft invoice preview control must remain present.');
assert.ok(ordersUi.includes('InvoiceModal') || ordersUi.includes('onPreviewOrder(draftOrder)'), 'Existing React invoice preview path must remain present.');
assert.ok(ordersUi.includes('onDelete={(ord) => {') === false && ordersUi.includes('onDelete={async (ord) => {'), 'Order action bubble must await the async delete callback.');

assert.ok(actionBubble.includes('Promise<boolean | void>'), 'Order delete bubble contract must support asynchronous Native operations.');
assert.ok(actionBubble.includes('onClick={async () => {') && actionBubble.includes('await onDelete(order)'), 'Confirmation bubble must wait for Room delete before closing.');
assert.ok(actionBubble.includes('if (deleted !== false) onClose();'), 'Failed Native deletion must leave the confirmation bubble open.');

console.log('Native-first React order CRUD bridge: all regression assertions passed.');
