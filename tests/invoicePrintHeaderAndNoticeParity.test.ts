import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const invoice = readFileSync('src/components/InvoiceModal.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const canvas = readFileSync('src/utils/invoiceCanvas.ts', 'utf8');
const printer = readFileSync('src/utils/bluetoothPrinter.ts', 'utf8');

assert.ok(!invoice.includes("{settings.ownerName || 'Trần Vĩ Lương'}\n                  {settings.ownerPhone?.trim()"), 'Shared invoice header must not show the owner name and phone row.');
assert.ok(!invoice.includes('shopPhoneDisplay'), 'No invoice template may print the owner phone as a hotline or header suffix.');
assert.ok(invoice.includes('box-border w-full max-w-full min-w-0 overflow-hidden'), 'Fragile notice must stay inside the invoice frame.');
assert.ok(invoice.includes('min-w-0 flex-1 text-center'), 'Fragile notice text must shrink and wrap beside the warning icon.');
assert.ok(invoice.includes('data-invoice-export-brand-text="true"'), 'Business title must expose a dedicated export-only normalization target.');
assert.ok(invoice.includes('data-invoice-export-fragile-frame="true"') && invoice.includes('data-invoice-export-fragile-text="true"'), 'Fragile warning frame and text must expose export-only normalization targets.');
assert.ok(invoice.includes('await waitForInvoiceCaptureAssets()'), 'JPG/PDF capture must wait for fonts, image decoding and settled layout.');
assert.equal((invoice.match(/onclone: prepareInvoiceExportClone/g) || []).length, 2, 'Both primary and fallback html2canvas captures must normalize the cloned export DOM.');
assert.ok(invoice.includes("lineHeight: '1.4'") && invoice.includes("lineHeight: '1.35'"), 'Export clone must use explicit line heights for brand and fragile notice text.');
assert.ok(invoice.includes("property.replace(/[A-Z]/g"), 'Export clone must convert camelCase style keys to valid CSS property names before applying overrides.');
assert.ok(!app.includes("<p>${escapeHtml(settings.ownerName || 'Trần Vĩ Lương')} · ${escapeHtml(templateMeta.paperBadge)}</p>"), 'Android Print Manager header must not repeat the owner identity line.');
assert.ok(!canvas.includes('Chủ cửa hàng:'), 'JPG invoice canvas must not print the owner identity line.');
assert.ok(printer.includes('for (let offset = 0; offset < fragileNotice.length; offset += lineWidth)'), 'Thermal fragile notice must wrap to the selected paper character width.');
assert.ok(printer.includes("lines.push('='.repeat(lineWidth));"), 'Thermal fragile notice must retain frame dividers sized to the selected paper width.');

console.log('Invoice print header and fragile notice parity: all assertions passed.');
