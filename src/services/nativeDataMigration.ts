import { Capacitor, registerPlugin } from '@capacitor/core';

interface NativeSnapshotResult {
  saved?: boolean;
  found?: boolean;
  count: number;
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

const NEVER_COPY_KEYS = new Set([
  'vl_google_access_token_v1',
  'vl_google_token_expiry_v1',
]);

/**
 * Copies the signed-in user's existing WebView data into an AES-GCM encrypted
 * SQLite vault protected by Android Keystore. The original WebView records are
 * intentionally left untouched until every native feature has been migrated.
 */
export async function snapshotLegacyStorageToNative(uid: string): Promise<void> {
  if (!Capacitor.isNativePlatform() || !uid || typeof window === 'undefined') return;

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

  await NativeDataMigration.beginLegacySnapshot({ uid });
  const entries = Object.entries(records);
  let batch: Record<string, string> = {};
  let batchBytes = 0;
  for (const [key, value] of entries) {
    const entryBytes = (key.length + value.length) * 2;
    if (batchBytes > 0 && batchBytes + entryBytes > 48 * 1024) {
      await NativeDataMigration.appendLegacySnapshot({ uid, records: batch });
      batch = {};
      batchBytes = 0;
    }
    batch[key] = value;
    batchBytes += entryBytes;
  }
  if (Object.keys(batch).length > 0) {
    await NativeDataMigration.appendLegacySnapshot({ uid, records: batch });
  }

  const saved = await NativeDataMigration.finishLegacySnapshot({ uid });
  if (!saved.saved || saved.count !== Object.keys(records).length || !saved.checksum) {
    throw new Error('Bản sao dữ liệu Native chưa được xác nhận đầy đủ.');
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
}
