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
    const rows = value[key];
    if (!Array.isArray(rows)) {
      throw new TypeError(`Dữ liệu ${key} phải là một danh sách hợp lệ; từ chối đồng bộ để bảo toàn dữ liệu Room.`);
    }

    // Room uses (uid, id) as its primary key. Duplicate/missing IDs would be
    // silently collapsed by INSERT OR REPLACE while the raw JSON still kept
    // every row, causing React and Native to disagree after hydration.
    const seenIds = new Set<string>();
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      // Array.prototype.forEach skips sparse holes; validate every index so the
      // serialized JSON cannot later introduce a null row into a Room replace.
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new TypeError(`Bản ghi ${key} tại vị trí ${index} không phải đối tượng hợp lệ.`);
      }
      const rawId = (row as Record<string, unknown>).id;
      if (
        (typeof rawId !== 'string' && typeof rawId !== 'number')
        || (typeof rawId === 'number' && !Number.isFinite(rawId))
      ) {
        throw new TypeError(`Bản ghi ${key} tại vị trí ${index} thiếu ID hợp lệ.`);
      }
      const id = String(rawId);
      if (!id.trim()) {
        throw new TypeError(`Bản ghi ${key} tại vị trí ${index} có ID rỗng.`);
      }
      if (id !== id.trim()) {
        throw new TypeError(`Bản ghi ${key} tại vị trí ${index} có ID chứa khoảng trắng đầu/cuối.`);
      }
      if (seenIds.has(id)) {
        throw new TypeError(`Danh sách ${key} có ID trùng lặp (${id}); từ chối đồng bộ để tránh ghi đè bản ghi.`);
      }
      seenIds.add(id);
    }
  }
}

/**
 * Read a required legacy business collection before starting Room staging.
 * Missing, blank, null, malformed JSON, and non-array values must not be
 * normalized to an empty list because that could publish an incomplete mirror.
 */
export function parseNativeBusinessArrayLength(raw: string | undefined, label: string): number {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new TypeError(`Dữ liệu ${label} cũ đang thiếu hoặc rỗng; từ chối di trú để bảo toàn dữ liệu.`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new TypeError(`Dữ liệu ${label} cũ không phải JSON hợp lệ; đã dừng để không làm sai dữ liệu.`);
  }
  if (!Array.isArray(parsed)) {
    throw new TypeError(`Dữ liệu ${label} cũ không phải danh sách; đã dừng để bảo toàn dữ liệu.`);
  }
  return parsed.length;
}

export interface BusinessDeletionMarkers {
  orders: string[];
  customers: string[];
  inventory: string[];
}

/**
 * Parse per-account tombstones fail-closed. Missing fields stay backward
 * compatible, but malformed fields must never become empty lists because
 * that could let stale Room/WebView rows resurrect deleted business records.
 */
export function parseBusinessDeletionMarkers(raw: string | null): BusinessDeletionMarkers {
  const empty: BusinessDeletionMarkers = { orders: [], customers: [], inventory: [] };
  if (raw === null) return empty;
  if (raw.trim() === '') {
    throw new TypeError('Dấu xóa dữ liệu bán hàng đang rỗng; dừng đồng bộ để tránh hồi sinh bản ghi đã xóa.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new TypeError('Dấu xóa dữ liệu bán hàng không phải JSON hợp lệ.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('Cấu trúc dấu xóa dữ liệu bán hàng không hợp lệ.');
  }

  const source = parsed as Record<string, unknown>;
  const normalize = (value: unknown, key: keyof BusinessDeletionMarkers): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      throw new TypeError(`Danh sách dấu xóa ${key} không hợp lệ; dừng đồng bộ để tránh khôi phục nhầm bản ghi đã xóa.`);
    }
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      if (typeof item !== 'string' && typeof item !== 'number') {
        throw new TypeError(`ID dấu xóa ${key} không hợp lệ; dừng đồng bộ để bảo toàn dữ liệu.`);
      }
      const id = String(item).trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
    return ids;
  };

  return {
    orders: normalize(source.orders, 'orders'),
    customers: normalize(source.customers, 'customers'),
    inventory: normalize(source.inventory, 'inventory'),
  };
}
