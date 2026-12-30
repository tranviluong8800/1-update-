import assert from 'node:assert/strict';
import { matchOpenOrdersForTransfer } from '../src/services/paymentOrderReconciliation';
import type { Order } from '../src/types/app';

const order = (id: string, name: string, phone: string, remainingAmount: number, productName = 'Máy may 1 kim'): Order => ({
  id, orderCode: id.toUpperCase(), customerName: name, phone, address: '', productName,
  totalPrice: 10_000_000, depositAmount: 2_000_000, shippingFee: 0,
  remainingAmount, deliveryDate: '2026-12-30', createdAt: '2026-12-01T00:00:00.000Z',
  status: remainingAmount > 0 ? 'partial' : 'paid',
});

const one = order('a', 'Nguyễn Văn An', '0912345678', 8_000_000);
const exactPhone = matchOpenOrdersForTransfer([one], { customerName: 'Nguyen Van An', phone: '0912345678' });
assert.equal(exactPhone.status, 'matched');
assert.equal(exactPhone.status === 'matched' && exactPhone.matchedBy, 'phone');

const internationalPhone = matchOpenOrdersForTransfer([one], { phone: '+84912345678' });
assert.equal(internationalPhone.status, 'matched', '84-format phone must match the stored local number.');

const closed = order('b', 'Nguyễn Văn An', '0912345678', 0);
assert.equal(matchOpenOrdersForTransfer([closed], { phone: '0912345678' }).status, 'none', 'Paid orders must not be suggested for new receipts.');

const two = order('c', 'Nguyễn Văn An', '0912345678', 3_000_000, 'Máy may 2 kim');
const ambiguous = matchOpenOrdersForTransfer([one, two], { phone: '0912345678' });
assert.equal(ambiguous.status, 'ambiguous', 'Multiple open orders must never be selected arbitrarily.');

const productDisambiguated = matchOpenOrdersForTransfer([one, two], { phone: '0912345678', productName: 'Máy may 2 kim' });
assert.equal(productDisambiguated.status, 'matched');
assert.equal(productDisambiguated.status === 'matched' && productDisambiguated.order.id, 'c');

const byName = matchOpenOrdersForTransfer([one], { customerName: 'Nguyen Van An' });
assert.equal(byName.status, 'matched');
assert.equal(byName.status === 'matched' && byName.matchedBy, 'name');

assert.equal(matchOpenOrdersForTransfer([one], { customerName: 'An Nguyen' }).status, 'none', 'A partial or reordered name must not be treated as an exact identity.');

console.log('Payment/order reconciliation tests: 8 assertions passed.');
