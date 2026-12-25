export interface NativeBusinessRecordArrays {
  vl_orders: unknown[];
  vl_customers: unknown[];
  vl_inventory: unknown[];
}

/**
 * Validate the three authoritative business datasets before they cross the
 * Capacitor bridge. JSON.stringify(null) produces the valid JSON text "null",
 * which the Native migration parser can otherwise treat as an empty dataset.
 */
export function assertNativeBusinessRecordArrays(
  records: unknown,
): asserts records is NativeBusinessRecordArrays {
  if (!records || typeof records !== 'object' || Array.isArray(records)) {
    throw new TypeError('Dữ liệu đồng bộ Native phải là một đối tượng gồm đủ ba danh sách nghiệp vụ.');
  }

  const value = records as Record<string, unknown>;
  const requiredKeys = ['vl_orders', 'vl_customers', 'vl_inventory'] as const;
  for (const key of requiredKeys) {
    if (!Array.isArray(value[key])) {
      throw new TypeError(`Dữ liệu ${key} phải là một danh sách hợp lệ; từ chối đồng bộ để bảo toàn dữ liệu Room.`);
    }
  }
}
