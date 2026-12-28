/**
 * Isolates all VĨ LƯƠNG BUSINESS localStorage records by Firebase UID.
 * Auth credentials and Firebase runtime configuration stay global so the
 * app can restore the signed-in identity before selecting a user namespace.
 */
const ACTIVE_SCOPE_KEY = '__vl_active_user_scope_v1';
const MIGRATION_DONE_KEY = '__vl_legacy_user_data_migrated_v1';
const USER_KEY_PREFIX = '__vl_user__';
const GLOBAL_KEYS = new Set([
  'vl_google_profile_v1',
  'vl_google_access_token_v1',
  'vl_google_token_expiry_v1',
  'vl_firebase_web_config_v1',
  ACTIVE_SCOPE_KEY,
  MIGRATION_DONE_KEY,
]);

let installed = false;
let rawGetItem: Storage['getItem'] | null = null;
let rawSetItem: Storage['setItem'] | null = null;
let rawRemoveItem: Storage['removeItem'] | null = null;
let rawKeyAt: Storage['key'] | null = null;
let activeUid: string | null = null;

function isGlobalKey(key: string): boolean {
  return GLOBAL_KEYS.has(key) || key.startsWith('firebase:') || key.startsWith('firebaseLocalStorage');
}

function scopedKey(key: string): string {
  if (!activeUid || isGlobalKey(key)) return key;
  return `${USER_KEY_PREFIX}${encodeURIComponent(activeUid)}__${key}`;
}

export function installUserScopedStorage(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const storage = window.localStorage;
  const proto = Storage.prototype;
  const originalGet = proto.getItem;
  const originalSet = proto.setItem;
  const originalRemove = proto.removeItem;
  const originalClear = proto.clear;
  const originalKey = proto.key;
  rawGetItem = originalGet;
  rawSetItem = originalSet;
  rawRemoveItem = originalRemove;
  rawKeyAt = originalKey;

  const isLocal = (target: Storage) => target === storage;

  proto.getItem = function (key: string): string | null {
    return originalGet.call(this, isLocal(this) ? scopedKey(String(key)) : String(key));
  };
  proto.setItem = function (key: string, value: string): void {
    originalSet.call(this, isLocal(this) ? scopedKey(String(key)) : String(key), String(value));
  };
  proto.removeItem = function (key: string): void {
    originalRemove.call(this, isLocal(this) ? scopedKey(String(key)) : String(key));
  };
  proto.clear = function (): void {
    if (!isLocal(this)) {
      originalClear.call(this);
      return;
    }
    const prefix = activeUid ? `${USER_KEY_PREFIX}${encodeURIComponent(activeUid)}__` : null;
    const remove: string[] = [];
    for (let i = 0; i < this.length; i += 1) {
      const key = originalKey.call(this, i);
      if (!key || isGlobalKey(key) || key.startsWith(USER_KEY_PREFIX)) continue;
      if (!prefix || key.startsWith(prefix)) remove.push(key);
    }
    remove.forEach((key) => originalRemove.call(this, key));
  };
  proto.key = function (index: number): string | null {
    const raw = originalKey.call(this, index);
    if (!isLocal(this) || !raw || !activeUid) return raw;
    const prefix = `${USER_KEY_PREFIX}${encodeURIComponent(activeUid)}__`;
    return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
  };

  const savedScope = originalGet.call(storage, ACTIVE_SCOPE_KEY);
  activeUid = savedScope || null;
}

export function getActiveUserDataScope(): string | null {
  return activeUid;
}

/**
 * First Google account claims the pre-login local data exactly once.
 * Later accounts receive an empty, isolated namespace unless they already
 * have their own saved records on this device.
 */
export function activateUserDataScope(uid: string): boolean {
  const normalizedUid = String(uid || '').trim();
  if (!normalizedUid) throw new Error('Firebase không trả về UID người dùng hợp lệ.');
  installUserScopedStorage();
  if (activeUid === normalizedUid) return false;

  const storage = window.localStorage;
  const rawGet = rawGetItem!;
  const rawSet = rawSetItem!;
  const rawRemove = rawRemoveItem!;
  const rawKey = rawKeyAt!;
  const prefix = `${USER_KEY_PREFIX}${encodeURIComponent(normalizedUid)}__`;
  const hasExistingAccountData = (() => {
    for (let i = 0; i < storage.length; i += 1) {
      if (rawKey.call(storage, i)?.startsWith(prefix)) return true;
    }
    return false;
  })();

  const migrationDone = rawGet.call(storage, MIGRATION_DONE_KEY) === '1';
  if (!migrationDone && !hasExistingAccountData) {
    const legacy: Array<[string, string]> = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = rawKey.call(storage, i);
      if (!key || isGlobalKey(key) || key.startsWith(USER_KEY_PREFIX)) continue;
      const value = rawGet.call(storage, key);
      if (value !== null) legacy.push([key, value]);
    }
    legacy.forEach(([key, value]) => {
      rawSet.call(storage, `${prefix}${key}`, value);
      rawRemove.call(storage, key);
    });
    rawSet.call(storage, MIGRATION_DONE_KEY, '1');
  }

  activeUid = normalizedUid;
  rawSet.call(storage, ACTIVE_SCOPE_KEY, normalizedUid);
  return true;
}

export function clearUserDataScope(): boolean {
  installUserScopedStorage();
  if (!activeUid) return false;
  activeUid = null;
  rawSetItem!.call(window.localStorage, ACTIVE_SCOPE_KEY, '');
  rawRemoveItem!.call(window.localStorage, ACTIVE_SCOPE_KEY);
  return true;
}
