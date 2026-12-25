import type { Customer } from '../types/app';
import { normalizeVNPhone } from './format';

function normalizeCustomerName(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();
}

/**
 * Only create a fresh customer profile when the supplied identity is absent.
 * Existing but ambiguous phone/name matches must not create yet another profile.
 */
export function canCreateCustomerForOrderIdentity(
  order: { customerName?: string; phone?: string },
  rows: Customer[],
): boolean {
  const phone = normalizeVNPhone(String(order.phone || ''));
  const placeholderPhone = normalizeVNPhone('0900000000');
  if (phone && phone !== placeholderPhone) {
    const phoneMatches = rows.filter((customer) =>
      [customer.phone, ...(customer.phoneAliases || [])].some((value) =>
        normalizeVNPhone(String(value || '')) === phone
      )
    );
    return phoneMatches.length === 0;
  }

  const name = normalizeCustomerName(order.customerName || '');
  if (!name) return false;
  return !rows.some((customer) => normalizeCustomerName(customer.name || '') === name);
}
