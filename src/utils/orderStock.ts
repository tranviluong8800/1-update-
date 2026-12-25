export interface OrderStockRecord {
  inventoryId?: string | null;
  stockDeducted?: boolean;
  quantity?: number;
  productName?: string | null;
}

export interface InventoryStockRecord {
  id: string;
  name: string;
}

function normalizeMachineName(value: string | null | undefined): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function normalizedOrderQuantity(order: OrderStockRecord): number {
  const value = Number(order.quantity);
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.floor(value)) : 1;
}

/**
 * Stock already deducted by the existing order that must be credited back
 * temporarily when validating an edit. Keep this aligned with App.tsx:
 * - Explicit stockDeducted=false never returns stock.
 * - An ID-linked order returns its recorded quantity.
 * - A pre-ID legacy order with no flag deducted one unit by exact, unique name.
 * - Ambiguous names are never guessed.
 */
export function getReturnedOrderStockQuantity(
  existingOrder: OrderStockRecord | undefined,
  selectedInventory: InventoryStockRecord,
  inventoryRows: InventoryStockRecord[],
): number {
  if (!existingOrder || existingOrder.stockDeducted === false) return 0;

  const inventoryId = String(existingOrder.inventoryId || '').trim();
  if (inventoryId) {
    return inventoryId === selectedInventory.id
      ? normalizedOrderQuantity(existingOrder)
      : 0;
  }

  const productName = normalizeMachineName(existingOrder.productName);
  if (!productName) return 0;

  const exactMatches = inventoryRows.filter(
    (item) => normalizeMachineName(item.name) === productName,
  );
  if (exactMatches.length !== 1 || exactMatches[0].id !== selectedInventory.id) return 0;

  return existingOrder.stockDeducted === undefined
    ? 1
    : normalizedOrderQuantity(existingOrder);
}
