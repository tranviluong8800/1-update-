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
assert.ok(!app.includes("<p>${escapeHtml(settings.ownerName || 'Trần Vĩ Lương')} · ${escapeHtml(templateMeta.paperBadge)}</p>"), 'Android Print Manager header must not repeat the owner identity line.');
assert.ok(!canvas.includes('Chủ cửa hàng:'), 'JPG invoice canvas must not print the owner identity line.');
assert.ok(printer.includes('for (let offset = 0; offset < fragileNotice.length; offset += lineWidth)'), 'Thermal fragile notice must wrap to the selected paper character width.');
assert.ok(printer.includes("lines.push('='.repeat(lineWidth));"), 'Thermal fragile notice must retain frame dividers sized to the selected paper width.');

console.log('Invoice print header and fragile notice parity: all assertions passed.');
