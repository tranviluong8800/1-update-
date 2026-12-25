import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeInvoiceScreen.kt', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');

assert.ok(native.includes('label = { Text("Tên máy in Wi-Fi") }'), 'Native invoice must allow editing the printer name.');
assert.ok(native.includes('label = { Text("Địa chỉ IP máy in") }'), 'Native invoice must allow entering the printer IP.');
assert.ok(native.includes('label = { Text("Cổng TCP (mặc định 9100)") }'), 'Native invoice must allow entering the TCP port.');
assert.ok(native.includes('var wifiPrinterPort by remember { mutableStateOf("9100") }'), 'Native printer port must remain editable as text while the user clears/retypes it.');
assert.ok(native.includes('wifiPrinterPort = value.filter(Char::isDigit).take(5)'), 'Native printer port input must not reset to 9100 on each empty keystroke.');
assert.ok(native.includes('wifiPrinterPort.toIntOrNull()?.takeIf { it in 1..65535 } ?: 9100'), 'Native print actions must validate the port and fall back safely to 9100.');
assert.ok(native.includes('"invoice:testWifi"'), 'Native invoice must expose a TCP connection test action.');
assert.ok(native.includes('"invoice:testPrintWifi"'), 'Native invoice must expose a Wi-Fi test print action.');
assert.ok(app.includes("'invoice:testWifi': (payload) =>"), 'App must handle the TCP test action.');
assert.ok(app.includes('nativeTestWifiPrinter(ip, port)'), 'TCP test must use the existing native printer probe.');
assert.ok(app.includes("'invoice:testPrintWifi': (payload) =>"), 'App must handle the test print action.');
assert.ok(app.includes('nativePrintOverWifi({'), 'Test print must use the existing native ESC/POS Wi-Fi printer path.');
const testPrintBlock = app.slice(app.indexOf("'invoice:testPrintWifi':"), app.indexOf("'invoice:saveMediaOptions':"));
assert.ok(testPrintBlock.includes(".join('" + String.fromCharCode(92) + "n')"), 'Test print must join ESC/POS lines using a real newline escape.');
assert.ok(bridge.includes('export async function nativeTestWifiPrinter('), 'The existing TCP printer bridge must remain the source of the probe.');
assert.ok(bridge.includes('export async function nativePrintOverWifi('), 'The existing ESC/POS Wi-Fi bridge must remain the source of print.');
assert.ok(native.includes('Lưu máy in đang chọn làm mặc định'), 'Native invoice must retain saving the default printer.');
console.log('Native invoice Wi-Fi printer parity: 12 assertions passed.');
