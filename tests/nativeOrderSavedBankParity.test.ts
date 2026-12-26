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
const bankCatalogStart = nativeSales.indexOf('private val nativeBankOptions = listOf(');
const bankCatalogEnd = nativeSales.indexOf('private fun nativeBankSearchKey', bankCatalogStart);
assert.ok(bankCatalogStart >= 0 && bankCatalogEnd > bankCatalogStart, 'Native order form must have a self-contained bank catalog.');
const bankCatalog = nativeSales.slice(bankCatalogStart, bankCatalogEnd);
assert.equal((bankCatalog.match(/NativeBankOption\(/g) || []).length, 49, 'Native bank picker must keep the complete 49-entry React fallback bank/wallet catalog.');
for (const bankCode of ['VCB', 'CTG', 'BIDV', 'AGR', 'TCB', 'MB', 'ACB', 'VPB', 'STB', 'TPB', 'MOMO', 'ZALOPAY', 'VTMONEY']) {
  assert.ok(bankCatalog.includes('"' + bankCode + '"'), 'Native bank catalog must include ' + bankCode + '.');
}
assert.ok(nativeSales.includes('Normalizer.normalize(value, java.text.Normalizer.Form.NFD)'), 'Bank lookup must normalize Vietnamese accents.');
assert.ok(order.includes('val filteredNativeBanks = remember(bankSearch)'), 'Native order bank picker must filter the local catalog by search input.');
assert.ok(order.includes('nativeBankSearchKey(it).contains(key)'), 'Bank lookup must search names, codes and BIN values without accents.');
assert.ok(order.includes('bankPickerOpen=true'), 'Transfer payment form must open the native bank picker.');
assert.ok(order.includes('label = { Text("Tìm tên, mã hoặc BIN ngân hàng") }'), 'Bank picker must expose search by bank name, code and BIN.');
assert.ok(order.includes('items(filteredNativeBanks, key = { it.id })'), 'Bank picker must render the filtered bank catalog.');
assert.ok(order.includes('bankName = bank.shortName'), 'Choosing a bank must populate the bank name.');
assert.ok(order.includes('bankCode = bank.code'), 'Choosing a bank must populate the VietQR bank code.');
assert.ok(order.includes('bankLogo = bank.logo'), 'Choosing a bank must preserve the logo in payment details.');
assert.ok(order.includes('it.code.equals(savedBankId,true)'), 'Saved-bank restore must map the React bank code back to the matching catalog entry.');
assert.ok(order.includes('detail.put("bankLogo",bankLogo)'), 'Native order PaymentDetail must store the selected bank logo.');
assert.ok(order.includes('detail.put("bankCode",bankCode.trim().uppercase(Locale.ROOT))'), 'Native order PaymentDetail must store the canonical uppercase bank code.');

assert.ok(order.includes('var orderSearch by remember'), 'Native order list must keep a searchable query state.');
assert.ok(order.includes('NativeInventoryNameMatcher.normalize(orderSearch)'), 'Native order search must match Vietnamese names without accents.');
assert.ok(order.includes('itemsIndexed(filteredOrders'), 'The Native order list must render the filtered Room records.');
assert.ok(order.includes('Tìm mã đơn, khách hàng, SĐT, máy'), 'Native order search must expose the same main identifiers as React.');
assert.ok(order.includes('ActivityResultContracts.OpenDocument()'), 'Native order image selection must match the single-image React order field.');
assert.ok(order.includes('var productImageProcessing by remember'), 'Native order form must expose product-image processing state.');
assert.ok(order.includes('val orderImageScope = rememberCoroutineScope()'), 'Native order image processing must use a lifecycle-aware Compose coroutine.');
assert.ok(order.includes('compressNativeInventoryImage(context, uri)'), 'Native order must keep the existing compressed-image persistence format.');
assert.ok(order.includes('val encoded = withContext(Dispatchers.IO)'), 'Native order image decoding and JPEG compression must run on IO.');
assert.ok(order.includes('takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)'), 'Native order picker must retain image read permission while background compression runs.');
assert.ok(order.includes('enabled=!productImageProcessing'), 'Native order form must prevent overlapping product-image compression.');

assert.ok(order.includes('selectedOrderDetailId=order.string("id")'), 'Each Native order card must open its full detail view.');
assert.ok(order.includes('Text("Chi tiết")'), 'Native order cards must expose the detail action.');
for (const field of ['orderCode', 'customerName', 'phone', 'address', 'productName', 'quantity', 'inventoryId', 'totalPrice', 'depositAmount', 'remainingAmount', 'shippingFee', 'shippingPaidBy', 'deliveryDate', 'warranty', 'status', 'notes']) {
  const accessor = field === 'quantity' ? 'optInt' :
    ['totalPrice', 'depositAmount', 'remainingAmount', 'shippingFee'].includes(field) ? 'number' :
    field === 'shippingPaidBy' ? 'optString' : 'string';
  assert.ok(order.includes('detail.' + accessor + '("' + field + '"'), 'Native order detail must display ' + field + '.');
}
assert.ok(order.includes('NativeInventoryImagePreview('), 'Native order detail must render the product image preview.');
assert.ok(order.includes('detail.optJSONObject("paymentDeposit")'), 'Native order detail must include deposit payment metadata.');
assert.ok(order.includes('detail.optJSONObject("paymentRemaining")'), 'Native order detail must include remaining payment metadata.');
assert.ok(order.includes('detail.optJSONObject("shippingPayment")'), 'Native order detail must include shipping/COD payment metadata.');
assert.ok(order.includes('bankDetail.optString("accountNumber")'), 'Native order detail must show the bank account used for transfer.');
assert.ok(order.includes('beginEditOrder(detail)'), 'Native order detail must reopen the same record for editing without cloning it.');


assert.ok(nativeSettings.includes('internal fun readNativeWebStorage('), 'The existing safe WebView storage bridge must remain the source for legacy saved settings.');
assert.ok(app.includes("'orders:saveBankAccount': (payload) =>"), 'The Web shell must handle Native saved-bank updates.');
assert.ok(app.includes('setSavedBank({ bankId, bankName, accountNumber, accountOwner })'), 'The Native action must update the shared saved-bank React state.');
assert.ok(app.includes("saveStorageSafe('vl_saved_bank', savedBank)"), 'The shared saved-bank state must persist through the existing storage key.');

const webOrders = readFileSync('src/components/TabOrders.tsx', 'utf8');
assert.ok(webOrders.includes('const openSavedOrderMap = useCallback((order: Order) =>'), 'Saved order Maps actions must share the GPS-aware in-app map launcher.');
assert.ok(webOrders.includes('setMapOrderOverride({'), 'Opening a saved order map must pass the selected order address, customer name and phone into the map modal.');
assert.ok(webOrders.includes('setShowOrderMapModal(true)'), 'Saved order Maps must open the in-app OpenStreetMap modal instead of a blocked WebView popup.');
assert.ok(webOrders.includes('destinationAddress={mapOrderOverride?.address || address || settings.shopAddress'), 'The map must geocode the saved order address, not the currently edited draft address.');
assert.ok(webOrders.includes('destinationLabel={mapOrderOverride?.name || customerName.trim()'), 'The map must label the selected saved-order destination.');
assert.ok(!webOrders.includes("window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(order.address || order.customerName)"), 'Saved-order detail Maps must not rely on window.open inside Android WebView.');

const osmMap = readFileSync('src/components/OsmMapModal.tsx', 'utf8');
assert.ok(osmMap.includes('enableHighAccuracy: true'), 'Map origin must request high-accuracy device GPS first.');
assert.ok(osmMap.includes('nativeGetCurrentGps()'), 'Map must use the native Android GPS bridge before browser geolocation.');
assert.ok(osmMap.includes('setDestPoint(null);') && osmMap.includes('setRoute(null);'), 'Opening a map for another saved order must clear stale destination pins and routes.');
assert.ok(osmMap.includes('targetPt.approximate'), 'Map must disclose when the saved address resolves only to an approximate location.');
assert.ok(osmMap.includes('Chưa xác định được tọa độ địa chỉ này'), 'Map must clearly report an unresolved destination instead of pretending the pin is exact.');

console.log('Native order saved-bank parity regression: 64 assertions passed.');

const reactOrder = readFileSync('src/components/TabOrders.tsx', 'utf8');
const paymentSheet = readFileSync('src/components/PaymentMethodBottomSheet.tsx', 'utf8');
const paymentSheetOpenCalls = reactOrder.match(/setActivePaymentSheet\\('(deposit|shipping|remaining)'\\)/g) || [];
assert.ok(paymentSheetOpenCalls.length >= 3, 'Deposit, shipping and remaining payment actions must open the shared payment sheet.');
for (const paymentType of ['deposit', 'shipping', 'remaining']) {
  assert.ok(paymentSheetOpenCalls.some((call) => call.includes("'" + paymentType + "'")), 'The shared payment sheet must support ' + paymentType + '.');
}
assert.ok(paymentSheet.includes('data-no-tab-swipe="true"'), 'Payment sheet must be excluded from the app-level horizontal tab swipe gesture.');
assert.ok(paymentSheet.includes('role="dialog"') && paymentSheet.includes('aria-modal="true"'), 'Payment sheet must be recognized as a modal by tab navigation guards.');
for (const eventName of ['onTouchStart', 'onTouchMove', 'onTouchEnd', 'onTouchCancel']) {
  assert.ok(paymentSheet.includes(eventName + '={(event) => event.stopPropagation()}'), 'Payment sheet must stop ' + eventName + ' from reaching the main tab swipe handler.');
}
assert.ok(paymentSheet.includes('z-[95]'), 'Payment sheet must render above the bottom navigation and other ordinary page content.');
