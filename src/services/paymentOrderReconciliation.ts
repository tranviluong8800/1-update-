import type { Order } from '../types/app';

export type OpenOrderMatch =
  | { status: 'none'; candidates: [] }
  | { status: 'matched'; order: Order; matchedBy: 'phone' | 'name' }
  | { status: 'ambiguous'; candidates: Order[]; matchedBy: 'phone' | 'name' };

function normalizeName(value: unknown): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizePhone(value: unknown): string {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('0084')) return '0' + digits.slice(4);
  if (digits.startsWith('84') && digits.length >= 11) return '0' + digits.slice(2);
  return digits;
}

/**
 * Finds existing unpaid orders for a bank-payment suggestion.
 * It deliberately never picks the newest order when multiple orders match:
 * ambiguous customer/order identity must be reviewed by the operator.
 */
export function matchOpenOrdersForTransfer(
  orders: Order[],
  identity: { customerName?: string; phone?: string; productName?: string }
): OpenOrderMatch {
  const phone = normalizePhone(identity.phone);
  const name = normalizeName(identity.customerName);
  const product = normalizeName(identity.productName);
  const open = orders.filter((order) =>
    Number.isFinite(Number(order.remainingAmount)) &&
    Number(order.remainingAmount) > 0.0001 &&
    order.status !== 'paid'
  );

  if (phone.length >= 9) {
    const byPhone = open.filter((order) => {
      const phones = [order.phone, ...(order as Order & { phoneAliases?: string[] }).phoneAliases || []]
        .map(normalizePhone)
        .filter(Boolean);
      return phones.includes(phone);
    });
    const productFiltered = product
      ? byPhone.filter((order) => normalizeName(order.productName).includes(product) || product.includes(normalizeName(order.productName)))
      : byPhone;
    const candidates = productFiltered.length ? productFiltered : byPhone;
    if (candidates.length === 1) return { status: 'matched', order: candidates[0], matchedBy: 'phone' };
    if (candidates.length > 1) return { status: 'ambiguous', candidates, matchedBy: 'phone' };
  }

  if (name.length >= 4) {
    const byName = open.filter((order) => normalizeName(order.customerName) === name);
    const productFiltered = product
      ? byName.filter((order) => normalizeName(order.productName).includes(product) || product.includes(normalizeName(order.productName)))
      : byName;
    const candidates = productFiltered.length ? productFiltered : byName;
    if (candidates.length === 1) return { status: 'matched', order: candidates[0], matchedBy: 'name' };
    if (candidates.length > 1) return { status: 'ambiguous', candidates, matchedBy: 'name' };
  }

  return { status: 'none', candidates: [] };
}
