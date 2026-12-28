import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = process.cwd();
const native = readFileSync(root + '/android/app/src/main/java/com/viluong/ai/business/NativeInvoiceScreen.kt', 'utf8');
const react = readFileSync(root + '/src/utils/bluetoothPrinter.ts', 'utf8');
const app = readFileSync(root + '/src/App.tsx', 'utf8');
const modal = readFileSync(root + '/src/components/InvoiceModal.tsx', 'utf8');

const nativeIds = [...native.matchAll(/NativeInvoiceTemplateOption\("([^"]+)"/g)].map((match) => match[1]);
const reactIds = [...react.matchAll(/\{\s*id:\s*'([^']+)'/g)].map((match) => match[1]);
assert.equal(nativeIds.length, 20, 'Native invoice screen must expose all 20 templates.');
assert.deepEqual(nativeIds, reactIds, 'Native and original React invoice template IDs must remain in exact parity.');
assert.ok(react.includes('const remainingAmt = order.remainingAmount'), 'Invoice output must use the live balance after partial receipts, not stale payment metadata.');
assert.ok(react.includes('order.paymentTransactions') && react.includes('Cac lan thu no:'), 'Printed invoices must include the partial receipt history.');
assert.ok(react.includes('const currentRemainingMethod = order.remainingMethod || lastReceipt?.method'), 'Printed balance method must follow the latest actual receipt rather than stale planned metadata.');
for (const action of ['invoice:printBluetooth', 'invoice:printWifi', 'invoice:printAndroid', 'invoice:exportPdf', 'invoice:exportJpg']) {
  assert.ok(native.includes(action), 'Native invoice UI is missing action: ' + action);
  assert.ok(app.includes("'" + action + "'"), 'App bridge is missing action handler: ' + action);
}
assert.ok(modal.includes('autoSavePdf') && modal.includes('autoSaveJpg'), 'PDF/JPG export requests must trigger the existing Android-safe file save pipeline.');
assert.ok(modal.includes('const effectiveRemainingAmt = order.remainingAmount'), 'PDF/JPG templates must print the current remaining balance after partial receipts.');
assert.ok(modal.includes('const effectiveRemainingDetail = latestPaymentTransaction || order.paymentRemaining'), 'PDF/JPG templates must use the latest actual receipt method and bank details.');
console.log('Native invoice template and export parity checks passed.');
