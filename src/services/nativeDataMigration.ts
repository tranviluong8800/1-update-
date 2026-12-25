import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeSnapshotResult {
  saved?: boolean;
  found?: boolean;
  count: number;
  orderCount?: number;
  customerCount?: number;
  inventoryCount?: number;
  verified?: boolean;
  schemaVersion?: number;
  stagingCount?: number;
  hasPendingStaging?: boolean;
  roomRecordCount?: number;
  roomOrderCount?: number;
  roomCustomerCount?: number;
  roomInventoryCount?: number;
  checksum?: string;
  updatedAt?: number;
  records?: Record<string, string>;
}

interface NativeDataMigrationPlugin {
  saveLegacySnapshot(options: { uid: string; records: Record<string, string> }): Promise<NativeSnapshotResult>;
  beginLegacySnapshot(options: { uid: string }): Promise<{ started: boolean }>;
  appendLegacySnapshot(options: { uid: string; records: Record<string, string> }): Promise<{ appended: number }>;
  finishLegacySnapshot(options: { uid: string }): Promise<NativeSnapshotResult>;
  readLegacySnapshot(options: { uid: string }): Promise<NativeSnapshotResult>;
  getLegacySnapshotStatus(options: { uid: string }): Promise<NativeSnapshotResult>;
}

const NativeDataMigration = registerPlugin<NativeDataMigrationPlugin>('NativeDataMigration');

// Global identity/runtime material is not user business data and must not be
// copied into the per-account Room database.
const NEVER_COPY_KEYS = new Set([
  'vl_google_profile_v1',
  'vl_google_access_token_v1',
  'vl_google_token_expiry_v1',
  'vl_firebase_web_config_v1',
  '__vl_active_user_scope_v1',
  '__vl_legacy_user_data_migrated_v1',
]);

/**
 * Copies the signed-in user's existing WebView data into the Native Room database, with AES-GCM encrypted payloads protected by Android Keystore. The original WebView records are
 * intentionally left untouched until every native feature has been migrated.
 */
export async function snapshotLegacyStorageToNative(uid: string): Promise<void> {
  if (!Capacitor.isNativePlatform() || !uid || typeof window === 'undefined') return;

  // A verified Room snapshot is authoritative after the first migration. Never
  // import the older WebView mirror over newer Native CRUD on a later login.
  const existingStatus = await NativeDataMigration.getLegacySnapshotStatus({ uid });
  if (existingStatus.verified) return;
  const hasPublishedRoomData = Boolean(
    existingStatus.found
    || (existingStatus.roomRecordCount ?? 0) > 0
    || (existingStatus.roomOrderCount ?? 0) > 0
    || (existingStatus.roomCustomerCount ?? 0) > 0
    || (existingStatus.roomInventoryCount ?? 0) > 0
  );

  if (existingStatus.hasPendingStaging || (existingStatus.stagingCount ?? 0) > 0) {
    // A process may stop after the final batch was staged but before Room
    // publishes it. Finish only a complete first import; never clear staging.
    if (hasPublishedRoomData) {
      throw new Error('Room có dữ liệu đã công bố cùng staging chưa hoàn tất; giữ nguyên toàn bộ để tránh ghi đè.');
    }
    const recovered = await NativeDataMigration.finishLegacySnapshot({ uid });
    const recoveredStatus = await NativeDataMigration.getLegacySnapshotStatus({ uid });
    const restored = await NativeDataMigration.readLegacySnapshot({ uid });
    if (
      !recovered.saved
      || !recoveredStatus.found
      || !recoveredStatus.verified
      || recovered.count !== recoveredStatus.count
      || recovered.checksum !== recoveredStatus.checksum
      || !restored.records
      || restored.count !== recovered.count
      || restored.checksum !== recovered.checksum
    ) {
      throw new Error('Không thể xác minh lô di trú đang chờ; staging và dữ liệu Room được giữ nguyên.');
    }
    const expectedOrders = parseArrayLength(restored.records.vl_orders, 'đơn hàng');
    const expectedCustomers = parseArrayLength(restored.records.vl_customers, 'khách hàng');
    const expectedInventory = parseArrayLength(restored.records.vl_inventory, 'hàng tồn kho');
    if (
      recoveredStatus.orderCount !== expectedOrders
      || recoveredStatus.customerCount !== expectedCustomers
      || recoveredStatus.inventoryCount !== expectedInventory
    ) {
      throw new Error('Lô di trú đã phục hồi nhưng số lượng dữ liệu nghiệp vụ không khớp; cần kiểm tra bản sao.');
    }
    return;
  }

  if (hasPublishedRoomData) {
    throw new Error('Room đã có dữ liệu nhưng chưa có trạng thái di trú hợp lệ; đã giữ nguyên Room và không nhập đè từ WebView.');
  }

  const records: Record<string, string> = {};
  const storage = window.localStorage;

  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key || key.startsWith('__vl_user__')) continue;
    if (key.startsWith('firebase:') || key.startsWith('firebaseLocalStorage')) continue;
    if (NEVER_COPY_KEYS.has(key)) continue;
    const value = storage.getItem(key);
    if (value !== null) records[key] = value;
  }

  if (Object.keys(records).length === 0) {
    throw new Error('Không có dữ liệu WebView để sao lưu; đã dừng để tránh ghi đè kho Native hiện có.');
  }

  await NativeDataMigration.beginLegacySnapshot({ uid });
  let batch: Record<string, string> = {};
  let batchBytes = 0;
  const flushBatch = async () => {
    if (Object.keys(batch).length === 0) return;
    await NativeDataMigration.appendLegacySnapshot({ uid, records: batch });
    batch = {};
    batchBytes = 0;
  };

  for (const [key, value] of Object.entries(records)) {
    // Each bridge payload stays small even when an inventory image or other
    // storage value is very large. The Native side reassembles and verifies
    // every numbered chunk before publishing the snapshot transactionally.
    const chunks = value.match(/[\s\S]{1,12000}/gu) ?? [''];
    const encodedKey = btoa(unescape(encodeURIComponent(key)));
    for (let index = 0; index < chunks.length; index += 1) {
      const transferKey = `__vl_chunk__${encodedKey}__${index}__${chunks.length}`;
      const chunk = chunks[index];
      const entryBytes = (transferKey.length + chunk.length) * 2;
      if (batchBytes > 0 && batchBytes + entryBytes > 48 * 1024) await flushBatch();
      batch[transferKey] = chunk;
      batchBytes += entryBytes;
    }
  }
  await flushBatch();
  if (Object.keys(batch).length > 0) {
    await NativeDataMigration.appendLegacySnapshot({ uid, records: batch });
  }

  const saved = await NativeDataMigration.finishLegacySnapshot({ uid });
  const expectedOrders = parseArrayLength(records.vl_orders, 'đơn hàng');
  const expectedCustomers = parseArrayLength(records.vl_customers, 'khách hàng');
  const expectedInventory = parseArrayLength(records.vl_inventory, 'hàng tồn kho');

  if (
    !saved.saved ||
    saved.count !== Object.keys(records).length ||
    saved.orderCount !== expectedOrders ||
    saved.customerCount !== expectedCustomers ||
    saved.inventoryCount !== expectedInventory ||
    !saved.checksum
  ) {
    throw new Error('Số bản ghi tổng/đơn hàng/khách hàng/kho trong Room không khớp dữ liệu cũ.');
  }

  const restored = await NativeDataMigration.readLegacySnapshot({ uid });
  if (!restored.records || restored.count !== Object.keys(records).length || restored.checksum !== saved.checksum) {
    throw new Error('Đối chiếu dữ liệu sau khi chuyển sang kho Native không khớp.');
  }

  for (const [key, value] of Object.entries(records)) {
    if (restored.records[key] !== value) {
      throw new Error(`Dữ liệu Native không khớp tại khóa: ${key}`);
    }
  }

  const status = await NativeDataMigration.getLegacySnapshotStatus({ uid });
  if (
    !status.found ||
    !status.verified ||
    status.count !== Object.keys(records).length ||
    status.orderCount !== expectedOrders ||
    status.customerCount !== expectedCustomers ||
    status.inventoryCount !== expectedInventory ||
    status.checksum !== saved.checksum
  ) {
    throw new Error('Room chưa xác nhận trạng thái di trú hoặc số lượng bảng nghiệp vụ.');
  }
}

function parseArrayLength(raw: string | undefined, label: string): number {
  if (raw === undefined || raw.trim() === '' || raw.trim() === 'null') return 0;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Dữ liệu ${label} cũ không phải JSON hợp lệ; đã dừng để không làm sai dữ liệu.`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`Dữ liệu ${label} cũ không phải danh sách; đã dừng để bảo toàn dữ liệu.`);
  }
  return parsed.length;
}

/** Read the last verified native Room import status for the signed-in account. */
export async function getNativeSnapshotStatus(uid: string): Promise<NativeSnapshotResult> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Kho Room Native chỉ khả dụng trên Android.');
  }
  if (!uid) throw new Error('Thiếu UID Google để kiểm tra kho Room.');
  return NativeDataMigration.getLegacySnapshotStatus({ uid });
}
