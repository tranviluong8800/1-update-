import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const nativeSales = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeSalesScreens.kt',
  'utf8',
);
const nativeSettings = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');

const orderStart = nativeSales.indexOf('internal fun NativeCreateOrderScreen(');
const customersStart = nativeSales.indexOf('internal fun NativeCustomersScreen(');
assert.ok(orderStart >= 0 && customersStart > orderStart, 'Native order form must exist.');
const order = nativeSales.slice(orderStart, customersStart);

assert.ok(order.includes('var savedBankAccount by remember'), 'Native order form must track a saved bank account.');
assert.ok(order.includes('readNativeWebStorage(activity, "vl_saved_bank")'), 'Native order form must read the existing saved-bank setting.');
assert.ok(order.includes('saved.optString("bankId", "")'), 'Native order form must restore the saved bank ID.');
assert.ok(order.includes('saved.optString("accountNumber", "")'), 'Native order form must restore the saved account number.');
assert.ok(order.includes('Text("Dùng tài khoản đã lưu")'), 'Native order form must let the user apply the saved bank account.');
assert.ok(order.includes('dispatchNativeWebEvent('), 'Native order form must notify the existing Web shell about bank persistence.');
assert.ok(order.includes('"orders:saveBankAccount"'), 'Native order form must use the saved-bank action contract.');
assert.ok(order.includes('transferUsedForSavedBank'), 'Native must persist bank details only when a transfer payment is used.');
assert.ok(order.includes('bankAccountNumber.filter(Char::isDigit).isNotBlank()'), 'Native must not overwrite saved bank data with an empty account number.');
assert.ok(order.includes('var orderSearch by remember'), 'Native order list must keep a searchable query state.');
assert.ok(order.includes('NativeInventoryNameMatcher.normalize(orderSearch)'), 'Native order search must match Vietnamese names without accents.');
assert.ok(order.includes('itemsIndexed(filteredOrders'), 'The Native order list must render the filtered Room records.');
assert.ok(order.includes('Tìm mã đơn, khách hàng, SĐT, máy'), 'Native order search must expose the same main identifiers as React.');

assert.ok(nativeSettings.includes('internal fun readNativeWebStorage('), 'The existing safe WebView storage bridge must remain the source for legacy saved settings.');
assert.ok(app.includes("'orders:saveBankAccount': (payload) =>"), 'The Web shell must handle Native saved-bank updates.');
assert.ok(app.includes('setSavedBank({ bankId, bankName, accountNumber, accountOwner })'), 'The Native action must update the shared saved-bank React state.');
assert.ok(app.includes("saveStorageSafe('vl_saved_bank', savedBank)"), 'The shared saved-bank state must persist through the existing storage key.');

console.log('Native order saved-bank parity regression: 18 assertions passed.');
