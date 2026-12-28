let fallbackBusinessIdSequence = 0;

/** Generate collision-resistant IDs for new offline-created business records. */
export function createBusinessRecordId(prefix: string): string {
  const normalizedPrefix = String(prefix || '').trim();
  if (!normalizedPrefix) throw new TypeError('Thiếu tiền tố ID bản ghi.');

  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${normalizedPrefix}-${crypto.randomUUID()}`;
  }

  fallbackBusinessIdSequence += 1;
  const timestamp = Date.now().toString(36);
  const sequence = fallbackBusinessIdSequence.toString(36);
  const entropy = Math.random().toString(36).slice(2);
  return `${normalizedPrefix}-${timestamp}-${sequence}-${entropy}`;
}
