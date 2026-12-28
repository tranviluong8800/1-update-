import { Capacitor, registerPlugin } from '@capacitor/core';
import { parseNativeBusinessArrayLength } from '../utils/businessDataValidation';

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
  checkIncomingSnapshotConflicts(options: { records: Record<string, string> }): Promise<{
    safeToRestore: boolean;
    conflict: boolean;
    conflicts: Array<Record<string, unknown>>;
    conflictCount: number;
  }>;
  getDataConflicts(options: { uid: string }): Promise<{
    conflicts: Array<Record<string, unknown>>;
    pending: Array<Record<string, unknown>>;
    count: number;
    pendingCount: number;
  }>;
  resolveDataConflict(options: { uid: string; conflictId: string; resolution: 'keep_local' | 'accept_incoming' }): Promise<{
    resolved: boolean;
    conflictId: string;
    resolution: string;
  }>;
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

  if ((existingStatus.hasPendingStaging || (existingStatus.stagingCount ?? 0) > 0) && hasPublishedRoomData) {
    throw new Error('Room có dữ liệu đã công bố cùng staging chưa hoàn tất; giữ nguyên toàn bộ để tránh ghi đè.');
  }
  // Pending staging is not proof of a complete snapshot: the previous process
  // may have stopped between batches or between storage keys. Re-read the full
  // untouched WebView storage first; beginLegacySnapshot replaces stale staging
  // only after confirming Room still has no published data.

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

  // Validate all required business collections before clearing/replacing stale
  // staging. A literal "null" must never be counted as an empty business table.
  const expectedOrders = parseNativeBusinessArrayLength(records.vl_orders, 'đơn hàng');
  const expectedCustomers = parseNativeBusinessArrayLength(records.vl_customers, 'khách hàng');
  const expectedInventory = parseNativeBusinessArrayLength(records.vl_inventory, 'hàng tồn kho');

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

/** Read the last verified native Room import status for the signed-in account. */
export async function getNativeSnapshotStatus(uid: string): Promise<NativeSnapshotResult> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Kho Room Native chỉ khả dụng trên Android.');
  }
  if (!uid) throw new Error('Thiếu UID Google để kiểm tra kho Room.');
  return NativeDataMigration.getLegacySnapshotStatus({ uid });
}

/** Check a backup/Drive restore against the signed-in account's current Room records. */
export async function checkNativeSnapshotConflicts(snapshot: {
  orders: unknown[];
  customers: unknown[];
  inventory: unknown[];
}, uid?: string): Promise<{
  safeToRestore: boolean;
  conflict: boolean;
  conflicts: Array<Record<string, unknown>>;
  conflictCount: number;
}> {
  if (!Capacitor.isNativePlatform() || !uid) {
    // A local-only restore without a signed-in account has no safe UID scope to
    // compare. Do not block offline/local backup recovery on Firebase auth.
    return { safeToRestore: true, conflict: false, conflicts: [], conflictCount: 0 };
  }
  return NativeDataMigration.checkIncomingSnapshotConflicts({
    records: {
      vl_orders: JSON.stringify(snapshot.orders ?? []),
      vl_customers: JSON.stringify(snapshot.customers ?? []),
      vl_inventory: JSON.stringify(snapshot.inventory ?? []),
    },
  });
}

/** Read conflict records stored in the account-scoped encrypted Room ledger. */
export async function getNativeDataConflicts(uid: string) {
  if (!Capacitor.isNativePlatform()) {
    return { conflicts: [], pending: [], count: 0, pendingCount: 0 };
  }
  if (!uid) throw new Error('Thiếu UID để đọc danh sách xung đột.');
  return NativeDataMigration.getDataConflicts({ uid });
}

/** Resolve one conflict only after the user explicitly selects a winner. */
export async function resolveNativeDataConflict(
  uid: string,
  conflictId: string,
  resolution: 'keep_local' | 'accept_incoming'
) {
  if (!Capacitor.isNativePlatform()) throw new Error('Chỉ hỗ trợ trên Android Native.');
  return NativeDataMigration.resolveDataConflict({ uid, conflictId, resolution });
}
