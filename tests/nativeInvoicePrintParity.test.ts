import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const nativeInvoice = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeInvoiceScreen.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const printer = readFileSync('src/utils/bluetoothPrinter.ts', 'utf8');

assert.ok(nativeInvoice.includes('var includeImage by remember { mutableStateOf(true) }'), 'Native invoice must default to showing product images, matching Web.');
assert.ok(nativeInvoice.includes('var includeBankLogo by remember { mutableStateOf(true) }'), 'Native invoice must default to showing bank logos, matching Web.');
const nativeTemplateList = nativeInvoice.slice(nativeInvoice.indexOf('private val nativeInvoiceTemplateOptions = listOf('), nativeInvoice.indexOf('\n)'));
assert.equal(nativeTemplateList.split('NativeInvoiceTemplateOption(').length - 1, 20, 'Native invoice must expose all 20 supported template choices.');
const nativeTemplateIds = nativeTemplateList.split('NativeInvoiceTemplateOption("').slice(1).map((entry) => entry.split('"')[0]);
const webTemplateSection = printer.split('export const INVOICE_TEMPLATES: InvoiceTemplateMeta[] = [')[1]?.split('\n];')[0] || '';
const webTemplateIds = webTemplateSection.split("id: '").slice(1).map((entry) => entry.split("'")[0]);
assert.deepEqual(nativeTemplateIds.sort(), webTemplateIds.sort(), 'Native invoice template IDs must exactly match the 20 Web invoice template IDs.');

assert.ok(nativeInvoice.includes('vl_invoice_media_options_v1'), 'Native invoice media options must persist between sessions.');
assert.ok(nativeInvoice.includes('.put("includeImage", includeImage)'), 'Native print actions must carry the product-image option.');
assert.ok(nativeInvoice.includes('.put("includeBankLogo", includeBankLogo)'), 'Native print actions must carry the bank-logo option.');
assert.ok(nativeInvoice.includes('Ảnh máy'), 'Native invoice must expose the product-image option.');
assert.ok(nativeInvoice.includes('Logo ngân hàng'), 'Native invoice must expose the bank-logo option.');
assert.ok(nativeInvoice.includes('Bluetooth/Wi-Fi'), 'The screen must explain that thermal ESC/POS transports are text-only.');

const wifiStart = app.indexOf("'invoice:printWifi':");
const bluetoothStart = app.indexOf("'invoice:printBluetooth':", wifiStart);
const wifiHandler = app.slice(wifiStart, bluetoothStart);
assert.ok(wifiHandler.includes('copies: options.copies'), 'Wi-Fi ESC/POS printing must honor the selected copy count.');

const androidStart = app.indexOf("'invoice:printAndroid':");
const androidEnd = app.indexOf('\n  };', androidStart);
const androidHandler = app.slice(androidStart, androidEnd);
assert.ok(androidHandler.includes('safeInvoiceImageSource'), 'Android Print Manager must validate image sources before embedding them.');
assert.ok(androidHandler.includes('const productImageSource = options.includeImage'), 'Android Print Manager must gate the product image on the selected option.');
assert.ok(androidHandler.includes('imageTag(productImageSource'), 'Android Print Manager must render the selected machine image.');
assert.ok(androidHandler.includes('options.includeBankLogo'), 'Android Print Manager must render selected bank logos.');
assert.ok(androidHandler.includes('options.includeSignature'), 'Android Print Manager must honor the signature option.');
assert.ok(androidHandler.includes('options.copies === 2'), 'Android Print Manager must honor the selected number of copies.');
assert.equal((app.match(/rawOptions\.templateId === 'two_copy_carbon'/g) || []).length, 3, 'All three print transports must force two copies for the two-copy carbon template.');
assert.ok(app.includes('INVOICE_TEMPLATES.find((template) => template.id === options.templateId)'), 'Android Print Manager must resolve the selected template metadata.');
assert.ok(androidHandler.includes('const templateMeta = INVOICE_TEMPLATES.find((template) => template.id === options.templateId)'), 'Template metadata must be resolved inside the Android Print Manager handler, not only the Wi-Fi printer handler.');
assert.ok(app.includes("template-' + templateMeta.id"), 'Android Print Manager must apply a template-specific CSS class.');
assert.ok(app.includes('escapeHtml(templateMeta.headingText)'), 'Android Print Manager must display the selected template heading.');
assert.ok(app.includes('.template-thermal_k80 pre,.template-thermal_k58 pre'), 'Thermal templates must use compact receipt styling.');
assert.ok(app.includes('.template-shipping_cod_label .invoice-copy'), 'COD shipping label template must use its dedicated label layout.');
assert.ok(app.includes('.template-showroom_luxury .invoice-header h1,.template-modern_gradient .invoice-header h1,.template-dark_monochrome .invoice-header h1{color:#fff}'), 'Dark and gradient invoice templates must keep the title readable on dark headers.');

assert.ok(bridge.includes('copies?: number;'), 'The Native Wi-Fi bridge must accept a copy count.');

const invoiceModal = readFileSync('src/components/InvoiceModal.tsx', 'utf8');
const bluetoothModal = readFileSync('src/components/BluetoothPrintModal.tsx', 'utf8');
assert.ok(invoiceModal.includes('h-[100dvh]') && invoiceModal.includes('flex flex-col overflow-hidden'), 'Invoice preview must occupy the full device viewport.');
assert.ok(invoiceModal.includes('max-w-3xl mx-auto flex-1 min-h-0 overflow-y-auto'), 'Invoice paper must be shown in its own full-height scrollable preview area.');
assert.ok(invoiceModal.includes("const [showPrintSettings, setShowPrintSettings] = useState(false)"), 'Advanced print controls must be collapsed by default to keep the invoice visible.');
assert.ok(invoiceModal.includes('max-w-3xl mx-auto grid grid-cols-3 gap-2'), 'Print, PDF and JPG actions must remain in a compact fixed bottom toolbar.');
assert.ok(bluetoothModal.includes('z-[120] bg-slate-950 flex items-stretch'), 'Printer selection must open as a separate opaque full-screen screen, not a translucent bottom sheet over the invoice.');
assert.ok(bluetoothModal.includes('h-[calc(100dvh-var(--content-safe-top,44px)-env(safe-area-inset-bottom,0px))]') && bluetoothModal.includes('max-h-[calc(100dvh-var(--content-safe-top,44px)-env(safe-area-inset-bottom,0px))]') && bluetoothModal.includes('rounded-none'), 'Printer selection screen must use the full device height while respecting the safe areas.');
assert.ok(bluetoothModal.includes('data-no-tab-swipe="true"'), 'Printer screen must be excluded from app tab swipe gestures.');

assert.ok(app.includes("configuredSignatureSource || defaultSignatureImage"),
  'Android Print Manager must fall back to the untouched bundled original Vĩ Lương signature image.');
assert.ok(app.includes('const invoiceBodyLines = options.includeSignature && signatureNameLineIndex >= 0'),
  'The original invoice body must be preserved unless the signature name line is explicitly found.');
assert.ok(app.includes('lines.filter((_, index) => index !== signatureNameLineIndex)'),
  'The owner name must be removed from the invoice body before being placed under the signature image.');
assert.ok(app.includes('invoiceBodyLines.map(escapeHtml).join'),
  'The filtered invoice body must be the content rendered in the original template.');
assert.ok(app.includes('<span>\u0024{escapeHtml(ownerSignatureName)}</span>'),
  'The owner name must remain visible below the original signature image.');
assert.ok(app.includes('.signature span{display:block;margin-top:18px'),
  'The owner name must be positioned lower than the signature image.');

console.log('Native invoice full-screen preview and dedicated printer screen: 37 assertions passed.');
