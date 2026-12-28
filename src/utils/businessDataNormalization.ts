import { Customer, InventoryItem, Order } from '../types/app';

type DataRecord = Record<string, unknown>;

function isDataRecord(value: unknown): value is DataRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function readNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function safeArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

/**
 * Validate Room/local snapshot payloads before they enter React state.
 * Unknown business fields are retained; malformed rows are ignored and IDs
 * are only synthesized for legacy rows that do not have one.
 */
export function normalizeOrderRecords(value: unknown): Order[] {
  return safeArray<unknown>(value)
    .filter(isDataRecord)
    .map((row, index) => {
      const remainingAmount = readNumber(row.remainingAmount);
      const depositAmount = readNumber(row.depositAmount);
      const status = row.status === 'paid' || row.status === 'partial' || row.status === 'pending'
        ? row.status
        : remainingAmount <= 0 ? 'paid' : depositAmount > 0 ? 'partial' : 'pending';
      return {
        ...row,
        id: readString(row.id, `legacy-order-${index + 1}`) || `legacy-order-${index + 1}`,
        orderCode: readString(row.orderCode),
        customerName: readString(row.customerName),
        phone: readString(row.phone),
        address: readString(row.address),
        productName: readString(row.productName),
        totalPrice: readNumber(row.totalPrice),
        depositAmount,
        shippingFee: readNumber(row.shippingFee),
        remainingAmount,
        deliveryDate: readString(row.deliveryDate),
        createdAt: readString(row.createdAt),
        status,
      } as Order;
    });
}

export function normalizeCustomerRecords(value: unknown): Customer[] {
  return safeArray<unknown>(value)
    .filter(isDataRecord)
    .map((row, index) => ({
      ...row,
      id: readString(row.id, `legacy-customer-${index + 1}`) || `legacy-customer-${index + 1}`,
      name: readString(row.name),
      phone: readString(row.phone),
      address: readString(row.address),
      lastProduct: readString(row.lastProduct),
      lastOrderCode: readString(row.lastOrderCode),
      lastOrderDate: readString(row.lastOrderDate),
      totalSpent: readNumber(row.totalSpent),
      totalDebt: readNumber(row.totalDebt),
      orderCount: readNumber(row.orderCount),
    } as Customer));
}

export function normalizeInventoryRecords(value: unknown): InventoryItem[] {
  return safeArray<unknown>(value)
    .filter(isDataRecord)
    .map((row, index) => ({
      ...row,
      id: readString(row.id, `legacy-inventory-${index + 1}`) || `legacy-inventory-${index + 1}`,
      name: readString(row.name),
      price: readNumber(row.price),
      stock: readNumber(row.stock),
      imageUrl: typeof row.imageUrl === 'string' ? row.imageUrl : undefined,
      imageUrls: safeArray<unknown>(row.imageUrls)
        .filter((entry): entry is string => typeof entry === 'string' && entry.length > 0),
      videoUrl: typeof row.videoUrl === 'string' ? row.videoUrl : undefined,
      productionYear: typeof row.productionYear === 'string' ? row.productionYear : undefined,
      warranty: typeof row.warranty === 'string' ? row.warranty : undefined,
      condition: typeof row.condition === 'string' ? row.condition : undefined,
      createdAt: readString(row.createdAt),
    } as InventoryItem));
}
