import { Preferences } from '@capacitor/preferences';
import { ServiceApiKeys } from '../types/app';
import {
  createEmptyApiKeySlot,
  initApiKeyManagerVault,
  loadApiKeyManagerConfig,
  upsertApiKeySlot,
} from './apiKeyManager';
import { getBridge, isNativeAndroid } from '../utils/capacitorBridge';

const SERVICE_KEYS_STORAGE_KEY = 'vl_service_api_keys_v1';

const DEFAULT_KEYS: ServiceApiKeys = {
  gemini: '',
  openWeather: '',
  youtube: '',
  googleMaps: '',
};

const listeners = new Set<(keys: ServiceApiKeys) => void>();
let hydrated = false;
let hydrationPromise: Promise<ServiceApiKeys> | null = null;
let nativeServiceKeysCache: ServiceApiKeys | null = null;

function normalizeKeys(raw?: Partial<ServiceApiKeys> | null): ServiceApiKeys {
  return {
    gemini: String(raw?.gemini || '').trim(),
    openWeather: String(raw?.openWeather || '').trim(),
    youtube: String(raw?.youtube || '').trim(),
    googleMaps: String(raw?.googleMaps || '').trim(),
  };
}

function readLegacyLocalKeys(): ServiceApiKeys {
  try {
    const raw = localStorage.getItem(SERVICE_KEYS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_KEYS };
    return normalizeKeys(JSON.parse(raw) as Partial<ServiceApiKeys>);
  } catch {
    return { ...DEFAULT_KEYS };
  }
}

function hasKeys(keys: ServiceApiKeys): boolean {
  return Boolean(keys.gemini || keys.openWeather || keys.youtube || keys.googleMaps);
}

function notifyNativeVaultError(message: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('vl-native-api-vault-error', {
    detail: { area: 'service', message },
  }));
}

async function persistNativeServiceKeys(keys: ServiceApiKeys): Promise<void> {
  const bridge = getBridge();
  if (!bridge?.saveSecureServiceApiKeys || !bridge?.loadSecureServiceApiKeys) {
    throw new Error('Android Keystore chưa sẵn sàng; khóa dịch vụ chưa được lưu.');
  }

  const payload = JSON.stringify(normalizeKeys(keys));
  const saved = await bridge.saveSecureServiceApiKeys({ payload });
  if (!saved?.saved || !saved.encrypted) {
    throw new Error('Không xác minh được việc mã hóa khóa dịch vụ bằng Android Keystore.');
  }

  const verified = await bridge.loadSecureServiceApiKeys();
  if (!verified?.encrypted || verified.decryptFailed || verified.payload !== payload) {
    throw new Error('Đọc kiểm tra vault khóa dịch vụ không khớp; bản lưu cũ được giữ nguyên.');
  }

  // Delete historical plaintext copies only after encrypted write + read-back succeeded.
  localStorage.removeItem(SERVICE_KEYS_STORAGE_KEY);
  await Preferences.remove({ key: SERVICE_KEYS_STORAGE_KEY });
}

export function loadServiceApiKeys(): ServiceApiKeys {
  if (isNativeAndroid()) {
    return { ...(nativeServiceKeysCache || readLegacyLocalKeys()) };
  }
  return readLegacyLocalKeys();
}

export async function initServiceApiKeys(): Promise<ServiceApiKeys> {
  if (hydrated) return loadServiceApiKeys();
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    if (isNativeAndroid()) await initApiKeyManagerVault();
    const local = readLegacyLocalKeys();

    if (isNativeAndroid()) {
      const bridge = getBridge();
      if (!bridge?.loadSecureServiceApiKeys || !bridge?.saveSecureServiceApiKeys) {
        nativeServiceKeysCache = local;
        notifyNativeVaultError('Không kết nối được kho khóa Android Keystore. Khóa cũ chưa bị xóa.');
        return { ...local };
      }

      const prefRes = await Preferences.get({ key: SERVICE_KEYS_STORAGE_KEY }).catch(() => ({ value: null }));
      let prefs = { ...DEFAULT_KEYS };
      if (prefRes?.value) {
        try {
          prefs = normalizeKeys(JSON.parse(prefRes.value) as Partial<ServiceApiKeys>);
        } catch {
          // Ignore malformed legacy preference; the local copy remains available.
        }
      }

      const secure = await bridge.loadSecureServiceApiKeys();
      if (secure?.decryptFailed) {
        // Never replace an unreadable encrypted vault or erase the recovery copies.
        nativeServiceKeysCache = hasKeys(local) ? local : prefs;
        notifyNativeVaultError('Không giải mã được vault khóa dịch vụ. Bản dữ liệu cũ được giữ lại, chưa ghi đè.');
        return { ...nativeServiceKeysCache };
      }

      let merged: ServiceApiKeys;
      let needsSecureWrite = true;
      if (secure?.payload && secure.payload.trim().startsWith('{')) {
        let parsedValue: unknown;
        try {
          parsedValue = JSON.parse(secure.payload);
        } catch {
          nativeServiceKeysCache = hasKeys(local) ? local : prefs;
          notifyNativeVaultError('Nội dung vault khóa dịch vụ không đúng định dạng. Đã giữ nguyên dữ liệu cũ.');
          return { ...nativeServiceKeysCache };
        }
        if (!parsedValue || typeof parsedValue !== 'object' || Array.isArray(parsedValue)) {
          nativeServiceKeysCache = hasKeys(local) ? local : prefs;
          notifyNativeVaultError('Cấu trúc vault khóa dịch vụ không hợp lệ. Đã giữ nguyên dữ liệu cũ.');
          return { ...nativeServiceKeysCache };
        }
        const parsed = normalizeKeys(parsedValue as Partial<ServiceApiKeys>);
        // The secure record is authoritative, including an intentionally cleared key.
        merged = parsed;
        needsSecureWrite = secure.encrypted !== true;
      } else {
        // Migrate the best available legacy copy; localStorage wins as in older releases.
        merged = normalizeKeys({ ...prefs, ...local });
      }

      if (needsSecureWrite) {
        await persistNativeServiceKeys(merged);
      } else {
        // A previous secure write may have succeeded before legacy cleanup was interrupted.
        localStorage.removeItem(SERVICE_KEYS_STORAGE_KEY);
        await Preferences.remove({ key: SERVICE_KEYS_STORAGE_KEY }).catch((error) => {
          notifyNativeVaultError(error instanceof Error ? error.message : 'Chưa xóa được bản sao khóa cũ trong Preferences.');
        });
      }

      nativeServiceKeysCache = merged;

      // Keep Gemini synchronized with the 7-slot manager after its secure vault is hydrated.
      if (merged.gemini.trim().length > 5) {
        const mgr = loadApiKeyManagerConfig();
        if (!mgr.slots.some((s) => s.provider === 'gemini' && s.apiKey.trim().length > 5)) {
          const slot = createEmptyApiKeySlot('gemini', mgr.slots);
          upsertApiKeySlot({ ...slot, apiKey: merged.gemini.trim(), priority: 1, enabled: true });
        }
      }

      hydrated = true;
      listeners.forEach((cb) => cb({ ...merged }));
      return { ...merged };
    }

    hydrated = true;
    try {
      const res = await Preferences.get({ key: SERVICE_KEYS_STORAGE_KEY });
      if (res?.value) {
        const merged = normalizeKeys({ ...JSON.parse(res.value), ...local });
        localStorage.setItem(SERVICE_KEYS_STORAGE_KEY, JSON.stringify(merged));
        if (merged.gemini.trim().length > 5) {
          const mgr = loadApiKeyManagerConfig();
          if (!mgr.slots.some((s) => s.provider === 'gemini' && s.apiKey.trim().length > 5)) {
            const slot = createEmptyApiKeySlot('gemini', mgr.slots);
            upsertApiKeySlot({ ...slot, apiKey: merged.gemini.trim(), priority: 1, enabled: true });
          }
        }
        listeners.forEach((cb) => cb(merged));
        return merged;
      }
      if (local.gemini.trim().length > 5) {
        const mgr = loadApiKeyManagerConfig();
        if (!mgr.slots.some((s) => s.provider === 'gemini' && s.apiKey.trim().length > 5)) {
          const slot = createEmptyApiKeySlot('gemini', mgr.slots);
          upsertApiKeySlot({ ...slot, apiKey: local.gemini.trim(), priority: 1, enabled: true });
        }
      }
      if (hasKeys(local)) {
        await Preferences.set({
          key: SERVICE_KEYS_STORAGE_KEY,
          value: JSON.stringify(local),
        });
      }
      return local;
    } catch {
      return local;
    }
  })().finally(() => {
    hydrationPromise = null;
  });

  return hydrationPromise;
}

export async function saveServiceApiKeys(
  patch: Partial<ServiceApiKeys>
): Promise<ServiceApiKeys> {
  if (isNativeAndroid()) await initApiKeyManagerVault();
  const current = loadServiceApiKeys();
  const next = normalizeKeys({ ...current, ...patch });

  if (isNativeAndroid()) {
    // Persist only inside Android Keystore; never write service secrets to WebView storage.
    try {
      await persistNativeServiceKeys(next);
    } catch (error) {
      notifyNativeVaultError(error instanceof Error ? error.message : 'Không lưu được khóa dịch vụ vào Android Keystore.');
      throw error;
    }
    nativeServiceKeysCache = next;
    hydrated = true;
  } else {
    const serialized = JSON.stringify(next);
    hydrated = true;
    try {
      localStorage.setItem(SERVICE_KEYS_STORAGE_KEY, serialized);
    } catch {
      // Ignore localStorage quota error
    }

    await Preferences.set({
      key: SERVICE_KEYS_STORAGE_KEY,
      value: serialized,
    }).catch(() => {
      // Web fallback may not provide native Preferences.
    });
  }

  // Keep Gemini primary key synced into 7-slot API Key Manager automatically.
  if (typeof patch.gemini === 'string' && patch.gemini.trim().length > 5) {
    const mgr = loadApiKeyManagerConfig();
    const existingGemini = mgr.slots.find((s) => s.provider === 'gemini');
    if (existingGemini) {
      upsertApiKeySlot({
        ...existingGemini,
        apiKey: patch.gemini.trim(),
        enabled: true,
        status: 'active',
      });
    } else if (mgr.slots.length < 7) {
      const slot = createEmptyApiKeySlot('gemini', mgr.slots);
      upsertApiKeySlot({
        ...slot,
        apiKey: patch.gemini.trim(),
        priority: 1,
        enabled: true,
      });
    }
  }

  listeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // Ignore listener error
    }
  });
  return next;
}

export function subscribeServiceApiKeys(
  cb: (keys: ServiceApiKeys) => void
): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getEffectiveGeminiKey(): string {
  const keys = loadServiceApiKeys();
  if (keys.gemini) return keys.gemini;
  const mgr = loadApiKeyManagerConfig();
  const activeGemini = mgr.slots.find(
    (s) => s.enabled && s.provider === 'gemini' && s.apiKey.trim().length > 5
  );
  return activeGemini?.apiKey.trim() || '';
}
