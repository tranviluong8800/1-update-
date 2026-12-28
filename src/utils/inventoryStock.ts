/**
 * Parse stock values without truncating fractional inventory quantities.
 * New stock records retain the existing minimum of one; edits can remain at zero.
 */
export function parseInventoryStockInput(
  raw: string,
  minimum = 0,
  maximum = 999999,
): number {
  const normalized = String(raw ?? '').trim().replace(',', '.');
  const parsed = Number(normalized);
  if (!normalized || !Number.isFinite(parsed)) return minimum;
  return Math.min(maximum, Math.max(minimum, parsed));
}

/** Format stock without trailing decimal zeroes or scientific notation. */
export function formatInventoryStock(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Number(value.toFixed(6)));
}
