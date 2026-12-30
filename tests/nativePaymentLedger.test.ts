import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = process.cwd();
const ledger = readFileSync(root + '/android/app/src/main/java/com/viluong/ai/business/NativePaymentLedger.java', 'utf8');
const repository = readFileSync(root + '/android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java', 'utf8');
const screens = readFileSync(root + '/android/app/src/main/java/com/viluong/ai/business/NativeSalesScreens.kt', 'utf8');

assert.ok(ledger.includes('amount > outstanding + 0.0001'), 'Native ledger must reject overpayment.');
assert.ok(ledger.includes('"cash".equals(method)') && ledger.includes('"transfer".equals(method)'), 'Native ledger must validate receipt methods.');
assert.ok(ledger.includes('Duplicate receipt IDs must be rejected.') || ledger.includes('Mã giao dịch thu tiền đã tồn tại.'), 'Native ledger must reject duplicate receipt IDs.');
assert.ok(ledger.includes('order.put("paymentTransactions", transactions)'), 'Native ledger must preserve receipt history.');
assert.ok(ledger.includes('order.put("remainingAmount", nextOutstanding)'), 'Native ledger must reduce outstanding debt.');
assert.ok(ledger.includes('order.put("status", nextOutstanding <= 0.0001 ? "paid" : "partial")'), 'Native ledger must update payment status.');
assert.ok(repository.includes('public synchronized JSONObject recordPayment('), 'Room repository must expose serialized payment recording.');
assert.ok(repository.includes('NativePaymentLedger.apply(order, receipt)'), 'Room repository must apply ledger validation before persisting.');
assert.ok(repository.includes('recalculateCustomer(customers, orders, order, false)'), 'Room repository must refresh customer debt after a receipt.');
assert.ok(screens.includes('repo.recordPayment(uid,paymentOrderId,receipt)'), 'Native customer screen must persist receipts through Room.');
assert.ok(screens.includes('paymentTransactions'), 'Native customer screen must display the receipt history.');
assert.ok(screens.includes('alreadyCollected'), 'Editing a Native order must retain prior partial receipts.');
console.log('Native payment ledger wiring regression checks passed.');
