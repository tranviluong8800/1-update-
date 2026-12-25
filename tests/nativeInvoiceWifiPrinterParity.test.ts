import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeInvoiceScreen.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');

assert.ok(native.includes('readNativeWebStorage(activity, "vl_settings")'), 'Native Invoice must load the shared printer settings.');
assert.ok(native.includes('saved.optJSONArray("wifiPrinters")'), 'Native Invoice must load all saved Wi-Fi printers.');
assert.ok(native.includes('saved.optJSONObject("defaultWifiPrinter")'), 'Native Invoice must honor the saved default printer.');
assert.ok(native.includes('wifiPrinters.forEach'), 'Native Invoice must allow selection from the saved printer list.');
assert.ok(native.includes('Chọn trong " + wifiPrinters.size + " máy in đã lưu'), 'Native Invoice must expose the saved printer selector.');
assert.ok(native.includes('invoice:saveWifiPrinter'), 'Native Invoice must save the selected printer as default.');
assert.ok(app.includes("'invoice:saveWifiPrinter': (payload) =>"), 'App must handle Native default printer updates.');
assert.ok(app.includes('defaultWifiPrinter: saved'), 'The selected printer must update the shared default setting.');
assert.ok(app.includes('wifiPrinters: ['), 'The printer must be upserted into the shared saved-printers list.');
assert.ok(app.includes("localStorage.setItem('vl_saved_wifi_printer_v1'"), 'The legacy Native printer preference must remain synchronized.');
console.log('Native Invoice saved Wi-Fi printer parity: 10 assertions passed.');
