import { App as CapacitorApp } from '@capacitor/app';
import { Geolocation } from '@capacitor/geolocation';
import { Network } from '@capacitor/network';
import { SplashScreen } from '@capacitor/splash-screen';
import React, { useEffect, useRef, useState } from 'react';
import { BellRing, CalendarPlus, Eye, ShoppingBag, Volume2, X } from 'lucide-react';
import { VIETNAMESE_BANKS } from './data/banks';
import {
  DEFAULT_CUSTOMERS,
  DEFAULT_INVENTORY,
  DEFAULT_MONITORED_APPS,
  DEFAULT_NOTIFICATIONS,
  DEFAULT_ORDERS,
  DEFAULT_SETTINGS,
  OWNER_IDENTITY,
} from './data/defaults';
import {
  AppSettings,
  BankAccountSaved,
  CalendarReminderRecord,
  ChatMessage,
  Customer,
  GlobalErrorAlert,
  GoogleUserProfile,
  InventoryItem,
  LearnedHabits,
  MonitoredApp,
  NotificationItem,
  NotificationLogEntry,
  NotificationReadMode,
  Order,
  ParsedTransferAlert,
  TabId,
  WeatherState,
  ServiceApiKeys,
} from './types/app';
import { FloatingToastBubble } from './components/FloatingToastBubble';
import { LiquidMediaPlayer } from './components/LiquidMediaPlayer';
import { MediaPlaybackErrorBoundary } from './components/MediaPlaybackErrorBoundary';
import { audioTaskManager } from './services/audioTaskManager';
import { handleNativeMediaSessionAction, setMediaViewMode } from './services/mediaPlayerStore';
import { recordErrorHistory, showCapsuleNotice } from './services/toastBus';
import { isMediaPlaybackError, reportMediaPlaybackError } from './services/mediaCrashDiagnostics';
import { hasOpenBackModal } from './utils/backNavigation';
import { formatVND, normalizeVNPhone, normalizeVietnameseAddress, normalizeVietnamesePersonName } from './utils/format';
import { getSafeLockScreenAnswer, isSensitiveBusinessQuery } from './utils/assistantLockScreen';
import {
  detectLocalIntent,
  fetchDetailedRainForecast,
  requestAecMicrophone,
  setCustomWakeWordRuntime,
  setGlobalTingGuardState,
  stripAccentsLower,
} from './utils/assistantEngine';
import {
  createUnifiedSpeechRecCtor,
  getBridge,
  isNativeAndroid,
  nativeAcknowledgeVoiceCommand,
  nativeCallPhone,
  AdaptiveVoiceDiagnosticsSnapshot,
  addAssistantBackgroundStateListener,
  BackgroundAssistantStatusSnapshot,
  nativeGetAdaptiveVoiceDiagnostics,
  nativeGetBackgroundAssistantStatus,
  nativeNotifyWebUiReady,
  nativeConsumePendingNativeShellTab,
  nativeReadBusinessRecordsFromRoom,
  nativeSyncBusinessRecordsToRoom,
  nativeApplyBusinessDelta,
  nativeGetCurrentGps,
  nativeGetNativeTtsVoices,
  nativeSetNativeTtsVoiceConfig,
  nativeRequestWriteContactsPermission,
  nativeSyncCustomerToPhoneContacts,
  nativeOpenZalo,
  nativeGetPocketDetectionState,
  nativeGetRecentNativeNotifications,
  nativeReplayLastNotificationTenTimes,
  nativeSetAssistantSwitchConfig,
  nativeSetBackgroundAssistantEnabled,
  nativeSetPocketDetectionConfig,
  nativeSyncNotificationTtsConfig,
  nativeSyncSystemBarTheme,
  nativeUpdateFloatingBubbleState,
  nativeDismissFloatingBubble,
  nativeStopAssistantSpeechOnly,
  nativeScanWifiPrinters,
  nativeGetFirebaseAuthDiagnostics,
  nativeTestWifiPrinter,
  nativeSharePreMigrationDatabaseBackup,
  nativePrintOverWifi,
  nativePrintWithAndroidPrintManager,
} from './utils/capacitorBridge';
import {
  applyClearedHabitKeysToSnapshot,
  clearAllLearnedHabits,
  clearSingleHabitKey,
  computeAndSaveHabits,
  getClearedHabitKeys,
  HabitKey,
  resetHabitLearningBlocklist,
  restoreClearedHabitKeys,
} from './utils/habitEngine';
import {
  buildOrderReadBackSegments,
  dispatchActionTtsEvent,
  formatVNMoneySpeech,
  getGlobalAssistantVolume,
  getVoiceRuntimeState,
  initGlobalActionTtsListener,
  initNativeTtsStateListener,
  initPersistedAssistantVolume,
  initVoiceUnlockListeners,
  setActiveNativeBubbleSession,
  setGlobalAssistantVolume,
  setGlobalTtsMeta,
  setGlobalTtsSpeechRateConfig,
  speakVietnamese,
  subscribeAssistantVolume,
  subscribeVoiceRuntime,
  unlockAudioForSpeech,
  verifyDownloadedVoicePersonas,
  VoiceRuntimeState,
} from './utils/tts';
import {
  detectCustomerInquiry,
  recordCustomerInquiry,
} from './utils/customerInquiryStore';
import {
  parseIncomingTransferNotification,
  parseVietnameseMoneyPhrase,
} from './utils/voiceBusinessParser';
import {
  clearRuntimeFirebaseConfig,
  getFirebaseConfigDiagnostics,
  initFirebaseConfig,
  saveRuntimeFirebaseConfig,
} from './services/firebaseConfig';
import {
  getGoogleAccessToken,
  getSavedGoogleProfile,
  googleSignIn,
  initGoogleAuth,
  profileFromFirebaseUser,
} from './services/googleAuth';
import {
  collectLocalDatabase,
  formatBackupDateParts,
  LocalDatabaseSnapshot,
  overwriteLocalDatabase,
  sanitizeBackupSettings,
  runSmartBackup,
  DEFAULT_DRIVE_FOLDER_NAME,
  listDriveBackups,
  fetchDriveBackupPayload,
  deleteDriveBackup,
} from './services/googleDriveSync';
import { saveClassificationConfig } from './services/classificationStore';
import { matchOpenOrdersForTransfer } from './services/paymentOrderReconciliation';
import { syncCustomerToGoogleContacts } from './services/googleContacts';
import {
  getExpiringWarranties,
  removeOrderCalendarReminders,
  saveCalendarReminders,
  syncCalendarRemindersWithOrders,
  syncRemindersBatch,
  syncReminderToGoogleCalendar,
  upsertOrderCalendarReminders,
} from './services/googleCalendar';
import {
  initApiKeyManagerVault,
  isNetworkConnected,
  probeOnlineAiConnectivity,
} from './services/apiKeyManager';
import { initServiceApiKeys, saveServiceApiKeys } from './services/serviceKeys';
import {
  loadGpsPermissionPreference,
  loadShopLocationProfile,
  saveShopLocationProfile,
} from './services/shopLocationService';
import {
  analyzeNotificationForProactivePrompt,
  mergeProactiveSuggestion,
  isWithinProactiveQuietHours,
  loadProactiveSuggestions,
  PROACTIVE_GROUP_LABELS,
  ProactiveNotifSuggestion,
  saveProactiveSuggestions,
} from './services/proactiveNotificationAssistant';
import { registerBackModalHandler, tryHandleTopModalBack } from './utils/backNavigation';
import { osmReverseGeocode } from './utils/osmRouting';
import { Icon3D, Icon3DName } from './components/Icon3D';
import { AssistantMiniBrowserHandle } from './components/AssistantMiniBrowser';
import type { OrderPrefill } from './components/TabOrders';
import type { ActiveEmbedState } from './components/TabWeb';

// Split heavyweight tab screens into on-demand chunks. Each tab remains mounted
// after its first visit, preserving its local state and existing service lifecycle.
const TabOverview = React.lazy(() => import('./components/TabOverview').then((m) => ({ default: m.TabOverview })));
const TabOrders = React.lazy(() => import('./components/TabOrders').then((m) => ({ default: m.TabOrders })));
const TabInventory = React.lazy(() => import('./components/TabInventory').then((m) => ({ default: m.TabInventory })));
const TabCustomers = React.lazy(() => import('./components/TabCustomers').then((m) => ({ default: m.TabCustomers })));
const TabAssistant = React.lazy(() => import('./components/TabAssistant').then((m) => ({ default: m.TabAssistant })));
const TabWeb = React.lazy(() => import('./components/TabWeb').then((m) => ({ default: m.TabWeb })));
const TabNotifications = React.lazy(() => import('./components/TabNotifications').then((m) => ({ default: m.TabNotifications })));
const TabHistory = React.lazy(() => import('./components/TabHistory').then((m) => ({ default: m.TabHistory })));
const TabSettings = React.lazy(() => import('./components/TabSettings').then((m) => ({ default: m.TabSettings })));
import { InvoiceModal } from './components/InvoiceModal';
import { VLAssistantLogo } from './components/VLAssistantLogo';
import { DynamicWeatherIsland } from './components/DynamicWeatherIsland';
import {
  GoogleLoginRestoreModal,
  OnboardingRestoreStep,
} from './components/GoogleLoginRestoreModal';
import { LockScreenPermissionsModal } from './components/LockScreenPermissionsModal';
import { normalizeCustomerRecords, normalizeInventoryRecords, normalizeOrderRecords, safeArray } from './utils/businessDataNormalization';
import { canCreateCustomerForOrderIdentity } from './utils/customerIdentity';
import { createBusinessRecordId } from './utils/businessRecordIds';
import { getReturnedOrderStockQuantity } from './utils/orderStock';
import { parseBusinessDeletionMarkers } from './utils/businessDataValidation';
import { INVOICE_TEMPLATES, buildOrderLinesForEscPos, buildOrderEscPosPayload, escPosPayloadToBase64, getSavedBluetoothPrinter, printOrderViaBluetooth } from './utils/bluetoothPrinter';
import type { PrintOptionsConfig } from './utils/bluetoothPrinter';

function pruneNotificationLogs(
  logs: NotificationLogEntry[],
  months: 1 | 2 | 3 | 6 | 12 = 3
): NotificationLogEntry[] {
  const validMonths: 1 | 2 | 3 | 6 | 12 = [1, 2, 3, 6, 12].includes(months) ? months : 3;
  const cutoff = Date.now() - (validMonths === 12 ? 365 : validMonths * 30) * 24 * 60 * 60 * 1000;
  const safeLogs = Array.isArray(logs) ? logs : [];
  return safeLogs.filter((entry) => entry && (!entry.timestampMs || entry.timestampMs >= cutoff)).slice(0, 10000);
}

function loadStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveStorageSafe(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / strict WebView storage restrictions
  }
}

type BusinessDeletionKind = 'orders' | 'customers' | 'inventory';
type BusinessDeletionMarkers = Record<BusinessDeletionKind, string[]>;
const BUSINESS_DELETION_MARKERS_KEY = 'vl_business_deleted_ids_v1';

function businessDeletionMarkersStorageKey(uid?: string): string {
  const accountKey = String(uid || '').trim() || 'local';
  return `${BUSINESS_DELETION_MARKERS_KEY}:${accountKey}`;
}

function readBusinessDeletionMarkers(uid?: string): BusinessDeletionMarkers {
  try {
    const raw = localStorage.getItem(businessDeletionMarkersStorageKey(uid));
    return parseBusinessDeletionMarkers(raw);
  } catch (error) {
    throw new Error('Không đọc được dấu xóa dữ liệu bán hàng đã lưu cục bộ: '
      + (error instanceof Error ? error.message : 'Dữ liệu không hợp lệ.'));
  }
}

function persistBusinessDeletionMarker(kind: BusinessDeletionKind, id: string, uid?: string): boolean {
  const normalizedId = String(id || '').trim();
  if (!normalizedId) return false;
  try {
    const storageKey = businessDeletionMarkersStorageKey(uid);
    const markers = readBusinessDeletionMarkers(uid);
    if (!markers[kind].includes(normalizedId)) markers[kind].push(normalizedId);
    localStorage.setItem(storageKey, JSON.stringify(markers));
    return true;
  } catch (error) {
    console.warn('[VĨ LƯƠNG] Không lưu được dấu xóa dữ liệu cục bộ:', error);
    return false;
  }
}

function clearBusinessDeletionMarkers(uid?: string): boolean {
  try {
    localStorage.removeItem(businessDeletionMarkersStorageKey(uid));
    return true;
  } catch {
    // A stale marker is safe to replay, but restore must not report success while it remains.
    return false;
  }
}

type NativeBusinessDeltaBucket = {
  upserts: Array<Record<string, unknown>>;
  deletes: Array<{ id: string; expectedVersion: number }>;
};

function buildNativeBusinessDeltaBucket<T extends { id?: string; version?: number; baseVersion?: number }>(
  baseRows: unknown,
  nextRows: unknown,
  forcedDeletedIds: string[] = [],
): NativeBusinessDeltaBucket {
  const base = safeArray<T>(baseRows);
  const next = safeArray<T>(nextRows);
  const baseById = new Map<string, T>();
  const nextById = new Map<string, T>();
  base.forEach((row) => {
    const id = String(row?.id || '').trim();
    if (id) baseById.set(id, row);
  });
  next.forEach((row) => {
    const id = String(row?.id || '').trim();
    if (id) nextById.set(id, row);
  });

  const comparable = (row: T): string => {
    const value = row as unknown as Record<string, unknown>;
    const normalized: Record<string, unknown> = {};
    Object.keys(value).sort().forEach((key) => {
      if (key === 'version' || key === 'baseVersion' || key === 'updatedAt' || key === 'updatedBy') return;
      normalized[key] = value[key];
    });
    return JSON.stringify(normalized);
  };

  const upserts: Array<Record<string, unknown>> = [];
  nextById.forEach((row, id) => {
    const previous = baseById.get(id);
    if (previous && comparable(previous) === comparable(row)) return;
    if (!previous) {
      upserts.push({ ...row });
      return;
    }
    const revision = Number(previous.version ?? previous.baseVersion ?? 1);
    upserts.push({ ...row, version: revision, baseVersion: revision });
  });

  const deleteIds = new Set<string>(forcedDeletedIds.map((id) => String(id || '').trim()).filter(Boolean));
  baseById.forEach((_row, id) => {
    if (!nextById.has(id)) deleteIds.add(id);
  });
  const deletes = Array.from(deleteIds)
    .map((id) => {
      const row = baseById.get(id);
      if (!row) return null;
      return { id, expectedVersion: Number(row.version ?? row.baseVersion ?? 1) };
    })
    .filter((row): row is { id: string; expectedVersion: number } => Boolean(row));

  return { upserts, deletes };
}


const LEGACY_DEVICE_NAMES = new Set([
  'iPhone 16 Pro Max 256GB Titan Tự Nhiên',
  'MacBook Pro 14 M3 Pro 18GB / 512GB',
  'iPad Air M2 11 inch WiFi 128GB',
]);

function isLegacyDeviceImage(url?: string): boolean {
  return Boolean(url && url.includes('/src/assets/images/device_'));
}

function loadInventoryWithMigration(): InventoryItem[] {
  const hasSaved = (() => {
    try {
      return localStorage.getItem('vl_inventory') !== null;
    } catch {
      return false;
    }
  })();
  const rawSaved = loadStorage<InventoryItem[]>('vl_inventory', DEFAULT_INVENTORY);
  if (!Array.isArray(rawSaved)) return normalizeInventoryRecords(DEFAULT_INVENTORY);
  const saved = normalizeInventoryRecords(rawSaved);
  if (saved.length === 0) return hasSaved ? [] : DEFAULT_INVENTORY;

  let migratedCount = 0;
  const next = saved.map((item) => {
    const isLegacySample =
      LEGACY_DEVICE_NAMES.has(item.name) || isLegacyDeviceImage(item.imageUrl);
    if (!isLegacySample) return item;
    migratedCount += 1;
    const replacement =
      DEFAULT_INVENTORY.find((d) => d.id === item.id) || DEFAULT_INVENTORY[0];
    return {
      ...replacement,
      createdAt: item.createdAt || replacement.createdAt,
    };
  });

  if (
    migratedCount > 0 &&
    !next.some((item) => item.id === 'inv-4') &&
    DEFAULT_INVENTORY.some((d) => d.id === 'inv-4')
  ) {
    const inv4 = DEFAULT_INVENTORY.find((d) => d.id === 'inv-4');
    if (inv4) next.push(inv4);
  }

  return normalizeInventoryRecords(next);
}

function loadOrdersWithMigration(): Order[] {
  const rawSaved = loadStorage<Order[]>('vl_orders', DEFAULT_ORDERS);
  if (!Array.isArray(rawSaved)) return normalizeOrderRecords(DEFAULT_ORDERS);
  const saved = normalizeOrderRecords(rawSaved);
  return saved.map((o) => {
    if (
      o.id === 'ord-1' &&
      (LEGACY_DEVICE_NAMES.has(o.productName) || isLegacyDeviceImage(o.productImage))
    ) {
      return {
        ...DEFAULT_ORDERS[0],
        createdAt: o.createdAt || DEFAULT_ORDERS[0].createdAt,
        deliveryDate: o.deliveryDate || DEFAULT_ORDERS[0].deliveryDate,
      };
    }
    return o;
  });
}

function loadCustomersWithMigration(): Customer[] {
  const rawSaved = loadStorage<Customer[]>('vl_customers', DEFAULT_CUSTOMERS);
  if (!Array.isArray(rawSaved)) return normalizeCustomerRecords(DEFAULT_CUSTOMERS);
  const saved = normalizeCustomerRecords(rawSaved);
  return saved.map((c) => {
    if (c.id === 'cus-1' && LEGACY_DEVICE_NAMES.has(c.lastProduct)) {
      return {
        ...DEFAULT_CUSTOMERS[0],
        lastOrderDate: c.lastOrderDate || DEFAULT_CUSTOMERS[0].lastOrderDate,
      };
    }
    return c;
  });
}

function loadNotificationsWithMigration(): NotificationItem[] {
  const saved = loadStorage<NotificationItem[]>('vl_notifications', DEFAULT_NOTIFICATIONS);
  if (!Array.isArray(saved)) return DEFAULT_NOTIFICATIONS;
  return saved.map((n) => {
    if (n.id === 'notif-2' && n.message.includes('iPhone 16 Pro Max')) {
      return {
        ...DEFAULT_NOTIFICATIONS[1],
        timestamp: n.timestamp || DEFAULT_NOTIFICATIONS[1].timestamp,
      };
    }
    return n;
  });
}


// Only allow unambiguous media-playback requests while the device is locked.
// Business data, messaging, calls, settings, and other assistant actions remain gated.
function isSafeLockScreenMusicCommand(rawText: string): boolean {
  const normalized = stripAccentsLower(String(rawText || ''))
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return false;

  const hasPlaybackVerb = /\b(phat|mo|bat|nghe|cho nghe|moi nghe)\b/.test(normalized);
  const hasMusicTarget =
    /\b(nhac|bai hat|bai nhac|ca khuc|song|music|spotify|youtube|nhac online)\b/.test(normalized);
  return hasPlaybackVerb && hasMusicTarget;
}

export default function App() {
  // Render the lightweight Overview first. Restore the previous tab only after
  // Capacitor/WebView has painted and the app has attached its lifecycle listeners.
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [assistantNavListening, setAssistantNavListening] = useState(false);
  const assistantNavHoldTimerRef = useRef<number | null>(null);
  const assistantNavHoldTriggeredRef = useRef(false);
  useEffect(() => {
    const handleState = (event: Event) => setAssistantNavListening(Boolean((event as CustomEvent<{ listening?: boolean }>).detail?.listening));
    window.addEventListener('vl-assistant-nav-listening-state', handleState);
    return () => {
      window.removeEventListener('vl-assistant-nav-listening-state', handleState);
      if (assistantNavHoldTimerRef.current !== null) window.clearTimeout(assistantNavHoldTimerRef.current);
    };
  }, []);
  const beginAssistantNavHold = () => {
    assistantNavHoldTriggeredRef.current = false;
    if (assistantNavHoldTimerRef.current !== null) window.clearTimeout(assistantNavHoldTimerRef.current);
    assistantNavHoldTimerRef.current = window.setTimeout(() => {
      assistantNavHoldTimerRef.current = null;
      const bridge = getBridge();
      if (!bridge?.showFloatingBubble) return;
      assistantNavHoldTriggeredRef.current = true;
      void bridge.showFloatingBubble({
        visible: true,
        trigger: 'nav_hold',
        remainder: '',
      }).then((result) => {
        if (result?.sessionId) setActiveNativeBubbleSession(result.sessionId);
        if (!result?.shown) assistantNavHoldTriggeredRef.current = false;
      }).catch(() => {
        assistantNavHoldTriggeredRef.current = false;
      });
    }, 480);
  };
  const endAssistantNavHold = () => {
    if (assistantNavHoldTimerRef.current !== null) {
      window.clearTimeout(assistantNavHoldTimerRef.current);
      assistantNavHoldTimerRef.current = null;
    }
  };
  const [sessionTabRestored, setSessionTabRestored] = useState(false);
  const [visitedTabs, setVisitedTabs] = useState<TabId[]>(['overview']);
  const [salesSection, setSalesSection] = useState<'create' | 'customers' | 'inventory'>('create');

  const [showMiniBrowser, setShowMiniBrowser] = useState(true);
  const [dedicatedPlayerRoute, setDedicatedPlayerRoute] = useState<'music' | 'oneplay' | null>(null);
  const [showWebMediaPlayer, setShowWebMediaPlayer] = useState(false);
  // Diagnostic isolation switch: disconnect both Assistant music and movie commands from all in-app player trees.
  const [assistantMediaSafeMode, setAssistantMediaSafeMode] = useState(false);
  const miniBrowserRef = useRef<AssistantMiniBrowserHandle | null>(null);
  const [activeEmbed, setActiveEmbed] = useState<ActiveEmbedState | null>(null);

  useEffect(() => {
    if (!sessionTabRestored) return;
    setVisitedTabs((prev) => (prev.includes(activeTab) ? prev : [...prev, activeTab]));
    try {
      sessionStorage.setItem('vl_active_tab', activeTab);
    } catch {
      // Ignore storage failure
    }
  }, [activeTab, sessionTabRestored]);

  const [orders, setOrders] = useState<Order[]>(() => loadOrdersWithMigration().map((order) => ({ ...order, customerName: normalizeVietnamesePersonName(order.customerName || ''), address: normalizeVietnameseAddress(order.address || '') })));
  const [businessHydrationReady, setBusinessHydrationReady] = useState(false);
  const [businessHydrationError, setBusinessHydrationError] = useState('');
  const [customers, setCustomers] = useState<Customer[]>(() => loadCustomersWithMigration().map((customer) => ({ ...customer, name: normalizeVietnamesePersonName(customer.name || ''), address: normalizeVietnameseAddress(customer.address || '') })));
  const [inventory, setInventory] = useState<InventoryItem[]>(loadInventoryWithMigration);
  // Keep live references so asynchronous Native hydration never overwrites a React
  // edit made while Room is being read or synced.
  const ordersRef = useRef(orders);
  const customersRef = useRef(customers);
  const inventoryRef = useRef(inventory);
  const nativeBusinessBaselineRef = useRef<{
    uid: string;
    orders: Order[];
    customers: Customer[];
    inventory: InventoryItem[];
  } | null>(null);
  const nativeBusinessSyncBusyRef = useRef(false);
  const nativeBusinessSyncQueuedRef = useRef(false);
  const processedNativeContactSyncKeysRef = useRef(new Set<string>());
  const nativeShellSessionBaselineRef = useRef<{
    orders: Order[];
    customers: Customer[];
    inventory: InventoryItem[];
  } | null>(null);
  useEffect(() => { ordersRef.current = orders; }, [orders]);
  useEffect(() => { customersRef.current = customers; }, [customers]);
  useEffect(() => { inventoryRef.current = inventory; }, [inventory]);
  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadStorage<Partial<AppSettings>>('vl_settings', DEFAULT_SETTINGS);
    const hasExplicitPriority =
      loaded.onlinePriorityMode === 'prefer_online' || loaded.onlinePriorityMode === 'auto';
    const normalizedProjectId =
      !loaded.firebaseProjectId || loaded.firebaseProjectId === 'viluong-ai-business'
        ? DEFAULT_SETTINGS.firebaseProjectId
        : loaded.firebaseProjectId;
    const savedShopAddress = String(loaded.shopAddress || '').trim();
    const savedShopAddressKey = stripAccentsLower(savedShopAddress).replace(/\s+/g, ' ');
    const migratedShopAddress = ['quan binh tan, tp.hcm', 'quan binh tan, tp ho chi minh'].includes(savedShopAddressKey)
      ? DEFAULT_SETTINGS.shopAddress
      : savedShopAddress || DEFAULT_SETTINGS.shopAddress;
    const savedManualWeatherLocation = String(loaded.manualWeatherLocation || '').trim();
    const savedWeatherLocationKey = stripAccentsLower(savedManualWeatherLocation);
    const migratedWeatherLocation = !savedManualWeatherLocation || savedWeatherLocationKey.includes('binh tan')
      ? ''
      : savedManualWeatherLocation;
    return {
      ...DEFAULT_SETTINGS,
      ...loaded,
      firebaseProjectId: normalizedProjectId,
      ownerName: normalizeVietnamesePersonName(loaded.ownerName || DEFAULT_SETTINGS.ownerName || ''),
      shopAddress: normalizeVietnameseAddress(migratedShopAddress || ''),
      manualWeatherLocation: migratedWeatherLocation,
      assistantVolume: getGlobalAssistantVolume(),
      onlinePriorityMode: hasExplicitPriority ? loaded.onlinePriorityMode : 'prefer_online',
      apiSaverMode: hasExplicitPriority ? Boolean(loaded.apiSaverMode) : false,
    };
  });
  const [savedBank, setSavedBank] = useState<BankAccountSaved>(() =>
    loadStorage('vl_saved_bank', {
      bankId: OWNER_IDENTITY.defaultBankId,
      bankName: OWNER_IDENTITY.defaultBankName,
      accountNumber: OWNER_IDENTITY.defaultAccountNumber,
      accountOwner: OWNER_IDENTITY.accountOwner,
    })
  );
  const [apps, setApps] = useState<MonitoredApp[]>(() => loadStorage('vl_monitored_apps', DEFAULT_MONITORED_APPS));
  const [notifications, setNotifications] = useState<NotificationItem[]>(loadNotificationsWithMigration);
  const [notificationLogs, setNotificationLogs] = useState<NotificationLogEntry[]>(() => {
    const rawLogs = loadStorage<NotificationLogEntry[]>('vl_notification_logs', []);
    return pruneNotificationLogs(rawLogs, settings.historyRetentionMonths ?? 3);
  });
  // Existing History is not replayed on startup; only newly received Native entries
  // are eligible for the separate Assistant Work scan.
  const assistantWorkScannedHistoryIdsRef = useRef<Set<string>>(
    new Set(notificationLogs.map((entry) => entry.id))
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    loadStorage('vl_chat_messages', [
      {
        id: 'welcome-1',
        role: 'assistant',
        text: 'Chào anh Trần Vĩ Lương! Em sẵn sàng nghe lệnh: mở nhạc, tạo đơn hàng, gọi điện cho khách, đọc thông báo Zalo/ngân hàng hoặc tìm quán ăn quanh Bình Trị Đông, TP. Hồ Chí Minh.',
        timestamp: new Date().toISOString(),
      },
    ])
  );

  const [orderPrefill, setOrderPrefill] = useState<OrderPrefill | null>(null);

  useEffect(() => {
    const safeErrorMessage = (value: unknown, fallback: string) => {
      const raw = value instanceof Error ? value.message : String(value ?? '');
      const clean = raw
        .replace(/(api[_-]?key|authorization|bearer)\s*[:=]\s*[^\s,;]+/gi, '$1=[đã ẩn]')
        .replace(/https?:\/\/[^\s]+/gi, '[địa chỉ đã ẩn]')
        .trim();
      return (clean || fallback).slice(0, 220);
    };
    const onWindowError = (event: ErrorEvent) => {
      const source = `${event.filename || ''} ${event.error?.stack || ''} ${event.message || ''}`;
      if (isMediaPlaybackError(source)) {
        reportMediaPlaybackError(event.error || new Error(event.message || 'Window media error'), 'window.error');
        return;
      }
      showCapsuleNotice({
        severity: 'error',
        title: 'Lỗi ứng dụng',
        message: safeErrorMessage(event.error || event.message, 'Một thao tác trong ứng dụng gặp lỗi.'),
        details: 'window.error',
      });
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isMediaPlaybackError(event.reason)) {
        reportMediaPlaybackError(event.reason, 'window.unhandledrejection');
        return;
      }
      if ((event.reason as { name?: string } | null)?.name === 'AbortError') return;
      showCapsuleNotice({
        severity: 'error',
        title: 'Thao tác không hoàn tất',
        message: safeErrorMessage(event.reason, 'Một thao tác chưa hoàn tất. Vui lòng thử lại.'),
        details: 'window.unhandledrejection',
      });
    };
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  useEffect(() => {
    const writeContactSyncResult = (payload: Record<string, unknown>) => {
      try {
        localStorage.setItem('vl_native_settings_contact_sync_result', JSON.stringify({
          ...payload,
          updatedAt: new Date().toISOString(),
        }));
      } catch {}
    };
    const handleNativeContactSyncToggle = (event: Event) => {
      const detail = (event as CustomEvent<{ enabled?: unknown }>).detail;
      const enabled = detail?.enabled === true;
      void (async () => {
        if (enabled) {
          const granted = await nativeRequestWriteContactsPermission();
          if (!granted) {
            writeContactSyncResult({
              enabled: false,
              ok: false,
              message: 'Chưa được cấp quyền ghi Danh bạ. Chưa bật đồng bộ tự động.',
            });
            return;
          }
          processedNativeContactSyncKeysRef.current.clear();
        }
        setSettings((previous) => ({ ...previous, autoSyncCustomersToContacts: enabled }));
        writeContactSyncResult({
          enabled,
          ok: true,
          message: enabled
            ? 'Đã bật đồng bộ khách hàng vào Danh bạ.'
            : 'Đã tắt đồng bộ khách hàng vào Danh bạ.',
        });
      })().catch((failure) => {
        writeContactSyncResult({
          enabled: false,
          ok: false,
          message: failure instanceof Error ? failure.message : 'Không cập nhật được cài đặt Danh bạ.',
        });
      });
    };
    window.addEventListener('vl-native-settings-contact-sync-toggle', handleNativeContactSyncToggle);
    return () => window.removeEventListener('vl-native-settings-contact-sync-toggle', handleNativeContactSyncToggle);
  }, []);

  useEffect(() => {
    if (!businessHydrationReady || !isNativeAndroid() ||
        settings.autoSyncCustomersToContacts !== true || !customers.length) return;
    let cancelled = false;
    const syncPendingCustomers = async () => {
      let created = 0;
      let alreadyExists = 0;
      let failed = 0;
      for (const customer of customers) {
        const name = String(customer.name || '').trim();
        const phone = String(customer.phone || '').trim();
        const digits = phone.replace(/[^0-9]/g, '');
        if (!name || digits.length < 8) continue;
        const key = customer.id + '|' + name.toLocaleLowerCase('vi-VN') + '|' + digits;
        if (processedNativeContactSyncKeysRef.current.has(key)) continue;
        if (cancelled) return;
        processedNativeContactSyncKeysRef.current.add(key);
        const result = await nativeSyncCustomerToPhoneContacts(name, phone);
        if (result.created) created += 1;
        else if (result.alreadyExists) alreadyExists += 1;
        else {
          processedNativeContactSyncKeysRef.current.delete(key);
          failed += 1;
        }
        if (cancelled) return;
      }
      if (!created && !alreadyExists && !failed) return;
      try {
        localStorage.setItem('vl_native_settings_contact_sync_result', JSON.stringify({
          enabled: true,
          ok: failed === 0,
          message: 'Đồng bộ Danh bạ: thêm ' + created + ', đã tồn tại ' + alreadyExists +
            ', chưa đồng bộ được ' + failed + '.',
          updatedAt: new Date().toISOString(),
        }));
      } catch {}
    };
    void syncPendingCustomers();
    return () => { cancelled = true; };
  }, [businessHydrationReady, customers, settings.autoSyncCustomersToContacts]);

  useEffect(() => {
    const writeNativeTtsResult = (key: string, payload: Record<string, unknown>) => {
      try {
        localStorage.setItem(key, JSON.stringify({ ...payload, updatedAt: new Date().toISOString() }));
      } catch {}
    };
    const handleNativeTtsCatalog = () => {
      void (async () => {
        const catalog = await nativeGetNativeTtsVoices();
        if (!catalog) throw new Error('Không lấy được danh sách giọng đọc Android.');
        writeNativeTtsResult('vl_native_settings_tts_catalog', catalog as unknown as Record<string, unknown>);
        writeNativeTtsResult('vl_native_settings_tts_result', {
          message: catalog.ready
            ? 'Đã quét ' + catalog.engines.length + ' engine và ' + catalog.voices.length + ' giọng đọc.'
            : 'Đã lấy danh sách; engine TTS đang khởi tạo hoặc chưa sẵn sàng.',
        });
      })().catch((failure) => {
        writeNativeTtsResult('vl_native_settings_tts_result', {
          message: failure instanceof Error ? failure.message : 'Không quét được danh sách giọng đọc.',
        });
      });
    };
    const handleNativeTtsApply = (event: Event) => {
      const detail = (event as CustomEvent<{ engine?: string; voiceName?: string }>).detail;
      const engine = String(detail?.engine || '').trim();
      const voiceName = String(detail?.voiceName || '').trim();
      void (async () => {
        const result = await nativeSetNativeTtsVoiceConfig({
          ttsEngine: engine,
          nativeVoiceName: voiceName,
        });
        if (!result?.ok) throw new Error('Không thể áp dụng engine/giọng đọc Android.');
        setSettings((previous) => ({
          ...previous,
          nativeTtsEngine: engine,
          nativeTtsVoiceName: voiceName,
        }));
        writeNativeTtsResult('vl_native_settings_tts_result', {
          message: 'Đã áp dụng giọng đọc Android: ' + (voiceName || 'mặc định') + '.',
        });
      })().catch((failure) => {
        writeNativeTtsResult('vl_native_settings_tts_result', {
          message: failure instanceof Error ? failure.message : 'Không áp dụng được giọng đọc Android.',
        });
      });
    };
    window.addEventListener('vl-native-settings-tts-catalog', handleNativeTtsCatalog);
    window.addEventListener('vl-native-settings-tts-apply', handleNativeTtsApply);
    return () => {
      window.removeEventListener('vl-native-settings-tts-catalog', handleNativeTtsCatalog);
      window.removeEventListener('vl-native-settings-tts-apply', handleNativeTtsApply);
    };
  }, []);

  useEffect(() => {
    const handleNativeMediaVolume = (event: Event) => {
      const detail = (event as CustomEvent<{ volume?: unknown }>).detail;
      const requested = Number(detail?.volume);
      if (!Number.isFinite(requested)) return;
      const clamped = Math.max(0, Math.min(100, Math.round(requested)));
      const nextVolume = audioTaskManager.setUserMediaVolume(clamped);
      setSettings((previous) => previous.mediaVolume === nextVolume
        ? previous
        : { ...previous, mediaVolume: nextVolume });
    };
    window.addEventListener('vl-native-settings-media-volume', handleNativeMediaVolume);
    return () => window.removeEventListener('vl-native-settings-media-volume', handleNativeMediaVolume);
  }, []);

  useEffect(() => {
    const handleNativeGoogleConnect = () => {
      const saveResult = (ok: boolean, message: string, email = '') => {
        try {
          localStorage.setItem('vl_native_settings_google_auth_result', JSON.stringify({
            ok,
            email,
            message,
            updatedAt: new Date().toISOString(),
          }));
        } catch {}
      };
      void (async () => {
        const result = await googleSignIn();
        setGoogleProfile(result.profile);
        const driveReady = Boolean(result.accessToken || getGoogleAccessToken());
        setGoogleAccessReady(driveReady);
        setSettings((previous) => ({
          ...previous,
          ownerName: result.profile.displayName || previous.ownerName,
          googleEmail: result.profile.email || previous.googleEmail,
        }));
        if (!driveReady) {
          saveResult(
            false,
            'Đã đăng nhập Google nhưng chưa nhận token Drive/Calendar. Kiểm tra OAuth scopes và Test Users trong Firebase/Google Cloud.',
            result.profile.email || ''
          );
          return;
        }
        saveResult(true, `Đã kết nối Google Drive/Calendar: ${result.profile.email || 'tài khoản Google'}.`, result.profile.email || '');
      })().catch((failure) => {
        saveResult(false, failure instanceof Error ? failure.message : 'Không đăng nhập được Google.');
      });
    };
    window.addEventListener('vl-native-settings-google-connect', handleNativeGoogleConnect);
    return () => window.removeEventListener('vl-native-settings-google-connect', handleNativeGoogleConnect);
  }, []);

  useEffect(() => {
    const handleNativeShopGpsRequest = () => {
      const saveResult = (ok: boolean, message: string) => {
        try {
          localStorage.setItem('vl_native_settings_shop_gps_result', JSON.stringify({
            ok,
            message,
            updatedAt: new Date().toISOString(),
          }));
        } catch {}
      };
      void (async () => {
        const gps = await nativeGetCurrentGps();
        if (!gps.ok || typeof gps.lat !== 'number' || typeof gps.lon !== 'number') {
          throw new Error(gps.message || 'Không lấy được GPS. Kiểm tra quyền Vị trí và bật GPS trên máy.');
        }
        const lat = gps.lat;
        const lon = gps.lon;
        const resolvedAddress = await osmReverseGeocode(lat, lon).catch(() => '');
        const cleanAddress = resolvedAddress.trim() || settings.shopAddress?.trim() || '';
        if (!cleanAddress) {
          throw new Error('Đã lấy tọa độ GPS nhưng không xác định được địa chỉ. Anh nhập địa chỉ cửa hàng rồi lưu lại.');
        }
        const businessName = settings.businessName?.trim() || OWNER_IDENTITY.businessName;
        const ownerPhone = settings.ownerPhone?.trim() || OWNER_IDENTITY.phone;
        const patch: Partial<AppSettings> = {
          businessName,
          ownerPhone,
          shopAddress: cleanAddress,
          shopLat: lat,
          shopLon: lon,
          shopAddressConfigured: true,
        };
        setSettings((previous) => ({ ...previous, ...patch }));
        const saved = await saveShopLocationProfile({
          businessName,
          shopAddress: cleanAddress,
          ownerPhone,
          shopLat: lat,
          shopLon: lon,
          configured: true,
          updatedAt: new Date().toISOString(),
        });
        saveResult(true, saved.savedFirebase
          ? `Đã lấy GPS (${lat.toFixed(5)}, ${lon.toFixed(5)}) và lưu trên máy + Firebase.`
          : `Đã lấy GPS (${lat.toFixed(5)}, ${lon.toFixed(5)}) và lưu địa chỉ cửa hàng trên máy.`);
      })().catch((failure) => {
        saveResult(false, failure instanceof Error ? failure.message : 'Không thể lấy GPS cửa hàng.');
      });
    };
    window.addEventListener('vl-native-settings-use-shop-gps', handleNativeShopGpsRequest);
    return () => window.removeEventListener('vl-native-settings-use-shop-gps', handleNativeShopGpsRequest);
  }, [settings.businessName, settings.ownerPhone, settings.shopAddress]);

  useEffect(() => {
    const handleNativeSettingsUpdate = (event: Event) => {
      const patch = (event as CustomEvent<Partial<AppSettings>>).detail;
      if (!patch || typeof patch !== 'object') return;
      if (typeof patch.defaultInvoiceTemplate === 'string') {
        try { localStorage.setItem('vl_invoice_template_v1', patch.defaultInvoiceTemplate); } catch {}
      }
      setSettings((previous) => ({ ...previous, ...patch }));
    };
    window.addEventListener('vl-native-settings-updated', handleNativeSettingsUpdate);
    return () => window.removeEventListener('vl-native-settings-updated', handleNativeSettingsUpdate);
  }, []);

  useEffect(() => {
    const handleApiVaultError = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      showCapsuleNotice({
        severity: 'warning',
        title: 'Kho API Key bảo mật',
        message: String(detail?.message || 'Không lưu được API Key vào Android Keystore.'),
      });
    };
    window.addEventListener('vl-native-api-vault-error', handleApiVaultError);
    return () => window.removeEventListener('vl-native-api-vault-error', handleApiVaultError);
  }, []);

  useEffect(() => {
    const handleNativeServiceKeysUpdate = (event: Event) => {
      const patch = (event as CustomEvent<Partial<ServiceApiKeys>>).detail;
      if (!patch || typeof patch !== 'object') return;
      void saveServiceApiKeys(patch).catch(() => {
        // The service-key module already emits a global, user-visible vault warning.
      });
    };
    window.addEventListener('vl-native-service-api-keys-updated', handleNativeServiceKeysUpdate);
    return () => window.removeEventListener('vl-native-service-api-keys-updated', handleNativeServiceKeysUpdate);
  }, []);

  useEffect(() => {
    const handleWebTextToAssistant = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string }>).detail;
      if (typeof detail?.text !== 'string' || !detail.text.trim()) return;
      setVisitedTabs((previous) => previous.includes('assistant') ? previous : [...previous, 'assistant']);
      setActiveTab('assistant');
    };
    window.addEventListener('vl-web-text-to-assistant', handleWebTextToAssistant);
    return () => window.removeEventListener('vl-web-text-to-assistant', handleWebTextToAssistant);
  }, []);

  useEffect(() => {
    const handleWebImageToOrder = (event: Event) => {
      const detail = (event as CustomEvent<{ url?: string; title?: string }>).detail;
      if (!detail?.url || !/^https?:\/\//i.test(detail.url)) return;
      setOrderPrefill({
        productName: detail.title || 'Sản phẩm từ Web',
        productImage: detail.url,
        autoFillNotice: 'Đã nhận ảnh từ tab Web. Kiểm tra và điền thông tin đơn hàng trước khi lưu.',
      });
      setVisitedTabs((previous) => previous.includes('orders') ? previous : [...previous, 'orders']);
      setSalesSection('create');
      setActiveTab('orders');
    };
    window.addEventListener('vl-web-image-to-order', handleWebImageToOrder);
    return () => window.removeEventListener('vl-web-image-to-order', handleWebImageToOrder);
  }, []);
  const [previewOrder, setPreviewOrder] = useState<Order | null>(null);
  const [previewOpts, setPreviewOpts] = useState<{
    openBluetooth?: boolean;
    autoSaveJpg?: boolean;
    autoSavePdf?: boolean;
    printOptions?: PrintOptionsConfig;
  }>({});
  const [weather, setWeather] = useState<WeatherState | null>(() => {
    const cached = loadStorage<WeatherState | null>('vl_weather_snapshot', null);
    if (!cached || !Number.isFinite(Date.parse(cached.checkedAt || ''))) return null;
    const savedAt = new Date(cached.checkedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    return { ...cached, fromCache: true, dataNote: `Dữ liệu lưu lúc ${savedAt}; chưa xác minh thời tiết hiện tại.` };
  });
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weatherError, setWeatherError] = useState('');
  const [rainAlertMessage, setRainAlertMessage] = useState<string | null>(null);
  const [stormBadge, setStormBadge] = useState<{
    badgeText: string;
    pendingDeliveries: number;
  } | null>(null);
  const [incomingTransferAlert, setIncomingTransferAlert] =
    useState<ParsedTransferAlert | null>(null);
  const [showExistingOrderPicker, setShowExistingOrderPicker] = useState(false);
  const [calendarToast, setCalendarToast] = useState<string | null>(null);
  const [calendarReminders, setCalendarReminders] = useState<CalendarReminderRecord[]>(() => {
    try {
      return syncCalendarRemindersWithOrders(orders);
    } catch {
      return [];
    }
  });
  const [pendingCalendarPatchConfirm, setPendingCalendarPatchConfirm] = useState<
    CalendarReminderRecord[] | null
  >(null);
  const [googleAccessReady, setGoogleAccessReady] = useState<boolean>(() =>
    Boolean(getGoogleAccessToken())
  );
  const [postSaveReview, setPostSaveReview] = useState<{
    order: Order;
    segments: string[];
    phase: 'reading' | 'listening' | 'done';
    statusLine: string;
  } | null>(null);
  const [pendingAssistantCommand, setPendingAssistantCommand] = useState<string | null>(null);
  const [learnedHabits, setLearnedHabits] = useState<LearnedHabits>(() => ({
    topProduct: null,
    topDeliveryHour: null,
    commonDeposit: null,
    topCustomer: null,
    updatedAt: '',
  }));
  // Keep startup neutral until the native network state is verified. WebView
  // navigator.onLine can be false on a working Wi-Fi/5G connection.
  const [networkStatus, setNetworkStatus] = useState<'online' | 'offline'>('online');
  const [pendingSyncOrders, setPendingSyncOrders] = useState<string[]>(() =>
    loadStorage('vl_pending_sync_orders', [])
  );
  const [globalAlert, setGlobalAlert] = useState<GlobalErrorAlert | null>(null);
  const [openKeyGuideTrigger, setOpenKeyGuideTrigger] = useState(0);
  const [dismissedTopCustomerTip, setDismissedTopCustomerTip] = useState(false);
  const [googleProfile, setGoogleProfile] = useState<GoogleUserProfile | null>(() =>
    getSavedGoogleProfile()
  );
  const [loginRestoreModal, setLoginRestoreModal] = useState<{
    step: OnboardingRestoreStep;
  } | null>(null);
  const [voiceRuntime, setVoiceRuntime] = useState<VoiceRuntimeState>(() =>
    getVoiceRuntimeState()
  );
  const [weatherIslandDismissed, setWeatherIslandDismissed] = useState(false);
  const [speechBlockedDismissed, setSpeechBlockedDismissed] = useState(false);
  const [isScreenLocked, setIsScreenLocked] = useState(false);

  useEffect(() => {
    if (rainAlertMessage) setWeatherIslandDismissed(false);
  }, [rainAlertMessage]);

  useEffect(() => {
    if (settings.weatherAlertEnabled) setWeatherIslandDismissed(false);
  }, [settings.weatherAlertEnabled]);

  useEffect(() => {
    if (!voiceRuntime.speechBlocked) setSpeechBlockedDismissed(false);
  }, [voiceRuntime.speechBlocked]);
  const [micPaused, setMicPaused] = useState(false);
  const [pocketPaused, setPocketPaused] = useState(false);
  const micPausedRef = useRef(micPaused);
  micPausedRef.current = micPaused;
  const pocketPausedRef = useRef(pocketPaused);
  pocketPausedRef.current = pocketPaused;
  const [nativeBgStatus, setNativeBgStatus] =
    useState<BackgroundAssistantStatusSnapshot | null>(null);
  const [adaptiveVoiceDiagnostics, setAdaptiveVoiceDiagnostics] =
    useState<AdaptiveVoiceDiagnosticsSnapshot | null>(null);
  const [nativeBgHydrated, setNativeBgHydrated] = useState<boolean>(() => !isNativeAndroid());
  const suppressNextNativeBgPushRef = useRef<boolean>(false);
  const [showLockPermissionsModal, setShowLockPermissionsModal] = useState(false);
  const [showPinUnlockPrompt, setShowPinUnlockPrompt] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [activeProactiveVoiceSuggestion, setActiveProactiveVoiceSuggestionState] = useState<ProactiveNotifSuggestion | null>(null);
  const activeProactiveVoiceSuggestionRef = useRef<ProactiveNotifSuggestion | null>(null);
  const setActiveProactiveVoiceSuggestion = (value: ProactiveNotifSuggestion | null) => {
    activeProactiveVoiceSuggestionRef.current = value;
    setActiveProactiveVoiceSuggestionState(value);
  };
  const proactiveReplyTimerRef = useRef<number | null>(null);
  const proactiveReplyHandlerRef = useRef<((command: string) => boolean) | null>(null);
  useEffect(() => () => { if (proactiveReplyTimerRef.current) window.clearTimeout(proactiveReplyTimerRef.current); }, []);
  const [proactiveSuggestions, setProactiveSuggestions] = useState<ProactiveNotifSuggestion[]>(
    loadProactiveSuggestions
  );
  const proactiveSuggestionsRef = useRef<ProactiveNotifSuggestion[]>(proactiveSuggestions);
  const machinePaymentAlertActionHandlerRef = useRef<(payload: Record<string, unknown>) => void>(() => {});
  const [activeProactiveBanner, setActiveProactiveBanner] =
    useState<ProactiveNotifSuggestion | null>(null);
  const [viewingProactiveOriginal, setViewingProactiveOriginal] =
    useState<ProactiveNotifSuggestion | null>(null);
  const unlockResolverRef = useRef<((ok: boolean) => void) | null>(null);

  const lastHourAnnouncedRef = useRef<number>(-1);
  const postSaveRecRef = useRef<{ stop: () => void } | null>(null);
  const postSaveSilenceRef = useRef<number | null>(null);
  const warrantyCheckedTodayRef = useRef(false);
  const habitDeliveryCheckedRef = useRef(false);
  const autoBackupRunningRef = useRef(false);
  const autoBackupAttemptedDateRef = useRef('');
  const prevNetworkRef = useRef<'online' | 'offline'>('online');
  const pendingSyncRef = useRef<string[]>(pendingSyncOrders);
  const calendarRemindersRef = useRef<CalendarReminderRecord[]>(calendarReminders);
  const lastSpokenErrorAtRef = useRef<number>(0);
  const currentStormSigRef = useRef<string>('');
  const lastStormSpokenSigRef = useRef<string>('');
  const dismissedStormSigRef = useRef<string>('');
  const stormAutoRepeatCountRef = useRef<number>(0);
  const lastFishingAlertDayRef = useRef<string>('');
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const quickSettingsStateHydratedRef = useRef(false);
  const mainScrollRef = useRef<HTMLElement>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [bottomNavAutoHidden, setBottomNavAutoHidden] = useState(false);
  const [webBrowserFullScreen, setWebBrowserFullScreen] = useState(false);
  useEffect(() => { if (activeTab !== 'web') setWebBrowserFullScreen(false); }, [activeTab]);
  const bottomNavIdleTimerRef = useRef<number | null>(null);
  const bottomNavLastScrollTopRef = useRef<WeakMap<EventTarget, number>>(new WeakMap());
  const bottomNavTouchStartRef = useRef<{ x: number; y: number; target: EventTarget | null } | null>(null);

  const activeTabRef = useRef<TabId>(activeTab);
  activeTabRef.current = activeTab;
  // Assistant-launched movie navigation is a scoped session, not a generic browser-history entry.
  const assistantMovieSessionRef = useRef<{ sourceTab: TabId; startedAt: number } | null>(null);
  const [assistantMovieSessionRevision, setAssistantMovieSessionRevision] = useState(0);
  const tabHistoryRef = useRef<TabId[]>([]);
  const lastBackPressTimeRef = useRef<number>(0);
  const backStateRef = useRef({
    showPinUnlockPrompt: false,
    postSaveReview: false,
    incomingTransferAlert: false,
    pendingCalendarPatchConfirm: false,
    showLockPermissionsModal: false,
    loginRestoreModal: false,
    globalAlert: false,
  });
  backStateRef.current = {
    showPinUnlockPrompt: Boolean(showPinUnlockPrompt),
    postSaveReview: Boolean(postSaveReview),
    incomingTransferAlert: Boolean(incomingTransferAlert),
    pendingCalendarPatchConfirm: Boolean(pendingCalendarPatchConfirm),
    showLockPermissionsModal: Boolean(showLockPermissionsModal),
    loginRestoreModal: Boolean(loginRestoreModal),
    globalAlert: Boolean(globalAlert),
  };

  const tabs: Array<{ id: TabId; label: string; icon: Icon3DName }> = [
    { id: 'overview', label: 'Tổng quan', icon: 'overview' },
    { id: 'orders', label: 'Bán hàng', icon: 'orders' },
    { id: 'web', label: 'Web', icon: 'web' },
    { id: 'assistant', label: 'Trợ lý AI', icon: 'assistant' },
    { id: 'notifications', label: 'Đọc tin', icon: 'notifications' },
    { id: 'history', label: 'Lịch sử', icon: 'history' },
    { id: 'settings', label: 'Cài đặt', icon: 'settings' },
  ];

  const swipeTouchRef = useRef<{
    active: boolean;
    handled: boolean;
    locked: 'none' | 'x' | 'y';
    startX: number;
    startY: number;
    lastX: number;
    target: HTMLElement | null;
  }>({ active: false, handled: false, locked: 'none', startX: 0, startY: 0, lastX: 0, target: null });


  // Require a deliberate, clearly horizontal gesture before switching tabs.
  const TAB_SWIPE_THRESHOLD_PX = 64;
  const TAB_SWIPE_DIRECTION_RATIO = 1.25;
  const TAB_SWIPE_LOCK_DISTANCE_PX = 12;
  const SYSTEM_EDGE_GUARD_PX = 28;

  const [assistantVolumeHydrated, setAssistantVolumeHydrated] = useState(false);

  useEffect(() => {
    void audioTaskManager.initPersistedMediaVolume(settingsRef.current.mediaVolume);
    return audioTaskManager.subscribeMediaVolume((nextVol) => {
      setSettings((prev) => (prev.mediaVolume === nextVol ? prev : { ...prev, mediaVolume: nextVol }));
    });
  }, []);

  useEffect(() => {
    if (isNativeAndroid()) {
      initNativeTtsStateListener();
    }
    void initPersistedAssistantVolume(settingsRef.current.assistantVolume).then((hydratedVol) => {
      setSettings((prev) =>
        prev.assistantVolume === hydratedVol ? prev : { ...prev, assistantVolume: hydratedVol }
      );
      setAssistantVolumeHydrated(true);
    });
    return subscribeAssistantVolume((nextVol) => {
      setSettings((prev) =>
        prev.assistantVolume === nextVol ? prev : { ...prev, assistantVolume: nextVol }
      );
    });
  }, []);

  const canHorizontalAncestorScroll = (startEl: HTMLElement | null, dx: number): boolean => {
    let el: HTMLElement | null = startEl;
    while (el && el !== mainScrollRef.current && el !== document.body) {
      const style = window.getComputedStyle(el);
      const isScrollableStyle =
        style.overflowX === 'auto' || style.overflowX === 'scroll';
      if (isScrollableStyle && el.scrollWidth > el.clientWidth + 4) {
        if (dx === 0) return true;
        const maxScrollLeft = el.scrollWidth - el.clientWidth;
        // Swiping left (dx < 0) scrolls content right; swiping right (dx > 0) scrolls content left
        if (dx < 0 && el.scrollLeft < maxScrollLeft - 2) return true;
        if (dx > 0 && el.scrollLeft > 2) return true;
      }
      el = el.parentElement;
    }
    return false;
  };

  const resetSwipeGesture = () => {
    swipeTouchRef.current.active = false;
    swipeTouchRef.current.locked = 'none';
    swipeTouchRef.current.target = null;
  };

  const handleMainTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    // Browser fullscreen owns all horizontal gestures (including its left-edge back gesture).
    // Never let the app-level tab pager compete with the browser while it is fullscreen.
    if (activeTabRef.current === 'web' && webBrowserFullScreen) {
      resetSwipeGesture();
      return;
    }
    // Do not interpret keyboard editing gestures as tab navigation.
    if (keyboardOffset > 100 || e.touches.length !== 1 || isScreenLocked || hasOpenBackModal()) {
      resetSwipeGesture();
      return;
    }
    const touch = e.touches[0];
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 0;
    // App-tab paging works across the content surface. Only the outer Android
    // system-gesture strips remain reserved for system navigation.
    const inSafeGestureArea = touch.clientX >= SYSTEM_EDGE_GUARD_PX
      && touch.clientX <= viewportWidth - SYSTEM_EDGE_GUARD_PX;
    if (viewportWidth > 0 && !inSafeGestureArea) {
      resetSwipeGesture();
      return;
    }
    const activeSelection = typeof window !== 'undefined' ? window.getSelection()?.toString().trim() : '';
    if (activeSelection) {
      resetSwipeGesture();
      return;
    }
    const bs = backStateRef.current;
    if (
      bs.showPinUnlockPrompt ||
      bs.postSaveReview ||
      bs.incomingTransferAlert ||
      bs.pendingCalendarPatchConfirm ||
      bs.showLockPermissionsModal ||
      bs.loginRestoreModal ||
      bs.globalAlert
    ) {
      resetSwipeGesture();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (
      !target ||
      (activeTabRef.current === 'web' && isNativeAndroid() && target.closest('[aria-label="Trình duyệt web và tìm kiếm đa sàn"]')) ||
      target.closest(
        'input, textarea, select, [type="range"], [role="slider"], [role="dialog"], canvas, iframe, video, audio, .leaflet-container, [data-no-tab-swipe="true"], [contenteditable="true"]'
      )
    ) {
      resetSwipeGesture();
      return;
    }
    swipeTouchRef.current = {
      active: true,
      handled: false,
      locked: 'none',
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      target,
    };
  };

  const handleMainTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const s = swipeTouchRef.current;
    if (!s.active || s.handled || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - s.startX;
    const dy = touch.clientY - s.startY;
    if (s.locked === 'none') {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < TAB_SWIPE_LOCK_DISTANCE_PX) return;
      if (Math.abs(dx) > Math.abs(dy) * TAB_SWIPE_DIRECTION_RATIO) {
        if (canHorizontalAncestorScroll(s.target, dx)) {
          resetSwipeGesture();
          return;
        }
        s.locked = 'x';
      } else {
        s.locked = 'y';
        s.active = false;
        return;
      }
    }
    if (s.locked !== 'x') return;
    s.lastX = touch.clientX;
  };

  const handleMainTouchEnd = (e?: React.TouchEvent<HTMLElement>) => {
    const s = swipeTouchRef.current;
    // Keep the final finger coordinate even when WebView coalesces the last move event.
    const finalTouch = e?.changedTouches?.[0];
    if (finalTouch && s.locked === 'x') s.lastX = finalTouch.clientX;
    const wasActive = s.active;
    const wasLockedX = s.locked === 'x';
    const alreadyHandled = s.handled;
    const dx = s.lastX - s.startX;
    s.active = false;
    s.locked = 'none';
    s.target = null;

    if (!wasActive || !wasLockedX || alreadyHandled) return;
    if (Math.abs(dx) < TAB_SWIPE_THRESHOLD_PX) return;
    const currIdx = tabs.findIndex((t) => t.id === activeTabRef.current);
    if (currIdx < 0) return;
    const nextIdx = dx < 0 ? Math.min(tabs.length - 1, currIdx + 1) : Math.max(0, currIdx - 1);
    if (nextIdx === currIdx) return;
    s.handled = true;
    handleSelectTab(tabs[nextIdx].id);
  };

  const clearBottomNavIdleTimer = () => {
    if (bottomNavIdleTimerRef.current !== null) {
      window.clearTimeout(bottomNavIdleTimerRef.current);
      bottomNavIdleTimerRef.current = null;
    }
  };

  const hideBottomNav = () => {
    clearBottomNavIdleTimer();
    setBottomNavAutoHidden(true);
  };

  // A downward gesture explicitly reveals the dock and keeps it visible until
  // the next upward gesture. Tab changes may still use the timed reveal below.
  const showBottomNav = () => {
    clearBottomNavIdleTimer();
    setBottomNavAutoHidden(false);
  };

  const showBottomNavTemporarily = () => {
    showBottomNav();
    // Do not auto-hide navigation while browsing the Web tab.
    if (activeTabRef.current === 'web') return;
    bottomNavIdleTimerRef.current = window.setTimeout(() => {
      setBottomNavAutoHidden(true);
      bottomNavIdleTimerRef.current = null;
    }, 3000);
  };

  const handleBottomNavVerticalSwipe = (direction: 'up' | 'down') => {
    if (direction === 'up') hideBottomNav();
    else showBottomNav();
  };

  // Directional navigation: upward content movement hides the bar; downward
  // movement reveals it until the next upward gesture, including at scroll boundaries.
  const handleBottomNavContentScroll = (event?: Event | React.UIEvent<HTMLElement>) => {
    // Native WebView scroll notifications do not identify finger direction.
    // Directional touch gestures are forwarded separately by EmbeddedBrowserManager.
    if (!event) return;
    const eventTarget = event.target;
    const scrollTarget = eventTarget instanceof HTMLElement
      ? eventTarget
      : document.scrollingElement as HTMLElement | null;
    if (!scrollTarget) return;

    const currentTop = scrollTarget.scrollTop;
    const previousTop = bottomNavLastScrollTopRef.current.get(scrollTarget);
    bottomNavLastScrollTopRef.current.set(scrollTarget, currentTop);
    if (previousTop === undefined) return;

    const delta = currentTop - previousTop;
    if (delta > 2) {
      // This also hides immediately when the downward content scroll reaches the page end.
      hideBottomNav();
    } else if (delta < -2) {
      showBottomNav();
    }
  };

  // Touch direction also handles edge cases where the page cannot scroll further
  // (especially a downward swipe while already at the bottom).
  useEffect(() => {
    bottomNavLastScrollTopRef.current = new WeakMap();
    showBottomNavTemporarily();

    const ignoredTouchTarget = (target: EventTarget | null) => {
      const element = target instanceof Element ? target : null;
      return Boolean(element?.closest(
        'input, textarea, select, [type="range"], [role="slider"], [role="dialog"], canvas, iframe, video, audio, .leaflet-container, [data-no-tab-swipe="true"], [contenteditable="true"]'
      ));
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || isScreenLocked || ignoredTouchTarget(event.target)) {
        bottomNavTouchStartRef.current = null;
        return;
      }
      const touch = event.touches[0];
      bottomNavTouchStartRef.current = { x: touch.clientX, y: touch.clientY, target: event.target };
    };

    const onTouchEnd = (event: TouchEvent) => {
      const start = bottomNavTouchStartRef.current;
      bottomNavTouchStartRef.current = null;
      if (!start || event.changedTouches.length !== 1) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.abs(dy) < 32 || Math.abs(dy) < Math.abs(dx) * 1.2) return;
      if (dy < 0) hideBottomNav();
      else showBottomNav();
    };

    const onTouchCancel = () => { bottomNavTouchStartRef.current = null; };
    const onScroll = (event: Event) => handleBottomNavContentScroll(event);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    window.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true });

    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('touchstart', onTouchStart, true);
      window.removeEventListener('touchend', onTouchEnd, true);
      window.removeEventListener('touchcancel', onTouchCancel, true);
      clearBottomNavIdleTimer();
      bottomNavTouchStartRef.current = null;
    };
  }, [activeTab]);

  useEffect(() => () => {
    clearBottomNavIdleTimer();
  }, []);

  useEffect(() => {
    const onNativeWebTabSwipe = (event: Event) => {
      const detail = (event as CustomEvent<{ direction?: 'next' | 'previous' }>).detail;
      if (activeTabRef.current !== 'web' || (detail?.direction !== 'next' && detail?.direction !== 'previous')) return;
      const currentIndex = tabs.findIndex((tab) => tab.id === activeTabRef.current);
      if (currentIndex < 0) return;
      const nextIndex = detail.direction === 'next'
        ? Math.min(tabs.length - 1, currentIndex + 1)
        : Math.max(0, currentIndex - 1);
      if (nextIndex === currentIndex) return;
      // Switch tabs without animating the entire WebView/main scroll surface.
      handleSelectTab(tabs[nextIndex].id);
    };
    window.addEventListener('vl-native-web-tab-swipe', onNativeWebTabSwipe);
    return () => window.removeEventListener('vl-native-web-tab-swipe', onNativeWebTabSwipe);
  }, [tabs]);

  const finishAssistantMovieSession = () => {
    const session = assistantMovieSessionRef.current;
    if (!session) return false;
    assistantMovieSessionRef.current = null;
    setAssistantMovieSessionRevision((revision) => revision + 1);
    // Tear down every Web-tab surface that can leave an invisible hit target behind.
    setActiveEmbed(null);
    setShowMiniBrowser(false);
    setShowWebMediaPlayer(false);
    setActiveTab(session.sourceTab);
    return true;
  };

  const openDedicatedMediaPlayer = (kind: 'music' | 'oneplay') => {
    setAssistantMediaSafeMode(false);
    if (kind === 'oneplay') showBottomNavTemporarily();
    // Hide the native browser surface before bringing a player route to the foreground.
    setShowMiniBrowser(false);
    if (kind === 'oneplay') {
      // TabWeb owns the existing shared video engine, but OnePlay is mounted as
      // an app route; do not toggle the normal Web-tab player visibility flag.
      setVisitedTabs((prev) => (prev.includes('web') ? prev : [...prev, 'web']));
    } else {
      setShowWebMediaPlayer(false);
    }
    setDedicatedPlayerRoute(kind);
  };

  const closeDedicatedMediaPlayer = (kind: 'music' | 'oneplay') => {
    setDedicatedPlayerRoute((current) => current === kind ? null : current);
    if (kind === 'music') setMediaViewMode('hidden');
    if (kind === 'oneplay') setShowWebMediaPlayer(false);
  };

  const handleSelectTab = (
    tabId: TabId,
    options?: { assistantMovieSession?: boolean }
  ) => {
    if (dedicatedPlayerRoute && tabId !== activeTabRef.current) {
      setDedicatedPlayerRoute(null);
      if (dedicatedPlayerRoute === 'music') setMediaViewMode('hidden');
      if (dedicatedPlayerRoute === 'oneplay') setShowWebMediaPlayer(false);
    }
    // Explicitly opening the Web tab restores the normal Web/player surfaces.
    if (tabId === 'web') setAssistantMediaSafeMode(false);
    if (tabId === 'customers') { setSalesSection('customers'); tabId = 'orders'; }
    else if (tabId === 'inventory') { setSalesSection('inventory'); tabId = 'orders'; }
    else if (tabId === 'orders') { setSalesSection('create'); }
    setSessionTabRestored(true);
    showBottomNavTemporarily();
    const prevTab = activeTabRef.current;
    if (options?.assistantMovieSession && tabId === 'web') {
      // Mount the Web tab in the same render as an Assistant movie hand-off so
      // the inline player host exists before the queued Play command is sent.
      setVisitedTabs((previous) => previous.includes('web') ? previous : [...previous, 'web']);
      // The assistant can be invoked from its floating bubble while any tab is active.
      const sourceTab = assistantMovieSessionRef.current?.sourceTab || prevTab;
      assistantMovieSessionRef.current = { sourceTab, startedAt: Date.now() };
      setAssistantMovieSessionRevision((revision) => revision + 1);
    } else if (tabId !== 'web' && assistantMovieSessionRef.current) {
      assistantMovieSessionRef.current = null;
      setAssistantMovieSessionRevision((revision) => revision + 1);
    }
    if (tabId !== prevTab) {
      // A movie launched from the Assistant owns a dedicated return path.
      if (!options?.assistantMovieSession) {
        tabHistoryRef.current = [...safeArray<TabId>(tabHistoryRef.current).slice(-11), prevTab];
        try {
          window.history.pushState({ vlTab: tabId }, '');
        } catch {
          // Ignore history push error
        }
      }
      setActiveTab(tabId);
    }
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  // Android's native service is the sole owner of the floating assistant overlay and mic session.
  const triggerAssistantWakeSession = (remainder = '', trigger = 'manual_trigger') => {
    if (!isNativeAndroid()) {
      handleSelectTab('assistant');
      return;
    }
    const bridge = getBridge();
    if (!bridge?.showFloatingBubble) return;
    void bridge.showFloatingBubble({
      visible: true,
      trigger,
      remainder: remainder.trim(),
    }).then((result) => {
      if (result.sessionId) setActiveNativeBubbleSession(result.sessionId);
      if (result.permissionRequired) {
        showCapsuleNotice({
          severity: 'warning',
          title: 'Cần quyền bong bóng nổi',
          message: 'Cấp quyền Hiển thị trên ứng dụng khác để Trợ lý AI mở bong bóng native.',
        });
      }
    }).catch((error: unknown) => {
      console.warn('[VĨ LƯƠNG] Không mở được native assistant bubble:', error);
    });
  };

  const handleOpenShopSettings = () => {
    handleSelectTab('settings');
    window.setTimeout(() => {
      document.getElementById('shop-address-section')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 180);
  };

  const [appReady, setAppReady] = useState(false);

  // Release native startup work only after React has drawn and hydrated the first usable UI.
  useEffect(() => {
    if (!appReady || !isNativeAndroid()) return;
    void nativeNotifyWebUiReady();
  }, [appReady]);

  useEffect(() => {
    const uid = String(googleProfile?.uid || '').trim();
    if (!appReady || !uid || !isNativeAndroid()) return;
    let cancelled = false;
    const ordersAtHydrationStart = ordersRef.current;
    const customersAtHydrationStart = customersRef.current;
    const inventoryAtHydrationStart = inventoryRef.current;
    setBusinessHydrationReady(false);
    setBusinessHydrationError('');
    const mergeById = <T extends { id?: string }>(
      localRows: unknown,
      roomRows: unknown,
      deletedIds: string[] = [],
      preferLatestLocal = false
    ): T[] => {
      const merged = new Map<string, T>();
      const deleted = new Set(deletedIds);
      const addRows = (value: unknown, prefix: 'local' | 'room') => {
        safeArray<unknown>(value).forEach((candidate, index) => {
          if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return;
          const row = candidate as T;
          const id = String(row.id || prefix + '-' + index);
          // A durable delete marker must suppress stale copies from either source.
          // React recreations use a new ID; explicit backup restore clears the markers.
          if (deleted.has(id)) return;
          merged.set(id, row);
        });
      };
      if (preferLatestLocal) {
        addRows(roomRows, 'room');
        addRows(localRows, 'local');
      } else {
        addRows(localRows, 'local');
        addRows(roomRows, 'room');
      }
      return Array.from(merged.values());
    };
    void (async () => {
      try {
        const room = await nativeReadBusinessRecordsFromRoom(uid);
        if (cancelled) return;
        const rows = room?.records;
        const roomDeletedIds = room?.businessDeletedIds;
        const localDeletedIds = readBusinessDeletionMarkers(uid);
        const deletedIds = {
          orders: [...(roomDeletedIds?.orders || []), ...localDeletedIds.orders],
          customers: [...(roomDeletedIds?.customers || []), ...localDeletedIds.customers],
          inventory: [...(roomDeletedIds?.inventory || []), ...localDeletedIds.inventory],
        };
        let nextOrders = normalizeOrderRecords(mergeById<Order>(
          ordersRef.current, rows?.vl_orders, deletedIds.orders,
          ordersRef.current !== ordersAtHydrationStart
        ));
        let nextCustomers = normalizeCustomerRecords(mergeById<Customer>(
          customersRef.current, rows?.vl_customers, deletedIds.customers,
          customersRef.current !== customersAtHydrationStart
        ));
        let nextInventory = normalizeInventoryRecords(mergeById<InventoryItem>(
          inventoryRef.current, rows?.vl_inventory, deletedIds.inventory,
          inventoryRef.current !== inventoryAtHydrationStart
        ));

        // A React mutation can complete while the first Room replacement is running.
        // Re-read live refs and durable delete markers after each write; repeat until
        // the snapshot being committed matches the latest React state.
        let snapshotStable = false;
        let roomBaseline = {
          orders: safeArray<Order>(rows?.vl_orders),
          customers: safeArray<Customer>(rows?.vl_customers),
          inventory: safeArray<InventoryItem>(rows?.vl_inventory),
        };
        for (let attempt = 0; attempt < 6; attempt++) {
          const ordersBeforeSync = ordersRef.current;
          const customersBeforeSync = customersRef.current;
          const inventoryBeforeSync = inventoryRef.current;
          const markersBeforeSync = readBusinessDeletionMarkers(uid);
          const currentDeletedIds = {
            orders: [...deletedIds.orders, ...markersBeforeSync.orders],
            customers: [...deletedIds.customers, ...markersBeforeSync.customers],
            inventory: [...deletedIds.inventory, ...markersBeforeSync.inventory],
          };
          const result = await nativeApplyBusinessDelta(uid, {
            orders: buildNativeBusinessDeltaBucket(roomBaseline.orders, nextOrders, currentDeletedIds.orders),
            customers: buildNativeBusinessDeltaBucket(roomBaseline.customers, nextCustomers, currentDeletedIds.customers),
            inventory: buildNativeBusinessDeltaBucket(roomBaseline.inventory, nextInventory, currentDeletedIds.inventory),
          });
          if (!result) throw new Error('Không thể đồng bộ các bản ghi thay đổi vào Room Native.');
          if (result.applied === false || result.conflict === true) {
            throw new Error(`XUNG ĐỘT DỮ LIỆU: ${String(result.message || 'Room từ chối cập nhật. Dữ liệu chỉnh sửa vẫn được giữ ở giao diện; cần tải lại dữ liệu mới nhất trước khi lưu lại.')}`);
          }
          if (cancelled) return;

          roomBaseline = {
            orders: normalizeOrderRecords(result.orders),
            customers: normalizeCustomerRecords(result.customers),
            inventory: normalizeInventoryRecords(result.inventory),
          };
          const markersAfterSync = readBusinessDeletionMarkers(uid);
          const liveOrders = ordersRef.current;
          const liveCustomers = customersRef.current;
          const liveInventory = inventoryRef.current;
          const changedDuringSync =
            liveOrders !== ordersBeforeSync
            || liveCustomers !== customersBeforeSync
            || liveInventory !== inventoryBeforeSync
            || JSON.stringify(markersBeforeSync) !== JSON.stringify(markersAfterSync);

          if (!changedDuringSync) {
            nextOrders = roomBaseline.orders;
            nextCustomers = roomBaseline.customers;
            nextInventory = roomBaseline.inventory;
            snapshotStable = true;
            break;
          }

          const latestDeletedIds = {
            orders: [...deletedIds.orders, ...markersAfterSync.orders],
            customers: [...deletedIds.customers, ...markersAfterSync.customers],
            inventory: [...deletedIds.inventory, ...markersAfterSync.inventory],
          };
          nextOrders = normalizeOrderRecords(mergeById<Order>(
            liveOrders, roomBaseline.orders, latestDeletedIds.orders, true
          ));
          nextCustomers = normalizeCustomerRecords(mergeById<Customer>(
            liveCustomers, roomBaseline.customers, latestDeletedIds.customers, true
          ));
          nextInventory = normalizeInventoryRecords(mergeById<InventoryItem>(
            liveInventory, roomBaseline.inventory, latestDeletedIds.inventory, true
          ));
        }
        if (!snapshotStable) {
          throw new Error('Dữ liệu bán hàng đang thay đổi liên tục; chưa thể khóa snapshot an toàn. Hãy thử lại.');
        }
        if (cancelled) return;
        if (!clearBusinessDeletionMarkers(uid)) {
          throw new Error('Không thể xóa dấu xóa cục bộ sau khi đồng bộ Room; giữ nguyên trạng thái để thử lại.');
        }
        nativeBusinessBaselineRef.current = {
          uid,
          orders: nextOrders,
          customers: nextCustomers,
          inventory: nextInventory,
        };
        setOrders(nextOrders); setCustomers(nextCustomers); setInventory(nextInventory);
        saveStorageSafe('vl_orders', nextOrders);
        saveStorageSafe('vl_customers', nextCustomers);
        saveStorageSafe('vl_inventory', nextInventory);
        setBusinessHydrationReady(true);
        setBusinessHydrationError('');
      } catch (error) {
        if (!cancelled) {
          setBusinessHydrationReady(false);
          setBusinessHydrationError(error instanceof Error ? error.message : 'Không xác minh được dữ liệu Room Native.');
          console.warn('[VĨ LƯƠNG] Room business-data hydration skipped:', error);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [appReady, googleProfile?.uid]);

  // React remains the existing UI. Only changed records are sent to Room, with
  // their last-read versions; stale devices cannot replace a newer full snapshot.
  useEffect(() => {
    const uid = String(googleProfile?.uid || '').trim();
    if (!appReady || !businessHydrationReady || !uid || !isNativeAndroid()) return;
    const baseline = nativeBusinessBaselineRef.current;
    if (!baseline || baseline.uid !== uid) return;
    if (nativeBusinessSyncBusyRef.current) {
      nativeBusinessSyncQueuedRef.current = true;
      return;
    }
    nativeBusinessSyncBusyRef.current = true;

    void (async () => {
      try {
        let attempts = 0;
        do {
          nativeBusinessSyncQueuedRef.current = false;
          attempts += 1;
          const current = {
            orders: ordersRef.current,
            customers: customersRef.current,
            inventory: inventoryRef.current,
          };
          const beforeOrders = current.orders;
          const beforeCustomers = current.customers;
          const beforeInventory = current.inventory;
          const base = nativeBusinessBaselineRef.current;
          if (!base || base.uid !== uid) break;

          const delta = {
            orders: buildNativeBusinessDeltaBucket(base.orders, current.orders),
            customers: buildNativeBusinessDeltaBucket(base.customers, current.customers),
            inventory: buildNativeBusinessDeltaBucket(base.inventory, current.inventory),
          };
          const hasChanges = Object.values(delta).some((bucket) =>
            bucket.upserts.length > 0 || bucket.deletes.length > 0
          );
          if (!hasChanges) break;

          const result = await nativeApplyBusinessDelta(uid, delta);
          if (!result) throw new Error('Native Room không nhận được các bản ghi thay đổi.');
          if (result.applied === false || result.conflict === true) {
            throw new Error(`XUNG ĐỘT DỮ LIỆU: ${String(result.message || 'Room từ chối cập nhật. Dữ liệu chỉnh sửa vẫn được giữ ở giao diện; cần tải lại dữ liệu mới nhất trước khi lưu lại.')}`);
          }
          const authoritative = {
            orders: normalizeOrderRecords(result.orders),
            customers: normalizeCustomerRecords(result.customers),
            inventory: normalizeInventoryRecords(result.inventory),
          };
          nativeBusinessBaselineRef.current = { uid, ...authoritative };

          const changedWhileSaving =
            ordersRef.current !== beforeOrders
            || customersRef.current !== beforeCustomers
            || inventoryRef.current !== beforeInventory;
          if (changedWhileSaving) {
            nativeBusinessSyncQueuedRef.current = true;
            continue;
          }

          ordersRef.current = authoritative.orders;
          customersRef.current = authoritative.customers;
          inventoryRef.current = authoritative.inventory;
          setOrders(authoritative.orders);
          setCustomers(authoritative.customers);
          setInventory(authoritative.inventory);
          saveStorageSafe('vl_orders', authoritative.orders);
          saveStorageSafe('vl_customers', authoritative.customers);
          saveStorageSafe('vl_inventory', authoritative.inventory);
          clearBusinessDeletionMarkers(uid);
          setBusinessHydrationError('');
        } while (nativeBusinessSyncQueuedRef.current && attempts < 6);

        if (nativeBusinessSyncQueuedRef.current) {
          setBusinessHydrationError('Dữ liệu thay đổi liên tục; chưa thể đồng bộ an toàn. Hãy thử lại.');
        }
      } catch (error) {
        console.warn('[VĨ LƯƠNG] Đồng bộ bản ghi React → Native Room bị chặn:', error);
        const syncErrorMessage = error instanceof Error ? error.message : 'Không thể đồng bộ thay đổi vào Room Native.';
        setBusinessHydrationError(syncErrorMessage);
        // A version conflict is an explicit rejected write. Do not replace the
        // user's just-edited React/local snapshot with the older Room row here.
        if (syncErrorMessage.includes('XUNG ĐỘT DỮ LIỆU')) return;
        try {
          const room = await nativeReadBusinessRecordsFromRoom(uid);
          if (room?.records) {
            const authoritative = {
              orders: normalizeOrderRecords(room.records.vl_orders),
              customers: normalizeCustomerRecords(room.records.vl_customers),
              inventory: normalizeInventoryRecords(room.records.vl_inventory),
            };
            nativeBusinessBaselineRef.current = { uid, ...authoritative };
            ordersRef.current = authoritative.orders;
            customersRef.current = authoritative.customers;
            inventoryRef.current = authoritative.inventory;
            setOrders(authoritative.orders);
            setCustomers(authoritative.customers);
            setInventory(authoritative.inventory);
            saveStorageSafe('vl_orders', authoritative.orders);
            saveStorageSafe('vl_customers', authoritative.customers);
            saveStorageSafe('vl_inventory', authoritative.inventory);
          }
        } catch (readError) {
          console.warn('[VĨ LƯƠNG] Không đọc lại được Room sau lỗi đồng bộ:', readError);
        }
      } finally {
        nativeBusinessSyncBusyRef.current = false;
      }
    })();
  }, [appReady, businessHydrationReady, googleProfile?.uid, orders, customers, inventory]);
  // Native Compose writes business records directly to Room. Refresh React state and
  // localStorage after the overlay closes so legacy screens and Google Drive backups
  // see the same current dataset, including native deletions.
  useEffect(() => {
    const uid = String(googleProfile?.uid || '').trim();
    if (!appReady || !uid || !isNativeAndroid()) return;
    let disposed = false;
    let refreshInFlight = false;
    const handleNativeShellOpen = () => {
      if (disposed) return;
      // Keep the React snapshot that existed when Native took ownership. Background
      // voice/notification actions may still edit React while the overlay is visible.
      if (!nativeShellSessionBaselineRef.current) {
        nativeShellSessionBaselineRef.current = {
          orders: ordersRef.current,
          customers: customersRef.current,
          inventory: inventoryRef.current,
        };
      }
      setBusinessHydrationReady(false);
      setBusinessHydrationError('');
    };
    const refreshFromNativeRoom = async () => {
      if (disposed || refreshInFlight) return;
      refreshInFlight = true;
      const nativeSessionBaseline = nativeShellSessionBaselineRef.current;
      const ordersAtRefreshStart = ordersRef.current;
      const customersAtRefreshStart = customersRef.current;
      const inventoryAtRefreshStart = inventoryRef.current;
      const ordersChangedDuringNativeSession = Boolean(
        nativeSessionBaseline && ordersAtRefreshStart !== nativeSessionBaseline.orders
      );
      const customersChangedDuringNativeSession = Boolean(
        nativeSessionBaseline && customersAtRefreshStart !== nativeSessionBaseline.customers
      );
      const inventoryChangedDuringNativeSession = Boolean(
        nativeSessionBaseline && inventoryAtRefreshStart !== nativeSessionBaseline.inventory
      );
      setBusinessHydrationReady(false);
      setBusinessHydrationError('');
      try {
        const room = await nativeReadBusinessRecordsFromRoom(uid);
        if (disposed) return;
        if (!room?.records) throw new Error('Không đọc được dữ liệu Room sau khi đóng Native Shell.');
        const nativeBaseline = nativeSessionBaseline || {
          orders: normalizeOrderRecords(room.records.vl_orders),
          customers: normalizeCustomerRecords(room.records.vl_customers),
          inventory: normalizeInventoryRecords(room.records.vl_inventory),
        };
        let deltaBase = nativeBaseline;
        let lastResult: Awaited<ReturnType<typeof nativeApplyBusinessDelta>> = null;
        let snapshotStable = false;
        for (let attempt = 0; attempt < 6; attempt++) {
          const before = nativeSessionBaseline ? {
            orders: ordersRef.current,
            customers: customersRef.current,
            inventory: inventoryRef.current,
          } : {
            orders: nativeBaseline.orders,
            customers: nativeBaseline.customers,
            inventory: nativeBaseline.inventory,
          };
          const markersBeforeSync = readBusinessDeletionMarkers(uid);
          const result = await nativeApplyBusinessDelta(uid, {
            orders: buildNativeBusinessDeltaBucket(deltaBase.orders, before.orders, markersBeforeSync.orders),
            customers: buildNativeBusinessDeltaBucket(deltaBase.customers, before.customers, markersBeforeSync.customers),
            inventory: buildNativeBusinessDeltaBucket(deltaBase.inventory, before.inventory, markersBeforeSync.inventory),
          });
          if (!result) throw new Error('Không thể áp dụng thay đổi React vào Room sau khi đóng Native Shell.');
          if (result.applied === false || result.conflict === true) {
            throw new Error(`XUNG ĐỘT DỮ LIỆU: ${String(result.message || 'Room từ chối cập nhật. Dữ liệu chỉnh sửa vẫn được giữ ở giao diện; cần tải lại dữ liệu mới nhất trước khi lưu lại.')}`);
          }
          if (disposed) return;
          lastResult = result;

          const markersAfterSync = readBusinessDeletionMarkers(uid);
          const changedDuringSync = nativeSessionBaseline && (
            ordersRef.current !== before.orders
            || customersRef.current !== before.customers
            || inventoryRef.current !== before.inventory
          );
          const markersChanged = JSON.stringify(markersBeforeSync) !== JSON.stringify(markersAfterSync);
          if (!changedDuringSync && !markersChanged) {
            snapshotStable = true;
            break;
          }
          // The last request is already committed. Only compare newer React edits
          // against the local arrays captured immediately before that request.
          deltaBase = before;
        }
        if (!snapshotStable || !lastResult) {
          throw new Error('Dữ liệu bán hàng tiếp tục thay đổi; chưa thể hoàn tất đồng bộ Native an toàn.');
        }
        if (disposed) return;
        if (!clearBusinessDeletionMarkers(uid)) {
          throw new Error('Không thể xóa dấu xóa cục bộ sau khi đồng bộ Room; giữ nguyên trạng thái để thử lại.');
        }
        const authoritative = {
          orders: normalizeOrderRecords(lastResult.orders),
          customers: normalizeCustomerRecords(lastResult.customers),
          inventory: normalizeInventoryRecords(lastResult.inventory),
        };
        nativeShellSessionBaselineRef.current = null;
        nativeBusinessBaselineRef.current = { uid, ...authoritative };
        ordersRef.current = authoritative.orders;
        customersRef.current = authoritative.customers;
        inventoryRef.current = authoritative.inventory;
        setOrders(authoritative.orders);
        setCustomers(authoritative.customers);
        setInventory(authoritative.inventory);
        saveStorageSafe('vl_orders', authoritative.orders);
        saveStorageSafe('vl_customers', authoritative.customers);
        saveStorageSafe('vl_inventory', authoritative.inventory);
        setBusinessHydrationReady(true);
      } catch (error) {
        if (!disposed) {
          setBusinessHydrationReady(false);
          setBusinessHydrationError(error instanceof Error
            ? error.message
            : 'Không thể đồng bộ dữ liệu từ Native Room về React.');
          console.warn('[VĨ LƯƠNG] Không thể đồng bộ dữ liệu từ Native Room về React:', error);
        }
      } finally {
        refreshInFlight = false;
      }
    };
    window.addEventListener('vl:native-shell-open', handleNativeShellOpen);
    window.addEventListener('vl:native-business-data-refresh', refreshFromNativeRoom);
    return () => {
      disposed = true;
      window.removeEventListener('vl:native-shell-open', handleNativeShellOpen);
      window.removeEventListener('vl:native-business-data-refresh', refreshFromNativeRoom);
    };
  }, [appReady, googleProfile?.uid]);

  useEffect(() => {
    if (!appReady || sessionTabRestored) return;
    const validTabs: TabId[] = [
      'overview', 'orders', 'web', 'assistant', 'notifications', 'history', 'settings',
    ];
    let restoredTab: TabId = 'overview';
    try {
      const saved = sessionStorage.getItem('vl_active_tab') as TabId | null;
      if (saved === 'customers') { restoredTab = 'orders'; setSalesSection('customers'); }
      else if (saved === 'inventory') { restoredTab = 'orders'; setSalesSection('inventory'); }
      else if (saved && validTabs.includes(saved)) restoredTab = saved;
    } catch {
      // A corrupt or unavailable session store must not block the first screen.
    }
    if (restoredTab !== 'overview') {
      setActiveTab(restoredTab);
      setVisitedTabs([restoredTab]);
    }
    setSessionTabRestored(true);
  }, [appReady, sessionTabRestored]);

  useEffect(() => {
    let disposed = false;
    let appStateHandle: { remove: () => Promise<void> } | null = null;
    const consumeRequestedTab = () => {
      void nativeConsumePendingNativeShellTab().then((tab) => {
        if (!disposed && tab) handleSelectTab(tab as TabId);
      }).catch((error: unknown) => {
        console.warn('[NativeShell] Không nhận được tab được yêu cầu:', error);
      });
    };
    window.addEventListener('focus', consumeRequestedTab);
    document.addEventListener('visibilitychange', consumeRequestedTab);
    void CapacitorApp.addListener('appStateChange', (state) => {
      if (state.isActive) consumeRequestedTab();
    }).then((handle) => {
      if (disposed) void handle.remove();
      else appStateHandle = handle;
    }).catch(() => {});
    const initialCheck = window.setTimeout(consumeRequestedTab, 350);
    return () => {
      disposed = true;
      window.clearTimeout(initialCheck);
      window.removeEventListener('focus', consumeRequestedTab);
      document.removeEventListener('visibilitychange', consumeRequestedTab);
      if (appStateHandle) void appStateHandle.remove();
    };
  }, []);

  const persistBusinessArray = (key: 'vl_orders' | 'vl_customers' | 'vl_inventory', value: unknown[]) => {
    // Persist empty arrays too: retaining the previous rows resurrects deleted records.
    saveStorageSafe(key, value);
  };
  useEffect(() => persistBusinessArray('vl_orders', orders), [orders]);
  useEffect(() => persistBusinessArray('vl_customers', customers), [customers]);
  useEffect(() => persistBusinessArray('vl_inventory', inventory), [inventory]);
  useEffect(() => saveStorageSafe('vl_settings', settings), [settings]);
  useEffect(() => saveStorageSafe('vl_saved_bank', savedBank), [savedBank]);
  useEffect(() => saveStorageSafe('vl_monitored_apps', apps), [apps]);
  useEffect(() => {
    const handleNativeMonitoredAppsUpdated = (event: Event) => {
      const payload = (event as CustomEvent<{ apps?: unknown }>).detail;
      if (!Array.isArray(payload?.apps)) return;
      const next = payload.apps.filter((item): item is MonitoredApp => {
        if (!item || typeof item !== 'object') return false;
        const candidate = item as Partial<MonitoredApp>;
        return typeof candidate.packageName === 'string'
          && candidate.packageName.trim().length > 0
          && typeof candidate.name === 'string'
          && typeof candidate.selected === 'boolean'
          && typeof candidate.installed === 'boolean';
      });
      if (next.length !== payload.apps.length) return;
      setApps(next);
    };
    window.addEventListener('vl-native-monitored-apps-updated', handleNativeMonitoredAppsUpdated);
    return () => window.removeEventListener('vl-native-monitored-apps-updated', handleNativeMonitoredAppsUpdated);
  }, []);

  useEffect(() => saveStorageSafe('vl_notifications', notifications), [notifications]);
  useEffect(
    () =>
      saveStorageSafe(
        'vl_notification_logs',
        pruneNotificationLogs(notificationLogs, settings.historyRetentionMonths ?? 3)
      ),
    [notificationLogs, settings.historyRetentionMonths]
  );
  useEffect(() => {
    const months = settings.historyRetentionMonths ?? 3;
    setNotificationLogs((prev) => {
      const pruned = pruneNotificationLogs(prev, months);
      return pruned.length === prev.length ? prev : pruned;
    });
  }, [settings.historyRetentionMonths]);
  useEffect(() => saveStorageSafe('vl_chat_messages', messages), [messages]);
  useEffect(() => {
    calendarRemindersRef.current = calendarReminders;
    saveCalendarReminders(calendarReminders);
  }, [calendarReminders]);
  useEffect(() => {
    pendingSyncRef.current = pendingSyncOrders;
    saveStorageSafe('vl_pending_sync_orders', pendingSyncOrders);
  }, [pendingSyncOrders]);
  useEffect(() => {
    proactiveSuggestionsRef.current = proactiveSuggestions;
    saveProactiveSuggestions(proactiveSuggestions);
  }, [proactiveSuggestions]);
  useEffect(() => {
    if (!viewingProactiveOriginal) return;
    return registerBackModalHandler('app-proactive-original-modal', () => {
      setViewingProactiveOriginal(null);
      return true;
    });
  }, [viewingProactiveOriginal]);

  useEffect(() => {
    if (!appReady) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      try {
        setLearnedHabits(computeAndSaveHabits(orders, customers));
      } catch {
        // Habit learning is non-critical; never block or crash session restoration.
      }
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [appReady, orders, customers]);

  const replayTimersRef = useRef<number[]>([]);
  const handleIncomingNotificationRef = useRef<
    (item: NotificationItem, opts?: { source?: 'native' | 'internal'; skipJsTts?: boolean; logLine?: string; assistantWorkEligible?: boolean }) => void
  >(() => {});

  // Wait until React mounts first frame & appStateChange listener is attached before hiding SplashScreen
  useEffect(() => {
    let cancelled = false;
    let appStateHandle: { remove: () => Promise<void> } | null = null;
    let timerId: number | null = null;

    void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (cancelled) return;
      if (isActive) {
        setAppReady(true);
        if (isNativeAndroid()) {
          void nativeGetBackgroundAssistantStatus().then((st) => {
            if (!cancelled && st) {
              setNativeBgStatus(st);
              const cur = settingsRef.current;
              const curBg = Boolean(cur.backgroundAssistantEverywhere ?? cur.wakeWordEnabled);
              if (
                curBg !== Boolean(st.enabled) ||
                Boolean(cur.permissions?.microphone) !== Boolean(st.micPermissionGranted) ||
                micPausedRef.current !== Boolean(st.micPaused)
              ) {
                suppressNextNativeBgPushRef.current = true;
                setMicPaused(Boolean(st.micPaused));
                setSettings((prev) => ({
                  ...prev,
                  backgroundAssistantEverywhere: Boolean(st.enabled),
                  wakeWordEnabled: Boolean(st.enabled),
                  permissions: {
                    ...prev.permissions,
                    microphone: Boolean(st.micPermissionGranted),
                  },
                }));
              }
            }
          });
          void nativeGetAdaptiveVoiceDiagnostics().then((diag) => {
            if (!cancelled && diag) setAdaptiveVoiceDiagnostics(diag);
          });
        }
      }
    })
      .then((h) => {
        appStateHandle = h;
      })
      .catch(() => {});

    const rafId = window.requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        void SplashScreen.hide()
          .catch(() => {})
          .finally(() => {
            if (!cancelled) {
              setAppReady(true);
            }
          });
      }, 150);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
      void appStateHandle?.remove().catch(() => {});
    };
  }, []);

  // Keep native Android status bar & navigation bar colors + icon contrast synchronized with active theme
  useEffect(() => {
    nativeSyncSystemBarTheme(settings.theme);
  }, [settings.theme]);

  // Deferred startup: Preferences, Filesystem, Voice Personas & non-crashing Permissions check ONLY after appReady
  useEffect(() => {
    if (!appReady) return;
    initVoiceUnlockListeners();
    void (async () => {
      // API vault hydration must finish before Service Keys can migrate the shared Gemini key.
      await initApiKeyManagerVault();
      await initServiceApiKeys();
    })().catch(() => {});
    void verifyDownloadedVoicePersonas()
      .then((verified) => {
        setSettings((prev) => ({ ...prev, downloadedVoices: verified }));
      })
      .catch(() => {});

    // Non-blocking runtime permission, shop location & installed apps hydration
    void (async () => {
      try {
        const [savedShop, savedGpsPref] = await Promise.all([
          loadShopLocationProfile().catch(() => null),
          loadGpsPermissionPreference().catch(() => null),
        ]);

        if (savedShop?.shopAddress) {
          setSettings((prev) => ({
            ...prev,
            businessName: savedShop.businessName || prev.businessName,
            shopAddress: savedShop.shopAddress,
            ownerPhone: savedShop.ownerPhone || prev.ownerPhone,
            shopLat: typeof savedShop.shopLat === 'number' ? savedShop.shopLat : prev.shopLat,
            shopLon: typeof savedShop.shopLon === 'number' ? savedShop.shopLon : prev.shopLon,
            shopAddressConfigured: Boolean(savedShop.configured && savedShop.shopAddress.trim()),
          }));
        }

        const bridge = getBridge();
        if (bridge?.getPermissionStatuses) {
          const st = await bridge.getPermissionStatuses();
          setSettings((prev) => ({
            ...prev,
            permissions: {
              ...prev.permissions,
              notifications: Boolean(st?.notifications),
              microphone: Boolean(st?.microphone),
              background247: Boolean(st?.background247),
              batteryUnrestricted: Boolean(st?.batteryUnrestricted),
              lockScreen: Boolean(st?.lockScreen),
              overlay: Boolean(st?.overlay),
              gps: Boolean(st?.gps),
              gpsPermanentlyDenied: Boolean(st?.gpsPermanentlyDenied && !st?.gps),
              contactsAndSms: Boolean(st?.contactsAndSms),
            },
          }));
        } else if (!isNativeAndroid() && typeof navigator !== 'undefined' && 'permissions' in navigator) {
          const [micPerm, geoPerm] = await Promise.all([
            navigator.permissions.query({ name: 'microphone' as PermissionName }).catch(() => null),
            navigator.permissions.query({ name: 'geolocation' as PermissionName }).catch(() => null),
          ]);
          setSettings((prev) => ({
            ...prev,
            permissions: {
              ...prev.permissions,
              microphone: micPerm ? micPerm.state === 'granted' : prev.permissions.microphone,
              gps:
                geoPerm?.state === 'granted'
                  ? true
                  : geoPerm?.state === 'denied'
                    ? false
                    : savedGpsPref !== null
                      ? savedGpsPref
                      : prev.permissions.gps,
            },
          }));
        } else if (savedGpsPref !== null) {
          setSettings((prev) => ({
            ...prev,
            permissions: {
              ...prev.permissions,
              gps: savedGpsPref,
            },
          }));
        }

        const appsHydrateTimer = window.setTimeout(() => {
          if (isNativeAndroid() && bridge?.getInstalledApps) {
            void bridge
              .getInstalledApps()
              .then((installedRes) => {
                if (installedRes?.apps && installedRes.apps.length > 0) {
                  setApps((prevApps) => {
                    const prevSel = new Map(prevApps.map((a) => [
                      `${String(a.profileId || installedRes.currentProfileId || '0')}:${a.packageName}`,
                      a.selected,
                    ]));
                    const legacyPrevSel = new Map(prevApps.map((a) => [a.packageName, a.selected]));
                    return installedRes.apps
                      .filter((a) => a.installed !== false)
                      .map((a) => {
                        const key = `${String(a.profileId || installedRes.currentProfileId || '0')}:${a.packageName}`;
                        const selected = prevSel.has(key)
                          ? Boolean(prevSel.get(key))
                          : legacyPrevSel.has(a.packageName)
                            ? Boolean(legacyPrevSel.get(a.packageName))
                            : Boolean(a.selected);
                        return { ...a, installed: true, selected };
                      });
                  });
                }
              })
              .catch(() => {});
          }
        }, 900);
        void appsHydrateTimer;
      } catch {
        // Never crash app startup if permission APIs fail or return denied
      }
    })();

    const prewarmTabsTimer = window.setTimeout(() => {
      setVisitedTabs((prev) => Array.from(new Set<TabId>([...prev, 'orders', 'assistant'])));
    }, 320);

    const cleanupActionTts = initGlobalActionTtsListener(() => settingsRef.current);
    const unsub = subscribeVoiceRuntime(setVoiceRuntime);
    return () => {
      window.clearTimeout(prewarmTabsTimer);
      cleanupActionTts();
      unsub();
      replayTimersRef.current.forEach((t) => window.clearTimeout(t));
      replayTimersRef.current = [];
    };
  }, [appReady]);

  // Android Hardware Back Button & Gesture Navigation Handler
  useEffect(() => {
    let backListenerHandle: { remove: () => Promise<void> } | null = null;
    let isCancelled = false;

    const handlePopState = () => {
      if (tryHandleTopModalBack()) {
        return;
      }
      if (assistantMovieSessionRef.current && activeTabRef.current === 'web') {
        finishAssistantMovieSession();
        return;
      }
      if (tabHistoryRef.current.length > 0) {
        const prevTab = tabHistoryRef.current.pop()!;
        setActiveTab(prevTab);
        return;
      }
      if (activeTabRef.current !== 'overview') {
        setActiveTab('overview');
      }
    };

    window.addEventListener('popstate', handlePopState);

    void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (tryHandleTopModalBack()) {
        return;
      }
      if (assistantMovieSessionRef.current && activeTabRef.current === 'web') {
        finishAssistantMovieSession();
        return;
      }

      const bs = backStateRef.current;
      if (bs.showPinUnlockPrompt) {
        setShowPinUnlockPrompt(false);
        unlockResolverRef.current?.(false);
        unlockResolverRef.current = null;
        return;
      }
      if (bs.postSaveReview) {
        stopPostSaveListener();
        setPostSaveReview(null);
        return;
      }
      if (bs.incomingTransferAlert) {
        setIncomingTransferAlert(null);
        setShowExistingOrderPicker(false);
        return;
      }
      if (bs.pendingCalendarPatchConfirm) {
        setPendingCalendarPatchConfirm(null);
        return;
      }
      if (bs.showLockPermissionsModal) {
        setShowLockPermissionsModal(false);
        return;
      }
      if (bs.loginRestoreModal) {
        setLoginRestoreModal(null);
        return;
      }
      if (bs.globalAlert) {
        setGlobalAlert(null);
        return;
      }

      if (tabHistoryRef.current.length > 0) {
        if (canGoBack && window.history.length > 1) {
          window.history.back();
        } else {
          const prevTab = tabHistoryRef.current.pop()!;
          setActiveTab(prevTab);
        }
        return;
      }

      if (activeTabRef.current !== 'overview') {
        if (canGoBack && window.history.length > 1) {
          window.history.back();
        } else {
          setActiveTab('overview');
        }
        return;
      }

      // Already on Trang chủ (overview): require 2 back presses within 2 seconds before exit
      const now = Date.now();
      if (now - lastBackPressTimeRef.current < 2000) {
        void CapacitorApp.exitApp();
        return;
      }

      lastBackPressTimeRef.current = now;
      showCapsuleNotice({
        severity: 'info',
        title: 'Thoát ứng dụng',
        message: 'Bấm Back lần nữa trong 2 giây để thoát.',
        durationMs: 2600,
      });
    })
      .then((handle) => {
        if (isCancelled) {
          void handle.remove().catch(() => {});
        } else {
          backListenerHandle = handle;
        }
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
      window.removeEventListener('popstate', handlePopState);
      void backListenerHandle?.remove().catch(() => {});
    };
  }, []);

  // Track keyboard viewport changes; the tab bar now reserves its own flex space.
  useEffect(() => {
    const vv = window.visualViewport;
    let scrollTimer: number | null = null;
    const scrollFocusedFieldIntoView = () => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return;
      const tag = el.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        el.isContentEditable;
      if (!isEditable) return;
      if (tag === 'INPUT') {
        const inputType = (el as HTMLInputElement).type;
        if (inputType === 'checkbox' || inputType === 'radio' || inputType === 'range' || inputType === 'file') {
          return;
        }
      }
      if (scrollTimer !== null) window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        } catch {
          // Ignore older WebView scrollIntoView option errors
        }
      }, 140);
    };

    const syncKeyboardOffset = () => {
      // Android WebView may use adjustResize: in that mode visualViewport and
      // innerHeight shrink together, making their difference look like zero.
      // Compare against the physical screen height as a second signal.
      const viewportGap = vv
        ? Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)))
        : 0;
      const screenGap = Math.max(0, Math.round(window.screen.height - window.innerHeight));
      const nextOffset = Math.max(viewportGap, screenGap > 120 ? screenGap : 0);
      setKeyboardOffset(nextOffset);
      if (nextOffset > 100) {
        scrollFocusedFieldIntoView();
      }
    };
    const handleFocusIn = () => {
      scrollFocusedFieldIntoView();
    };
    vv?.addEventListener('resize', syncKeyboardOffset);
    vv?.addEventListener('scroll', syncKeyboardOffset);
    document.addEventListener('focusin', handleFocusIn, true);

    return () => {
      if (scrollTimer !== null) window.clearTimeout(scrollTimer);
      vv?.removeEventListener('resize', syncKeyboardOffset);
      vv?.removeEventListener('scroll', syncKeyboardOffset);
      document.removeEventListener('focusin', handleFocusIn, true);
    };
  }, []);

  // Keep runtime wake-word parser in sync on both Web and Android
  useEffect(() => {
    setCustomWakeWordRuntime(settings.customWakeWord);
  }, [settings.customWakeWord]);

  // Synchronize unified Ting guard policy across AudioTaskManager & assistantEngine
  useEffect(() => {
    const policy = {
      tingEnabled: settings.tingSoundEnabled !== false,
      assistantEnabled: settings.assistantEnabled,
      micPaused,
      pocketPaused,
    };
    audioTaskManager.setTingPolicy(policy);
    setGlobalTingGuardState(policy);
  }, [settings.tingSoundEnabled, settings.assistantEnabled, micPaused, pocketPaused]);

  // Auto-dismiss top floating cards/alerts cleanly so nothing remains sticky
  useEffect(() => {
    if (!calendarToast) return;
    const t = window.setTimeout(() => setCalendarToast(null), 7500);
    return () => window.clearTimeout(t);
  }, [calendarToast]);

  // Restore one unresolved machine-payment prompt when the app is opened.
  // Closing the card hides only the card; the suggestion remains in History.
  const pendingPaymentPromptShownRef = useRef(false);
  useEffect(() => {
    if (!appReady || pendingPaymentPromptShownRef.current) return;
    pendingPaymentPromptShownRef.current = true;
    // Only new, unhandled prompts may reopen. Deferred prompts stay in History.
    const pending = proactiveSuggestionsRef.current.find((item) =>
      (item.group === 'bank_transfer' || item.group === 'deposit_debt') &&
      item.status === 'pending'
    );
    if (pending) setActiveProactiveBanner(pending);
  }, [appReady]);

  useEffect(() => {
    if (!globalAlert) return;
    const t = window.setTimeout(() => setGlobalAlert(null), 9000);
    return () => window.clearTimeout(t);
  }, [globalAlert]);

  // Sync unified Assistant Switches, Lock-Screen Assistant, Pocket Detection & wake service ONLY after appReady + native hydration
  useEffect(() => {
    if (!appReady || !nativeBgHydrated) return;
    if (suppressNextNativeBgPushRef.current) {
      suppressNextNativeBgPushRef.current = false;
      return;
    }
    const bridge = getBridge();
    const wakeEnabled =
      settings.assistantEnabled &&
      !micPaused &&
      !pocketPaused &&
      Boolean(settings.backgroundAssistantEverywhere ?? settings.wakeWordEnabled);
    const pocketEnabled = Boolean(settings.pocketDetectionEnabled);

    void nativeSetAssistantSwitchConfig({
      assistantEnabled: settings.assistantEnabled,
      lockScreenEnabled: settings.lockScreenAssistantEnabled !== false,
      wakeMicEnabled: Boolean(settings.backgroundAssistantEverywhere ?? settings.wakeWordEnabled),
      micPaused,
      tingSoundEnabled: settings.tingSoundEnabled !== false,
      pocketDetectionEnabled: pocketEnabled,
      sensitivityBoost: settings.micSensitivityBoostPercent ?? 0,
      minNoiseDb: settings.noiseFilterMinDb ?? 40,
      customWakeWord: settings.customWakeWord?.trim() || 'OK trợ lý',
    }).then(() => {
      if (isNativeAndroid()) {
        void nativeGetBackgroundAssistantStatus().then((st) => {
          if (st) setNativeBgStatus(st);
        });
      }
    });

    void nativeSetPocketDetectionConfig(pocketEnabled).then((res) => {
      if (!pocketEnabled) {
        setPocketPaused(false);
      } else if (res && typeof res.inPocket === 'boolean') {
        setPocketPaused(res.inPocket);
      }
    });

    if (isNativeAndroid() && bridge) {
      if (!wakeEnabled) {
        bridge.stopNativeSpeechRecognition?.().catch(() => {});
        if (!settings.assistantEnabled || micPaused || !(settings.backgroundAssistantEverywhere ?? settings.wakeWordEnabled)) {
          bridge.dismissFloatingBubble?.().catch(() => {});
        }
        audioTaskManager.endListening();
      }
    }
  }, [
    appReady,
    nativeBgHydrated,
    micPaused,
    pocketPaused,
    settings.assistantEnabled,
    settings.wakeWordEnabled,
    settings.backgroundAssistantEverywhere,
    settings.lockScreenAssistantEnabled,
    settings.tingSoundEnabled,
    settings.pocketDetectionEnabled,
    settings.micSensitivityBoostPercent,
    settings.noiseFilterMinDb,
    settings.shakeAndPowerFallbackEnabled,
    settings.customWakeWord,
  ]);

  // Sync monitored packages to Android NotificationReaderService ONLY after appReady
  useEffect(() => {
    if (!appReady) return;
    const bridge = getBridge();
    if (!bridge?.setMonitoredPackages) return;
    const pkgs = apps
      .filter((a) => a.installed && a.selected)
      .map((a) => `${String(a.profileId || '0')}:${a.packageName}`);
    bridge.setMonitoredPackages({ packages: pkgs }).catch(() => {});
  }, [appReady, apps]);

  // Keep web/JS TTS speech rate in sync immediately
  useEffect(() => {
    setGlobalTtsSpeechRateConfig(
      settings.speechRate ?? 1.0,
      settings.shareSpeechRateWithNotifications !== false
    );
  }, [settings.speechRate, settings.shareSpeechRateWithNotifications]);

  // Sync native Android NotificationReaderService TTS config (including speechRate, custom voice/pitch & DND toggle) after hydration
  useEffect(() => {
    const ttsEnabledForNotifs =
      settings.notificationReadingEnabled !== false && (settings.notificationReadMode || 'selected') !== 'off';
    const speechRate = settings.speechRate ?? 1.0;
    const shareRate = settings.shareSpeechRateWithNotifications !== false;
    const readDuringDnd = Boolean(settings.readNotificationsDuringDnd);
    const customPitch = settings.voicePitch ?? 0;
    const nativeVoiceName = settings.nativeTtsVoiceName || '';
    const nativeTtsEngine = settings.nativeTtsEngine || '';

    setGlobalTtsMeta({
      enabled: ttsEnabledForNotifs,
      persona: settings.voicePersona,
      speechRate,
      shareSpeechRateWithNotifications: shareRate,
      readDuringDnd,
      customPitch,
      nativeVoiceName,
      nativeTtsEngine,
    });

    if (!appReady || !assistantVolumeHydrated) return;
    setGlobalAssistantVolume(settings.assistantVolume, { syncNative: false });
    void nativeSyncNotificationTtsConfig({
      enabled: ttsEnabledForNotifs,
      readMode: settings.notificationReadMode || 'selected',
      volume: settings.assistantVolume,
      persona: settings.voicePersona,
      speechRate,
      shareSpeechRateWithNotifications: shareRate,
      readDuringDnd,
      customPitch,
      nativeVoiceName,
      ttsEngine: nativeTtsEngine,
    }).catch(() => {});
  }, [
    appReady,
    assistantVolumeHydrated,
    settings.notificationReadingEnabled,
    settings.notificationReadMode,
    settings.assistantVolume,
    settings.voicePersona,
    settings.speechRate,
    settings.voicePitch,
    settings.nativeTtsVoiceName,
    settings.nativeTtsEngine,
    settings.shareSpeechRateWithNotifications,
    settings.readNotificationsDuringDnd,
  ]);

  // Quick Settings is the source of truth for the shared notification + hourly-reader switch.
  // Mirror native changes into persisted AppSettings even when the notification tab is not open.
  useEffect(() => {
    if (!appReady || !isNativeAndroid()) return;
    const bridge = getBridge();
    if (!bridge) return;
    let active = true;
    let stateHandle: { remove: () => Promise<void> } | null = null;
    const applyReaderState = (enabled: boolean) => {
      if (!active) return;
      setSettings((previous) => previous.notificationReadingEnabled === enabled
        ? previous
        : { ...previous, notificationReadingEnabled: enabled });
    };
    void bridge.getQuickSettingsFeatureStates?.().then((state) => {
      if (!active) return;
      if (state && typeof state.notificationReaderEnabled === 'boolean') {
        applyReaderState(state.notificationReaderEnabled);
      }
      // Do not push persisted React defaults to Android until the native source
      // of truth has been read; this prevents startup from overwriting a Tile tap.
      quickSettingsStateHydratedRef.current = true;
    }).catch(() => {
      // Keep native writes disabled when the source of truth could not be read.
    });
    const listenerRequest = bridge.addListener?.('quickSettingsFeatureStateChanged', (state: any) => {
      if (state && typeof state.notificationReaderEnabled === 'boolean') {
        quickSettingsStateHydratedRef.current = true;
        applyReaderState(state.notificationReaderEnabled);
      }
    });
    if (listenerRequest) {
      void listenerRequest.then((handle) => {
        if (!active) void handle.remove().catch(() => {});
        else stateHandle = handle;
      }).catch(() => {});
    }
    return () => {
      active = false;
      void stateHandle?.remove().catch(() => {});
    };
  }, [appReady]);

  // App switches and the Notification Reader Quick Settings Tile share one native
  // persisted state. Compare before writing to avoid event loops and preserve Tile changes.
  useEffect(() => {
    if (!appReady || !isNativeAndroid() || !quickSettingsStateHydratedRef.current) return;
    const bridge = getBridge();
    if (!bridge?.getQuickSettingsFeatureStates || !bridge?.setNotificationReaderEnabled) return;
    const getStates = bridge.getQuickSettingsFeatureStates.bind(bridge);
    const setReaderEnabled = bridge.setNotificationReaderEnabled.bind(bridge);
    let active = true;
    void getStates().then((state) => {
      if (!active || typeof state?.notificationReaderEnabled !== 'boolean') return;
      const desired = settings.notificationReadingEnabled !== false;
      if (state.notificationReaderEnabled !== desired) {
        return setReaderEnabled({ enabled: desired });
      }
      return undefined;
    }).catch((error) => {
      console.warn('[QuickSettings] Could not reconcile notification-reader switch:', error);
    });
    return () => { active = false; };
  }, [appReady, settings.notificationReadingEnabled]);

  // Listen to native Android lockScreenWake, deviceLockState and nativeNotification events ONLY after appReady
  useEffect(() => {
    if (!appReady) return;
    const bridge = getBridge();
    if (!bridge?.addListener) return;
    let wakeHandle: { remove: () => Promise<void> } | null = null;
    let voiceCmdHandle: { remove: () => Promise<void> } | null = null;
    let nativeAssistantReplyHandle: { remove: () => Promise<void> } | null = null;
    let bubbleStateHandle: { remove: () => Promise<void> } | null = null;
    let permsHandle: { remove: () => Promise<void> } | null = null;
    let lockStateHandle: { remove: () => Promise<void> } | null = null;
    let notifHandle: { remove: () => Promise<void> } | null = null;
    let paymentAlertActionHandle: { remove: () => Promise<void> } | null = null;
    let pocketHandle: { remove: () => Promise<void> } | null = null;
    let mediaSessionHandle: { remove: () => Promise<void> } | null = null;
    const recentSigMap = new Map<string, number>();

    const applyNativeBgState = (
      st: BackgroundAssistantStatusSnapshot | null,
      allowOverwriteUiSettings: boolean
    ) => {
      if (!st) return;
      setNativeBgStatus(st);
      if (!allowOverwriteUiSettings) return;
      const cur = settingsRef.current;
      const curBg = Boolean(cur.backgroundAssistantEverywhere ?? cur.wakeWordEnabled);
      const nextBg = Boolean(st.enabled);
      const nextMicPerm = Boolean(st.micPermissionGranted);
      const nextMicPaused = Boolean(st.micPaused);
      if (
        curBg !== nextBg ||
        Boolean(cur.permissions?.microphone) !== nextMicPerm ||
        micPausedRef.current !== nextMicPaused
      ) {
        suppressNextNativeBgPushRef.current = true;
        setMicPaused(nextMicPaused);
        setSettings((prev) => ({
          ...prev,
          backgroundAssistantEverywhere: nextBg,
          wakeWordEnabled: nextBg,
          permissions: {
            ...prev.permissions,
            microphone: nextMicPerm,
          },
        }));
      }
    };

    void nativeGetBackgroundAssistantStatus()
      .then((st) => {
        applyNativeBgState(st, true);
      })
      .finally(() => {
        setNativeBgHydrated(true);
      });

    void nativeGetAdaptiveVoiceDiagnostics().then((diag) => {
      if (diag) setAdaptiveVoiceDiagnostics(diag);
    });

    const unsubBgState = addAssistantBackgroundStateListener((st) => {
      const reason = String(st.reason || '');
      const fromNative =
        reason.startsWith('quick_tile') ||
        reason.includes('resume') ||
        reason.includes('permission') ||
        reason.includes('wake_word_service');
      applyNativeBgState(st, fromNative);
      void nativeGetAdaptiveVoiceDiagnostics().then((diag) => {
        if (diag) setAdaptiveVoiceDiagnostics(diag);
      });
    });

    const syncRealPermissionsFromNative = () => {
      void bridge.getPermissionStatuses?.()
        .then((st) => {
          if (!st) return;
          setSettings((prev) => ({
            ...prev,
            permissions: {
              ...prev.permissions,
              notifications: Boolean(st.notifications),
              notificationListener: Boolean(st.notificationListener),
              postNotifications: Boolean(st.postNotifications),
              microphone: Boolean(st.microphone),
              background247: Boolean(st.background247),
              batteryUnrestricted: Boolean(st.batteryUnrestricted),
              lockScreen: Boolean(st.lockScreen),
              overlay: Boolean(st.overlay),
              gps: Boolean(st.gps),
              installedApps: Boolean(st.installedApps),
              contactsAndSms: Boolean(st.contactsAndSms),
            },
          }));
        })
        .catch(() => {});
    };
    syncRealPermissionsFromNative();

    void bridge.isDeviceLocked?.()
      .then((res) => {
        if (typeof res?.locked === 'boolean') {
          setIsScreenLocked(res.locked);
        }
      })
      .catch(() => {});

    if (settingsRef.current.pocketDetectionEnabled) {
      void nativeGetPocketDetectionState().then((st) => {
        if (typeof st?.inPocket === 'boolean') {
          setPocketPaused(st.inPocket);
        }
      });
    }

    void nativeGetRecentNativeNotifications().then((recent) => {
      if (!recent || recent.length === 0) return;
      setNotificationLogs((prev) => {
        const seenIds = new Set(prev.map((p) => p.id));
        const additions: NotificationLogEntry[] = recent
          .filter((r) => r.logLine && !seenIds.has(r.uniqueKey))
          .map((r) => ({
            id: r.uniqueKey || `log-${r.timestamp}`,
            appName: r.appName,
            content: `${r.sender}: ${r.message}`,
            time: new Date(r.timestamp).toLocaleTimeString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
            logLine: r.logLine,
            timestampMs: r.timestamp,
            packageName: r.packageName,
            profileId: r.profileId,
            sender: r.sender,
            message: r.message,
            source: 'native' as const,
            assistantWorkEligible: true,
            assistantWorkScanned: false,
            assistantWorkBackgroundHandled: Boolean(r.assistantWorkBackgroundHandled),
            dndSuppressedAtArrival: Boolean(r.dndSuppressedAtArrival),
          }));
        return [...additions, ...safeArray<NotificationLogEntry>(prev)].slice(0, 60);
      });
    });

    bridge
      .addListener('lockScreenWake', (payload) => {
        const locked = Boolean(payload?.isLocked || payload?.locked);
        setIsScreenLocked(locked);
        const s = settingsRef.current;
        const wakeSwitchOn = Boolean(s.backgroundAssistantEverywhere ?? s.wakeWordEnabled);
        const allowWakeNow =
          s.assistantEnabled &&
          wakeSwitchOn &&
          !micPausedRef.current &&
          !pocketPausedRef.current &&
          (!locked || s.lockScreenAssistantEnabled !== false);
        if (payload?.wakeWordDetected && allowWakeNow) {
          if (!locked) handleSelectTab('assistant');
          // FloatingBubbleService already owns this wake session and recognizer.
          // The Web layer only navigates; it must not start a second microphone session.
        }
      })
      .then((h) => {
        wakeHandle = h;
      })
      .catch(() => {});

    bridge
      .addListener('nativeAssistantLocalReply', (payload) => {
        const userText = typeof payload?.userText === 'string' ? payload.userText.trim() : '';
        const replyText = typeof payload?.replyText === 'string' ? payload.replyText.trim() : '';
        if (!userText || !replyText) return;
        const sessionId = Number(payload?.sessionId || 0);
        if (sessionId > 0) {
          nativeAcknowledgeVoiceCommand(sessionId);
          setActiveNativeBubbleSession(sessionId);
        }
        const timestamp = new Date().toISOString();
        const messageId = Date.now();
        setMessages((previous) => [
          ...previous,
          {
            id: `msg-${messageId}-native-user`,
            role: 'user',
            text: userText,
            timestamp,
          },
          {
            id: `msg-${messageId}-native-reply`,
            role: 'assistant',
            text: replyText,
            timestamp,
            actionSummary: 'Trả lời trực tiếp từ Trợ lý Native',
          },
        ]);
        const currentSettings = settingsRef.current;
        if (currentSettings.assistantReadAloud && currentSettings.assistantEnabled) {
          speakVietnamese(replyText, {
            volume: currentSettings.assistantVolume,
            persona: currentSettings.voicePersona,
            enabled: true,
            interrupt: false,
            channel: 'assistant',
          });
        } else if (sessionId > 0) {
          nativeUpdateFloatingBubbleState('idle', '', sessionId);
          setActiveNativeBubbleSession(null);
        }
      })
      .then((h) => {
        nativeAssistantReplyHandle = h;
      })
      .catch(() => {});

    bridge
      .addListener('nativeVoiceCommand', (payload) => {
        const cmd = typeof payload?.text === 'string' ? payload.text.trim() : '';
        const sessionId = Number(payload?.sessionId || 0);
        const locked = Boolean(payload?.isLocked);
        if (!cmd) return;
        if (!locked) handleSelectTab('assistant');
        if (sessionId > 0) {
          nativeAcknowledgeVoiceCommand(sessionId);
          setActiveNativeBubbleSession(sessionId);
          nativeUpdateFloatingBubbleState('thinking', locked ? 'Đang xử lý lệnh...' : String(cmd || '').slice(0, 78), sessionId);
        }
        setIsScreenLocked(locked);
        // The Native engine owns supported foreground queries; this event only
        // acknowledges the microphone session and updates the existing bubble UI.
        if (payload?.nativeProcessing === true) return;

        if (locked) {
          // Route the requested device controls and non-sending UI actions to the
          // existing assistant handler. Android keeps its own keyguard / consent
          // controls in place; this does not send SMS or place calls automatically.
          const lockScreenIntent = detectLocalIntent(cmd, []);
          const canRunWhileLocked =
            lockScreenIntent?.kind === 'device_control' ||
            lockScreenIntent?.kind === 'open_app' ||
            lockScreenIntent?.kind === 'send_message';
          if (canRunWhileLocked) {
            setPendingAssistantCommand(cmd);
            setActiveTab('assistant');
            return;
          }

          if (isSafeLockScreenMusicCommand(cmd)) {
            setPendingAssistantCommand(cmd);
            setActiveTab('assistant');
            return;
          }

          if (isSensitiveBusinessQuery(cmd)) {
            speakVietnamese(
              'Để xem hoặc thay đổi đơn hàng, khách hàng, tin nhắn hay tiền bạc, anh mở khóa màn hình trước giúp em nhé.',
              {
                volume: settings.assistantVolume,
                persona: settings.voicePersona,
                enabled: settings.assistantEnabled,
                interrupt: true,
                channel: 'assistant',
              },
            );
            return;
          }

          // Keep the business-data shield in place, but do not turn it into a
          // blanket command blocker. Safe requests (web search, media, weather,
          // general questions and other assistant tasks) must reach the existing
          // TabAssistant engine while keyguard remains active.
          setPendingAssistantCommand(cmd);
          setActiveTab('assistant');
          return;
        }

        if (proactiveReplyHandlerRef.current?.(cmd)) return;

        // Route directly into TabAssistant's live AI engine (Gemini, orders, calendar, maps, media)
        setPendingAssistantCommand(cmd);
        setActiveTab('assistant');
      })
      .then((h) => {
        voiceCmdHandle = h;
      })
      .catch(() => {});

    bridge
      .addListener('floatingBubbleState', (payload) => {
        const st = String(payload?.state || '').toLowerCase();
        window.dispatchEvent(new CustomEvent('vl-assistant-nav-listening-state', {
          detail: { listening: st === 'listening' },
        }));
        if (st === 'overlay_permission_required') {
          showCapsuleNotice({
            severity: 'warning',
            title: 'Cần quyền bong bóng nổi',
            message: 'Hãy cấp quyền "Hiển thị trên ứng dụng khác" để bong bóng Vĩ Lương nổi khi đang ở ứng dụng khác.',
            actions: [
              {
                label: 'Mở cài đặt',
                primary: true,
                onClick: () => {
                  void bridge.requestOverlayPermission?.().catch(() => {});
                },
              },
            ],
          });
        } else if (st === 'idle') {
          setActiveNativeBubbleSession(null);
        }
      })
      .then((h) => {
        bubbleStateHandle = h;
      })
      .catch(() => {});

    bridge
      .addListener('permissionsMayHaveChanged', () => {
        syncRealPermissionsFromNative();
      })
      .then((h) => {
        permsHandle = h;
      })
      .catch(() => {});

    bridge
      .addListener('deviceLockState', (payload) => {
        const locked = Boolean(payload?.isLocked || payload?.locked);
        setIsScreenLocked(locked);
      })
      .then((h) => {
        lockStateHandle = h;
      })
      .catch(() => {});

    bridge
      .addListener('machinePaymentAlertAction', (payload) => {
        machinePaymentAlertActionHandlerRef.current(
          payload && typeof payload === 'object' ? payload as Record<string, unknown> : {}
        );
      })
      .then((h) => {
        paymentAlertActionHandle = h;
      })
      .catch(() => {});

    bridge
      .addListener('nativeNotification', (payload) => {
        const packageName = String(payload?.packageName || '').trim();
        const profileId = String(payload?.profileId || '0');
        const appName = String(payload?.appName || packageName || 'Thông báo').trim();
        const sender = String(payload?.sender || 'Thông báo mới').trim();
        const message = String(payload?.message || '').trim();
        if (!packageName || !message) return;

        const now = Date.now();
        const postTime = Number(payload?.postTime || now);
        const notifId = String(payload?.notifId ?? 0);
        const uniqueSig = `${profileId}:${packageName}|${notifId}|${sender}|${message}`;

        // Evict entries older than 3 seconds so repeated messages are always re-read
        for (const [k, ts] of recentSigMap.entries()) {
          if (now - ts > 3000) recentSigMap.delete(k);
        }
        const prevTs = recentSigMap.get(uniqueSig);
        if (prevTs && now - prevTs < 3000) return;
        recentSigMap.set(uniqueSig, now);

        handleIncomingNotificationRef.current(
          {
            id: String(payload?.uniqueKey || `notif-${profileId}-${packageName}-${notifId}-${postTime}`),
            profileId,
            packageName,
            appName,
            sender,
            message,
            timestamp: new Date(now).toISOString(),
            readAloud: true,
          },
          {
            source: 'native',
            // Native NotificationReaderService is the sole TTS owner for system notifications.
            // WebView receives this event for History only, even when Native suppresses speech.
            skipJsTts: true,
            assistantWorkEligible: payload?.assistantWorkOverlayShown !== true,
            logLine: typeof payload?.logLine === 'string' ? payload.logLine : undefined,
          }
        );
      })
      .then((h) => {
        notifHandle = h;
      })
      .catch(() => {});

    bridge
      .addListener('pocketStateChanged', (payload) => {
        const inPocket = Boolean(payload?.inPocket);
        setPocketPaused(inPocket);
        if (inPocket) {
          audioTaskManager.endListening();
          void bridge.stopNativeSpeechRecognition?.().catch(() => {});
        }
      })
      .then((h) => {
        pocketHandle = h;
      })
      .catch(() => {});

    bridge
      .addListener('mediaSessionAction', (payload) => {
        const rawAction = String(payload?.action || '').trim().toLowerCase();
        // Android MediaSession/notification callbacks historically emit "prev"
        // and "close", while the JS store uses "previous" and "stop".
        // Normalize at the bridge boundary so every System UI surface controls
        // the same active in-app channel.
        const action =
          rawAction === 'prev' ? 'previous'
            : rawAction === 'close' ? 'stop'
              : rawAction;
        if (
          action === 'play' ||
          action === 'pause' ||
          action === 'next' ||
          action === 'previous' ||
          action === 'stop' ||
          action === 'seek'
        ) {
          handleNativeMediaSessionAction(
            action,
            typeof payload?.positionMs === 'number' ? payload.positionMs : undefined,
            payload?.channel === 'video' || payload?.channel === 'music' ? payload.channel : undefined
          );
        }
      })
      .then((h) => {
        mediaSessionHandle = h;
      })
      .catch(() => {});

    return () => {
      unsubBgState();
      wakeHandle?.remove().catch(() => {});
      voiceCmdHandle?.remove().catch(() => {});
      nativeAssistantReplyHandle?.remove().catch(() => {});
      bubbleStateHandle?.remove().catch(() => {});
      permsHandle?.remove().catch(() => {});
      lockStateHandle?.remove().catch(() => {});
      notifHandle?.remove().catch(() => {});
      paymentAlertActionHandle?.remove().catch(() => {});
      pocketHandle?.remove().catch(() => {});
      mediaSessionHandle?.remove().catch(() => {});
    };
  }, [appReady]);

  // First-launch 3-step Lock-Screen permissions guide (after appReady & login prompt closes)
  useEffect(() => {
    if (!appReady || settings.lockScreenPermissionsDone || loginRestoreModal) return;
    const t = window.setTimeout(() => {
      setShowLockPermissionsModal(true);
    }, 1100);
    return () => window.clearTimeout(t);
  }, [appReady, settings.lockScreenPermissionsDone, loginRestoreModal]);

  const requestUnlockFromLockScreen = async (): Promise<boolean> => {
    const bridge = getBridge();
    if (isNativeAndroid()) {
      if (!bridge?.requestBiometricUnlockForOrders) return false;
      try {
        const res = await bridge.requestBiometricUnlockForOrders();
        if (res?.unlocked) {
          setIsScreenLocked(false);
          return true;
        }
      } catch {
        return false;
      }
      // Strictly never bypass Android OS PIN / Fingerprint / Face lock with a JS prompt.
      return false;
    }
    return new Promise<boolean>((resolve) => {
      unlockResolverRef.current = resolve;
      setPinInput('');
      setShowPinUnlockPrompt(true);
    });
  };

  const speak = (
    text: string,
    overridePersona?: AppSettings['voicePersona'],
    onEnd?: () => void,
    isAlert?: boolean
  ) => {
    speakVietnamese(text, {
      volume: settings.assistantVolume,
      persona: overridePersona || settings.voicePersona,
      enabled: settings.assistantEnabled,
      isAlert,
      onEnd,
    });
  };

  const speakUrgent = (text: string) => {
    speakVietnamese(text, {
      volume: settings.assistantVolume,
      persona: settings.voicePersona,
      enabled: settings.assistantEnabled,
      isAlert: true,
    });
  };

  const speakAction = (text: string) => {
    if (!settings.actionVoiceFeedback || settings.buttonVoicePromptsEnabled === false) return;
    speak(text);
  };

  const handleGlobalAlertAction = async (actionId: string) => {
    if (actionId === 'open_key_settings') {
      setOpenKeyGuideTrigger((v) => v + 1);
      setActiveTab('settings');
      setGlobalAlert(null);
    } else if (actionId === 'use_offline') {
      setGlobalAlert(null);
      showCapsuleNotice({ severity: 'info', title: 'Chế độ ngoại tuyến', message: 'Dữ liệu đơn hàng sẽ tiếp tục lưu trên thiết bị.' });
    } else if (actionId === 'grant_mic') {
      const micRes = await getBridge()?.requestMicrophonePermission?.().catch(() => null);
      const ok = isNativeAndroid() ? Boolean(micRes?.granted) : await requestAecMicrophone();
      setGlobalAlert(null);
      if (ok) speakAction('Đã cấp quyền Micro thành công.');
    } else if (actionId === 'grant_notif') {
      const bridge = getBridge();
      if (bridge) {
        await bridge.requestPostNotificationsPermission?.().catch(() => {});
        await bridge.requestNotificationAccess().catch(() => {});
      } else {
        try {
          if (typeof Notification !== 'undefined') await Notification.requestPermission();
        } catch { /* Ignore unsupported browser permission prompt. */ }
      }
      setActiveTab('notifications');
      setGlobalAlert(null);
    } else if (actionId === 'go_customers') {
      handleSelectTab('customers');
      setGlobalAlert(null);
    } else {
      setGlobalAlert(null);
    }
  };

  const showGlobalAlertInCapsule = (alert: GlobalErrorAlert) => {
    setGlobalAlert(alert);
    showCapsuleNotice({
      severity: alert.severity,
      title: alert.title,
      message: alert.message,
      details: alert.message,
      actions: (alert.actions || []).map((action) => ({
        label: action.label,
        primary: action.primary,
        onClick: () => { void handleGlobalAlertAction(action.actionId); },
      })),
    });
  };

  const reportAppError = (kind: GlobalErrorAlert['kind'], customMsg?: string) => {
    if (kind === 'ai_error' || kind === 'api_key_expired') {
      const msg =
        customMsg ||
        'API Key AI không hợp lệ, chưa cấu hình hoặc hết hạn mức. Thiết bị vẫn có Internet bình thường.';
      const apiKeyIssue = kind === 'api_key_expired' || /api.?key|chưa cấu hình/i.test(msg);
      showCapsuleNotice({
        severity: 'warning',
        title: apiKeyIssue ? (kind === 'api_key_expired' ? 'API Key cần kiểm tra' : 'Chưa cấu hình API Key') : 'Lỗi kết nối AI',
        message: apiKeyIssue ? 'Mở Cài đặt để kiểm tra API Key.' : 'Kết nối AI chưa sẵn sàng. Anh thử lại sau.',
        showDiagnosticsButton: true,
        actions: [
          {
            label: 'Mở Cài đặt',
            primary: true,
            onClick: () => handleSelectTab('settings'),
          },
        ],
      });
      return;
    }

    if (kind === 'wifi_offline') {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Ngoại tuyến',
        message: 'Chưa kết nối được Internet. Đơn hàng vẫn được lưu trên máy.',
      });
      return;
    }

    if (kind === 'mic_permission') {
      const msg = customMsg || 'Chưa cấp quyền Micro. Anh mở quyền Micro trong Cài đặt nhé.';
      recordErrorHistory({
        severity: 'error',
        title: 'Chưa cấp quyền Micro',
        message: msg,
        source: 'microphone',
      });
      showCapsuleNotice({
        severity: 'warning',
        title: 'Chưa cấp quyền Micro',
        message: 'Mở quyền Micro trong Cài đặt để dùng trợ lý giọng nói.',
        actions: [
          { label: 'Cấp quyền Mic', primary: true, onClick: () => { void handleGlobalAlertAction('grant_mic'); } },
        ],
      });
      return;
    }

    if (kind === 'notif_permission') {
      const msg =
        customMsg || 'Chưa bật quyền Đọc thông báo. Anh mở quyền trong Cài đặt nhé.';
      recordErrorHistory({
        severity: 'error',
        title: 'Chưa bật quyền Đọc thông báo',
        message: msg,
        source: 'notifications',
      });
      showCapsuleNotice({
        severity: 'warning',
        title: 'Chưa bật quyền Đọc thông báo',
        message: 'Bật quyền truy cập thông báo để đọc Zalo và ngân hàng.',
        actions: [
          { label: 'Mở quyền', primary: true, onClick: () => { void handleGlobalAlertAction('grant_notif'); } },
        ],
      });
    }
  };

  // Network Monitor using @capacitor/network ONLY after appReady (never emit false 'wifi_weak')
  useEffect(() => {
    if (!appReady) return;
    let mounted = true;
    let netHandle: { remove: () => Promise<void> } | null = null;
    let appStateHandle: { remove: () => Promise<void> } | null = null;
    let verificationSequence = 0;
    let initialStateApplied = false;

    const applyConnectedState = (reportedConnected: boolean) => {
      const sequence = ++verificationSequence;
      void (async () => {
        // Ignore transient disconnected events while Android is switching
        // between Wi-Fi and cellular. Verify Internet before declaring Offline.
        if (!reportedConnected) await new Promise((resolve) => window.setTimeout(resolve, 900));
        // Always verify actual Internet reachability. The Capacitor transport
        // flag can be true on a captive/no-Internet Wi-Fi network and false on
        // some HONOR WebView handovers; it is only a trigger, not the verdict.
        const connected = await isNetworkConnected();
        if (!mounted || sequence !== verificationSequence) return;
        const nextState: 'online' | 'offline' = connected ? 'online' : 'offline';
        const prev = prevNetworkRef.current;
        if (nextState === prev) {
          initialStateApplied = true;
          return;
        }
        prevNetworkRef.current = nextState;
        setNetworkStatus(nextState);
        const isInitialDetection = !initialStateApplied;
        initialStateApplied = true;

        if (nextState === 'offline') {
          if (isInitialDetection) {
            showCapsuleNotice({
              severity: 'warning',
              title: 'Ngoại tuyến',
              message: 'Chưa xác minh được Internet sau nhiều lần kiểm tra. Dữ liệu vẫn lưu trên máy.',
            });
            return;
          }
          void probeOnlineAiConnectivity({ forceLiveTest: false });
          reportAppError('wifi_offline');
        } else if (nextState === 'online' && prev === 'offline') {
        void probeOnlineAiConnectivity({ forceLiveTest: true, resetCooldown: true });
        if (settingsRef.current.calendarWarrantySync) {
          void flushPendingCalendarReminders();
        }
        const queuedCount = pendingSyncRef.current.length;
        if (queuedCount > 0) {
          setPendingSyncOrders([]);
          setSettings((s) => ({ ...s, lastSyncedAt: new Date().toISOString() }));
          if (getGoogleAccessToken()) {
            void runSmartBackup({ uploadToDrive: true, triggerFileDownload: false }).catch(() => {});
          }
          const msg = `Đã có mạng. ${queuedCount} đơn đang được đồng bộ.`;
          showCapsuleNotice({
            severity: 'success',
            title: 'Đã kết nối lại',
            message: msg,
          });
        } else {
          const msg = 'Internet đã kết nối lại. Chế độ Online sẵn sàng.';
          showCapsuleNotice({
            severity: 'success',
            title: 'Đã có mạng trở lại',
            message: msg,
          });
        }
        }
      })();
    };

    try {
      void Network.getStatus()
        .then((st) => applyConnectedState(Boolean(st.connected)))
        .catch(() => applyConnectedState(false));

      void Network.addListener('networkStatusChange', (st) => {
        applyConnectedState(Boolean(st.connected));
      })
        .then((h) => {
          netHandle = h;
        })
        .catch(() => {});

      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        // App resume is only a network probe trigger. Do not replay the hourly
        // voice announcement missed while Android had suspended the WebView.
        if (isActive) {
          lastHourAnnouncedRef.current = new Date().getHours();
          applyConnectedState(true);
        }
      }).then((h) => {
        appStateHandle = h;
      }).catch(() => {});
    } catch {
      // Safe offline fallback
    }

    const onOnline = () => applyConnectedState(true);
    const onOffline = () => applyConnectedState(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      mounted = false;
      void netHandle?.remove().catch(() => {});
      void appStateHandle?.remove().catch(() => {});
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [appReady, settings.assistantEnabled, settings.assistantVolume, settings.voicePersona]);

  // Part 2: Habit Delivery Hour Reminder (e.g. 9h morning reminder when pending orders exist)
  useEffect(() => {
    if (habitDeliveryCheckedRef.current) return;
    if (!learnedHabits.topDeliveryHour) return;
    const nowHour = new Date().getHours();
    const targetHour = learnedHabits.topDeliveryHour.hour;
    if (Math.abs(nowHour - targetHour) > 1) return;

    const todayStr = new Date().toISOString().slice(0, 10);
    const pendingToday = orders.filter(
      (o) => o.deliveryDate === todayStr || o.remainingAmount > 0
    ).length;
    if (pendingToday <= 0) return;

    habitDeliveryCheckedRef.current = true;
    const timer = window.setTimeout(() => {
      const msg = `Anh hay giao hàng giờ này, hôm nay có ${pendingToday} đơn cần giao`;
      if (!globalAlert) {
        showGlobalAlertInCapsule({
          id: `habit-${Date.now()}`,
          kind: 'habit_reminder',
          severity: 'info',
          title: `💡 Nhắc thói quen giao hàng (${targetHour}h)`,
          message: msg,
          actions: [{ label: 'Xem khách & đơn', actionId: 'go_customers', primary: true }],
        });
      }
    }, 4500);

    return () => window.clearTimeout(timer);
  }, [learnedHabits.topDeliveryHour, orders.length]);

  // Part 1: First-Launch Google Sign-In Prompt + Auth State Listener ONLY after appReady (never crash if google-services.json missing)
  useEffect(() => {
    if (!appReady) return;
    let unsub = () => {};
    let openTimer: number | null = null;
    const cancelLoginPrompt = () => {
      if (openTimer !== null) {
        window.clearTimeout(openTimer);
        openTimer = null;
      }
    };
    void initFirebaseConfig().catch(() => {});
    try {
      unsub = initGoogleAuth(
        (userProfile, token) => {
          // A restored native Firebase identity always wins over the onboarding timer.
          cancelLoginPrompt();
          const profile = profileFromFirebaseUser(userProfile);
          setGoogleProfile(profile);
          setGoogleAccessReady(Boolean(token));
          if (token && settings.calendarWarrantySync) {
            void flushPendingCalendarReminders();
          }
        },
        () => {
          setGoogleAccessReady(Boolean(getGoogleAccessToken()));
          // Start the login prompt grace period only after initGoogleAuth has
          // completed its first native account check; listener registration follows.
          cancelLoginPrompt();
          openTimer = window.setTimeout(() => {
            openTimer = null;
            if (!getSavedGoogleProfile() && !sessionStorage.getItem('vl_login_deferred_session')) {
              setLoginRestoreModal({ step: 'login' });
            }
          }, 6000);
        }
      );
    } catch {
      // Allow running offline seamlessly if Firebase init is skipped/unconfigured
    }

    return () => {
      try {
        unsub();
      } catch {
        // Ignore
      }
      cancelLoginPrompt();
    };
  }, [appReady]);

  const handleApplyFullRestoreSnapshot = (
    data:
      | LocalDatabaseSnapshot
      | {
          orders?: Order[];
          customers?: Customer[];
          inventory?: InventoryItem[];
          settings?: Partial<AppSettings>;
        }
  ) => {
    const full = data as Partial<LocalDatabaseSnapshot>;
    // Native Settings restore may be partial and does not call overwriteLocalDatabase().
    // Apply user metadata here too so cleared habits and custom categories do not remain stale.
    const clearedHabitKeys = Array.isArray(full.clearedHabitKeys)
      ? restoreClearedHabitKeys(full.clearedHabitKeys)
      : getClearedHabitKeys();
    if (full.classification) saveClassificationConfig(full.classification);
    const restoredOrders = Array.isArray(full.orders) ? normalizeOrderRecords(full.orders) : null;
    const restoredCustomers = Array.isArray(full.customers) ? normalizeCustomerRecords(full.customers) : null;
    const restoredInventory = Array.isArray(full.inventory) ? normalizeInventoryRecords(full.inventory) : null;
    if (restoredOrders) setOrders(restoredOrders);
    if (restoredCustomers) setCustomers(restoredCustomers);
    if (restoredInventory) setInventory(restoredInventory);
    const restoredSettings = full.settings
      ? sanitizeBackupSettings(full.settings as Partial<AppSettings>)
      : undefined;
    if (restoredSettings) {
      setSettings((prev) => ({ ...prev, ...restoredSettings }));
      if (typeof restoredSettings.assistantVolume === 'number' && Number.isFinite(restoredSettings.assistantVolume)) {
        setGlobalAssistantVolume(restoredSettings.assistantVolume);
      }
    }
    if (full.savedBank) setSavedBank(full.savedBank);
    if (Array.isArray(full.monitoredApps)) setApps(full.monitoredApps);
    if (Array.isArray(full.notifications)) setNotifications(full.notifications);
    if (Array.isArray(full.notificationLogs)) {
      const restoredLogs = pruneNotificationLogs(
        full.notificationLogs.map((entry) => ({
          ...entry,
          assistantWorkEligible: false,
          assistantWorkScanned: true,
        })),
        settings.historyRetentionMonths ?? 3
      );
      restoredLogs.forEach((entry) => assistantWorkScannedHistoryIdsRef.current.add(entry.id));
      setNotificationLogs(restoredLogs);
    }
    if (Array.isArray(full.proactiveSuggestions)) {
      setProactiveSuggestions(full.proactiveSuggestions);
    }
    if (Array.isArray(full.chatMessages)) setMessages(full.chatMessages);

    const nextOrders = restoredOrders ?? normalizeOrderRecords(orders);
    const nextCustomers = restoredCustomers ?? normalizeCustomerRecords(customers);
    const baseReminders = Array.isArray(full.calendarReminders)
      ? full.calendarReminders
      : calendarRemindersRef.current;
    setCalendarReminders(syncCalendarRemindersWithOrders(nextOrders, baseReminders));
    if (full.learnedHabits) {
      setLearnedHabits(applyClearedHabitKeysToSnapshot(full.learnedHabits, clearedHabitKeys));
    } else {
      setLearnedHabits(computeAndSaveHabits(nextOrders, nextCustomers));
    }
    dispatchActionTtsEvent('update', {
      entity: 'dữ liệu khôi phục',
      message: 'Đã khôi phục và cập nhật dữ liệu thành công',
    });
  };

  const handleRestoreBackupFromSettings = async (
    data: LocalDatabaseSnapshot | {
      orders?: Order[];
      customers?: Customer[];
      inventory?: InventoryItem[];
      settings?: Partial<AppSettings>;
    }
  ) => {
    const snapshot = data as Partial<LocalDatabaseSnapshot>;
    const uid = String(googleProfile?.uid || '').trim();
    const localDeleted = readBusinessDeletionMarkers(uid);
    let baseOrders: unknown = ordersRef.current;
    let baseCustomers: unknown = customersRef.current;
    let baseInventory: unknown = inventoryRef.current;
    let roomDeleted = {
      orders: [] as string[],
      customers: [] as string[],
      inventory: [] as string[],
    };

    if (isNativeAndroid() && uid) {
      const room = await nativeReadBusinessRecordsFromRoom(uid);
      if (!room?.records) {
        throw new Error('Không đọc được Room Native trước khi khôi phục; dữ liệu hiện tại được giữ nguyên.');
      }
      baseOrders = room.records.vl_orders;
      baseCustomers = room.records.vl_customers;
      baseInventory = room.records.vl_inventory;
      roomDeleted = {
        orders: room.businessDeletedIds?.orders || [],
        customers: room.businessDeletedIds?.customers || [],
        inventory: room.businessDeletedIds?.inventory || [],
      };
    }

    const deleted = {
      orders: new Set([...roomDeleted.orders, ...localDeleted.orders]),
      customers: new Set([...roomDeleted.customers, ...localDeleted.customers]),
      inventory: new Set([...roomDeleted.inventory, ...localDeleted.inventory]),
    };
    const keepNotDeleted = <T extends { id?: string }>(rows: unknown, deletedIds: Set<string>): T[] =>
      safeArray<unknown>(rows).filter((candidate) =>
        candidate !== null
        && typeof candidate === 'object'
        && !Array.isArray(candidate)
        && !deletedIds.has(String((candidate as T).id || ''))
      ) as T[];

    // Explicitly supplied backup arrays supersede tombstones. Categories omitted
    // by a partial restore retain their current Room/local rows minus pending deletes.
    let nextOrders = normalizeOrderRecords(Array.isArray(snapshot.orders)
      ? snapshot.orders
      : keepNotDeleted<Order>(baseOrders, deleted.orders));
    let nextCustomers = normalizeCustomerRecords(Array.isArray(snapshot.customers)
      ? snapshot.customers
      : keepNotDeleted<Customer>(baseCustomers, deleted.customers));
    let nextInventory = normalizeInventoryRecords(Array.isArray(snapshot.inventory)
      ? snapshot.inventory
      : keepNotDeleted<InventoryItem>(baseInventory, deleted.inventory));

    // User-confirmed restore is authoritative. Read the committed Room versions
    // back before publishing them to React so the next edit carries the right base.
    if (isNativeAndroid() && uid) {
      const synced = await nativeSyncBusinessRecordsToRoom(uid, {
        vl_orders: nextOrders,
        vl_customers: nextCustomers,
        vl_inventory: nextInventory,
      }, true);
      if (!synced) {
        throw new Error('Không thể đồng bộ bản khôi phục vào Room Native; chưa áp dụng dữ liệu.');
      }
      const committedRoom = await nativeReadBusinessRecordsFromRoom(uid);
      if (!committedRoom?.records) {
        throw new Error('Room đã nhận bản khôi phục nhưng chưa đọc lại được để xác minh phiên bản.');
      }
      nextOrders = normalizeOrderRecords(committedRoom.records.vl_orders);
      nextCustomers = normalizeCustomerRecords(committedRoom.records.vl_customers);
      nextInventory = normalizeInventoryRecords(committedRoom.records.vl_inventory);
      nativeBusinessBaselineRef.current = {
        uid,
        orders: nextOrders,
        customers: nextCustomers,
        inventory: nextInventory,
      };
    }

    const mergedSnapshot = {
      ...snapshot,
      orders: nextOrders,
      customers: nextCustomers,
      inventory: nextInventory,
    } as LocalDatabaseSnapshot;
    if (
      Array.isArray(snapshot.orders)
      && Array.isArray(snapshot.customers)
      && Array.isArray(snapshot.inventory)
    ) {
      overwriteLocalDatabase(mergedSnapshot);
    } else {
      localStorage.setItem('vl_orders', JSON.stringify(nextOrders));
      localStorage.setItem('vl_customers', JSON.stringify(nextCustomers));
      localStorage.setItem('vl_inventory', JSON.stringify(nextInventory));
    }

    if (!clearBusinessDeletionMarkers(uid)) {
      throw new Error('Đã ghi dữ liệu nhưng chưa xóa được dấu xóa cục bộ. Hãy khôi phục lại để hoàn tất.');
    }

    handleApplyFullRestoreSnapshot(mergedSnapshot);
    setOrders(nextOrders);
    setCustomers(nextCustomers);
    setInventory(nextInventory);
    if (!isNativeAndroid() || !uid) {
      nativeBusinessBaselineRef.current = null;
    }
  };

  useEffect(() => {
    const publishDriveResult = (message: string, files?: Array<{ id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string }>) => {
      try {
        if (files) localStorage.setItem('vl_native_settings_drive_files', JSON.stringify(files));
        localStorage.setItem('vl_native_settings_drive_result', JSON.stringify({
          message,
          updatedAt: new Date().toISOString(),
        }));
      } catch {}
    };
    const handleNativeDriveAction = (event: Event) => {
      const detail = (event as CustomEvent<{ action?: string; fileId?: string }>).detail;
      const action = String(detail?.action || '');
      const fileId = String(detail?.fileId || '').trim();
      void (async () => {
        if (action === 'list') {
          const result = await listDriveBackups(DEFAULT_DRIVE_FOLDER_NAME);
          publishDriveResult('Đã tải ' + result.files.length + ' bản sao từ Google Drive.', result.files);
          return;
        }
        if (action === 'restore') {
          if (!fileId || fileId.length > 300) throw new Error('Mã file sao lưu không hợp lệ.');
          const snapshot = await fetchDriveBackupPayload(fileId);
          await handleRestoreBackupFromSettings(snapshot);
          const result = await listDriveBackups(DEFAULT_DRIVE_FOLDER_NAME);
          publishDriveResult(
            'Đã khôi phục: ' + snapshot.orders.length + ' đơn, ' + snapshot.customers.length + ' khách, ' + snapshot.inventory.length + ' máy.',
            result.files
          );
          return;
        }
        if (action === 'delete') {
          if (!fileId || fileId.length > 300) throw new Error('Mã file sao lưu không hợp lệ.');
          await deleteDriveBackup(fileId);
          const result = await listDriveBackups(DEFAULT_DRIVE_FOLDER_NAME);
          publishDriveResult('Đã xóa bản sao khỏi Google Drive.', result.files);
          return;
        }
        throw new Error('Thao tác Google Drive không hợp lệ.');
      })().catch((failure) => {
        publishDriveResult(failure instanceof Error ? failure.message : 'Thao tác Google Drive thất bại.');
      });
    };
    window.addEventListener('vl-native-settings-drive-action', handleNativeDriveAction);
    return () => window.removeEventListener('vl-native-settings-drive-action', handleNativeDriveAction);
  }, []);

  const handleRunSmartBackup = async (triggerFileDownload = false, userInitiated = true) => {
    if (autoBackupRunningRef.current) return;
    autoBackupRunningRef.current = true;
    try {
      const parts = formatBackupDateParts();
      const localSnapshot = collectLocalDatabase();
      let backupSnapshot: LocalDatabaseSnapshot = localSnapshot;
      if (isNativeAndroid()) {
        const uid = String(googleProfile?.uid || '').trim();
        // When signed out, only the local snapshot is accessible. Never try to
        // read another account's UID-scoped Room data without an authenticated UID.
        if (uid) {
          const localDeletedIds = readBusinessDeletionMarkers(uid);
          const deletionSets = (roomDeleted?: { orders?: string[]; customers?: string[]; inventory?: string[] }) => ({
            orders: new Set([...(roomDeleted?.orders || []), ...localDeletedIds.orders]),
            customers: new Set([...(roomDeleted?.customers || []), ...localDeletedIds.customers]),
            inventory: new Set([...(roomDeleted?.inventory || []), ...localDeletedIds.inventory]),
          });
          if (nativeShellSessionBaselineRef.current) {
            const room = await nativeReadBusinessRecordsFromRoom(uid);
            if (!room?.records) throw new Error('Không đọc được dữ liệu kinh doanh từ Room Native.');
            const deleted = deletionSets(room.businessDeletedIds);
            const mergeBackupRows = <T extends { id?: string }>(
              roomRows: unknown,
              localRows: unknown,
              deletedIds: Set<string>,
              localChangedDuringNative: boolean
            ): T[] => {
              const merged = new Map<string, T>();
              const add = (values: unknown) => {
                safeArray<unknown>(values).forEach((candidate, index) => {
                  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return;
                  const row = candidate as T;
                  const id = String(row.id || 'row-' + index);
                  if (!deletedIds.has(id)) merged.set(id, row);
                });
              };
              add(roomRows);
              if (localChangedDuringNative) add(localRows);
              return Array.from(merged.values());
            };
            const baseline = nativeShellSessionBaselineRef.current;
            backupSnapshot = {
              ...localSnapshot,
              orders: normalizeOrderRecords(mergeBackupRows<Order>(
                room.records.vl_orders, ordersRef.current, deleted.orders,
                Boolean(baseline && ordersRef.current !== baseline.orders)
              )),
              customers: normalizeCustomerRecords(mergeBackupRows<Customer>(
                room.records.vl_customers, customersRef.current, deleted.customers,
                Boolean(baseline && customersRef.current !== baseline.customers)
              )),
              inventory: normalizeInventoryRecords(mergeBackupRows<InventoryItem>(
                room.records.vl_inventory, inventoryRef.current, deleted.inventory,
                Boolean(baseline && inventoryRef.current !== baseline.inventory)
              )),
            };
          } else {
            if (!businessHydrationReady) {
              throw new Error('Dữ liệu Native đang đồng bộ. Chưa thể sao lưu an toàn; hãy thử lại sau khi đồng bộ hoàn tất.');
            }
            const deleted = deletionSets();
            const filterLocalRows = <T extends { id?: string }>(values: unknown, deletedIds: Set<string>): T[] =>
              safeArray<unknown>(values).filter((candidate) =>
                candidate && typeof candidate === 'object' && !Array.isArray(candidate)
                  && !deletedIds.has(String((candidate as T).id || ''))
              ) as T[];
            backupSnapshot = {
              ...localSnapshot,
              orders: normalizeOrderRecords(filterLocalRows<Order>(ordersRef.current, deleted.orders)),
              customers: normalizeCustomerRecords(filterLocalRows<Customer>(customersRef.current, deleted.customers)),
              inventory: normalizeInventoryRecords(filterLocalRows<InventoryItem>(inventoryRef.current, deleted.inventory)),
            };
          }
        }
      }
      const res = await runSmartBackup({
        // Back up a point-in-time Room snapshot on Android, without writing it back
        // over the live Room tables while Native Compose may still be editing them.
        uploadToDrive: true,
        triggerFileDownload,
        snapshot: backupSnapshot,
      });
      setSettings((prev) => ({
        ...prev,
        lastBackupFileName: res.fileName,
        lastBackupTime: res.timeLabel,
        lastAutoBackupDate: parts.dateKey,
        ...(res.driveUploaded ? { lastSyncedAt: new Date().toISOString() } : {}),
      }));
      let speech = `Đã lưu bản sao lưu ${res.ddmmyyyy} trên điện thoại`;
      if (res.driveUploaded) {
        speech += ' và đã đồng bộ lên Google Drive';
      } else {
        speech += `. Chưa đồng bộ lên Google Drive. ${res.driveError || 'Vui lòng đăng nhập lại Google Drive.'}`;
      }
      if (res.deletedDates.length > 0) {
        speech += `. Đã dọn ${res.deletedDates.length} bản sao lưu cũ`;
      }
      if (userInitiated) {
        speakUrgent(speech);
      } else {
        showCapsuleNotice({
          severity: res.driveUploaded ? 'success' : 'warning',
          title: 'Sao lưu tự động',
          message: res.driveUploaded ? 'Đã sao lưu và đồng bộ lên Google Drive.' : 'Đã lưu bản sao trên điện thoại; chưa đồng bộ Google Drive.',
        });
      }
    } finally {
      autoBackupRunningRef.current = false;
    }
  };

  // Part 4: Daily 23:00 Automatic Backup Scheduler (zero trash files)
  useEffect(() => {
    if (settings.autoBackupEnabled === false && settings.autoSyncNotificationHistory !== true) return;
    const checkSchedule = () => {
      const now = new Date();
      const targetHour = settings.autoBackupHour ?? 23;
      const parts = formatBackupDateParts(now);
      const dailyBackupDue = settings.autoBackupEnabled !== false
        && settings.lastAutoBackupDate !== parts.dateKey;
      const historySyncDue = settings.autoSyncNotificationHistory === true
        && (!settings.lastSyncedAt || formatBackupDateParts(new Date(settings.lastSyncedAt)).dateKey !== parts.dateKey);
      if (
        now.getHours() >= targetHour &&
        (dailyBackupDue || historySyncDue) &&
        !autoBackupRunningRef.current &&
        autoBackupAttemptedDateRef.current !== parts.dateKey
      ) {
        // Avoid retrying a failed Drive upload every 30 seconds. A new day or
        // a new app session can retry; the user can still run a manual backup.
        autoBackupAttemptedDateRef.current = parts.dateKey;
        void handleRunSmartBackup(false, false);
      }
    };
    const initCheck = window.setTimeout(checkSchedule, 3500);
    const interval = window.setInterval(checkSchedule, 30000);
    return () => {
      window.clearTimeout(initCheck);
      window.clearInterval(interval);
    };
  }, [settings.autoBackupEnabled, settings.autoSyncNotificationHistory, settings.autoBackupHour, settings.lastAutoBackupDate, settings.lastSyncedAt]);

  const bgAssistantActive = Boolean(
    settings.backgroundAssistantEverywhere ?? settings.wakeWordEnabled
  );

  const handleToggleBackgroundAssistant = async (nextVal: boolean) => {
    if (nextVal) {
      setMicPaused(false);
    }
    suppressNextNativeBgPushRef.current = true;
    setSettings((prev) => ({
      ...prev,
      backgroundAssistantEverywhere: nextVal,
      wakeWordEnabled: nextVal,
    }));

    if (nextVal) {
      if (!isNativeAndroid()) {
        await requestAecMicrophone();
      }
      const bridge = getBridge();
      let micGrantedAfter = true;
      let bgStatus: BackgroundAssistantStatusSnapshot | null = null;
      if (bridge) {
        try {
          const micRes = await bridge.isMicrophoneGranted?.();
          micGrantedAfter = Boolean(micRes?.granted);
          if (!micGrantedAfter) {
            const reqRes = await bridge.requestMicrophonePermission?.();
            micGrantedAfter = Boolean(reqRes?.granted);
          }
          bgStatus = await nativeSetBackgroundAssistantEnabled(true, 'ui_toggle');
          if (bgStatus) setNativeBgStatus(bgStatus);
          void nativeGetAdaptiveVoiceDiagnostics().then((diag) => {
            if (diag) setAdaptiveVoiceDiagnostics(diag);
          });
          if (!micGrantedAfter) {
            showCapsuleNotice({
              severity: 'warning',
              title: 'Chưa cấp quyền Micro',
              message: 'Cần cấp quyền Micro để Trợ lý chạy nền lắng nghe câu gọi OK trợ lý.',
            });
            speakAction('Chưa có quyền Micro nên Trợ lý chạy nền chưa thể lắng nghe. Anh cấp quyền Micro giúp em nhé.');
            return;
          }
          const [ovRes, batRes] = await Promise.all([
            bridge.isOverlayPermissionGranted?.().catch(() => ({ granted: false })),
            bridge.isBatteryOptimizationIgnored?.().catch(() => ({ ignored: false })),
          ]);
          if (!ovRes?.granted) {
            showCapsuleNotice({
              severity: 'warning',
              title: 'Chưa cấp quyền bong bóng nổi',
              message: 'Bật "Hiển thị trên ứng dụng khác" để bong bóng hiện khi gọi ở ngoài ứng dụng.',
              actions: [
                {
                  label: 'Cấp quyền',
                  primary: true,
                  onClick: () => {
                    void bridge.requestOverlayPermission?.().catch(() => {});
                  },
                },
              ],
            });
          } else if (!batRes?.ignored) {
            showCapsuleNotice({
              severity: 'info',
              title: 'Nên tắt tối ưu hóa pin',
              message: 'Chọn "Không được phép" tối ưu pin giúp trợ lý nền ít bị Android tạm dừng.',
              actions: [
                {
                  label: 'Mở ngay',
                  primary: true,
                  onClick: () => {
                    void bridge.requestIgnoreBatteryOptimization?.().catch(() => {});
                  },
                },
              ],
            });
          }
        } catch {
          // Ignore native bridge fallback errors
        }
      }
      speakAction(
        isNativeAndroid()
          ? 'Đã bật chế độ chạy ngầm chờ OK Trợ lý ở mọi nơi.'
          : 'Đã bật chế độ OK Trợ lý trong ứng dụng.'
      );
    } else {

      audioTaskManager.endListening();
      const bridge = getBridge();
      if (bridge) {
        try {
          await bridge.stopNativeSpeechRecognition?.();
          await bridge.dismissFloatingBubble?.();
          const bgStatus = await nativeSetBackgroundAssistantEnabled(false, 'ui_toggle');
          if (bgStatus) setNativeBgStatus(bgStatus);
          void nativeGetAdaptiveVoiceDiagnostics().then((diag) => {
            if (diag) setAdaptiveVoiceDiagnostics(diag);
          });
        } catch {
          // Ignore
        }
      }
      speakAction('Đã tắt Micro chạy ngầm. Đọc thông báo và giọng nói trợ lý vẫn hoạt động.');
    }
  };

  const handleTurnOffAllMic = async () => {
    setMicPaused(false);

    audioTaskManager.endListening();
    suppressNextNativeBgPushRef.current = true;
    setSettings((prev) => ({
      ...prev,
      backgroundAssistantEverywhere: false,
      wakeWordEnabled: false,
    }));
    const bridge = getBridge();
    if (bridge) {
      await bridge.stopNativeSpeechRecognition?.().catch(() => {});
      await bridge.dismissFloatingBubble?.().catch(() => {});
      const st = await nativeSetBackgroundAssistantEnabled(false, 'turn_off_all_mic').catch(() => null);
      if (st) setNativeBgStatus(st);
      void nativeGetAdaptiveVoiceDiagnostics().then((diag) => {
        if (diag) setAdaptiveVoiceDiagnostics(diag);
      });
    }
    speakAction('Đã tắt toàn bộ Micro. Đọc thông báo và giọng nói trợ lý vẫn hoạt động bình thường.');
  };

  const speakWeatherNotification = (text: string) => {
    const bridge = getBridge();
    if (isNativeAndroid()) {
      if (bridge?.speakNotificationTts) {
        void bridge.speakNotificationTts({ text, interruptReplayBatch: false }).catch(() => {});
      }
      return;
    }
    speakVietnamese(text, {
      volume: settings.assistantVolume,
      persona: settings.voicePersona,
      enabled: settings.assistantEnabled && settings.assistantReadAloud !== false,
      interrupt: true,
      isAlert: true,
    });
  };

  const runAutoStormCheck = async (forceTestAlert = false, speakOnSuccess = false, allowWhenDisabled = false) => {
    const enabled = settings.weatherAlertEnabled !== false && settings.stormAlertEnabled !== false;
    if (!enabled && !forceTestAlert && !speakOnSuccess && !allowWhenDisabled) return;
    setWeatherLoading(true);
    setWeatherError('');

    const todayStr = new Date().toISOString().slice(0, 10);
    const pendingToday = orders.filter(
      (o) => o.deliveryDate === todayStr && o.remainingAmount > 0
    ).length;

    let gpsCoords: { lat: number; lon: number } | undefined;
    try {
      let allowGpsQuery = speakOnSuccess || forceTestAlert;
      if (!allowGpsQuery) {
        if (isNativeAndroid()) {
          const perms = await Geolocation.checkPermissions().catch(() => null);
          allowGpsQuery = perms?.location === 'granted' || perms?.coarseLocation === 'granted';
        } else if (typeof navigator !== 'undefined' && 'permissions' in navigator) {
          const geoPerm = await navigator.permissions
            .query({ name: 'geolocation' as PermissionName })
            .catch(() => null);
          allowGpsQuery = geoPerm?.state === 'granted';
        }
      }

      if (allowGpsQuery) {
        const nativePos = await nativeGetCurrentGps();
        if (nativePos?.ok && typeof nativePos.lat === 'number' && typeof nativePos.lon === 'number') {
          gpsCoords = { lat: nativePos.lat, lon: nativePos.lon };
        } else {
          // Capacitor's platform location adapter is the secondary fused/network path.
          const networkPosition = await Geolocation.getCurrentPosition({
            enableHighAccuracy: false, timeout: 7000, maximumAge: 180000,
          }).catch(() => null);
          if (networkPosition && Number.isFinite(networkPosition.coords.latitude)
              && Number.isFinite(networkPosition.coords.longitude)) {
            gpsCoords = { lat: networkPosition.coords.latitude, lon: networkPosition.coords.longitude };
          } else {
            const precisePosition = await Geolocation.getCurrentPosition({
              enableHighAccuracy: true, timeout: 9000, maximumAge: 180000,
            }).catch(() => null);
            if (precisePosition && Number.isFinite(precisePosition.coords.latitude)
                && Number.isFinite(precisePosition.coords.longitude)) {
              gpsCoords = { lat: precisePosition.coords.latitude, lon: precisePosition.coords.longitude };
            }
          }
        }
      }
    } catch {
      // Fall back cleanly
    }

    const fallbackCity = settings.manualWeatherLocation?.trim() || '';
    if (isNativeAndroid()) {
      const bridge = getBridge();
      if (bridge?.setWeatherAlertSchedule) {
        void bridge.setWeatherAlertSchedule({ enabled, locationLabel: fallbackCity, lat: gpsCoords?.lat, lon: gpsCoords?.lon }).catch(() => {});
      }
    }
    if (!gpsCoords && !fallbackCity) {
      const message = 'Chưa có quyền vị trí hoặc chưa xác định được GPS. Cấp quyền vị trí hoặc chọn địa điểm thủ công để cập nhật thời tiết.';
      setWeatherError(message);
      setWeatherLoading(false);
      showCapsuleNotice({ severity: 'info', title: 'Chưa xác định vị trí', message });
      return;
    }
    let forecast: Awaited<ReturnType<typeof fetchDetailedRainForecast>> = null;
    try {
      forecast = await fetchDetailedRainForecast(fallbackCity, pendingToday, gpsCoords);
    } catch {
      forecast = null;
    }

    if (!forecast) {
      setWeatherError('Không kết nối được nguồn dự báo thời tiết. Dữ liệu đang hiển thị (nếu có) là dữ liệu lưu cũ.');
      setWeatherLoading(false);
      setStormBadge(null);
      setRainAlertMessage(null);
      {
        showCapsuleNotice({
          severity: 'warning',
          title: 'Chưa có dữ liệu thời tiết',
          message: 'Không lấy được dự báo từ nguồn thời tiết của ứng dụng. Kiểm tra kết nối mạng hoặc quyền vị trí.',
        });
      }
      return;
    }

    if (isNativeAndroid()) {
      void getBridge()?.syncWeatherWidgetWeather?.({
        city: forecast.city,
        condition: forecast.condition,
        tempC: forecast.tempC,
        tempMaxC: forecast.tempMaxC ?? null,
        tempMinC: forecast.tempMinC ?? null,
        weatherCode: forecast.weatherCode ?? -1,
      }).catch(() => {});
    }

    const fishingSummary = forecast.fishing?.alertMessage ? ` ${forecast.fishing.alertMessage}` : '';
    const safeSummaryLine = forecast.isHeavyRainOrStorm
      ? forecast.speechMessage
      : `Thời tiết tại ${forecast.city} hiện là ${forecast.tempC} độ, ${forecast.condition}, độ ẩm ${forecast.humidity} phần trăm, gió ${forecast.windKmh} kilômét giờ. Hiện chưa ghi nhận mưa to hay dông bão trong 24 giờ tới.${fishingSummary}`;

    setWeather({
      city: forecast.city,
      tempC: forecast.tempC,
      condition: forecast.condition,
      weatherCode: forecast.weatherCode ?? -1,
      humidity: forecast.humidity,
      windKmh: forecast.windKmh,
      willRainSoon: forecast.isHeavyRainOrStorm,
      summary: `${forecast.isHeavyRainOrStorm
        ? forecast.speechMessage
        : `Chưa có cảnh báo mưa bão tại ${forecast.city}. ${forecast.condition}, ${forecast.tempC}°C.${fishingSummary} Nguồn: ${forecast.sourceName || 'Open-Meteo'}.${forecast.fromCache ? ' Dữ liệu lấy từ bộ nhớ đệm, chưa xác minh trực tiếp.' : ''}`}`,
      checkedAt: new Date().toISOString(),
      fromCache: Boolean(forecast.fromCache),
      dataNote: forecast.fromCache ? 'Dữ liệu đã lưu ngoại tuyến; chưa xác minh mới nhất.' : undefined,
      sourceName: forecast.sourceName,
      officialAlerts: forecast.officialAlerts?.map((alert) => ({
        headline: alert.headline,
        severity: alert.severity,
        area: alert.area,
        expiresAt: alert.expiresAt,
      })),
      fishing: forecast.fishing,
    });
    setWeatherLoading(false);
    setWeatherError('');
    saveStorageSafe('vl_weather_snapshot', {
      city: forecast.city, tempC: forecast.tempC, condition: forecast.condition,
      weatherCode: forecast.weatherCode ?? -1, humidity: forecast.humidity, windKmh: forecast.windKmh,
      willRainSoon: forecast.isHeavyRainOrStorm, summary: forecast.speechMessage || forecast.condition,
      checkedAt: new Date().toISOString(), fromCache: Boolean(forecast.fromCache),
      sourceName: forecast.sourceName,
    } satisfies WeatherState);

    if (forecast.isHeavyRainOrStorm) {
      const alertSig = `${forecast.city}|${forecast.badgeText}|${forecast.timeLabel}`;
      currentStormSigRef.current = alertSig;
      if (forceTestAlert || speakOnSuccess) {
        dismissedStormSigRef.current = '';
        lastStormSpokenSigRef.current = '';
        stormAutoRepeatCountRef.current = 0;
      }

      setStormBadge({
        badgeText: forecast.badgeText,
        pendingDeliveries: pendingToday,
      });

      const wasDismissed = !forceTestAlert && !speakOnSuccess && dismissedStormSigRef.current === alertSig;
      if (!wasDismissed) {
        setRainAlertMessage(forecast.speechMessage);
        const shouldSpeakStorm = forceTestAlert || speakOnSuccess;
        if (shouldSpeakStorm) {
          lastStormSpokenSigRef.current = alertSig;
          stormAutoRepeatCountRef.current = 0;
          speakWeatherNotification(forecast.speechMessage);
        }
      }
    } else {
      currentStormSigRef.current = '';
      lastStormSpokenSigRef.current = '';
      dismissedStormSigRef.current = '';
      stormAutoRepeatCountRef.current = 0;
      setStormBadge(null);
      setRainAlertMessage(null);
      if (forceTestAlert || speakOnSuccess) {
        speakWeatherNotification(safeSummaryLine);
      } else if (
        enabled && !forecast.isHeavyRainOrStorm
        && (forecast.fishing?.score ?? 0) >= 85
        && forecast.fishing?.alertMessage
      ) {
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
        if (lastFishingAlertDayRef.current !== `${forecast.city}|${today}`) {
          lastFishingAlertDayRef.current = `${forecast.city}|${today}`;
          showCapsuleNotice({
            severity: 'info',
            title: 'Gợi ý thời tiết',
            message: 'Điều kiện dự báo có khung giờ thuận lợi cho câu cá.',
          });
        }
      }
    }
  };

  // Native Android uses AlarmManager so selected hours still announce while
  // the WebView is backgrounded or the app process is recreated.
  useEffect(() => {
    if (!appReady || !isNativeAndroid()) return;
    const bridge = getBridge();
    if (!bridge?.setHourlyAnnouncementSchedule) return;
    void bridge.setHourlyAnnouncementSchedule({
      hours: settings.hourlyAnnouncementHours,
    }).then((result) => {
      if (!result?.ok) console.warn('[HourlyAnnouncement] Native schedule was not accepted');
    }).catch((error) => {
      console.warn('[HourlyAnnouncement] Could not sync native schedule', error);
    });
  }, [appReady, settings.hourlyAnnouncementHours, settings.notificationReadingEnabled]);

  // Browser fallback only. The native APK must not rely on a throttled WebView timer.
  // Hour announcements are independent from the general AI assistant on/off switch.
  const hourlyAnnouncementStartupSkippedRef = useRef(false);
  useEffect(() => {
    if (isNativeAndroid()) return;
    if (!hourlyAnnouncementStartupSkippedRef.current) {
      lastHourAnnouncedRef.current = new Date().getHours();
      hourlyAnnouncementStartupSkippedRef.current = true;
    }
    const id = window.setInterval(() => {
      if (settings.notificationReadingEnabled === false || settings.hourlyAnnouncementHours.length === 0) return;
      const now = new Date();
      const hour = now.getHours();
      if (
        now.getMinutes() === 0 &&
        settings.hourlyAnnouncementHours.includes(hour) &&
        lastHourAnnouncedRef.current !== hour
      ) {
        lastHourAnnouncedRef.current = hour;
        speakVietnamese(`Bây giờ là ${hour} giờ đúng.`, {
          volume: settings.assistantVolume,
          persona: settings.voicePersona,
          enabled: true,
          interrupt: false,
        });
      }
    }, 15000);
    return () => window.clearInterval(id);
  }, [settings.hourlyAnnouncementHours, settings.notificationReadingEnabled, settings.assistantVolume, settings.voicePersona]);

  useEffect(() => {
    if (!appReady || !isNativeAndroid()) return;
    const syncNativeProactiveConfig = () => {
      const bridge = getBridge();
      if (bridge?.setProactiveNotificationConfig) {
        void bridge.setProactiveNotificationConfig({
          enabled: settings.proactiveNotifAssistantEnabled !== false,
          voiceEnabled: settings.proactiveNotifVoiceEnabled !== false && settings.assistantEnabled,
          quietHoursEnabled: settings.proactiveQuietHoursEnabled === true,
          quietStartHour: Number(settings.proactiveQuietStartHour ?? 22),
          quietEndHour: Number(settings.proactiveQuietEndHour ?? 7),
          bankTransferEnabled: settings.proactiveNotifGroups?.bank_transfer !== false,
          depositDebtEnabled: settings.proactiveNotifGroups?.deposit_debt !== false,
          missedCallEnabled: settings.proactiveNotifGroups?.missed_call !== false,
          unansweredMessageEnabled: settings.proactiveNotifGroups?.unanswered_message !== false,
          unansweredMessageReminderEnabled: settings.unansweredMessageReminderEnabled !== false,
          repeatUnansweredMessageReminderEnabled: settings.repeatUnansweredMessageReminderEnabled === true,
          respectDeviceDoNotDisturb: settings.respectDeviceDoNotDisturb === true,
          messagePackagesCsv: (settings.unansweredReplyReminderPackages ?? [
            'com.zing.zalo', 'com.facebook.orca', 'com.facebook.mlite', 'com.google.android.apps.messaging',
          ]).join(','),
        }).catch(() => {});
      }
    };
    syncNativeProactiveConfig();
    const interval = window.setInterval(syncNativeProactiveConfig, 60_000);
    return () => window.clearInterval(interval);
  }, [
    appReady,
    settings.proactiveNotifAssistantEnabled,
    settings.proactiveNotifVoiceEnabled,
    settings.assistantEnabled,
    settings.proactiveQuietHoursEnabled,
    settings.proactiveQuietStartHour,
    settings.proactiveQuietEndHour,
    settings.proactiveNotifGroups?.bank_transfer,
    settings.proactiveNotifGroups?.deposit_debt,
    settings.proactiveNotifGroups?.missed_call,
    settings.proactiveNotifGroups?.unanswered_message,
    settings.unansweredMessageReminderEnabled,
    settings.repeatUnansweredMessageReminderEnabled,
    settings.respectDeviceDoNotDisturb,
    settings.unansweredReplyReminderPackages,
  ]);

  useEffect(() => {
    if (!appReady || !isNativeAndroid()) return;
    const bridge = getBridge();
    if (!bridge?.setWeatherAlertSchedule) return;
    const enabled = settings.weatherAlertEnabled !== false && settings.stormAlertEnabled !== false;
    void bridge.setWeatherAlertSchedule({ enabled, locationLabel: settings.manualWeatherLocation?.trim() || '' }).catch(() => {});
  }, [appReady, settings.stormAlertEnabled, settings.weatherAlertEnabled, settings.manualWeatherLocation]);

  useEffect(() => {
    if (!appReady) return;
    const stormOn = settings.weatherAlertEnabled !== false && settings.stormAlertEnabled !== false;
    if (!stormOn) {
      setWeatherLoading(false);
      setStormBadge(null);
      return;
    }
    const initTimer = window.setTimeout(() => {
      void runAutoStormCheck(false, false).catch(() => {});
    }, 1200);
    const interval = window.setInterval(() => {
      void runAutoStormCheck(false, false).catch(() => {});
    }, 10 * 60 * 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, [appReady, settings.stormAlertEnabled, settings.weatherAlertEnabled, settings.manualWeatherLocation]);

  useEffect(() => {
    if (!settings.weatherAlertEnabled || !rainAlertMessage) return;
    const ms = Math.max(5, settings.weatherRepeatMinutes) * 60 * 1000;
    const id = window.setInterval(() => {
      if (stormAutoRepeatCountRef.current >= 2) return;
      stormAutoRepeatCountRef.current += 1;
      showCapsuleNotice({ severity: 'warning', title: 'Cảnh báo thời tiết', message: rainAlertMessage.split('. ')[0] });
    }, ms);
    return () => window.clearInterval(id);
  }, [
    settings.weatherAlertEnabled,
    settings.weatherRepeatMinutes,
    rainAlertMessage,
    settings.assistantEnabled,
    settings.assistantVolume,
    settings.voicePersona,
  ]);

  // Morning Warranty Expiration Check
  useEffect(() => {
    if (warrantyCheckedTodayRef.current || !settings.calendarWarrantySync) return;
    warrantyCheckedTodayRef.current = true;
    const expiring = getExpiringWarranties(orders, 2);
    if (expiring.length > 0) {
      const first = expiring[0];
      const msg = `Hôm nay / sắp tới có ${expiring.length} máy đến hạn bảo hành (gần nhất: ${first.order.customerName} - ${first.order.productName}, hết hạn ${first.expiryDisplay}).`;
      setCalendarToast(msg);
      showCapsuleNotice({ severity: 'warning', title: 'Nhắc bảo hành', message: msg, details: msg });
    }
  }, [orders, settings.calendarWarrantySync]);

  const handleRefreshWeather = async () => {
    setWeatherLoading(true);
    try {
      await runAutoStormCheck(false, false, true);
    } catch {
      setWeatherError('Nguồn thời tiết chưa phản hồi. Dữ liệu đang hiển thị (nếu có) là dữ liệu lưu cũ.');
      showCapsuleNotice({
        severity: 'warning',
        title: 'Không lấy được thời tiết',
        message: 'Nguồn thời tiết chưa phản hồi. Anh thử cập nhật lại khi có mạng.',
      });
    } finally {
      setWeatherLoading(false);
    }
  };

  const flushPendingCalendarReminders = async (
    targetList?: CalendarReminderRecord[],
    allowPatchExisting = false
  ) => {
    const token = getGoogleAccessToken();
    setGoogleAccessReady(Boolean(token));
    if (!token) return null;

    const current = calendarRemindersRef.current;
    const targets = (targetList || current).filter((r) =>
      allowPatchExisting
        ? r.syncStatus !== 'synced'
        : !r.googleEventId && r.syncStatus !== 'synced'
    );
    if (targets.length === 0) return null;

    const batch = await syncRemindersBatch(targets, current, { allowPatchExisting });
    calendarRemindersRef.current = batch.updatedAll;
    setCalendarReminders(batch.updatedAll);

    if (batch.authRequired) {
      setGoogleAccessReady(false);
    }

    if (batch.syncedCount > 0) {
      const msg = `Đã đồng bộ ${batch.syncedCount} sự kiện lên Google Lịch: ${batch.syncedSummaries.join(', ')}.`;
      setCalendarToast(msg);
      showCapsuleNotice({ severity: 'success', title: 'Google Lịch', message: msg, details: msg });
      window.setTimeout(() => {
        setCalendarToast((cur) => (cur === msg ? null : cur));
      }, 6500);
    }
    return batch;
  };

  const syncWarrantyIfConfigured = async (savedOrder: Order, isEdit = false) => {
    // Always save delivery & conditional warranty reminders locally first
    const { allReminders, orderReminders } = upsertOrderCalendarReminders(
      savedOrder,
      calendarRemindersRef.current
    );
    calendarRemindersRef.current = allReminders;
    setCalendarReminders(allReminders);

    if (!settings.calendarWarrantySync) return;

    const deliveryRec = orderReminders.find((r) => r.type === 'delivery');
    const warrantyRec = orderReminders.find((r) => r.type === 'warranty');
    const labelParts = [
      deliveryRec ? `Giao máy (${deliveryRec.targetDateDisplay})` : '',
      warrantyRec ? `Bảo hành (${warrantyRec.targetDateDisplay})` : '',
    ].filter(Boolean);

    if (!getGoogleAccessToken()) {
      const msg = `Đã lưu lịch đơn #${savedOrder.orderCode}: ${labelParts.join(' & ')}. Đăng nhập Google để tự động đồng bộ lên Google Lịch.`;
      setCalendarToast(msg);
      showCapsuleNotice({
        severity: 'info',
        title: 'Lịch giao máy & bảo hành',
        message: msg,
        details: msg,
        actions: [{
          label: 'Đăng nhập Google',
          primary: true,
          onClick: () => {
            void googleSignIn().then(async (res) => {
              setGoogleProfile(res.profile);
              setGoogleAccessReady(true);
              setSettings((prev) => ({ ...prev, ownerName: res.profile.displayName || prev.ownerName, googleEmail: res.profile.email || prev.googleEmail }));
              await flushPendingCalendarReminders();
            }).catch((err: unknown) => {
              showCapsuleNotice({ severity: 'error', title: 'Google Lịch', message: err instanceof Error ? err.message : 'Chưa hoàn tất đăng nhập Google.' });
            });
          },
        }],
      });
      return;
    }

    const toSync = orderReminders.filter((r) => r.syncStatus !== 'synced');
    if (toSync.length === 0) return;

    const batch = await syncRemindersBatch(toSync, allReminders, {
      allowPatchExisting: false,
    });
    calendarRemindersRef.current = batch.updatedAll;
    setCalendarReminders(batch.updatedAll);

    if (batch.authRequired) {
      setGoogleAccessReady(false);
      const msg = `Đã lưu lịch đơn #${savedOrder.orderCode}: ${labelParts.join(' & ')}. Phiên Google đã hết hạn, bấm Đăng nhập Google để đồng bộ.`;
      setCalendarToast(msg);
      showCapsuleNotice({ severity: 'warning', title: 'Phiên Google hết hạn', message: msg, details: msg, actions: [{ label: 'Mở Cài đặt', primary: true, onClick: () => handleSelectTab('settings') }] });
      return;
    }

    if (isEdit && batch.needsConfirmReminders.length > 0) {
      setPendingCalendarPatchConfirm(batch.needsConfirmReminders);
    }

    if (batch.syncedCount > 0) {
      const msg = `Đã lưu & đồng bộ Google Lịch đơn #${savedOrder.orderCode}: ${batch.syncedSummaries.join(' & ')}.`;
      setCalendarToast(msg);
      showCapsuleNotice({ severity: 'success', title: 'Google Lịch', message: msg, details: msg });
      if (settings.buttonVoicePromptsEnabled !== false) {
        window.setTimeout(() => {
          setCalendarToast((cur) => (cur === msg ? null : cur));
        }, 6500);
      }
    } else if (batch.errorMessage) {
      setCalendarToast(batch.errorMessage);
      showCapsuleNotice({ severity: 'warning', title: 'Google Lịch chưa đồng bộ', message: batch.errorMessage, details: batch.errorMessage });
    }
  };

  const findCustomerForOrder = (order: Partial<Order>, rows: Customer[]) => {
    const customerId = String(order.customerId || '').trim();
    if (customerId) {
      const byId = rows.find((customer) => customer.id === customerId);
      if (byId) return byId;
    }
    const phone = normalizeVNPhone(String(order.phone || ''));
    const placeholderPhone = normalizeVNPhone('0900000000');
    if (phone && phone !== placeholderPhone) {
      const phoneMatches = rows.filter((customer) =>
        [customer.phone, ...(customer.phoneAliases || [])].some((value) =>
          normalizeVNPhone(String(value || '')) === phone
        )
      );
      // Legacy duplicate phone profiles are ambiguous; never attach an order to
      // whichever one happens to appear first in the array.
      return phoneMatches.length === 1 ? phoneMatches[0] : undefined;
    }
    const name = stripAccentsLower(String(order.customerName || '').trim());
    if (!name) return undefined;
    const sameNameCustomers = rows.filter((customer) =>
      stripAccentsLower(customer.name || '') === name
    );
    // When no real phone number was supplied, link by name only if it is unique.
    return sameNameCustomers.length === 1 ? sameNameCustomers[0] : undefined;
  };
  const findInventoryItemForOrder = (order: Partial<Order>, rows: InventoryItem[]) => {
    const inventoryId = String(order.inventoryId || '').trim();
    if (inventoryId) return rows.find((item) => item.id === inventoryId);
    const productName = stripAccentsLower(String(order.productName || '').trim());
    if (!productName) return undefined;
    // Never guess a machine from a partial name. Product descriptions can overlap;
    // inventory deductions require an explicit ID or one unambiguous exact name.
    const exactMatches = rows.filter((item) => stripAccentsLower(item.name) === productName);
    return exactMatches.length === 1 ? exactMatches[0] : undefined;
  };

  const getOrderQuantity = (order: Partial<Order>) => {
    const value = Number(order.quantity);
    return Number.isFinite(value) && value > 0 ? Math.max(1, Math.floor(value)) : 1;
  };
  const createOrderRecord = (
    payload: Omit<Order, 'id' | 'orderCode' | 'createdAt' | 'status'>,
    opts?: { skipActionTts?: boolean }
  ): Order => {
    const orderCode = `DH${String(Date.now()).slice(-6)}`;
    const normalizedPayload = {
      ...payload,
      customerName: normalizeVietnamesePersonName(payload.customerName),
      address: normalizeVietnameseAddress(payload.address),
    };
    const quantity = getOrderQuantity(normalizedPayload);
    const inventoryRows = safeArray<InventoryItem>(inventory);
    const inventoryCandidate = findInventoryItemForOrder(normalizedPayload, inventoryRows);
    if (normalizedPayload.inventoryId && !inventoryCandidate) {
      throw new Error('Máy đã chọn không còn trong kho. Vui lòng chọn lại máy trước khi lưu đơn.');
    }
    if (inventoryCandidate && Number(inventoryCandidate.stock || 0) < quantity) {
      throw new Error(`Máy ${inventoryCandidate.name} không đủ tồn kho. Còn ${Math.max(0, Number(inventoryCandidate.stock || 0))} chiếc.`);
    }
    const deductFromInventory = Boolean(inventoryCandidate);
    const customerRows = safeArray<Customer>(customers);
    const matchedCustomer = findCustomerForOrder(normalizedPayload, customerRows);
    const canCreateCustomer = Boolean(matchedCustomer)
      || canCreateCustomerForOrderIdentity(normalizedPayload, customerRows);
    const customerId = matchedCustomer?.id || (canCreateCustomer ? createBusinessRecordId('cus') : undefined);
    const newOrder: Order = {
      ...normalizedPayload,
      customerId,
      inventoryId: deductFromInventory ? inventoryCandidate?.id : undefined,
      quantity,
      stockDeducted: deductFromInventory,
      id: createBusinessRecordId('ord'),
      orderCode,
      createdAt: new Date().toISOString(),
      status:
        normalizedPayload.remainingAmount === 0
          ? 'paid'
          : payload.depositAmount > 0
            ? 'partial'
            : 'pending',
    };

    setOrders((prev) => [newOrder, ...safeArray<Order>(prev)]);

    const cleanPhone = normalizeVNPhone(normalizedPayload.phone);
    setCustomers((prev) => {
      const currentCustomers = safeArray<Customer>(prev);
      if (!customerId) return currentCustomers;
      const idx = currentCustomers.findIndex((customer) => customer.id === customerId);
      if (idx >= 0) {
        const updated = [...currentCustomers];
        const existing = updated[idx];
        updated[idx] = {
          ...existing,
          name: normalizedPayload.customerName,
          address: normalizedPayload.address || existing.address,
          lastProduct: normalizedPayload.productName,
          lastOrderCode: orderCode,
          lastOrderDate: newOrder.createdAt,
          totalSpent: existing.totalSpent + normalizedPayload.totalPrice,
          totalDebt: existing.totalDebt + normalizedPayload.remainingAmount,
          orderCount: existing.orderCount + 1,
        };
        return updated;
      }
      return [
        {
          id: customerId,
          name: normalizedPayload.customerName,
          phone: cleanPhone || '0900000000',
          address: normalizedPayload.address,
          lastProduct: normalizedPayload.productName,
          lastOrderCode: orderCode,
          lastOrderDate: newOrder.createdAt,
          totalSpent: normalizedPayload.totalPrice,
          totalDebt: normalizedPayload.remainingAmount,
          orderCount: 1,
        },
        ...currentCustomers,
      ];
    });

    if (deductFromInventory && inventoryCandidate) {
      setInventory((prev) => safeArray<InventoryItem>(prev).map((item) =>
        item.id === inventoryCandidate.id
          ? { ...item, stock: Math.max(0, Number(item.stock || 0) - quantity) }
          : item
      ));
    }

    if (networkStatus !== 'online') {
      setPendingSyncOrders((prev) =>
        prev.includes(newOrder.id) ? prev : [...prev, newOrder.id]
      );
    }

    syncWarrantyIfConfigured(newOrder);
    if (!opts?.skipActionTts) {
      dispatchActionTtsEvent('save', {
        entity: 'đơn hàng',
        label: orderCode,
        message: `Đã lưu đơn ${orderCode} của ${normalizedPayload.customerName}`,
      });
    }
    return newOrder;
  };

  const handleSaveOrder = (
    payload: Omit<Order, 'id' | 'orderCode' | 'createdAt' | 'status'>,
    opts?: { skipActionTts?: boolean }
  ): Order => {
    return createOrderRecord(payload, opts);
  };

  const handleUpdateOrder = (
    orderId: string,
    payload: Omit<Order, 'id' | 'orderCode' | 'createdAt' | 'status'>,
    opts?: { skipActionTts?: boolean }
  ): Order | null => {
    const existing = safeArray<Order>(orders).find((o) => o.id === orderId);
    if (!existing) return null;

    const normalizedPayload = {
      ...payload,
      customerName: normalizeVietnamesePersonName(payload.customerName),
      address: normalizeVietnameseAddress(payload.address),
    };
    const currentCustomers = safeArray<Customer>(customers);
    const previousCustomer = findCustomerForOrder(existing, currentCustomers);
    const matchedTargetCustomer = findCustomerForOrder(normalizedPayload, currentCustomers);
    const updatePhone = normalizeVNPhone(String(normalizedPayload.phone || ''));
    const placeholderPhone = normalizeVNPhone('0900000000');
    const previousPhones = previousCustomer
      ? [previousCustomer.phone, ...(previousCustomer.phoneAliases || [])]
        .map((phone) => normalizeVNPhone(String(phone || '')))
        .filter(Boolean)
      : [];
    const phoneStillMatchesPrevious = !updatePhone
      || updatePhone === placeholderPhone
      || previousPhones.includes(updatePhone);
    const sameCustomerName = previousCustomer
      && phoneStillMatchesPrevious
      && stripAccentsLower(previousCustomer.name || '')
        === stripAccentsLower(normalizedPayload.customerName || '');
    const targetCustomer = matchedTargetCustomer || (sameCustomerName ? previousCustomer : undefined);
    const canCreateTargetCustomer = Boolean(targetCustomer)
      || canCreateCustomerForOrderIdentity(normalizedPayload, currentCustomers);
    const targetCustomerId = targetCustomer?.id
      || (canCreateTargetCustomer ? createBusinessRecordId('cus') : undefined);
    const sameProductAsExisting = stripAccentsLower(normalizedPayload.productName || '')
      === stripAccentsLower(existing.productName || '');
    const inventoryRows = safeArray<InventoryItem>(inventory);
    // Use the tested reconciliation helper for React edits as well as Native.
    // It restores ID-linked quantity, one legacy unmarked unit, and never guesses
    // when an idless product name matches multiple inventory rows.
    const oldInventoryCandidate = findInventoryItemForOrder(existing, inventoryRows);
    const oldQuantity = oldInventoryCandidate
      ? getReturnedOrderStockQuantity(existing, oldInventoryCandidate, inventoryRows)
      : 0;
    const oldInventory = oldQuantity > 0 ? oldInventoryCandidate : undefined;
    const newQuantity = getOrderQuantity({ ...existing, ...normalizedPayload });
    const requestedInventory = findInventoryItemForOrder({
      ...normalizedPayload,
      inventoryId: normalizedPayload.inventoryId
        || (sameProductAsExisting ? existing.inventoryId || oldInventory?.id : undefined),
    }, inventoryRows);
    if (normalizedPayload.inventoryId && !requestedInventory) {
      throw new Error('Máy đã chọn không còn trong kho. Vui lòng chọn lại máy trước khi cập nhật đơn.');
    }
    const availableForRequestedInventory = requestedInventory
      ? Number(requestedInventory.stock || 0)
        + (oldInventory?.id === requestedInventory.id ? oldQuantity : 0)
      : 0;
    if (requestedInventory && availableForRequestedInventory < newQuantity) {
      throw new Error(`Máy ${requestedInventory.name} không đủ tồn kho để cập nhật đơn. Có thể dùng ${Math.max(0, availableForRequestedInventory)} chiếc.`);
    }
    const canDeductNewInventory = Boolean(requestedInventory);
    const updatedOrder: Order = {
      ...existing,
      ...normalizedPayload,
      customerId: targetCustomerId,
      inventoryId: canDeductNewInventory ? requestedInventory?.id : undefined,
      quantity: newQuantity,
      stockDeducted: canDeductNewInventory,
      status:
        payload.remainingAmount === 0
          ? 'paid'
          : payload.depositAmount > 0 || (payload.paymentTransactions || []).some((transaction) => Number(transaction.amount) > 0)
            ? 'partial'
            : 'pending',
    };

    const nextOrders = safeArray<Order>(orders).map((order) =>
      order.id === orderId ? updatedOrder : order
    );
    setOrders(nextOrders);
    const stockDeltas = new Map<string, number>();
    if (oldInventory) stockDeltas.set(oldInventory.id, (stockDeltas.get(oldInventory.id) || 0) + oldQuantity);
    if (canDeductNewInventory && requestedInventory) {
      stockDeltas.set(requestedInventory.id, (stockDeltas.get(requestedInventory.id) || 0) - newQuantity);
    }
    if (stockDeltas.size > 0) {
      setInventory((prev) => safeArray<InventoryItem>(prev).map((item) => {
        const delta = stockDeltas.get(item.id) || 0;
        return delta ? { ...item, stock: Math.max(0, Number(item.stock || 0) + delta) } : item;
      }));
    }

    setCustomers((prev) => {
      const rows = safeArray<Customer>(prev);
      let working = rows;
      if (!targetCustomerId) {
        working = rows;
      } else if (!working.some((customer) => customer.id === targetCustomerId)) {
        working = [{
          id: targetCustomerId,
          name: updatedOrder.customerName,
          phone: updatedOrder.phone || '0900000000',
          address: updatedOrder.address,
          lastProduct: '',
          lastOrderCode: '',
          lastOrderDate: '',
          totalSpent: 0,
          totalDebt: 0,
          orderCount: 0,
        }, ...working];
      }
      const affectedIds = new Set<string>([
        ...(previousCustomer?.id ? [previousCustomer.id] : []),
        ...(targetCustomerId ? [targetCustomerId] : []),
      ]);
      return working.map((customer) => {
        if (!affectedIds.has(customer.id)) return customer;
        const linkedOrders = nextOrders.filter((order) => {
          if (order.customerId) return order.customerId === customer.id;
          return Boolean(findCustomerForOrder(order, working));
        });
        const latest = [...linkedOrders].sort((left, right) =>
          String(right.createdAt || '').localeCompare(String(left.createdAt || ''))
        )[0];
        const updatedCustomer: Customer = {
          ...customer,
          totalSpent: linkedOrders.reduce((sum, order) => sum + Number(order.totalPrice || 0), 0),
          totalDebt: linkedOrders.reduce((sum, order) => sum + Math.max(0, Number(order.remainingAmount || 0)), 0),
          orderCount: linkedOrders.length,
          lastProduct: latest?.productName || '',
          lastOrderCode: latest?.orderCode || '',
          lastOrderDate: latest?.createdAt || '',
        };
        if (customer.id === targetCustomerId) {
          const oldPhone = String(customer.phone || '').trim();
          const nextPhone = String(updatedOrder.phone || '').trim();
          const aliases = [...(customer.phoneAliases || [])];
          if (oldPhone && nextPhone && normalizeVNPhone(oldPhone) !== normalizeVNPhone(nextPhone)) {
            if (!aliases.some((phone) => normalizeVNPhone(phone) === normalizeVNPhone(oldPhone))) {
              aliases.push(oldPhone);
            }
          }
          updatedCustomer.name = updatedOrder.customerName;
          updatedCustomer.phone = nextPhone || oldPhone || '0900000000';
          updatedCustomer.address = updatedOrder.address || customer.address;
          updatedCustomer.phoneAliases = aliases;
        }
        return updatedCustomer;
      });
    });

    if (networkStatus !== 'online') {
      setPendingSyncOrders((prev) =>
        prev.includes(updatedOrder.id) ? prev : [...prev, updatedOrder.id]
      );
    }

    syncWarrantyIfConfigured(updatedOrder, true);
    if (!opts?.skipActionTts) {
      dispatchActionTtsEvent('update', {
        entity: 'đơn hàng',
        label: updatedOrder.orderCode,
        message: `Đã cập nhật đơn ${updatedOrder.orderCode} của ${updatedOrder.customerName}`,
      });
    }
    return updatedOrder;
  };

  const handleDeleteOrder = (orderId: string): boolean => {
    const orderRows = safeArray<Order>(ordersRef.current);
    const targetOrder = orderRows.find((order) => order.id === orderId);
    if (!targetOrder) return false;
    if (!persistBusinessDeletionMarker('orders', orderId, googleProfile?.uid)) {
      showCapsuleNotice({ severity: 'error', title: 'Chưa xóa đơn hàng', message: 'Không lưu được dấu an toàn trước khi xóa. Kiểm tra dung lượng bộ nhớ ứng dụng rồi thử lại.' });
      return false;
    }

    const customerRows = safeArray<Customer>(customersRef.current);
    const targetCustomer = findCustomerForOrder(targetOrder, customerRows);
    const inventoryRows = safeArray<InventoryItem>(inventoryRef.current);
    const linkedInventory = findInventoryItemForOrder(targetOrder, inventoryRows);
    const returnedQuantity = linkedInventory
      ? getReturnedOrderStockQuantity(targetOrder, linkedInventory, inventoryRows)
      : 0;
    if (linkedInventory && returnedQuantity > 0) {
      const nextInventory = inventoryRows.map((item) =>
        item.id === linkedInventory.id
          ? { ...item, stock: Math.max(0, Number(item.stock || 0) + returnedQuantity) }
          : item
      );
      inventoryRef.current = nextInventory;
      setInventory(nextInventory);
    }

    const nextOrders = orderRows.filter((order) => order.id !== orderId);
    ordersRef.current = nextOrders;
    setOrders(nextOrders);
    if (targetCustomer) {
      const nextCustomers = customerRows.map((customer) => {
        if (customer.id !== targetCustomer.id) return customer;
        const linkedOrders = nextOrders.filter((order) =>
          order.customerId
            ? order.customerId === customer.id
            : Boolean(findCustomerForOrder(order, customerRows))
        );
        const latest = [...linkedOrders].sort((left, right) =>
          String(right.createdAt || '').localeCompare(String(left.createdAt || ''))
        )[0];
        return {
          ...customer,
          totalSpent: linkedOrders.reduce((sum, order) => sum + Number(order.totalPrice || 0), 0),
          totalDebt: linkedOrders.reduce((sum, order) => sum + Math.max(0, Number(order.remainingAmount || 0)), 0),
          orderCount: linkedOrders.length,
          lastProduct: latest?.productName || '',
          lastOrderCode: latest?.orderCode || '',
          lastOrderDate: latest?.createdAt || '',
        };
      });
      customersRef.current = nextCustomers;
      setCustomers(nextCustomers);
    }
    setPendingSyncOrders((prev) => prev.filter((id) => id !== orderId));
    const nextReminders = removeOrderCalendarReminders(orderId, calendarRemindersRef.current);
    calendarRemindersRef.current = nextReminders;
    setCalendarReminders(nextReminders);
    dispatchActionTtsEvent('delete', {
      entity: 'đơn hàng',
      label: targetOrder.orderCode,
      message: `Đã xóa đơn ${targetOrder.orderCode} của ${targetOrder.customerName}`,
    });
    return true;
  };

  const handleEditOrderFromList = (targetOrder: Order) => {
    setOrderPrefill({
      editingOrderId: targetOrder.id,
      editingOrderCode: targetOrder.orderCode,
      inventoryId: targetOrder.inventoryId,
      customerName: targetOrder.customerName,
      phone: targetOrder.phone,
      address: targetOrder.address,
      productName: targetOrder.productName,
      productImage: targetOrder.productImage,
      totalPrice: targetOrder.totalPrice,
      depositAmount: targetOrder.depositAmount,
      depositMethod: targetOrder.depositMethod,
      remainingMethod: targetOrder.remainingMethod,
      shippingFee: targetOrder.shippingFee,
      deliveryDate: targetOrder.deliveryDate,
      bankId: targetOrder.bankId,
      bankName: targetOrder.bankName,
      bankAccountNumber: targetOrder.bankAccountNumber,
      bankAccountOwner: targetOrder.bankAccountOwner,
      paymentDeposit: targetOrder.paymentDeposit,
      paymentRemaining: targetOrder.paymentRemaining,
      warranty: targetOrder.warranty,
      notes: targetOrder.notes,
      autoFillNotice: `Đang sửa lại đơn #${targetOrder.orderCode} (lưu sẽ cập nhật trực tiếp, không tạo trùng).`,
    });
    setSalesSection('create');
    setActiveTab('orders');
    speakAction(`Mở sửa đơn ${targetOrder.orderCode} của ${targetOrder.customerName}`);
  };

  const stopPostSaveListener = () => {
    if (postSaveSilenceRef.current) {
      window.clearTimeout(postSaveSilenceRef.current);
      postSaveSilenceRef.current = null;
    }
    try {
      postSaveRecRef.current?.stop();
    } catch {
      // Ignore
    }
    postSaveRecRef.current = null;
    audioTaskManager.endListening();
  };

  const startPostSaveVoiceCommandListener = (targetOrder: Order) => {
    stopPostSaveListener();
    const SpeechRec = createUnifiedSpeechRecCtor();

    if (!SpeechRec) return;

    try {
      audioTaskManager.beginListening(true);
      const rec = new SpeechRec();
      rec.lang = 'vi-VN';
      rec.interimResults = false;
      postSaveRecRef.current = rec;

      setPostSaveReview((prev) =>
        prev
          ? {
              ...prev,
              phase: 'listening',
              statusLine: 'Đang nghe: nói "Đúng rồi", "Sửa lại", "Sửa giá...", "In đơn" hoặc "Lưu JPG"...',
            }
          : null
      );

      postSaveSilenceRef.current = window.setTimeout(() => {
        stopPostSaveListener();
        setPostSaveReview((prev) =>
          prev
            ? {
                ...prev,
                phase: 'done',
                statusLine: 'Hết thời gian chờ lệnh (10 giây). Anh có thể bấm nút bên dưới.',
              }
            : null
        );
      }, 10000);

      rec.onresult = (event) => {
        const spoken = (event.results?.[0]?.[0]?.transcript || '').trim();
        stopPostSaveListener();
        const lower = stripAccentsLower(spoken);

        if (
          lower.includes('in don') ||
          lower.includes('in phieu') ||
          lower === 'in'
        ) {
          setPostSaveReview(null);
          setPreviewOpts({ openBluetooth: false, autoSaveJpg: false });
          setPreviewOrder(targetOrder);
          return;
        }

        if (
          lower.includes('luu jpg') ||
          lower.includes('xuat jpg') ||
          lower.includes('chup anh') ||
          lower.includes('jpg')
        ) {
          setPostSaveReview(null);
          setPreviewOpts({ openBluetooth: false, autoSaveJpg: true });
          setPreviewOrder(targetOrder);
          return;
        }

        if (lower.includes('sua')) {
          const newPrice = lower.includes('gia') ? parseVietnameseMoneyPhrase(spoken) : 0;
          const newDeposit = lower.includes('coc') ? parseVietnameseMoneyPhrase(spoken) : -1;

          if (newPrice > 0 || newDeposit >= 0) {
            const nextPrice = newPrice > 0 ? newPrice : targetOrder.totalPrice;
            const nextDeposit =
              lower.includes('khong coc')
                ? 0
                : newDeposit >= 0
                  ? newDeposit
                  : targetOrder.depositAmount;
            const nextRemaining = Math.max(
              0,
              nextPrice + (targetOrder.shippingFee || 0) - nextDeposit
            );
            const edited = handleUpdateOrder(
              targetOrder.id,
              {
                ...targetOrder,
                totalPrice: nextPrice,
                depositAmount: nextDeposit,
                remainingAmount: nextRemaining,
                paymentDeposit: targetOrder.paymentDeposit
                  ? { ...targetOrder.paymentDeposit, amount: nextDeposit }
                  : undefined,
                paymentRemaining: targetOrder.paymentRemaining
                  ? { ...targetOrder.paymentRemaining, amount: nextRemaining }
                  : undefined,
              },
              { skipActionTts: true }
            );
            if (edited) {
              setPostSaveReview({
                order: edited,
                segments: buildOrderReadBackSegments(edited),
                phase: 'done',
                statusLine: `Đã sửa đơn #${edited.orderCode} theo lệnh "${spoken}".`,
              });
              speak(
                `Đã sửa đơn #${edited.orderCode}: tổng ${formatVNMoneySpeech(
                  edited.totalPrice
                )}, còn lại ${formatVNMoneySpeech(edited.remainingAmount)} nhé anh.`
              );
              return;
            }
          }

          setPostSaveReview(null);
          setOrderPrefill({
            editingOrderId: targetOrder.id,
            editingOrderCode: targetOrder.orderCode,
      inventoryId: targetOrder.inventoryId,
            customerName: targetOrder.customerName,
            phone: targetOrder.phone,
            address: targetOrder.address,
            productName: targetOrder.productName,
            productImage: targetOrder.productImage,
            totalPrice: targetOrder.totalPrice,
            depositAmount: targetOrder.depositAmount,
            depositMethod: targetOrder.depositMethod,
            remainingMethod: targetOrder.remainingMethod,
            shippingFee: targetOrder.shippingFee,
            deliveryDate: targetOrder.deliveryDate,
            bankId: targetOrder.bankId,
            bankName: targetOrder.bankName,
            bankAccountNumber: targetOrder.bankAccountNumber,
            bankAccountOwner: targetOrder.bankAccountOwner,
            warranty: targetOrder.warranty,
            notes: targetOrder.notes,
            autoFillNotice: `Đang sửa lại đơn #${targetOrder.orderCode} (lưu sẽ cập nhật trực tiếp, không tạo trùng).`,
          });
          setSalesSection('create');
          setActiveTab('orders');
          speak(`Mở lại đơn ${targetOrder.customerName} để anh sửa nhé.`);
          return;
        }

        if (
          lower.includes('dung') ||
          lower.includes('ok') ||
          lower.includes('chinh xac')
        ) {
          setPostSaveReview((prev) =>
            prev ? { ...prev, phase: 'done', statusLine: 'Dạ vậy em lưu rồi nhé anh ✓' } : null
          );
          speak('Dạ vậy em lưu rồi nhé anh');
          window.setTimeout(() => setPostSaveReview(null), 1600);
          return;
        }
      };

      rec.onerror = () => stopPostSaveListener();
      rec.onend = () => {
        stopPostSaveListener();
      };
      rec.start();
    } catch {
      audioTaskManager.endListening();
    }
  };

  const handleAfterSaveOrder = (savedOrder: Order, isEdit: boolean) => {
    const actionType = isEdit ? 'update' : 'save';
    if (settings.readOrderBackAfterSave === false) {
      dispatchActionTtsEvent(actionType, {
        entity: 'đơn hàng',
        label: savedOrder.orderCode,
        message: isEdit ? 'Đã cập nhật đơn' : 'Đã lưu',
      });
      handleSelectTab('customers');
      return;
    }

    const segments = buildOrderReadBackSegments(savedOrder);
    const fullSpeech = `${isEdit ? 'Đã cập nhật đơn rồi anh.' : 'Đã lưu đơn rồi anh.'} ${segments.join(
      ' '
    )} Anh kiểm tra lại xem đơn hàng có chính xác chưa ạ? Nếu sai anh nói 'Sửa lại' để em sửa. Nếu anh cần in đơn thì ra lệnh cho tôi 'In đơn' hoặc 'Lưu JPG' nhé.`;

    setPostSaveReview({
      order: savedOrder,
      segments,
      phase: 'reading',
      statusLine: 'Đang đọc lại thông tin đơn hàng...',
    });

    dispatchActionTtsEvent(actionType, {
      entity: 'đơn hàng',
      label: savedOrder.orderCode,
      message: fullSpeech,
      onEnd: () => {
        startPostSaveVoiceCommandListener(savedOrder);
      },
    });
  };

  const handleApplyDepositToExistingOrder = (
    orderId: string,
    alert: ParsedTransferAlert
  ) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;

    const newDeposit = target.depositAmount + alert.amount;
    const newRemaining = Math.max(0, target.totalPrice + (target.shippingFee || 0) - newDeposit);
    const matchedBank =
      VIETNAMESE_BANKS.find(
        (b) =>
          alert.bankName &&
          stripAccentsLower(b.shortName).includes(stripAccentsLower(alert.bankName))
      ) || VIETNAMESE_BANKS[0];

    handleUpdateOrder(
      target.id,
      {
        ...target,
        depositAmount: newDeposit,
        depositMethod: alert.source === 'bank' ? 'transfer' : target.depositMethod,
        remainingAmount: newRemaining,
        bankId: alert.source === 'bank' ? matchedBank.id : target.bankId,
        bankName: alert.source === 'bank' ? matchedBank.shortName : target.bankName,
        paymentDeposit:
          alert.source === 'bank'
            ? {
                method: 'transfer',
                amount: newDeposit,
                bankName: matchedBank.shortName,
                bankCode: matchedBank.code,
                bankLogo: matchedBank.logo,
                accountNumber: savedBank.accountNumber,
                accountName: savedBank.accountOwner,
              }
            : { method: 'cash', amount: newDeposit },
      },
      { skipActionTts: true }
    );

    setIncomingTransferAlert(null);
    setShowExistingOrderPicker(false);
    dispatchActionTtsEvent('update', {
      entity: 'đơn hàng',
      label: target.orderCode,
      message: `Đã ghi nhận thêm ${formatVNMoneySpeech(alert.amount)} vào đơn ${target.orderCode} của ${target.customerName}. Còn lại ${formatVNMoneySpeech(newRemaining)}.`,
    });
  };

  const upsertNotificationHistoryLog = (
    item: NotificationItem,
    opts?: {
      logLine?: string;
      markRead?: boolean;
      source?: 'native' | 'internal';
      assistantWorkEligible?: boolean;
    }
  ) => {
    const nowMs = Date.now();
    const timeLabel = new Date(item.timestamp || nowMs).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const contentText = `${item.sender}: ${item.message}`;
    const retention = settingsRef.current.historyRetentionMonths ?? 3;
    setNotificationLogs((prev) => {
      const existing = prev.find((l) => l.id === item.id);
      if (existing) {
        return pruneNotificationLogs(
          prev.map((l) =>
            l.id === item.id
              ? {
                  ...l,
                  readAt: opts?.markRead ? new Date(nowMs).toISOString() : l.readAt,
                  source: opts?.source || l.source,
                  assistantWorkEligible: l.assistantWorkScanned
                    ? false
                    : (opts?.assistantWorkEligible ?? l.assistantWorkEligible),
                }
              : l
          ),
          retention
        );
      }
      const logEntry: NotificationLogEntry = {
        id: item.id,
        appName: item.appName,
        content: contentText,
        time: timeLabel,
        logLine:
          opts?.logLine || `Đã nhận thông báo: ${item.appName} - ${contentText} - ${timeLabel}`,
        timestampMs: nowMs,
        packageName: item.packageName,
        sender: item.sender,
        message: item.message,
        readAt: opts?.markRead ? new Date(nowMs).toISOString() : undefined,
        source: opts?.source,
        assistantWorkEligible: Boolean(opts?.assistantWorkEligible),
        assistantWorkScanned: false,
      };
      return pruneNotificationLogs([logEntry, ...prev], retention);
    });
  };

  const handleReadNotification = (item: NotificationItem) => {
    const speech = `Thông báo từ ${item.appName}. ${item.sender}: ${item.message}`;
    speakVietnamese(speech, {
      volume: settings.assistantVolume,
      persona: settings.voicePersona,
      enabled: true,
      interrupt: true,
    });
    setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, readAloud: true } : n)));
    upsertNotificationHistoryLog(item, { markRead: true });
  };

  const handleMarkNotificationRead = (item: NotificationItem) => {
    setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, readAloud: true } : n)));
    upsertNotificationHistoryLog(item, { markRead: true });
  };

  const handleMarkAllNotificationsRead = () => {
    const selectedPackageSet = new Set(apps.filter((a) => a.installed && a.selected).map((a) => a.packageName));
    const unreadTargets = notifications.filter(
      (n) => selectedPackageSet.has(n.packageName) && !n.readAloud
    );
    if (unreadTargets.length === 0) return;
    setNotifications((prev) =>
      prev.map((n) => (selectedPackageSet.has(n.packageName) ? { ...n, readAloud: true } : n))
    );
    unreadTargets.forEach((item) => upsertNotificationHistoryLog(item, { markRead: true }));
  };

  const handleClearAllHistory = () => {
    setNotificationLogs([]);
    dispatchActionTtsEvent('delete', {
      entity: 'lịch sử thông báo',
      message: 'Đã xóa toàn bộ lịch sử đọc thông báo',
    });
  };

  const handleReplayHistoryLog = (entry: NotificationLogEntry) => {
    speakVietnamese(`Thông báo từ ${entry.appName}. ${entry.content}`, {
      volume: settings.assistantVolume,
      persona: settings.voicePersona,
      enabled: true,
      interrupt: true,
    });
  };

  const clearProactiveVoiceSession = (suggestionId: string) => {
    if (activeProactiveVoiceSuggestionRef.current?.id !== suggestionId) return;
    if (proactiveReplyTimerRef.current) {
      window.clearTimeout(proactiveReplyTimerRef.current);
      proactiveReplyTimerRef.current = null;
    }
    setActiveProactiveVoiceSuggestion(null);
    void nativeStopAssistantSpeechOnly();
  };

  const handleConfirmBankPaymentFromSuggestion = (
    sug: ProactiveNotifSuggestion,
    orderId: string
  ) => {
    const sourceEvidence = sug.relatedEvidence?.length ? sug.relatedEvidence : [{
      notificationId: sug.notificationId,
      appName: sug.appName,
      packageName: sug.packageName,
      profileId: sug.profileId,
      sender: sug.sender,
      message: sug.rawMessage,
      timestamp: sug.receivedAt,
      amount: sug.extracted.amount,
      fingerprint: sug.fingerprint,
      kind: sug.group,
    }];
    const uniqueEvidence = Array.from(new Map(
      sourceEvidence
        .filter((entry) => entry.kind === 'bank_transfer' && (entry.notificationId || entry.fingerprint))
        .map((entry) => [entry.fingerprint || entry.notificationId, entry])
    ).values());
    if (sug.possibleDuplicate || uniqueEvidence.length === 0) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Chưa thể ghi nhận tiền',
        message: 'Thiếu chứng cứ ngân hàng rõ ràng hoặc có dấu hiệu trùng giao dịch. Hãy kiểm tra thủ công trước.',
      });
      return;
    }

    const identity = {
      customerName: sug.extracted.customerName || sug.sender,
      phone: sug.extracted.phone,
      productName: sug.extracted.productName,
    };
    const currentOrders = safeArray<Order>(ordersRef.current);
    const currentMatch = matchOpenOrdersForTransfer(currentOrders, identity);
    const eligibleOrderIds = currentMatch.status === 'matched'
      ? [currentMatch.order.id]
      : currentMatch.status === 'ambiguous'
        ? currentMatch.candidates.map((order) => order.id)
        : [];
    if (!eligibleOrderIds.includes(orderId)) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Đơn hàng không còn khớp',
        message: 'Danh sách công nợ vừa thay đổi. Hãy tải lại Lịch sử và chọn lại đơn chính xác.',
      });
      return;
    }

    const targetOrder = currentOrders.find((order) => order.id === orderId);
    if (!targetOrder || targetOrder.remainingAmount <= 0.0001) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Đơn không còn công nợ',
        message: 'Đơn hàng này đã được thanh toán đủ hoặc không còn tồn tại.',
      });
      return;
    }

    const normalizeReference = (value: string) => value.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const bankKey = normalizeReference(sug.extracted.bankName || uniqueEvidence[0]?.appName || 'bank');
    const receiptById = new Map<string, {
      id: string;
      method: 'transfer';
      amount: number;
      bankName: string;
      paidAt: string;
    }>();
    uniqueEvidence.forEach((entry) => {
      const message = stripAccentsLower(String(entry.message || ''));
      const codeMatch = message.match(/(?:ma giao dich|ma gd|transaction(?:\s*id)?|reference|ref|trace|ft)\s*[:#-]?\s*([a-z0-9-]{5,})/i);
      const notificationKey = String(entry.fingerprint || entry.notificationId);
      const receiptId = codeMatch?.[1]
        ? `banktx:${bankKey}:${normalizeReference(codeMatch[1])}`
        : `banknotice:${notificationKey}`;
      const timestamp = Date.parse(entry.timestamp || '');
      receiptById.set(receiptId, {
        id: receiptId,
        method: 'transfer',
        amount: Math.max(0, Number(entry.amount) || 0),
        bankName: sug.extracted.bankName || entry.appName || 'Ngân hàng',
        paidAt: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : new Date().toISOString(),
      });
    });
    const receiptCandidates = Array.from(receiptById.values()).filter((receipt) => receipt.amount > 0);

    if (receiptCandidates.length === 0) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Không đọc được số tiền',
        message: 'Thông báo ngân hàng chưa có số tiền riêng cho từng giao dịch. Không ghi một khoản tổng chưa được đối chiếu.',
      });
      return;
    }

    // Idempotency is checked across every order, not just the currently selected
    // order, so the same bank receipt cannot be applied to two orders.
    const alreadyRecordedIds = new Set(
      currentOrders.flatMap((order) => (order.paymentTransactions || []).map((transaction) => transaction.id))
    );
    const newReceipts = receiptCandidates.filter((receipt) => !alreadyRecordedIds.has(receipt.id));
    if (newReceipts.length === 0) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Giao dịch đã được ghi nhận',
        message: 'Các giao dịch ngân hàng trong hồ sơ này đã có trong lịch sử thu. Không cộng tiền lần nữa.',
      });
      return;
    }

    const amount = newReceipts.reduce((sum, receipt) => sum + receipt.amount, 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Không đọc được số tiền',
        message: 'Không có khoản tiền hợp lệ để ghi nhận.',
      });
      return;
    }
    if (amount > targetOrder.remainingAmount + 0.0001) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Số tiền lớn hơn dư nợ',
        message: `Tổng tiền mới ${formatVND(amount)} lớn hơn số còn nợ ${formatVND(targetOrder.remainingAmount)}. Không ghi nhận để tránh sai công nợ.`,
      });
      return;
    }

    const currentTransactions = Array.isArray(targetOrder.paymentTransactions)
      ? targetOrder.paymentTransactions
      : [];
    try {
      const updated = handleUpdateOrder(
        targetOrder.id,
        {
          ...targetOrder,
          remainingAmount: Math.max(0, Number(targetOrder.remainingAmount) - amount),
          paymentTransactions: [...currentTransactions, ...newReceipts],
        },
        { skipActionTts: true }
      );
      if (!updated) throw new Error('Không cập nhật được đơn hàng.');
      showCapsuleNotice({
        severity: 'success',
        title: 'Đã ghi nhận tiền vào đơn',
        message: `Đã ghi ${newReceipts.length} giao dịch, tổng ${formatVND(amount)} vào đơn #${updated.orderCode} của ${updated.customerName}. Còn nợ ${formatVND(updated.remainingAmount)}.`,
      });
      dispatchActionTtsEvent('update', {
        entity: 'thanh toán đơn hàng',
        label: updated.orderCode,
        message: `Đã xác nhận ${formatVND(amount)} từ ngân hàng cho đơn ${updated.orderCode}`,
      });
    } catch (error) {
      showCapsuleNotice({
        severity: 'error',
        title: 'Không ghi nhận được khoản tiền',
        message: error instanceof Error ? error.message : 'Không cập nhật được lịch sử thu của đơn.',
      });
    }
  };

  const handleCreateOrderFromProactiveSuggestion = (sug: ProactiveNotifSuggestion) => {
    // Native and in-app suggestion actions can arrive with older persisted payloads.
    // Validate and normalize them before touching navigation or order-form state.
    if (!sug || typeof sug !== 'object' || !String(sug.id || '').trim()) {
      showCapsuleNotice({
        severity: 'error',
        title: 'Không mở được đơn hàng',
        message: 'Gợi ý này thiếu mã nhận dạng. Anh mở Lịch sử và thử lại.',
      });
      return;
    }

    try {
      const extracted: ProactiveNotifSuggestion['extracted'] =
        sug.extracted && typeof sug.extracted === 'object'
          ? sug.extracted
          : { notes: '' };
      const customerName = normalizeVietnamesePersonName(String(extracted.customerName || sug.sender || '').trim());
      const phone = String(extracted.phone || '').trim();
      const productName = String(extracted.productName || '').trim();
      const rawAmount = Number(extracted.totalReceivedAmount || extracted.amount || 0);
      const depositAmount = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : undefined;
      const deliveryDateRaw = String(extracted.deliveryDate || '').trim();
      // Date inputs only accept YYYY-MM-DD. Do not feed natural-language dates such as "thứ 2".
      const deliveryDate = /^\\d{4}-\\d{2}-\\d{2}$/.test(deliveryDateRaw)
        ? deliveryDateRaw
        : undefined;

      if (sug.group === 'bank_transfer') {
        const match = matchOpenOrdersForTransfer(ordersRef.current, {
          customerName: customerName || sug.sender,
          phone,
          productName,
        });
        if (match.status === 'matched') {
          showCapsuleNotice({
            severity: 'warning',
            title: 'Tìm thấy đơn hàng còn công nợ',
            message: `Khách ${match.order.customerName} có đơn #${match.order.orderCode} còn nợ ${formatVND(match.order.remainingAmount)}. Chưa tạo đơn mới và chưa ghi nhận khoản chuyển. Hãy mở đúng đơn để đối chiếu giao dịch.`,
            details: `Khớp theo ${match.matchedBy === 'phone' ? 'số điện thoại' : 'tên khách'}. Mã đơn: ${match.order.orderCode}.`,
          });
          handleDeferProactiveSuggestion(sug.id);
          return;
        }
        if (match.status === 'ambiguous') {
          showCapsuleNotice({
            severity: 'warning',
            title: 'Cần chọn đúng đơn hàng',
            message: `Tìm thấy ${match.candidates.length} đơn còn công nợ của khách ${customerName || sug.sender}. Chưa tạo đơn mới và chưa ghi nhận khoản chuyển để tránh ghép nhầm.`,
            details: match.candidates.map((order) => `#${order.orderCode}: còn nợ ${formatVND(order.remainingAmount)} — ${order.productName}`).join('\\n'),
          });
          handleDeferProactiveSuggestion(sug.id);
          return;
        }
      }

      // Always open the actual "Tạo đơn" section. The tab may have been left on
      // Customers or Inventory when the notification bubble was tapped.
      setSalesSection('create');
      setOrderPrefill({
        customerName,
        phone,
        productName,
        depositAmount: sug.group === 'bank_transfer' || sug.group === 'deposit_debt'
          ? depositAmount
          : undefined,
        depositMethod: sug.group === 'bank_transfer' ? 'transfer' : undefined,
        bankName: String(extracted.bankName || '').trim() || undefined,
        deliveryDate,
        notes: String(extracted.notes || sug.rawMessage || '').trim(),
        autoFillNotice: `Gợi ý từ thông báo ${String(sug.appName || 'ứng dụng')} — anh kiểm tra lại thông tin trước khi lưu đơn.`,
      });

      clearProactiveVoiceSession(sug.id);
      const nextList = proactiveSuggestionsRef.current.map((item) =>
        item.id === sug.id ? { ...item, status: 'ordered' as const } : item
      );
      proactiveSuggestionsRef.current = nextList;
      setProactiveSuggestions(nextList);
      setActiveProactiveBanner((current) => (current?.id === sug.id ? null : current));
      setViewingProactiveOriginal((current) => (current?.id === sug.id ? null : current));

      nativeDismissFloatingBubble();
      setActiveNativeBubbleSession(null);
      handleSelectTab('orders');
    } catch (error) {
      console.error('[VĨ LƯƠNG] Không mở được biểu mẫu tạo đơn từ gợi ý:', error);
      showCapsuleNotice({
        severity: 'error',
        title: 'Không mở được biểu mẫu tạo đơn',
        message: error instanceof Error ? error.message : 'Có lỗi khi chuyển thông tin gợi ý sang tab Bán hàng. Dữ liệu gợi ý vẫn được giữ trong Lịch sử.',
      });
    }
  };

  const handleSaveCustomerReminderFromSuggestion = (sug: ProactiveNotifSuggestion) => {
    clearProactiveVoiceSession(sug.id);
    const displayName = normalizeVietnamesePersonName((sug.extracted.customerName || sug.sender || '').trim());
    const cleanPhone = normalizeVNPhone(sug.extracted.phone || '');

    if (displayName || cleanPhone) {
      setCustomers((prev) => {
        const currentCustomers = safeArray<Customer>(prev);
        const placeholderPhone = normalizeVNPhone('0900000000');
        const hasRealPhone = Boolean(cleanPhone && cleanPhone !== placeholderPhone);
        const exists = currentCustomers.some(
          (c) =>
            (hasRealPhone && [c.phone, ...(c.phoneAliases || [])].some((value) =>
              normalizeVNPhone(String(value || '')) === cleanPhone
            )) ||
            (displayName && stripAccentsLower(c.name) === stripAccentsLower(displayName))
        );
        if (exists) return currentCustomers;
        const newCustomer: Customer = {
          id: createBusinessRecordId('cust-pro'),
          name: displayName || `Khách ${cleanPhone}`,
          phone: cleanPhone,
          address: '',
          lastProduct: sug.extracted.productName || PROACTIVE_GROUP_LABELS[sug.group],
          lastOrderCode: 'CHUA-TAO',
          lastOrderDate: new Date().toISOString(),
          totalSpent: 0,
          totalDebt: 0,
          orderCount: 0,
        };
        return [newCustomer, ...currentCustomers];
      });
    }

    const targetIso =
      sug.extracted.deliveryDate || new Date().toISOString().slice(0, 10);
    const [yyyy, mm, dd] = targetIso.split('-');
    const targetDisplay = yyyy && mm && dd ? `${dd}/${mm}/${yyyy}` : targetIso;
    const reminderId = `rem-pro-${sug.id}`;
    const reminderRecord: CalendarReminderRecord = {
      id: reminderId,
      orderId: sug.id,
      orderCode: sug.group === 'delivery_warranty' ? 'NHAC-HEN' : 'NHAC-TB',
      customerName: displayName || 'Khách từ thông báo',
      phone: cleanPhone,
      productName: sug.extracted.productName || PROACTIVE_GROUP_LABELS[sug.group],
      type: 'delivery',
      targetDateIso: targetIso,
      targetDateDisplay: targetDisplay,
      title: `[Nhắc việc] ${displayName || sug.appName}${
        sug.extracted.productName ? ` — ${sug.extracted.productName}` : ''
      }`,
      description: sug.rawMessage,
      location: '',
      syncStatus: 'pending',
      updatedAt: new Date().toISOString(),
    };

    const existingIdx = calendarRemindersRef.current.findIndex((r) => r.id === reminderId);
    const updatedReminders =
      existingIdx >= 0
        ? calendarRemindersRef.current.map((r) => (r.id === reminderId ? reminderRecord : r))
        : [reminderRecord, ...calendarRemindersRef.current];
    calendarRemindersRef.current = updatedReminders;
    setCalendarReminders(updatedReminders);

    const nextSuggestions = proactiveSuggestionsRef.current.map((s) =>
      s.id === sug.id ? { ...s, status: 'reminded' as const } : s
    );
    proactiveSuggestionsRef.current = nextSuggestions;
    setProactiveSuggestions(nextSuggestions);
    setActiveProactiveBanner((cur) => (cur?.id === sug.id ? null : cur));
    setViewingProactiveOriginal((cur) => (cur?.id === sug.id ? null : cur));

    showCapsuleNotice({
      severity: 'success',
      message: 'Đã lưu khách & tạo nhắc nhở theo dõi.',
    });
  };

  const handleDeferProactiveSuggestion = (suggestionId: string) => {
    clearProactiveVoiceSession(suggestionId);
    const nextList = proactiveSuggestionsRef.current.map((s) =>
      s.id === suggestionId
        ? { ...s, status: 'deferred' as const, deferReason: 'Người dùng chọn nhắc lại sau' }
        : s
    );
    proactiveSuggestionsRef.current = nextList;
    setProactiveSuggestions(nextList);
    setActiveProactiveBanner((cur) => (cur?.id === suggestionId ? null : cur));
  };

  const handleMarkProactiveMessageReplied = (suggestionId: string) => {
    const current = proactiveSuggestionsRef.current.find((s) => s.id === suggestionId);
    if (!current || current.group !== 'unanswered_message') return;
    clearProactiveVoiceSession(suggestionId);
    const nextList = proactiveSuggestionsRef.current.map((s) =>
      s.id === suggestionId
        ? { ...s, status: 'replied' as const, deferReason: 'Người dùng xác nhận đã trả lời' }
        : s
    );
    proactiveSuggestionsRef.current = nextList;
    setProactiveSuggestions(nextList);
    setActiveProactiveBanner((cur) => (cur?.id === suggestionId ? null : cur));
    setViewingProactiveOriginal((cur) => (cur?.id === suggestionId ? null : cur));
    if (isNativeAndroid()) {
      const bridge = getBridge();
      const senderKey = String(current.sender || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const conversationKey = senderKey
        ? `unanswered|${String(current.profileId || '0')}|${current.packageName}|${senderKey}`
        : current.notificationId;
      void bridge?.cancelUnansweredMessageReminder?.({ notificationKey: conversationKey }).catch(() => {});
    }
    showCapsuleNotice({
      severity: 'success',
      title: 'Đã cập nhật trạng thái',
      message: 'Đã ghi nhận anh xác nhận đã trả lời tin nhắn.',
    });
  };

  const handleDismissProactiveSuggestion = (suggestionId: string) => {
    clearProactiveVoiceSession(suggestionId);
    const nextList = proactiveSuggestionsRef.current.map((s) =>
      s.id === suggestionId ? { ...s, status: 'dismissed' as const } : s
    );
    proactiveSuggestionsRef.current = nextList;
    setProactiveSuggestions(nextList);
    setActiveProactiveBanner((cur) => (cur?.id === suggestionId ? null : cur));
  };

  const handleMachinePaymentAlertAction = (payload: Record<string, unknown>) => {
    const action = String(payload.action || '').trim().toLowerCase();
    const notificationId = String(payload.notificationId || '').trim();
    const packageName = String(payload.packageName || '').trim();
    const profileId = String(payload.profileId || '0');
    const appName = String(payload.appName || packageName || 'Thông báo');
    const sender = String(payload.sender || '');
    const message = String(payload.message || '');
    if (action !== 'create' && action !== 'skip') return;

    let suggestion = proactiveSuggestionsRef.current.find((item) =>
      notificationId &&
      (item.notificationId === notificationId ||
        item.relatedEvidence?.some((evidence) => evidence.notificationId === notificationId)) &&
      (item.group === 'bank_transfer' || item.group === 'deposit_debt')
    );
    if (!suggestion) {
      suggestion = proactiveSuggestionsRef.current.find((item) =>
        (item.group === 'bank_transfer' || item.group === 'deposit_debt') &&
        item.packageName === packageName &&
        item.rawMessage.includes(message) &&
        String(item.profileId || '0') === profileId
      );
    }
    if (!suggestion && notificationId && packageName && message) {
      const item: NotificationItem = {
        id: notificationId, profileId, packageName, appName, sender, message,
        timestamp: new Date().toISOString(), readAloud: false,
      };
      const candidate = analyzeNotificationForProactivePrompt(
        item, safeArray<Customer>(customersRef.current),
        settingsRef.current, proactiveSuggestionsRef.current
      );
      if (candidate && (candidate.group === 'bank_transfer' || candidate.group === 'deposit_debt')) {
        const aggregation = mergeProactiveSuggestion(
          { ...candidate, profileId, status: 'deferred' },
          proactiveSuggestionsRef.current
        );
        proactiveSuggestionsRef.current = aggregation.items;
        setProactiveSuggestions(aggregation.items);
        suggestion = aggregation.suggestion;
      }
    }
    if (!suggestion) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Chưa khớp được gợi ý thanh toán',
        message: 'Thông báo vẫn được lưu trong Lịch sử. Mở Lịch sử để kiểm tra và tạo đơn.',
      });
      return;
    }
    if (action === 'create') handleCreateOrderFromProactiveSuggestion(suggestion);
    else handleDismissProactiveSuggestion(suggestion.id);
  };
  machinePaymentAlertActionHandlerRef.current = handleMachinePaymentAlertAction;

  const beginProactiveVoiceReply = (sug: ProactiveNotifSuggestion) => {
    const currentSuggestion = proactiveSuggestionsRef.current.find((item) => item.id === sug.id);
    if (currentSuggestion && currentSuggestion.status !== 'pending') return;
    setActiveProactiveVoiceSuggestion(sug);
    if (proactiveReplyTimerRef.current) window.clearTimeout(proactiveReplyTimerRef.current);

    triggerAssistantWakeSession('', 'manual_trigger');
    // One Assistant Work confirmation window only: stop listening after ten seconds.
    proactiveReplyTimerRef.current = window.setTimeout(() => {
      proactiveReplyTimerRef.current = null;
      handleDeferProactiveSuggestion(sug.id);
      showCapsuleNotice({
        severity: 'info',
        message: 'Chưa nhận được phản hồi trong 10 giây. Gợi ý vẫn được lưu để anh xử lý sau.',
      });
    }, 10000);
  };

  const handleReplayProactiveSuggestion = (sug: ProactiveNotifSuggestion) => {
    if (settings.proactiveNotifVoiceEnabled === false) return;
    const replayed = proactiveSuggestionsRef.current.map((item) =>
      item.id === sug.id ? { ...item, status: 'pending' as const, deferReason: undefined } : item
    );
    proactiveSuggestionsRef.current = replayed;
    setProactiveSuggestions(replayed);
    speakVietnamese(sug.speechPrompt, {
      volume: settings.assistantVolume,
      persona: settings.voicePersona,
      enabled: true,
      interrupt: true,
      channel: 'notification',
      onEnd: () => beginProactiveVoiceReply(sug),
    });
  };

  const handleProactiveVoiceReply = (command: string): boolean => {
    const pending = activeProactiveVoiceSuggestion;
    if (!pending) return false;
    if (proactiveReplyTimerRef.current) window.clearTimeout(proactiveReplyTimerRef.current);
    proactiveReplyTimerRef.current = null;
    const normalized = stripAccentsLower(command);
    const isMachinePaymentSuggestion =
      pending.group === 'bank_transfer' || pending.group === 'deposit_debt';

    if (pending.possibleDuplicate) {
      if (/\b(trung|lap lai|da nhan|giong giao dich|giao dich cu)\b/.test(normalized)) {
        setActiveProactiveVoiceSuggestion(null);
        handleDeferProactiveSuggestion(pending.id);
        return true;
      }
      if (/\b(giao dich moi|moi|khac|tao don|lap don)\b/.test(normalized)) {
        setActiveProactiveVoiceSuggestion(null);
        handleCreateOrderFromProactiveSuggestion(pending);
        return true;
      }
    } else if (/\b(co|tao don|lap don|dong y|duoc|ok)\b/.test(normalized)) {
      setActiveProactiveVoiceSuggestion(null);
      if (isMachinePaymentSuggestion) {
        handleCreateOrderFromProactiveSuggestion(pending);
      } else {
        handleSaveCustomerReminderFromSuggestion(pending);
      }
      return true;
    }

    if (/\b(de sau|de luc khac|luu lai|xu ly sau)\b/.test(normalized)) {
      setActiveProactiveVoiceSuggestion(null);
      handleDeferProactiveSuggestion(pending.id);
      return true;
    }
    if (/\b(khong|khong can|bo qua|huy)\b/.test(normalized)) {
      setActiveProactiveVoiceSuggestion(null);
      handleDismissProactiveSuggestion(pending.id);
      return true;
    }

    // Do not reopen the microphone or extend the ten-second window on unclear speech.
    setActiveProactiveVoiceSuggestion(null);
    handleDeferProactiveSuggestion(pending.id);
    showCapsuleNotice({
      severity: 'info',
      message: 'Em chưa nghe rõ. Gợi ý vẫn được lưu để anh chọn Tạo đơn máy hoặc Không.',
    });
    return true;
  };
  proactiveReplyHandlerRef.current = handleProactiveVoiceReply;

  const handleClearProactiveSuggestions = () => {
    if (proactiveReplyTimerRef.current) window.clearTimeout(proactiveReplyTimerRef.current);
    proactiveReplyTimerRef.current = null;
    if (activeProactiveVoiceSuggestionRef.current) {
      void nativeStopAssistantSpeechOnly();
    }
    setActiveProactiveVoiceSuggestion(null);
    proactiveSuggestionsRef.current = [];
    setProactiveSuggestions([]);
    setActiveProactiveBanner(null);
    showCapsuleNotice({
      severity: 'info',
      message: 'Đã dọn danh sách gợi ý thông báo.',
    });
  };


  const persistNativeShellActionResult = (
    action: string,
    payload: Record<string, unknown>,
    requestId?: string,
  ) => {
    try {
      localStorage.setItem('vl_native_settings_action_result', JSON.stringify({
        action,
        payload: requestId ? { ...payload, requestId } : payload,
        updatedAt: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      }));
    } catch {
      // Result status is best-effort UI feedback only; business data is stored separately.
    }
  };

  const nativeShellActionHandlersRef = useRef<Record<string, (payload: unknown) => void>>({});
  nativeShellActionHandlersRef.current = {
    'history:clearAll': () => handleClearAllHistory(),
    'history:replayLog': (payload) => {
      if (payload && typeof payload === 'object') handleReplayHistoryLog(payload as NotificationLogEntry);
    },
    'history:createOrderFromSuggestion': (payload) => {
      if (payload && typeof payload === 'object') handleCreateOrderFromProactiveSuggestion(payload as ProactiveNotifSuggestion);
    },
    'history:markSuggestionOrdered': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const id = String((payload as { id?: unknown }).id || '');
      if (!id) return;
      const nextList = proactiveSuggestionsRef.current.map((suggestion) =>
        suggestion.id === id ? { ...suggestion, status: 'ordered' as const } : suggestion
      );
      proactiveSuggestionsRef.current = nextList;
      setProactiveSuggestions(nextList);
      setActiveProactiveBanner((current) => (current?.id === id ? null : current));
      setViewingProactiveOriginal((current) => (current?.id === id ? null : current));
    },
    'history:saveReminderFromSuggestion': (payload) => {
      if (payload && typeof payload === 'object') handleSaveCustomerReminderFromSuggestion(payload as ProactiveNotifSuggestion);
    },
    'history:markSuggestionReplied': (payload) => {
      if (payload && typeof payload === 'object') {
        const id = String((payload as { id?: unknown }).id || '');
        if (id) handleMarkProactiveMessageReplied(id);
      }
    },
    'history:deferSuggestion': (payload) => {
      if (payload && typeof payload === 'object') {
        const id = String((payload as { id?: unknown }).id || '');
        if (id) handleDeferProactiveSuggestion(id);
      }
    },
    'history:dismissSuggestion': (payload) => {
      if (payload && typeof payload === 'object') {
        const id = String((payload as { id?: unknown }).id || '');
        if (id) handleDismissProactiveSuggestion(id);
      }
    },
    'history:replaySuggestion': (payload) => {
      if (payload && typeof payload === 'object') handleReplayProactiveSuggestion(payload as ProactiveNotifSuggestion);
    },
    'history:clearSuggestions': () => handleClearProactiveSuggestions(),
    'notification:read': (payload) => {
      if (payload && typeof payload === 'object') handleReadNotification(payload as NotificationItem);
    },
    'notification:markRead': (payload) => {
      if (payload && typeof payload === 'object') handleMarkNotificationRead(payload as NotificationItem);
    },
    'notification:markAllRead': () => handleMarkAllNotificationsRead(),
    'orders:saveBankAccount': (payload) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
      const item = payload as Partial<BankAccountSaved>;
      const bankId = String(item.bankId || '').trim().toLowerCase();
      const bankName = String(item.bankName || '').trim();
      const accountNumber = String(item.accountNumber || '').replace(/[^\d]/g, '');
      const accountOwner = String(item.accountOwner || '').trim();
      if (!bankId || !bankName || !accountNumber) return;
      setSavedBank({ bankId, bankName, accountNumber, accountOwner });
    },
    'orders:syncCalendarReminders': (payload) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
      const item = payload as { order?: unknown; isEdit?: unknown };
      if (!item.order || typeof item.order !== 'object' || Array.isArray(item.order)) return;
      const order = item.order as Order;
      if (!String(order.id || '').trim()) return;
      void syncWarrantyIfConfigured(order, Boolean(item.isEdit)).catch((error) => {
        showCapsuleNotice({
          severity: 'warning',
          title: 'Lịch giao máy & bảo hành',
          message: error instanceof Error ? error.message : 'Không cập nhật được lịch cho đơn Native.',
        });
      });
    },
    'orders:removeCalendarReminders': (payload) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
      const orderId = String((payload as { orderId?: unknown }).orderId || '').trim();
      if (!orderId) return;
      const next = removeOrderCalendarReminders(orderId, calendarRemindersRef.current);
      calendarRemindersRef.current = next;
      setCalendarReminders(next);
    },
    'customers:syncGoogleCalendar': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const item = payload as { requestId?: unknown; orders?: unknown; allowPatchExisting?: unknown };
      const requestId = String(item.requestId || '').trim();
      if (!requestId) return;
      void (async () => {
        try {
          const incoming = Array.isArray(item.orders) ? item.orders : [];
          const orderRows = incoming.filter((candidate): candidate is Order =>
            candidate !== null &&
            typeof candidate === 'object' &&
            !Array.isArray(candidate) &&
            Boolean(String((candidate as { id?: unknown }).id || '').trim())
          );
          if (orderRows.length === 0) throw new Error('Khách hàng chưa có đơn hàng để đồng bộ lịch.');

          if (!getGoogleAccessToken()) {
            throw new Error('Chưa có phiên Google Calendar hợp lệ. Hãy kết nối Google bằng luồng hiện có trong Cài đặt rồi thử lại.');
          }

          const orderIds = new Set<string>();
          let nextReminders = calendarRemindersRef.current;
          for (const order of orderRows) {
            const orderId = String(order.id || '').trim();
            if (!orderId) continue;
            orderIds.add(orderId);
            nextReminders = upsertOrderCalendarReminders(order, nextReminders).allReminders;
          }
          if (orderIds.size === 0) throw new Error('Không xác định được mã đơn để đồng bộ lịch.');

          calendarRemindersRef.current = nextReminders;
          setCalendarReminders(nextReminders);
          const targets = nextReminders.filter(
            (reminder) => orderIds.has(reminder.orderId) && reminder.syncStatus !== 'synced'
          );
          if (targets.length === 0) {
            persistNativeShellActionResult('customers:syncGoogleCalendar', {
              ok: true,
              syncedCount: 0,
              needsConfirmCount: 0,
              complete: true,
              message: 'Lịch giao máy và bảo hành của khách này đã được đồng bộ đầy đủ.',
            }, requestId);
            return;
          }

          const batch = await syncRemindersBatch(targets, nextReminders, {
            allowPatchExisting: Boolean(item.allowPatchExisting),
            onProgress: ({ completed, total, currentTitle }) => {
              persistNativeShellActionResult('customers:syncGoogleCalendar', {
                complete: false,
                message: `Đang đồng bộ Google Calendar (${completed}/${total}): ${currentTitle}`,
              }, requestId);
            },
          });
          calendarRemindersRef.current = batch.updatedAll;
          setCalendarReminders(batch.updatedAll);
          if (batch.authRequired) setGoogleAccessReady(false);

          const message = batch.needsConfirmReminders.length > 0
            ? 'Có ' + batch.needsConfirmReminders.length + ' sự kiện Google Lịch cũ đã thay đổi. Bấm xác nhận để cập nhật.'
            : batch.syncedCount > 0
              ? 'Đã đồng bộ ' + batch.syncedCount + ' lịch lên Google Calendar.'
              : batch.authRequired
                ? 'Phiên Google Calendar hết hạn hoặc chưa đủ quyền. Hãy đăng nhập Google lại.'
                : batch.errorMessage || 'Không có lịch mới cần đồng bộ.';
          persistNativeShellActionResult('customers:syncGoogleCalendar', {
            ok: !batch.authRequired && batch.needsConfirmReminders.length === 0 && !batch.errorMessage,
            syncedCount: batch.syncedCount,
            needsConfirmCount: batch.needsConfirmReminders.length,
            complete: true,
            message,
          }, requestId);
        } catch (error) {
          persistNativeShellActionResult('customers:syncGoogleCalendar', {
            ok: false,
            needsConfirmCount: 0,
            complete: true,
            message: error instanceof Error ? error.message : 'Không đồng bộ được Google Calendar.',
          }, requestId);
        }
      })();
    },
    'customers:syncGoogleContacts': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const item = payload as { requestId?: unknown; name?: unknown; phone?: unknown };
      const requestId = String(item.requestId || '').trim();
      if (!requestId) return;
      void syncCustomerToGoogleContacts(String(item.name || ''), String(item.phone || ''))
        .then((result) => {
          persistNativeShellActionResult('customers:syncGoogleContacts', {
            ok: result.ok,
            created: result.created,
            alreadyExists: Boolean(result.alreadyExists),
            message: result.message,
          }, requestId);
        })
        .catch((error) => {
          persistNativeShellActionResult('customers:syncGoogleContacts', {
            ok: false,
            message: error instanceof Error ? error.message : 'Không đồng bộ được Google Contacts.',
          }, requestId);
        });
    },
    'settings:getFirebaseDiagnostics': () => {
      const web = getFirebaseConfigDiagnostics();
      void nativeGetFirebaseAuthDiagnostics().then((native) => {
        persistNativeShellActionResult('settings:getFirebaseDiagnostics', {
          web: {
            source: web.source,
            hasBuildEnv: web.hasBuildEnv,
            hasSavedRuntimeConfig: web.hasSavedRuntimeConfig,
            isCompleteForWebAuth: web.isCompleteForWebAuth,
            isCompleteAllSix: web.isCompleteAllSix,
            projectId: web.config.projectId || '',
            missingRequiredKeys: web.missingRequiredKeys,
            missingOptionalKeys: web.missingOptionalKeys,
          },
          native: native ? {
            applicationId: native.applicationId || '',
            googleServicesConfigured: Boolean(native.googleServicesConfigured),
            defaultWebClientIdPresent: Boolean(native.defaultWebClientIdPresent),
            firebaseAppInitialized: Boolean(native.firebaseAppInitialized),
            androidProjectId: native.androidProjectId || '',
          } : null,
        });
      }).catch(() => {
        persistNativeShellActionResult('settings:getFirebaseDiagnostics', {
          web: {
            source: web.source,
            hasBuildEnv: web.hasBuildEnv,
            hasSavedRuntimeConfig: web.hasSavedRuntimeConfig,
            isCompleteForWebAuth: web.isCompleteForWebAuth,
            isCompleteAllSix: web.isCompleteAllSix,
            projectId: web.config.projectId || '',
            missingRequiredKeys: web.missingRequiredKeys,
            missingOptionalKeys: web.missingOptionalKeys,
          },
          native: null,
        });
      });
    },
    'settings:saveFirebaseConfig': (payload) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
      const item = payload as {
        apiKey?: unknown; authDomain?: unknown; projectId?: unknown;
        storageBucket?: unknown; messagingSenderId?: unknown; appId?: unknown;
      };
      const config = {
        apiKey: String(item.apiKey || ''),
        authDomain: String(item.authDomain || ''),
        projectId: String(item.projectId || ''),
        storageBucket: String(item.storageBucket || ''),
        messagingSenderId: String(item.messagingSenderId || ''),
        appId: String(item.appId || ''),
      };
      void saveRuntimeFirebaseConfig(config).then(async (diag) => {
        if (diag.config.projectId) {
          setSettings((previous) => ({ ...previous, firebaseProjectId: diag.config.projectId }));
        }
        const native = await nativeGetFirebaseAuthDiagnostics().catch(() => null);
        persistNativeShellActionResult('settings:saveFirebaseConfig', {
          ok: diag.isCompleteForWebAuth,
          message: diag.isCompleteForWebAuth
            ? 'Đã lưu Firebase Web config.'
            : 'Đã lưu nhưng còn thiếu: ' + diag.missingRequiredKeys.join(', '),
          web: {
            source: diag.source,
            isCompleteForWebAuth: diag.isCompleteForWebAuth,
            isCompleteAllSix: diag.isCompleteAllSix,
            projectId: diag.config.projectId || '',
            missingRequiredKeys: diag.missingRequiredKeys,
            missingOptionalKeys: diag.missingOptionalKeys,
          },
          native: native ? {
            applicationId: native.applicationId || '',
            googleServicesConfigured: Boolean(native.googleServicesConfigured),
            defaultWebClientIdPresent: Boolean(native.defaultWebClientIdPresent),
            firebaseAppInitialized: Boolean(native.firebaseAppInitialized),
            androidProjectId: native.androidProjectId || '',
          } : null,
        });
      }).catch((error) => {
        persistNativeShellActionResult('settings:saveFirebaseConfig', {
          ok: false,
          message: error instanceof Error ? error.message : 'Không lưu được Firebase Web config.',
        });
      });
    },
    'settings:clearFirebaseConfig': () => {
      void clearRuntimeFirebaseConfig().then((diag) => {
        setSettings((previous) => ({ ...previous, firebaseProjectId: diag.config.projectId || '' }));
        persistNativeShellActionResult('settings:clearFirebaseConfig', {
          ok: true,
          message: 'Đã xóa Firebase config lưu tay; biến môi trường/build mặc định vẫn được giữ.',
          web: {
            source: diag.source,
            isCompleteForWebAuth: diag.isCompleteForWebAuth,
            projectId: diag.config.projectId || '',
            missingRequiredKeys: diag.missingRequiredKeys,
          },
        });
      }).catch((error) => {
        persistNativeShellActionResult('settings:clearFirebaseConfig', {
          ok: false,
          message: error instanceof Error ? error.message : 'Không xóa được Firebase Web config.',
        });
      });
    },
    'settings:saveServiceKeys': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      void saveServiceApiKeys(payload as Partial<ServiceApiKeys>).then((saved) => {
        persistNativeShellActionResult('settings:saveServiceKeys', {
          message: 'Đã lưu khóa dịch vụ phụ trợ.',
          saved: Boolean(saved),
        });
      }).catch((error) => {
        persistNativeShellActionResult('settings:saveServiceKeys', {
          message: error instanceof Error ? error.message : 'Không lưu được khóa dịch vụ.',
        });
      });
    },
    'settings:saveInvoiceTemplate': (payload) => {
      const templateId = payload && typeof payload === 'object'
        ? String((payload as { templateId?: unknown }).templateId || '')
        : '';
      if (!templateId) return;
      try { localStorage.setItem('vl_invoice_template_v1', templateId); } catch {}
      setSettings((previous) => ({ ...previous, defaultInvoiceTemplate: templateId as AppSettings['defaultInvoiceTemplate'] }));
      persistNativeShellActionResult('settings:saveInvoiceTemplate', { message: 'Đã lưu mẫu hóa đơn.' });
    },
    'settings:saveWifiPrinter': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const item = payload as { name?: unknown; ip?: unknown; port?: unknown; lastConnectedAt?: unknown };
      const ip = String(item.ip || '').trim();
      const port = Number(item.port) || 9100;
      if (!ip || !Number.isInteger(port) || port < 1 || port > 65535) {
        persistNativeShellActionResult('settings:saveWifiPrinter', { message: 'Địa chỉ IP hoặc cổng máy in không hợp lệ.' });
        return;
      }
      const saved = {
        id: `wifi-${ip}-${port}`,
        name: String(item.name || '').trim() || `Máy in ${ip}`,
        ip,
        port,
        lastConnectedAt: String(item.lastConnectedAt || new Date().toISOString()),
      };
      try { localStorage.setItem('vl_saved_wifi_printer_v1', JSON.stringify(saved)); } catch {}
      setSettings((previous) => {
        const list = previous.wifiPrinters || [];
        return {
          ...previous,
          defaultWifiPrinter: saved,
          wifiPrinters: [saved, ...list.filter((p) => !(p.ip === ip && p.port === port))].slice(0, 6),
        };
      });
      persistNativeShellActionResult('settings:saveWifiPrinter', { message: `Đã lưu máy in ${saved.name}.` });
    },
    'settings:scanWifiPrinters': (payload) => {
      void nativeScanWifiPrinters().then((result) => {
        persistNativeShellActionResult('settings:scanWifiPrinters', {
          printers: result.printers || [],
          error: result.error || '',
        });
      }).catch((error) => {
        persistNativeShellActionResult('settings:scanWifiPrinters', {
          printers: [],
          error: error instanceof Error ? error.message : 'Không quét được máy in.',
        });
      });
    },
    'settings:testWifiPrinter': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const item = payload as { ip?: unknown; port?: unknown };
      const ip = String(item.ip || '').trim();
      const port = Number(item.port) || 9100;
      void nativeTestWifiPrinter(ip, port).then((result) => {
        persistNativeShellActionResult('settings:testWifiPrinter', {
          reachable: Boolean(result.reachable),
          error: result.error || '',
        });
      }).catch((error) => {
        persistNativeShellActionResult('settings:testWifiPrinter', {
          reachable: false,
          error: error instanceof Error ? error.message : 'Không kiểm tra được máy in.',
        });
      });
    },
    'settings:smartBackup': () => {
      void handleRunSmartBackup(true).then(() => {
        persistNativeShellActionResult('settings:smartBackup', {
          message: 'Đã tạo bản sao từ snapshot dữ liệu kinh doanh mới nhất. Kiểm tra trạng thái đồng bộ Google Drive.',
        });
      }).catch((error) => {
        persistNativeShellActionResult('settings:smartBackup', {
          message: error instanceof Error ? error.message : 'Sao lưu thất bại.',
        });
      });
    },
    'settings:shareNativeDbBackup': () => {
      void nativeSharePreMigrationDatabaseBackup().then((result) => {
        persistNativeShellActionResult('settings:shareNativeDbBackup', {
          message: result.shared
            ? `Đã mở chia sẻ bản sao DB: ${result.fileName || 'DB backup'}.`
            : result.error || 'Không tạo được bản sao DB Native.',
        });
      }).catch((error) => {
        persistNativeShellActionResult('settings:shareNativeDbBackup', {
          message: error instanceof Error ? error.message : 'Không chia sẻ được bản sao DB.',
        });
      });
    },
    'settings:restoreBackup': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      void handleRestoreBackupFromSettings(payload as LocalDatabaseSnapshot)
        .then(() => {
          persistNativeShellActionResult('settings:restoreBackup', {
            message: 'Đã khôi phục dữ liệu, đồng bộ Room Native và cập nhật toàn bộ thiết lập.',
          });
        })
        .catch((error) => {
          persistNativeShellActionResult('settings:restoreBackup', {
            message: error instanceof Error ? error.message : 'Không khôi phục được bản sao.',
          });
        });
    },
    'invoice:preview': (payload) => {
      const item = (payload && typeof payload === 'object' ? payload : {}) as { order?: unknown; options?: PrintOptionsConfig };
      if (!item.order || typeof item.order !== 'object') {
        persistNativeShellActionResult('invoice:preview', { message: 'Đơn hàng không hợp lệ.' });
        return;
      }
      setPreviewOpts({ openBluetooth: false, printOptions: item.options });
      setPreviewOrder(item.order as Order);
      persistNativeShellActionResult('invoice:preview', { message: 'Đã mở xem trước hóa đơn đầy đủ.' });
    },
    'invoice:exportPdf': (payload) => {
      const item = (payload && typeof payload === 'object' ? payload : {}) as { order?: unknown; options?: PrintOptionsConfig };
      if (!item.order || typeof item.order !== 'object') {
        persistNativeShellActionResult('invoice:exportPdf', { message: 'Đơn hàng không hợp lệ.' });
        return;
      }
      setPreviewOpts({ openBluetooth: false, autoSaveJpg: false, autoSavePdf: true, printOptions: item.options });
      setPreviewOrder(item.order as Order);
      persistNativeShellActionResult('invoice:exportPdf', { message: 'Đang tạo và lưu PDF hóa đơn theo tùy chọn đã chọn.' });
    },
    'invoice:exportJpg': (payload) => {
      const item = (payload && typeof payload === 'object' ? payload : {}) as { order?: unknown; options?: PrintOptionsConfig };
      if (!item.order || typeof item.order !== 'object') {
        persistNativeShellActionResult('invoice:exportJpg', { message: 'Đơn hàng không hợp lệ.' });
        return;
      }
      setPreviewOpts({ openBluetooth: false, autoSaveJpg: true, printOptions: item.options });
      setPreviewOrder(item.order as Order);
      persistNativeShellActionResult('invoice:exportJpg', { message: 'Đang tạo và lưu JPG hóa đơn theo tùy chọn đã chọn.' });
    },
    'invoice:savePrintFields': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      try {
        localStorage.setItem('vl_invoice_fields_v1', JSON.stringify(payload));
        persistNativeShellActionResult('invoice:savePrintFields', { message: 'Đã lưu tùy chọn in.' });
      } catch (error) {
        persistNativeShellActionResult('invoice:savePrintFields', {
          message: error instanceof Error ? error.message : 'Không lưu được tùy chọn in.',
        });
      }
    },
    'invoice:saveWifiPrinter': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const item = payload as { name?: unknown; ip?: unknown; port?: unknown };
      const ip = String(item.ip || '').trim();
      const port = Math.max(1, Math.min(65535, Math.trunc(Number(item.port) || 9100)));
      if (!ip || ip.length > 64) {
        persistNativeShellActionResult('invoice:saveWifiPrinter', { message: 'Địa chỉ IP máy in không hợp lệ.' });
        return;
      }
      const saved = {
        id: `wifi-${ip}-${port}`,
        name: String(item.name || '').trim() || `Máy in ${ip}`,
        ip,
        port,
        lastConnectedAt: new Date().toISOString(),
      };
      setSettings((previous) => ({
        ...previous,
        defaultWifiPrinter: saved,
        wifiPrinters: [
          saved,
          ...(previous.wifiPrinters || []).filter((printer) => !(printer.ip === ip && printer.port === port)),
        ].slice(0, 6),
      }));
      try { localStorage.setItem('vl_saved_wifi_printer_v1', JSON.stringify(saved)); } catch {}
      persistNativeShellActionResult('invoice:saveWifiPrinter', { message: 'Đã lưu máy in mặc định: ' + saved.name });
    },
    'invoice:testWifi': (payload) => {
      void (async () => {
        const item = (payload && typeof payload === 'object' ? payload : {}) as { ip?: unknown; port?: unknown };
        const ip = String(item.ip || '').trim();
        const port = Math.max(1, Math.min(65535, Math.trunc(Number(item.port) || 9100)));
        if (!ip || ip.length > 64) {
          persistNativeShellActionResult('invoice:testWifi', { message: 'Địa chỉ IP máy in không hợp lệ.' });
          return;
        }
        const result = await nativeTestWifiPrinter(ip, port);
        persistNativeShellActionResult('invoice:testWifi', {
          message: result.reachable
            ? 'Kết nối TCP ' + ip + ':' + port + ' thành công.'
            : result.error || 'Không kết nối được tới máy in.',
        });
      })().catch((error) => {
        persistNativeShellActionResult('invoice:testWifi', {
          message: error instanceof Error ? error.message : 'Không kiểm tra được máy in Wi-Fi.',
        });
      });
    },
    'invoice:testPrintWifi': (payload) => {
      void (async () => {
        const item = (payload && typeof payload === 'object' ? payload : {}) as {
          name?: unknown; ip?: unknown; port?: unknown;
        };
        const ip = String(item.ip || '').trim();
        const port = Math.max(1, Math.min(65535, Math.trunc(Number(item.port) || 9100)));
        if (!ip || ip.length > 64) {
          persistNativeShellActionResult('invoice:testPrintWifi', { message: 'Địa chỉ IP máy in không hợp lệ.' });
          return;
        }
        const result = await nativePrintOverWifi({
          ip,
          port,
          copies: 1,
          text: [
            '================================',
            '       VI LUONG BUSINESS',
            '          TEST PRINT',
            'Printer: ' + String(item.name || ip),
            new Date().toLocaleString('vi-VN'),
            'Wi-Fi TCP / ESC-POS',
            '================================',
            '',
          ].join('\n'),
        });
        persistNativeShellActionResult('invoice:testPrintWifi', {
          message: result.printed
            ? 'Đã gửi trang in thử tới ' + ip + ':' + port + '.'
            : result.error || 'Máy in không nhận trang in thử.',
        });
      })().catch((error) => {
        persistNativeShellActionResult('invoice:testPrintWifi', {
          message: error instanceof Error ? error.message : 'Không in thử được máy in Wi-Fi.',
        });
      });
    },
    'invoice:saveMediaOptions': (payload) => {
      if (!payload || typeof payload !== 'object') return;
      try {
        const item = payload as { includeImage?: unknown; includeBankLogo?: unknown };
        localStorage.setItem('vl_invoice_media_options_v1', JSON.stringify({
          includeImage: item.includeImage !== false,
          includeBankLogo: item.includeBankLogo !== false,
        }));
        persistNativeShellActionResult('invoice:saveMediaOptions', { message: 'Đã lưu tùy chọn hình ảnh hóa đơn.' });
      } catch (error) {
        persistNativeShellActionResult('invoice:saveMediaOptions', {
          message: error instanceof Error ? error.message : 'Không lưu được tùy chọn hình ảnh hóa đơn.',
        });
      }
    },
    'invoice:printWifi': (payload) => {
      void (async () => {
        try {
          if (!payload || typeof payload !== 'object') throw new Error('Thiếu dữ liệu hóa đơn.');
          const item = payload as { order?: unknown; options?: unknown; printer?: { ip?: unknown; port?: unknown } };
          if (!item.order || typeof item.order !== 'object') throw new Error('Đơn hàng không hợp lệ.');
          const order = item.order as Order;
          const rawOptions = (item.options && typeof item.options === 'object' ? item.options : {}) as Partial<PrintOptionsConfig>;
          const options: PrintOptionsConfig = {
            paperSize: rawOptions.paperSize || '80mm',
            customWidthMm: Number(rawOptions.customWidthMm) || 80,
            copies: rawOptions.copies === 2 || rawOptions.templateId === 'two_copy_carbon' ? 2 : 1,
            includeImage: Boolean(rawOptions.includeImage),
            includeSignature: rawOptions.includeSignature !== false,
            includeBankLogo: Boolean(rawOptions.includeBankLogo),
            templateId: rawOptions.templateId || 'standard',
            productImageOverride: rawOptions.productImageOverride,
            businessLogoUrl: settings.businessLogoUrl || '',
            fields: {
              showWarranty: rawOptions.fields?.showWarranty !== false,
              showMachinePrice: rawOptions.fields?.showMachinePrice !== false,
              showDeposit: rawOptions.fields?.showDeposit !== false,
              showRemaining: rawOptions.fields?.showRemaining !== false,
              showSalesHeader: rawOptions.fields?.showSalesHeader !== false,
              showBusinessLogo: rawOptions.fields?.showBusinessLogo !== false,
              showFragileNotice: rawOptions.fields?.showFragileNotice !== false,
            },
          };
          const saved = loadStorage<AppSettings['defaultWifiPrinter']>('vl_saved_wifi_printer_v1', settings.defaultWifiPrinter || null);
          const ip = String(item.printer?.ip || saved?.ip || '').trim();
          const port = Number(item.printer?.port || saved?.port || 9100);
          if (!ip) throw new Error('Chưa lưu địa chỉ IP máy in Wi-Fi.');
          const payloadBytes = await buildOrderEscPosPayload(order, settings.ownerName || 'Trần Vĩ Lương', options);
          const result = await nativePrintOverWifi({ ip, port, escPosBase64: escPosPayloadToBase64(payloadBytes), copies: options.copies });
          persistNativeShellActionResult('invoice:printWifi', {
            message: result.printed ? `Đã gửi hóa đơn ${order.orderCode || ''} tới ${ip}:${port}.` : result.error || 'Máy in không nhận lệnh.',
          });
        } catch (error) {
          persistNativeShellActionResult('invoice:printWifi', {
            message: error instanceof Error ? error.message : 'Không in được qua Wi-Fi.',
          });
        }
      })();
    },
    'invoice:printBluetooth': (payload) => {
      void (async () => {
        try {
          if (!payload || typeof payload !== 'object') throw new Error('Thiếu dữ liệu hóa đơn.');
          const item = payload as { order?: unknown; options?: unknown };
          if (!item.order || typeof item.order !== 'object') throw new Error('Đơn hàng không hợp lệ.');
          const order = item.order as Order;
          const rawOptions = (item.options && typeof item.options === 'object' ? item.options : {}) as Partial<PrintOptionsConfig>;
          const options: PrintOptionsConfig = {
            paperSize: rawOptions.paperSize || '80mm',
            customWidthMm: Number(rawOptions.customWidthMm) || 80,
            copies: rawOptions.copies === 2 || rawOptions.templateId === 'two_copy_carbon' ? 2 : 1,
            includeImage: Boolean(rawOptions.includeImage),
            includeSignature: rawOptions.includeSignature !== false,
            includeBankLogo: Boolean(rawOptions.includeBankLogo),
            templateId: rawOptions.templateId || 'standard',
            productImageOverride: rawOptions.productImageOverride,
            businessLogoUrl: settings.businessLogoUrl || '',
            fields: {
              showWarranty: rawOptions.fields?.showWarranty !== false,
              showMachinePrice: rawOptions.fields?.showMachinePrice !== false,
              showDeposit: rawOptions.fields?.showDeposit !== false,
              showRemaining: rawOptions.fields?.showRemaining !== false,
              showSalesHeader: rawOptions.fields?.showSalesHeader !== false,
              showBusinessLogo: rawOptions.fields?.showBusinessLogo !== false,
              showFragileNotice: rawOptions.fields?.showFragileNotice !== false,
            },
          };
          const result = await printOrderViaBluetooth({
            printer: getSavedBluetoothPrinter(),
            order,
            ownerName: settings.ownerName || 'Trần Vĩ Lương',
            options,
          });
          persistNativeShellActionResult('invoice:printBluetooth', { message: result.message });
        } catch (error) {
          persistNativeShellActionResult('invoice:printBluetooth', {
            message: error instanceof Error ? error.message : 'Không in được qua Bluetooth.',
          });
        }
      })();
    },
    'invoice:printAndroid': (payload) => {
      void (async () => {
        try {
          if (!payload || typeof payload !== 'object') throw new Error('Thiếu dữ liệu hóa đơn.');
          const item = payload as { order?: unknown; options?: unknown };
          if (!item.order || typeof item.order !== 'object') throw new Error('Đơn hàng không hợp lệ.');
          const order = item.order as Order;
          const rawOptions = (item.options && typeof item.options === 'object' ? item.options : {}) as Partial<PrintOptionsConfig>;
          const options: PrintOptionsConfig = {
            paperSize: rawOptions.paperSize || 'A4',
            customWidthMm: Number(rawOptions.customWidthMm) || 80,
            copies: rawOptions.copies === 2 || rawOptions.templateId === 'two_copy_carbon' ? 2 : 1,
            includeImage: Boolean(rawOptions.includeImage),
            includeSignature: rawOptions.includeSignature !== false,
            includeBankLogo: Boolean(rawOptions.includeBankLogo),
            templateId: rawOptions.templateId || 'standard',
            productImageOverride: rawOptions.productImageOverride,
            fields: {
              showWarranty: rawOptions.fields?.showWarranty !== false,
              showMachinePrice: rawOptions.fields?.showMachinePrice !== false,
              showDeposit: rawOptions.fields?.showDeposit !== false,
              showRemaining: rawOptions.fields?.showRemaining !== false,
              showSalesHeader: rawOptions.fields?.showSalesHeader !== false,
              showBusinessLogo: rawOptions.fields?.showBusinessLogo !== false,
              showFragileNotice: rawOptions.fields?.showFragileNotice !== false,
            },
          };
          const templateMeta = INVOICE_TEMPLATES.find((template) => template.id === options.templateId) || INVOICE_TEMPLATES[0];
          const templateClass = 'template-' + templateMeta.id;
          const templateAccent = /^#[0-9a-f]{6}$/i.test(templateMeta.accentHex) ? templateMeta.accentHex : '#1e3a8a';
          const lines = buildOrderLinesForEscPos(order, settings.ownerName || 'Trần Vĩ Lương', options);
          const escapeHtml = (value: string) => value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
          const safeInvoiceImageSource = (value: unknown): string => {
            const source = String(value || '').trim();
            if (/^data:image\/(?:png|jpe?g|webp);base64,/i.test(source)) return source;
            try {
              const parsed = new URL(source);
              return parsed.protocol === 'https:' ? parsed.toString() : '';
            } catch {
              return '';
            }
          };
          const imageTag = (source: string, alt: string, className: string) =>
            source
              ? `<img class="${className}" src="${escapeHtml(source)}" alt="${escapeHtml(alt)}">`
              : '';
          const productImageSource = options.includeImage
            ? safeInvoiceImageSource(options.productImageOverride || order.productImage)
            : '';
          const businessLogoSource = options.fields?.showBusinessLogo !== false
            ? safeInvoiceImageSource(settings.businessLogoUrl)
            : '';
          const signatureSource = options.includeSignature
            ? safeInvoiceImageSource(settings.signatureImageUrl)
            : '';
          const paymentDetails = [
            { label: 'Tiền cọc', detail: order.paymentDeposit },
            { label: 'Tiền còn lại', detail: order.paymentRemaining },
            { label: 'Phí vận chuyển', detail: order.shippingPayment },
          ].filter((entry) => entry.detail?.method === 'transfer');
          const bankLogoHtml = options.includeBankLogo
            ? paymentDetails
                .filter((entry) => safeInvoiceImageSource(entry.detail?.bankLogo))
                .map((entry) => imageTag(
                  safeInvoiceImageSource(entry.detail?.bankLogo),
                  entry.detail?.bankName || 'Ngân hàng',
                  'bank-logo',
                ))
                .join('')
            : '';
          const pageSize = options.paperSize === 'A4' || options.paperSize === 'A5' || options.paperSize === 'A6' || options.paperSize === 'A7'
            ? options.paperSize
            : options.paperSize === '100x150mm'
              ? '100mm 150mm'
              : `${options.paperSize === '58mm' ? 58 : options.paperSize === '110mm' ? 110 : options.paperSize === 'custom' ? options.customWidthMm : 80}mm auto`;
          const invoiceText = lines.map(escapeHtml).join('\n');
          const copiesHtml = Array.from({ length: options.copies === 2 ? 2 : 1 }, (_, index) => `
            <main class="invoice-copy">
              <header class="invoice-header">
                ${imageTag(businessLogoSource, settings.businessName || 'Vĩ Lương', 'brand-logo')}
                <div><h1>${escapeHtml(settings.businessName || 'VĨ LƯƠNG BUSINESS')}</h1>
                <p>${escapeHtml(templateMeta.headingText)}</p>
              </div>
              </header>
              ${imageTag(productImageSource, order.productName || 'Ảnh máy', 'product-image')}
              ${bankLogoHtml ? `<div class="bank-logos">${bankLogoHtml}</div>` : ''}
              <pre>${invoiceText}</pre>
              ${options.includeSignature ? `<footer class="signature">
                ${imageTag(signatureSource, 'Chữ ký', 'signature-image')}
                <span>${signatureSource ? '' : escapeHtml(settings.ownerName || 'Trần Vĩ Lương')}</span>
              </footer>` : ''}
              ${index === 0 && options.copies === 2 ? '<div class="copy-note">LIÊN 1</div>' : ''}
              ${index === 1 ? '<div class="copy-note">LIÊN 2</div>' : ''}
            </main>`).join('');
          const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
            <style>
              @page{size:${pageSize};margin:8mm}
              :root{--invoice-accent:${templateAccent}}
              *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#111;margin:0}
              .invoice-header{border-bottom:2px solid var(--invoice-accent)}
              .invoice-header h1{color:var(--invoice-accent)}
              .template-classic_table pre,.template-corporate_vat pre{border:1px solid var(--invoice-accent);padding:12px;border-radius:6px}
              .template-warranty_handover .invoice-header,.template-tech_service_ticket .invoice-header{border-bottom:3px solid #0d9488}
              .template-minimal_vip .invoice-header{justify-content:center;text-align:center;border-bottom:0}
              .template-thermal_k80 pre,.template-thermal_k58 pre{font-size:9pt;line-height:1.25;border-top:1px dashed var(--invoice-accent);border-bottom:1px dashed var(--invoice-accent);padding:8px}
              .template-thermal_k58_bold pre,.template-thermal_k58_photo pre{font-size:10.5pt;font-weight:800;line-height:1.35;border-top:2px dashed var(--invoice-accent);border-bottom:2px dashed var(--invoice-accent);padding:8px}
              .template-thermal_k110_photo pre{font-size:11pt;font-weight:700;line-height:1.4;padding:10px}
              .template-thermal_k110_photo .product-image{max-width:72mm;max-height:72mm;object-fit:contain;margin:4mm auto}
              .template-shipping_cod_label .invoice-copy{border:2px dashed var(--invoice-accent);padding:6mm}
              .template-deposit_receipt pre,.template-installment_ledger pre{border-left:4px solid var(--invoice-accent);padding:10px}
              .template-showroom_luxury .invoice-header{background:#1e293b;color:#fff;border-bottom:3px solid #d4af37;padding:12px}
              .template-showroom_luxury .invoice-header h1,.template-modern_gradient .invoice-header h1,.template-dark_monochrome .invoice-header h1{color:#fff}
              .template-modern_gradient .invoice-header{background:linear-gradient(110deg,#1d4ed8,#7c3aed);color:#fff;padding:12px}
              .template-factory_wholesale pre{border-left:5px solid var(--invoice-accent);padding-left:12px}
              .template-qr_banking_focus .bank-logos{justify-content:center;padding:12px;border:2px solid var(--invoice-accent)}
              .template-two_copy_carbon .invoice-copy{border:1px dashed #64748b;padding:6mm}
              .template-dark_monochrome .invoice-header{background:#111827;color:#fff}
              .template-gift_vip_care .invoice-header{border-bottom:3px double var(--invoice-accent)}
              .template-bilingual_en_vi pre{font-family:Arial,sans-serif;font-size:10.5pt}
              .invoice-copy{page-break-after:always;break-after:page;position:relative}
              .invoice-copy:last-child{page-break-after:auto;break-after:auto}
              .invoice-header{display:flex;align-items:center;gap:14px;border-bottom:2px solid var(--invoice-accent);padding-bottom:10px;margin-bottom:14px}
              .invoice-header h1{font-size:18px;margin:0 0 4px;color:var(--invoice-accent)}.invoice-header p{font-size:11px;margin:0;color:#475569}
              .brand-logo{width:58px;height:58px;object-fit:contain;border-radius:8px}
              .product-image{display:block;max-width:120px;max-height:145px;object-fit:contain;margin:8px auto}
              .bank-logos{display:flex;gap:8px;align-items:center;margin:10px 0}.bank-logo{width:28px;height:28px;object-fit:contain}
              pre{white-space:pre-wrap;overflow-wrap:anywhere;font:11pt/1.45 monospace;margin:8px 0}
              .signature{display:flex;min-height:72px;align-items:flex-end;justify-content:flex-end;gap:12px;border-top:1px solid #cbd5e1;padding-top:8px;font-weight:bold}
              .signature-image{max-width:160px;max-height:70px;object-fit:contain}
              .copy-note{font-size:9px;color:#64748b;text-align:right;margin-top:10px}
              @media print{img{break-inside:avoid}}
            </style></head><body class="${templateClass}">${copiesHtml}</body></html>`;
          const result = await nativePrintWithAndroidPrintManager({
            title: `Hóa đơn ${order.orderCode || order.id}`,
            html,
            paperSize: options.paperSize,
            orientation: 'portrait',
          });
          persistNativeShellActionResult('invoice:printAndroid', {
            message: result.started ? 'Đã mở Android Print Manager.' : result.error || 'Không mở được trình in Android.',
          });
        } catch (error) {
          persistNativeShellActionResult('invoice:printAndroid', {
            message: error instanceof Error ? error.message : 'Không in được qua Android Print Manager.',
          });
        }
      })();
    },
  };

  useEffect(() => {
    const handleNativeShellAction = (event: Event) => {
      const detail = (event as CustomEvent<{ action?: string; payload?: unknown }>).detail;
      const action = String(detail?.action || '');
      if (!action) return;
      nativeShellActionHandlersRef.current[action]?.(detail?.payload);
    };
    window.addEventListener('vl-native-shell-action', handleNativeShellAction);
    return () => window.removeEventListener('vl-native-shell-action', handleNativeShellAction);
  }, []);

  const handleIncomingNotification = (
    item: NotificationItem,
    opts?: { source?: 'native' | 'internal'; skipJsTts?: boolean; logLine?: string; assistantWorkEligible?: boolean }
  ) => {
    const fromSystemStatusBar = opts?.source === 'native';
    // Keep a searchable event log for History/Assistant Work, but never mirror
    // Android status-bar notifications into the app's own toast capsule/inbox.
    upsertNotificationHistoryLog(item, {
      logLine: opts?.logLine,
      source: fromSystemStatusBar ? 'native' : 'internal',
      assistantWorkEligible: fromSystemStatusBar && opts?.assistantWorkEligible !== false,
    });
    if (!fromSystemStatusBar) {
      const capsuleMessage = [item.sender, item.message].filter(Boolean).join(': ');
      showCapsuleNotice({
        severity: 'info',
        title: item.appName || 'Thông báo mới',
        message: capsuleMessage || 'Có thông báo mới.',
        details: capsuleMessage || 'Có thông báo mới.',
      });
    }

    // System status-bar notifications belong to Notification Reader: persist them
    // to History and honor the configured Reader/TTS mode, but do not start Assistant
    // Work or create-order prompts from the Reader event itself.
    const proactiveCandidate = fromSystemStatusBar
      ? null
      : analyzeNotificationForProactivePrompt(
          item,
          customers,
          settingsRef.current,
          proactiveSuggestionsRef.current
        );
    let proactiveSpokenHandled = false;
    if (proactiveCandidate) {
      const audioSnap = audioTaskManager.getSnapshot();
      const inQuiet = isWithinProactiveQuietHours(settingsRef.current);
      const canVoiceNow =
        document.visibilityState === 'visible' &&
        settingsRef.current.proactiveNotifVoiceEnabled !== false &&
        settingsRef.current.assistantEnabled &&
        !inQuiet &&
        !audioSnap.notificationPaused &&
        !audioSnap.mediaPlaying;

      let initialStatus: ProactiveNotifSuggestion['status'] = canVoiceNow
        ? 'pending'
        : 'deferred';
      let deferReason: string | undefined = !canVoiceNow
        ? inQuiet
          ? 'Đang trong giờ yên tĩnh — đã lưu gợi ý chờ.'
          : settingsRef.current.proactiveNotifVoiceEnabled === false
            ? 'Giọng nói trợ lý chủ động đang tắt — chỉ hiện bong bóng.'
            : !settingsRef.current.assistantEnabled
              ? 'Giọng nói trợ lý đang tắt — đã lưu gợi ý chờ.'
              : audioSnap.notificationPaused
              ? 'Đọc thông báo đang tạm dừng — đã lưu gợi ý chờ.'
              : audioSnap.mediaPlaying
                ? 'Đang phát nhạc/video — em sẽ nhắc sau khi phát xong.'
                : 'Ứng dụng khác đang dùng âm thanh — đã lưu gợi ý chờ.'
        : undefined;
      let spokenAt: string | undefined;

      if (canVoiceNow) {
        const dispatchStatus = audioTaskManager.enqueueOrSpeakNotification({
          id: `${item.id}-proactive`,
          signature: `proactive:${String(proactiveCandidate.fingerprint || '')}`.slice(0, 140),
          text: proactiveCandidate.speechPrompt,
          speakFn: () => {
            speakVietnamese(proactiveCandidate.speechPrompt, {
              volume: settingsRef.current.assistantVolume,
              persona: settingsRef.current.voicePersona,
              enabled: settingsRef.current.assistantEnabled,
              interrupt: false,
              channel: 'notification',
              onEnd: () => {
                const current = proactiveSuggestionsRef.current.find((item) => item.id === proactiveCandidate.id);
                if (current?.status === 'pending') beginProactiveVoiceReply(proactiveCandidate);
              },
            });
          },
        });
        if (dispatchStatus === 'spoken' || dispatchStatus === 'queued') {
          proactiveSpokenHandled = true;
          spokenAt = new Date().toISOString();
        } else {
          initialStatus = 'deferred';
          deferReason = 'Tạm hoãn phát âm do trùng hoặc bận — đã lưu gợi ý chờ.';
        }
      }

      const savedSuggestion: ProactiveNotifSuggestion = {
        ...proactiveCandidate,
        status: initialStatus,
        deferReason,
        spokenAt,
      };
      const nextList = [savedSuggestion, ...safeArray<ProactiveNotifSuggestion>(proactiveSuggestionsRef.current)].slice(0, 120);
      proactiveSuggestionsRef.current = nextList;
      setProactiveSuggestions(nextList);
      if (settingsRef.current.assistantEnabled && settingsRef.current.proactiveNotifVoiceEnabled !== false && !inQuiet) {
        setActiveProactiveVoiceSuggestion(savedSuggestion);
      }
      const isVerifiedMachinePayment = proactiveCandidate.group === 'bank_transfer' || proactiveCandidate.group === 'deposit_debt';
      if (!inQuiet && (!fromSystemStatusBar || isVerifiedMachinePayment)) {
        setActiveProactiveBanner(savedSuggestion);
        showCapsuleNotice({
          severity: 'info',
          title: `${savedSuggestion.appName} · ${PROACTIVE_GROUP_LABELS[savedSuggestion.group]}`,
          message: savedSuggestion.shortSummary,
          details: savedSuggestion.speechPrompt,
          durationMs: 10000,
          actions: [
            ...(isVerifiedMachinePayment
              ? [{
                  label: 'Tạo đơn máy',
                  primary: true,
                  onClick: () => handleCreateOrderFromProactiveSuggestion(savedSuggestion),
                }]
              : savedSuggestion.group === 'unanswered_message'
                ? [{
                    label: 'Đã trả lời',
                    primary: true,
                    onClick: () => handleMarkProactiveMessageReplied(savedSuggestion.id),
                  }, {
                    label: 'Nhắc lại sau',
                    onClick: () => handleDeferProactiveSuggestion(savedSuggestion.id),
                  }]
                : [{
                    label: 'Lưu khách & Nhắc',
                    onClick: () => handleSaveCustomerReminderFromSuggestion(savedSuggestion),
                  }]),
            {
              label: 'Xem gốc',
              onClick: () => setViewingProactiveOriginal(savedSuggestion),
            },
          ],
        });
      }
    }

    const readMode: NotificationReadMode = settings.notificationReadMode || 'selected';
    const isImportantNotif = () => {
      const combined = stripAccentsLower(`${item.appName} ${item.sender} ${item.message}`);
      return (
        /(bank|vcb|mb|techcombank|acb|bidv|vietin|tpbank|vpbank|momo|zalopay|chuyen khoan|bien dong so du|cuoc goi nho|missed call|\+\s*\d)/.test(
          combined
        )
      );
    };
    const isSelectedApp = () => {
      if (!item.packageName) return true;
      const selectedForProfile = apps.find((a) =>
        a.packageName === item.packageName &&
        String(a.profileId || '0') === String(item.profileId || '0')
      );
      if (selectedForProfile) return Boolean(selectedForProfile.selected);
      if (!item.profileId) {
        // Legacy notifications predate Android user IDs; match any selected
        // installed instance of that package rather than dropping history.
        const legacyMatch = apps.find((a) => a.packageName === item.packageName && a.selected);
        if (legacyMatch) return true;
      }
      return false;
    };
    const proactiveSilentMode = Boolean(
      proactiveCandidate && (
        settings.proactiveNotifVoiceEnabled === false ||
        isWithinProactiveQuietHours(settings)
      )
    );
    const shouldSpeak =
      !opts?.skipJsTts &&
      !proactiveSilentMode &&
      settings.notificationReadingEnabled !== false &&
      readMode !== 'off' &&
      (readMode === 'all' ||
        (readMode === 'selected' && isSelectedApp()) ||
        (readMode === 'important' && isImportantNotif()));

    const queueNotificationSpeech = (speechText: string) => {
      if (!shouldSpeak || proactiveSpokenHandled) return;
      const signature = String(stripAccentsLower(`${item.packageName || item.appName}|${item.sender}|${item.message}`) || '').slice(
        0,
        140
      );
      audioTaskManager.enqueueOrSpeakNotification({
        id: item.id,
        signature,
        text: speechText,
        speakFn: () => {
          speakVietnamese(speechText, {
            volume: settingsRef.current.assistantVolume,
            persona: settingsRef.current.voicePersona,
            enabled: settingsRef.current.notificationReadingEnabled !== false,
            interrupt: false,
            channel: 'notification',
          });
        },
      });
    };

    if (!fromSystemStatusBar && settings.autoOrderFromBankEnabled !== false) {
      const parsed = parseIncomingTransferNotification(item, customers);
      if (parsed) {
        if (!fromSystemStatusBar) {
          setNotifications((prev) => [{ ...item, readAloud: shouldSpeak }, ...prev]);
          setIncomingTransferAlert(parsed);
        }
        setShowExistingOrderPicker(false);
        const amountSpeech = formatVNMoneySpeech(parsed.amount);
        queueNotificationSpeech(
          parsed.source === 'bank'
            ? `${parsed.customerName} vừa chuyển khoản ${amountSpeech}`
            : `${parsed.customerName} vừa nhắn Zalo báo cọc ${amountSpeech}`
        );
        return;
      }
    }

    if (!fromSystemStatusBar) {
      setNotifications((prev) => [{ ...item, readAloud: shouldSpeak }, ...prev]);
    }
    const inquiry = fromSystemStatusBar ? null : detectCustomerInquiry({
      sender: item.sender,
      message: item.message,
      appName: item.appName,
      packageName: item.packageName,
    });
    if (inquiry) {
      recordCustomerInquiry({
        sender: item.sender,
        appName: item.appName,
        packageName: item.packageName,
        message: item.message,
        detectedProduct: inquiry.detectedProduct,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}-inq-alert`,
          role: 'assistant',
          text: inquiry.followUpPrompt,
          timestamp: new Date().toISOString(),
          actionSummary: `Khách hỏi giá: ${inquiry.detectedProduct}`,
        },
      ]);
    }
    const fullSpokenNotif = inquiry
      ? `Thông báo từ ${item.appName}. ${item.sender}: ${item.message}. ${inquiry.followUpPrompt}`
      : `Thông báo từ ${item.appName}. ${item.sender}: ${item.message}`;
    queueNotificationSpeech(fullSpokenNotif);
    // When native TTS already spoke the raw incoming notification on Android, follow up sequentially with the inquiry prompt
    if (inquiry && opts?.skipJsTts && !proactiveSpokenHandled && settingsRef.current.assistantEnabled && settingsRef.current.assistantReadAloud) {
      speakVietnamese(inquiry.followUpPrompt, {
        volume: settingsRef.current.assistantVolume,
        persona: settingsRef.current.voicePersona,
        enabled: true,
        interrupt: false,
        channel: 'notification',
      });
    }
  };
  handleIncomingNotificationRef.current = handleIncomingNotification;

  // Assistant Work consumes newly recorded Native History entries separately from
  // Notification Reader. Reader owns only notification TTS; this effect owns prompts.
  useEffect(() => {
    if (!appReady || settings.proactiveNotifAssistantEnabled === false) return;

    const pendingHistory = notificationLogs
      .filter((entry) =>
        entry.source === 'native' &&
        entry.assistantWorkEligible === true &&
        entry.assistantWorkScanned !== true &&
        !assistantWorkScannedHistoryIdsRef.current.has(entry.id)
      )
      .sort((a, b) => Number(a.timestampMs || 0) - Number(b.timestampMs || 0));

    if (pendingHistory.length === 0) return;
    let voicePromptQueued = false;
    const pendingIds = new Set(pendingHistory.map((entry) => entry.id));
    pendingIds.forEach((id) => assistantWorkScannedHistoryIdsRef.current.add(id));
    setNotificationLogs((previous) => previous.map((entry) =>
      pendingIds.has(entry.id)
        ? { ...entry, assistantWorkEligible: false, assistantWorkScanned: true }
        : entry
    ));

    for (const entry of pendingHistory) {
      const historyItem: NotificationItem = {
        id: entry.id,
        profileId: entry.profileId,
        packageName: String(entry.packageName || ''),
        appName: String(entry.appName || 'Thông báo'),
        sender: String(entry.sender || ''),
        message: String(entry.message || entry.content || ''),
        timestamp: new Date(entry.timestampMs || Date.now()).toISOString(),
        readAloud: Boolean(entry.readAt),
      };
      const candidate = analyzeNotificationForProactivePrompt(
        historyItem,
        customers,
        settingsRef.current,
        proactiveSuggestionsRef.current
      );
      if (!candidate) continue;
      // Events received during Android DND stay in History only; never replay after DND ends.
      if (settingsRef.current.respectDeviceDoNotDisturb === true && entry.dndSuppressedAtArrival) continue;
      // Message reminders must wait 10 minutes from the History timestamp.
      // Re-trigger this history scan when the delay expires; never speak on arrival.
      if (candidate.group === 'unanswered_message') {
        const ageMs = Date.now() - Number(entry.timestampMs || Date.now());
        const remainingMs = 10 * 60 * 1000 - ageMs;
        if (remainingMs > 0) {
          window.setTimeout(() => {
            assistantWorkScannedHistoryIdsRef.current.delete(entry.id);
            setNotificationLogs((previous) => previous.map((item) =>
              item.id === entry.id
                ? { ...item, assistantWorkEligible: true, assistantWorkScanned: false }
                : item
            ));
          }, remainingMs);
          continue;
        }
      }
      // App allowlist applies to message-style Assistant Work only.
      // Existing bank/deposit workflows remain independent and unchanged.
      const selectedMessagePackages = new Set(
        settingsRef.current.unansweredReplyReminderPackages ?? [
          'com.zing.zalo', 'com.facebook.orca', 'com.facebook.mlite', 'com.google.android.apps.messaging',
        ]
      );
      const messageAppKey = `${String(entry.profileId || '0')}:${historyItem.packageName}`;
      const messageAppSelected = selectedMessagePackages.has(messageAppKey)
        || (String(entry.profileId || '0') === '0' && selectedMessagePackages.has(historyItem.packageName));
      if (candidate.group === 'missed_call' &&
          settingsRef.current.proactiveNotifGroups?.missed_call === false) continue;
      if (
        candidate.group !== 'bank_transfer' &&
        candidate.group !== 'deposit_debt' &&
        candidate.group !== 'missed_call' &&
        (!messageAppSelected ||
          settingsRef.current.unansweredMessageReminderEnabled === false ||
          settingsRef.current.proactiveNotifGroups?.unanswered_message === false)
      ) continue;

      const quiet = isWithinProactiveQuietHours(settingsRef.current);
      const audioSnapshot = audioTaskManager.getSnapshot();
      const alreadyRemindedInBackground = entry.assistantWorkBackgroundHandled === true;
      const isMachinePayment =
        candidate.group === 'bank_transfer' || candidate.group === 'deposit_debt';
      // Native payment voice is owned by NotificationReaderService's shared
      // AudioCoordinator. Avoid a second JS speech prompt.
      // Native unanswered-message history entries are delivered by the delayed
      // WorkManager reminder only; do not produce a second foreground voice/banner.
      const nativeUnansweredMessage =
        candidate.group === 'unanswered_message' && entry.source === 'native';
      const canVoiceNow =
        !nativeUnansweredMessage &&
        !isMachinePayment &&
        !alreadyRemindedInBackground &&
        document.visibilityState === 'visible' &&
        settingsRef.current.proactiveNotifVoiceEnabled !== false &&
        settingsRef.current.assistantEnabled &&
        !quiet &&
        !audioSnapshot.notificationPaused &&
        !audioSnapshot.mediaPlaying &&
        !audioSnapshot.isListening &&
        !voicePromptQueued;
      const savedSuggestion: ProactiveNotifSuggestion = {
        ...candidate,
        profileId: entry.profileId,
        status: canVoiceNow ? 'pending' : 'deferred',
        deferReason: !canVoiceNow
          ? nativeUnansweredMessage
            ? 'Đã lưu trong Lịch sử và chờ dịch vụ nhắc sau 10 phút — không đọc lại nội dung tin nhắn.'
            : voicePromptQueued
            ? 'Đang chờ anh trả lời gợi ý trước đó — đã lưu gợi ý tiếp theo.'
            : alreadyRemindedInBackground
              ? 'Đã được nhắc bằng dịch vụ nền/khóa màn hình — chờ anh xác nhận.'
              : quiet
                ? 'Đang trong giờ yên tĩnh — đã lưu gợi ý chờ.'
            : settingsRef.current.proactiveNotifVoiceEnabled === false
              ? 'Giọng nói Assistant Work đang tắt — chỉ hiện gợi ý.'
              : !settingsRef.current.assistantEnabled
                ? 'Trợ lý giọng nói đang tắt — đã lưu gợi ý chờ.'
                : audioSnapshot.isListening
                  ? 'Trợ lý đang nghe lệnh khác — đã lưu gợi ý chờ.'
                  : audioSnapshot.notificationPaused
                    ? 'Đọc thông báo đang tạm dừng — đã lưu gợi ý chờ.'
                    : audioSnapshot.mediaPlaying
                      ? 'Đang phát nhạc/video — em sẽ nhắc sau khi phát xong.'
                      : 'Ứng dụng đang ở nền — đã lưu gợi ý chờ.'
          : undefined,
      };
      const aggregation = mergeProactiveSuggestion(
        savedSuggestion,
        safeArray<ProactiveNotifSuggestion>(proactiveSuggestionsRef.current)
      );
      const finalSuggestion = aggregation.suggestion;
      const nextSuggestions = aggregation.items;
      proactiveSuggestionsRef.current = nextSuggestions;
      setProactiveSuggestions(nextSuggestions);

      if (!quiet && (!nativeUnansweredMessage || isMachinePayment)) {
        setActiveProactiveBanner(finalSuggestion);
        showCapsuleNotice({
          severity: 'info',
          title: `${finalSuggestion.appName} · ${PROACTIVE_GROUP_LABELS[finalSuggestion.group]}`,
          message: finalSuggestion.shortSummary,
          details: finalSuggestion.speechPrompt,
          durationMs: 10000,
          actions: [
            ...(isMachinePayment
              ? [{
                  label: 'Tạo đơn máy',
                  primary: true,
                  onClick: () => handleCreateOrderFromProactiveSuggestion(finalSuggestion),
                }]
              : finalSuggestion.group === 'unanswered_message'
                ? [{
                    label: 'Đã trả lời',
                    primary: true,
                    onClick: () => handleMarkProactiveMessageReplied(finalSuggestion.id),
                  }, {
                    label: 'Nhắc lại sau',
                    onClick: () => handleDeferProactiveSuggestion(finalSuggestion.id),
                  }]
                : [{
                    label: 'Lưu khách & Nhắc',
                    primary: true,
                    onClick: () => handleSaveCustomerReminderFromSuggestion(finalSuggestion),
                  }]),
            {
              label: 'Không',
              onClick: () => handleDismissProactiveSuggestion(finalSuggestion.id),
            },
            {
              label: 'Xem gốc',
              onClick: () => setViewingProactiveOriginal(finalSuggestion),
            },
          ],
        });
      }

      if (canVoiceNow) {
        voicePromptQueued = true;
        setActiveProactiveVoiceSuggestion(finalSuggestion);
        const dispatchStatus = audioTaskManager.enqueueOrSpeakNotification({
          id: `${entry.id}-assistant-work`,
          signature: `assistant-work:${String(finalSuggestion.fingerprint || '')}`.slice(0, 140),
          text: finalSuggestion.speechPrompt,
          speakFn: () => {
            const current = proactiveSuggestionsRef.current.find((item) => item.id === finalSuggestion.id);
            if (current?.status !== 'pending') return;
            speakVietnamese(finalSuggestion.speechPrompt, {
              volume: settingsRef.current.assistantVolume,
              persona: settingsRef.current.voicePersona,
              enabled: settingsRef.current.assistantEnabled,
              interrupt: false,
              channel: 'notification',
              onEnd: () => {
                const current = proactiveSuggestionsRef.current.find((item) => item.id === finalSuggestion.id);
                if (current?.status === 'pending') beginProactiveVoiceReply(finalSuggestion);
              },
            });
          },
        });
        if (dispatchStatus !== 'spoken' && dispatchStatus !== 'queued') {
          const deferred = {
            ...finalSuggestion,
            status: 'deferred' as const,
            deferReason: 'Tạm hoãn Assistant Work do trùng hoặc bận — đã lưu gợi ý chờ.',
          };
          const updated = proactiveSuggestionsRef.current.map((item) =>
            item.id === finalSuggestion.id ? deferred : item
          );
          proactiveSuggestionsRef.current = updated;
          setProactiveSuggestions(updated);
          setActiveProactiveVoiceSuggestion(null);
        }
      }
    }
  }, [
    appReady,
    notificationLogs,
    customers,
    settings.proactiveNotifAssistantEnabled,
    settings.unansweredReplyReminderPackages,
    settings.proactiveNotifVoiceEnabled,
    settings.assistantEnabled,
    settings.proactiveQuietHoursEnabled,
    settings.proactiveQuietStartHour,
    settings.proactiveQuietEndHour,
  ]);

  const handleReplayLastNotificationTenTimes = async () => {
    const latest = notifications[0];
    const fallbackText = latest
      ? `Thông báo từ ${latest.appName}. ${latest.sender}: ${latest.message}`
      : 'Kiểm tra đọc thông báo Vĩ Lương Business';

    if (isNativeAndroid()) {
      const started = await nativeReplayLastNotificationTenTimes(fallbackText);
      if (started) return;
    }

    replayTimersRef.current.forEach((t) => window.clearTimeout(t));
    replayTimersRef.current = [];
    for (let i = 1; i <= 10; i++) {
      const delayMs = (i - 1) * 3200;
      const timerId = window.setTimeout(() => {
        speakVietnamese(`Lần ${i}: ${fallbackText}`, {
          volume: settings.assistantVolume,
          persona: settings.voicePersona,
          enabled: true,
          interrupt: true,
        });
      }, delayMs);
      replayTimersRef.current.push(timerId);
    }
  };

  const handleReadAllUnreadNotifications = () => {
    const selectedSet = new Set(apps.filter((a) => a.selected).map((a) =>
      `${String(a.profileId || '0')}:${a.packageName}`
    ));
    const legacySelectedSet = new Set(apps.filter((a) => a.selected).map((a) => a.packageName));
    const list = notifications.filter((n) =>
      selectedSet.has(`${String(n.profileId || '0')}:${n.packageName}`) ||
      (!n.profileId && legacySelectedSet.has(n.packageName))
    );
    if (list.length === 0) {
      speak('Hiện không có thông báo mới nào từ các ứng dụng đã chọn.');
      return;
    }
    handleReadNotification(list[0]);
  };



  useEffect(() => {
    const refreshWeatherFromNative = () => { void handleRefreshWeather(); };
    const replayNotificationFromNative = () => { void handleReplayLastNotificationTenTimes(); };
    const openZaloFromNative = (event: Event) => {
      const detail = (event as CustomEvent<{ phone?: unknown }>).detail;
      const phone = String(detail?.phone || '').trim();
      if (phone) void nativeOpenZalo(phone);
    };
    window.addEventListener('vl-native-overview-refresh-weather', refreshWeatherFromNative);
    window.addEventListener('vl-native-overview-replay-notification', replayNotificationFromNative);
    window.addEventListener('vl-native-overview-open-zalo', openZaloFromNative);
    return () => {
      window.removeEventListener('vl-native-overview-refresh-weather', refreshWeatherFromNative);
      window.removeEventListener('vl-native-overview-replay-notification', replayNotificationFromNative);
      window.removeEventListener('vl-native-overview-open-zalo', openZaloFromNative);
    };
  }, [handleRefreshWeather, handleReplayLastNotificationTenTimes]);

  return (
    <div
      className={`app-canvas theme-${settings.theme} h-[100dvh] lg:h-auto lg:min-h-[100dvh] flex flex-col overflow-hidden lg:overflow-visible lg:pb-10` }
    >
      {/* Lock-screen privacy shield: keep business data hidden while allowing the native
          FloatingBubbleService (a separate Android overlay window) to remain visible and usable. */}
      {isScreenLocked && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/95 backdrop-blur-2xl"
          aria-hidden="true"
        />
      )}

      {/* Top-Center Dynamic Island Weather Pill (never pushes layout down or covers controls) */}
      <DynamicWeatherIsland
        enabled={true}
        stormBadge={settings.weatherAlertEnabled && !weatherIslandDismissed ? stormBadge : null}
        weather={settings.weatherAlertEnabled && !weatherIslandDismissed ? weather : null}
        rainAlertMessage={settings.weatherAlertEnabled && !weatherIslandDismissed ? rainAlertMessage : null}
        hidden={isScreenLocked}
        onRefreshWeather={() => {
          setWeatherIslandDismissed(false);
          void runAutoStormCheck(false, false).catch(() => {});
        }}
        onDismiss={() => setWeatherIslandDismissed(true)}
        onOpenWeb={() => handleSelectTab('web')}
      />

      {/* Liquid Glass Top Header (Desktop 7-Tab Nav; hidden on mobile/tablet where bottom tab bar handles navigation) */}
      <header
        className={`hidden lg:block shrink-0 z-30 px-2.5 sm:px-4 md:px-6 pt-safe ${
          isScreenLocked ? 'opacity-0 pointer-events-none select-none' : ''
        }`}
      >
        <div className="hidden lg:flex max-w-7xl mx-auto app-card px-4 md:px-5 min-h-[60px] py-1.5 items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => handleSelectTab('overview')}
            className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 lg:flex-none cursor-pointer text-left"
          >
            <div
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl flex flex-col items-center justify-center shadow-md shrink-0"
              style={{
                background: 'linear-gradient(135deg, #4f46e5 0%, #9333ea 55%, #ec4899 100%)',
                border: '1px solid rgba(255,255,255,0.75)',
              }}
            >
              <svg width="20" height="20" viewBox="0 0 36 36" fill="none">
                <circle cx="18" cy="18" r="12" stroke="white" strokeWidth="2.8" strokeDasharray="3.2 2.8" />
                <circle cx="18" cy="18" r="5.5" fill="white" />
              </svg>
            </div>
            <span className="font-display font-extrabold text-sm sm:text-base md:text-lg tracking-tight truncate min-w-0">
              {settings.businessName}
            </span>
          </button>

          {/* Desktop 7-Tab 3D Icon Nav */}
          <nav className="hidden lg:flex items-center gap-1 overflow-x-auto py-1">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              const isCenterAssistant = tab.id === 'assistant';
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTab(tab.id)}
                  className={`min-h-[44px] px-2.5 py-1.5 rounded-2xl text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all duration-300 cursor-pointer ${
                    isCenterAssistant
                      ? active
                        ? 'bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-500 text-white ring-2 ring-white/90 shadow-[0_6px_22px_rgba(147,51,234,0.45)] scale-[1.06]'
                        : 'bg-purple-500/20 border border-purple-300/70 hover:bg-purple-500/30 shadow-md'
                      : active
                        ? 'bg-white/60 dark:bg-white/20 ring-2 ring-white/80 shadow-lg scale-[1.03]'
                        : 'opacity-65 hover:opacity-95'
                  }`}
                >
                  {isCenterAssistant ? (
                    <VLAssistantLogo className="w-8 h-8" state="idle" />
                  ) : (
                    <Icon3D name={tab.icon} size={28} className="w-6 h-6" />
                  )}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {googleProfile ? (
              <button
                type="button"
                onClick={() => handleSelectTab('settings')}
                title={`Đã đăng nhập: ${googleProfile.email}`}
                className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-2xl bg-white/45 dark:bg-white/15 border border-white/75 text-xs font-extrabold cursor-pointer hover:bg-white/60 transition-colors"
              >
                {googleProfile.photoURL ? (
                  <img
                    src={googleProfile.photoURL}
                    alt={googleProfile.displayName}
                    className="w-7 h-7 rounded-full object-cover border border-white"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Icon3D name="google" size={28} />
                )}
                <span className="max-w-[140px] truncate">
                  Xin chào {googleProfile.displayName || 'Trần Vĩ Lương'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setLoginRestoreModal({ step: 'login' })}
                className="hidden sm:flex btn-glass-secondary min-h-[38px] px-2.5 py-1 text-[11px] font-extrabold items-center gap-1.5 cursor-pointer"
              >
                <Icon3D name="google" size={28} />
                <span>Đăng nhập Google</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleSelectTab('orders')}
              className="btn-glass-3d min-h-[38px] sm:min-h-[42px] px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon3D name="add" size={28} className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
              <span>Lên đơn</span>
            </button>
          </div>
        </div>
      </header>

      {/* Independent Scrollable Main Content Container (reserves exact fixed bottom tab bar height) */}
      <main
        ref={mainScrollRef}
        onTouchStart={handleMainTouchStart}
        onTouchMove={handleMainTouchMove}
        onTouchEnd={handleMainTouchEnd}
        onTouchCancel={resetSwipeGesture}
        className={`app-main-scroll-region relative isolate flex-1 min-h-0 ${activeTab === 'assistant' ? 'overflow-hidden' : 'overflow-y-auto overscroll-y-contain touch-pan-y'} lg:overflow-visible w-full mx-auto ${(activeTab === 'web' || dedicatedPlayerRoute === 'oneplay') ? 'max-w-none px-0 pt-0' : 'max-w-7xl px-3 md:px-6'} ${
          activeTab === 'web' || dedicatedPlayerRoute === 'oneplay'
            ? 'pt-0'
            : settings.weatherAlertEnabled
              ? 'pt-[max(40px,calc(env(safe-area-inset-top)+34px))]'
              : activeTab === 'assistant'
                ? 'pt-2 sm:pt-3'
                : 'pt-2.5 sm:pt-3.5'
        } ${(activeTab === 'web' || dedicatedPlayerRoute === 'oneplay') ? 'lg:py-0' : 'lg:py-7'} ${isScreenLocked ? 'opacity-0 pointer-events-none select-none' : ''}`}
      >
        <React.Suspense fallback={<div className="min-h-[45vh] flex items-center justify-center text-xs font-semibold text-slate-500" role="status">Đang mở màn hình…</div>}>
        {/* Part 2: Non-intrusive Top Customer Habit Suggestion */}
        {activeTab === 'overview' &&
          !dismissedTopCustomerTip &&
          learnedHabits.topCustomer && (
            <div className="mb-4 app-card p-3.5 flex flex-wrap items-center justify-between gap-2.5 border border-violet-300/70">
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon3D name="customers" size={36} />
                <p className="text-xs font-extrabold">
                  💡 {learnedHabits.topCustomer.name} hay mua máy (
                  {learnedHabits.topCustomer.orderCount} lần), anh có muốn gọi cho{' '}
                  {learnedHabits.topCustomer.name} không?
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const topC = learnedHabits.topCustomer!;
                    const digits = (topC.phone || '').replace(/[^\d]/g, '');
                    if (digits.length < 8) {
                      const msg = `Khách ${topC.name} chưa có số điện thoại hợp lệ.`;
                      speakAction(msg);
                      showCapsuleNotice({
                        severity: 'warning',
                        title: 'Thiếu số điện thoại',
                        message: msg,
                      });
                      return;
                    }
                    await nativeCallPhone(topC.phone, topC.name);
                    speakAction(`Đang gọi cho ${topC.name}`);
                  }}
                  className="btn-glass-3d min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                >
                  Gọi ngay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOrderPrefill({
                      customerName: learnedHabits.topCustomer!.name,
                      phone: learnedHabits.topCustomer!.phone,
                    });
                    setSalesSection('create');
                    setActiveTab('orders');
                  }}
                  className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                >
                  Lên đơn cho {learnedHabits.topCustomer.name}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedTopCustomerTip(true)}
                  className="btn-glass-secondary min-h-[34px] px-2.5 text-xs font-bold cursor-pointer"
                >
                  Ẩn
                </button>
              </div>
            </div>
          )}
        {visitedTabs.includes('overview') && (
          <div className={activeTab === 'overview' ? 'block' : 'hidden'} aria-hidden={activeTab !== 'overview'}>
            <TabOverview
              orders={orders}
              customers={customers}
              inventory={inventory}
              weather={weather}
              weatherLoading={weatherLoading}
              theme={settings.theme}
              notificationLogs={notificationLogs}
              onReplayLastNotificationTenTimes={handleReplayLastNotificationTenTimes}
              onRefreshWeather={handleRefreshWeather}
              onNavigateTab={handleSelectTab}
              onPreviewOrder={setPreviewOrder}
              onEditOrder={handleEditOrderFromList}
              onDeleteOrder={handleDeleteOrder}
              onSpeakAction={speakAction}
              onActivateAssistant={() => {

                triggerAssistantWakeSession('', 'manual_trigger');
              }}
            />
          </div>
        )}

        {visitedTabs.includes('orders') && (
          <div className={activeTab === 'orders' ? 'block' : 'hidden'} aria-hidden={activeTab !== 'orders'}>
            <div className="mb-3 grid grid-cols-3 gap-2 rounded-2xl border border-white/60 bg-white/35 p-1.5 shadow-lg backdrop-blur-xl" role="tablist" aria-label="Danh mục bán hàng">
              {([
                { id: 'create', label: 'Tạo đơn' },
                { id: 'customers', label: 'Khách hàng' },
                { id: 'inventory', label: 'Kho hàng' },
              ] as const).map((item) => (
                <button key={item.id} type="button" role="tab" aria-selected={salesSection === item.id}
                  onClick={() => setSalesSection(item.id)}
                  className={`min-h-[40px] rounded-xl px-2 text-xs font-extrabold transition-all ${salesSection === item.id ? 'bg-gradient-to-r from-indigo-600 via-violet-600 to-blue-500 text-white shadow-md' : 'bg-white/55 text-slate-700 hover:bg-white/80'}`}>
                  {item.label}
                </button>
              ))}
            </div>
            {salesSection === 'create' && (
              <TabOrders
                            orders={orders}
                            customers={customers}
                            inventory={inventory}
                            savedBank={savedBank}
                            settings={settings}
                            learnedHabits={learnedHabits}
                            isActive={activeTab === 'orders' && salesSection === 'create'}
                            prefill={orderPrefill}
                            onClearPrefill={() => setOrderPrefill(null)}
                            onSaveOrder={handleSaveOrder}
                            onUpdateOrder={handleUpdateOrder}
                            onDeleteOrder={handleDeleteOrder}
                            onSaveBankAccount={setSavedBank}
                            onPreviewOrder={(ord) => {
                              setPreviewOpts({});
                              setPreviewOrder(ord);
                            }}
                            onSpeakAction={speakAction}
                            onSpeakUrgent={speakUrgent}
                            onAfterSaveOrder={handleAfterSaveOrder}
                            onReportAppError={reportAppError}
                            onOpenShopSettings={handleOpenShopSettings}
                          />
            )}
            {salesSection === 'inventory' && (
              <TabInventory
                            inventory={normalizeInventoryRecords(inventory)}
                            orders={normalizeOrderRecords(orders)}
                            onAddItem={(item) => {
                              setInventory((prev) => [
                                { ...item, id: createBusinessRecordId('inv'), createdAt: new Date().toISOString() },
                                ...safeArray<InventoryItem>(prev),
                              ]);
                              dispatchActionTtsEvent('save', {
                                entity: 'kho máy',
                                label: item.name,
                                message: `Đã lưu máy ${item.name} vào kho`,
                              });
                            }}
                            onUpdateItem={(id, item) => {
                              setInventory((prev) => safeArray<InventoryItem>(prev).map((entry) => entry.id === id ? { ...entry, ...item } : entry));
                              dispatchActionTtsEvent('save', {
                                entity: 'kho máy',
                                label: item.name,
                                message: `Đã cập nhật thông tin máy ${item.name} trong kho`,
                              });
                            }}
                            onDeleteItem={(id) => {
                              const currentInventory = safeArray<InventoryItem>(inventoryRef.current);
                              const targetItem = currentInventory.find((item) => item.id === id);
                              if (!targetItem) return false;
                              if (!persistBusinessDeletionMarker('inventory', id, googleProfile?.uid)) {
                                showCapsuleNotice({ severity: 'error', title: 'Chưa xóa máy', message: 'Không lưu được dấu an toàn trước khi xóa. Kiểm tra dung lượng bộ nhớ ứng dụng rồi thử lại.' });
                                return false;
                              }
                              const nextInventory = currentInventory.filter((item) => item.id !== id);
                              inventoryRef.current = nextInventory;
                              setInventory(nextInventory);
                              dispatchActionTtsEvent('delete', {
                                entity: 'kho máy',
                                label: targetItem.name,
                                message: `Đã xóa máy ${targetItem.name} khỏi kho`,
                              });
                              return true;
                            }}
                            onQuickCreateOrder={(item) => {
                              setOrderPrefill({
                                productName: item.name,
                                inventoryId: item.id,
                                productImage: item.imageUrl || item.imageUrls?.[0],
                                totalPrice: item.price,
                                warranty: item.warranty || '',
                              });
                              setSalesSection('create');
                              handleSelectTab('orders');
                            }}
                            onSpeakAction={speakAction}
                          />
            )}
            {salesSection === 'customers' && (
              <TabCustomers
                          customers={normalizeCustomerRecords(customers)}
                          orders={normalizeOrderRecords(orders)}
                          calendarReminders={calendarReminders}
                          googleProfile={googleProfile}
                          hasGoogleAccessToken={googleAccessReady && Boolean(getGoogleAccessToken())}
                          shopAddress={settings.shopAddress}
                          shopLat={settings.shopLat}
                          shopLon={settings.shopLon}
                          shopAddressConfigured={Boolean(settings.shopAddressConfigured)}
                          onOpenShopSettings={handleOpenShopSettings}
                          onOrderForCustomer={(customer) => {
                            setOrderPrefill({
                              customerName: customer.name,
                              phone: customer.phone,
                              address: customer.address,
                            });
                            setSalesSection('create');
                            handleSelectTab('orders');
                          }}
                          onEditOrder={(ord) => handleEditOrderFromList(ord)}
                          onDeleteOrder={handleDeleteOrder}
                          onDeleteCustomer={(customer) => {
                            const currentCustomers = safeArray<Customer>(customersRef.current);
                            const targetCustomer = currentCustomers.find((item) => item.id === customer.id);
                            if (!targetCustomer) return false;
                            if (!persistBusinessDeletionMarker('customers', targetCustomer.id, googleProfile?.uid)) {
                              showCapsuleNotice({ severity: 'error', title: 'Chưa xóa khách hàng', message: 'Không lưu được dấu an toàn trước khi xóa. Kiểm tra dung lượng bộ nhớ ứng dụng rồi thử lại.' });
                              return false;
                            }
                            const nextCustomers = currentCustomers.filter((item) => item.id !== targetCustomer.id);
                            customersRef.current = nextCustomers;
                            setCustomers(nextCustomers);
                            speakAction('Đã xóa hồ sơ khách hàng ' + targetCustomer.name + '. Lịch sử đơn hàng vẫn được giữ nguyên.');
                            return true;
                          }}
                          onUpdateCustomer={(customerId, updates) => {
                            const currentCustomers = safeArray<Customer>(customersRef.current);
                            const targetCustomer = currentCustomers.find((item) => item.id === customerId);
                            if (!targetCustomer) return false;
                            const nextPhone = String(updates.phone || '').trim();
                            const oldPhone = String(targetCustomer.phone || '').trim();
                            const phoneAliases = [...(targetCustomer.phoneAliases || [])];
                            if (oldPhone && nextPhone && normalizeVNPhone(oldPhone) !== normalizeVNPhone(nextPhone)
                              && !phoneAliases.some((phoneValue) => normalizeVNPhone(phoneValue) === normalizeVNPhone(oldPhone))) {
                              phoneAliases.push(oldPhone);
                            }
                            const nextCustomers = currentCustomers.map((item) => item.id === customerId
                              ? { ...item, name: updates.name.trim(), phone: nextPhone, address: updates.address.trim(), phoneAliases }
                              : item);
                            customersRef.current = nextCustomers;
                            setCustomers(nextCustomers);
                            speakAction('Đã cập nhật thông tin khách hàng ' + updates.name.trim() + '.');
                            return true;
                          }}
                          onSpeakAction={speakAction}
                          onSyncCustomerCalendar={async (customer, options) => {
                            const cPhone = normalizeVNPhone(customer.phone || '');
                            const targets = calendarRemindersRef.current.filter((r) => {
                              const rPhone = normalizeVNPhone(r.phone || '');
                              const matchesCustomer =
                                (cPhone && rPhone && cPhone === rPhone) ||
                                stripAccentsLower(r.customerName) === stripAccentsLower(customer.name);
                              return matchesCustomer && r.syncStatus !== 'synced';
                            });
                            if (targets.length === 0) {
                              return {
                                ok: true,
                                syncedCount: 0,
                                needsConfirmCount: 0,
                                message: 'Tất cả lịch giao máy và bảo hành của khách này đã đồng bộ rồi ạ.',
                              };
                            }
                            const batch = await syncRemindersBatch(targets, calendarRemindersRef.current, {
                              allowPatchExisting: options?.allowPatchExisting,
                            });
                            calendarRemindersRef.current = batch.updatedAll;
                            setCalendarReminders(batch.updatedAll);
                            if (batch.authRequired) {
                              setGoogleAccessReady(false);
                              return {
                                ok: false,
                                authRequired: true,
                                syncedCount: batch.syncedCount,
                                needsConfirmCount: batch.needsConfirmReminders.length,
                                message: 'Phiên Google Lịch cần đăng nhập lại để đồng bộ trực tiếp.',
                              };
                            }
                            if (batch.needsConfirmReminders.length > 0 && !options?.allowPatchExisting) {
                              return {
                                ok: batch.syncedCount > 0,
                                syncedCount: batch.syncedCount,
                                needsConfirmCount: batch.needsConfirmReminders.length,
                                message:
                                  batch.syncedCount > 0
                                    ? `Đã đồng bộ ${batch.syncedCount} sự kiện mới. Còn ${batch.needsConfirmReminders.length} sự kiện cũ đã sửa cần xác nhận cập nhật.`
                                    : `Có ${batch.needsConfirmReminders.length} sự kiện cũ vừa sửa, bấm Xác nhận cập nhật để ghi lên Google Lịch.`,
                              };
                            }
                            if (batch.syncedCount > 0) {
                              return {
                                ok: true,
                                syncedCount: batch.syncedCount,
                                needsConfirmCount: 0,
                                message: `Đã đồng bộ ${batch.syncedCount} sự kiện lên Google Lịch: ${batch.syncedSummaries.join(', ')}.`,
                              };
                            }
                            return {
                              ok: false,
                              syncedCount: 0,
                              needsConfirmCount: 0,
                              message: batch.errorMessage || 'Không thể đồng bộ lên Google Lịch lúc này.',
                            };
                          }}
                          onSignInAndSyncCustomer={async (customer) => {
                            try {
                              const res = await googleSignIn();
                              setGoogleProfile(res.profile);
                              setGoogleAccessReady(true);
                              setSettings((prev) => ({
                                ...prev,
                                ownerName: res.profile.displayName || prev.ownerName,
                                googleEmail: res.profile.email || prev.googleEmail,
                              }));
              
                              const cPhone = normalizeVNPhone(customer.phone || '');
                              const customerTargets = calendarRemindersRef.current.filter((r) => {
                                const rPhone = normalizeVNPhone(r.phone || '');
                                const matchesCustomer =
                                  (cPhone && rPhone && cPhone === rPhone) ||
                                  stripAccentsLower(r.customerName) === stripAccentsLower(customer.name);
                                return matchesCustomer && !r.googleEventId && r.syncStatus !== 'synced';
                              });
                              const allNewTargets = calendarRemindersRef.current.filter(
                                (r) => !r.googleEventId && r.syncStatus !== 'synced'
                              );
                              const targets = allNewTargets.length > 0 ? allNewTargets : customerTargets;
                              if (targets.length === 0) {
                                return {
                                  ok: true,
                                  syncedCount: 0,
                                  needsConfirmCount: 0,
                                  message: `Đã kết nối Google (${res.profile.email}). Tất cả sự kiện đã được đồng bộ.`,
                                };
                              }
                              const batch = await syncRemindersBatch(targets, calendarRemindersRef.current, {
                                allowPatchExisting: false,
                              });
                              calendarRemindersRef.current = batch.updatedAll;
                              setCalendarReminders(batch.updatedAll);
                              return {
                                ok: batch.syncedCount > 0 || !batch.errorMessage,
                                syncedCount: batch.syncedCount,
                                needsConfirmCount: batch.needsConfirmReminders.length,
                                message:
                                  batch.syncedCount > 0
                                    ? `Đã đăng nhập & đồng bộ ${batch.syncedCount} sự kiện lên Google Lịch (${batch.syncedSummaries.join(', ')}).`
                                    : batch.errorMessage || 'Đã đăng nhập Google thành công.',
                              };
                            } catch (err: unknown) {
                              return {
                                ok: false,
                                syncedCount: 0,
                                needsConfirmCount: 0,
                                message:
                                  err instanceof Error
                                    ? err.message
                                    : 'Chưa hoàn tất đăng nhập Google.',
                              };
                            }
                          }}
                          onSyncSingleReminder={async (reminder, allowPatchExisting) => {
                            const res = await syncReminderToGoogleCalendar(reminder, {
                              allowPatchExisting,
                            });
                            if (res.ok) {
                              const updated = calendarRemindersRef.current.map((r) =>
                                r.id === reminder.id
                                  ? {
                                      ...r,
                                      syncStatus: 'synced' as const,
                                      googleEventId: res.eventId || r.googleEventId,
                                      googleEventUrl: res.eventUrl || r.googleEventUrl,
                                      lastError: undefined,
                                      updatedAt: new Date().toISOString(),
                                    }
                                  : r
                              );
                              calendarRemindersRef.current = updated;
                              setCalendarReminders(updated);
                              return { ok: true, message: res.message };
                            }
                            if (res.reason === 'AUTH_REQUIRED') {
                              setGoogleAccessReady(false);
                              return { ok: false, authRequired: true, message: res.message };
                            }
                            return { ok: false, message: res.message };
                          }}
                          />
            )}
          </div>
        )}

        {visitedTabs.includes('assistant') && (
          <div className={activeTab === 'assistant' ? 'block h-full min-h-0' : 'hidden'} style={activeTab === 'assistant' ? { height: '100%' } : undefined} aria-hidden={activeTab !== 'assistant'}>
            <TabAssistant
              settings={settings}
              messages={messages}
              orders={orders}
              customers={customers}
              inventory={inventory}
              savedBank={savedBank}
              notifications={notifications}
              isTabActive={activeTab === 'assistant'}
              bgAssistantActive={bgAssistantActive}
              nativeBgStatus={nativeBgStatus}
              micPaused={micPaused}
              pocketPaused={pocketPaused}
              onToggleBackgroundAssistant={handleToggleBackgroundAssistant}
              onTogglePauseMic={() => setMicPaused((v) => !v)}
              onResumeMic={() => setMicPaused(false)}
              onTurnOffAllMic={handleTurnOffAllMic}
              showMiniBrowser={showMiniBrowser}
              onSetShowMiniBrowser={setShowMiniBrowser}
              miniBrowserRef={miniBrowserRef}
              activeEmbed={activeEmbed}
              onSetActiveEmbed={setActiveEmbed}
              onSetWebMediaPlayerVisible={setShowWebMediaPlayer}
              assistantMediaSafeMode={assistantMediaSafeMode}
              onSetAssistantMediaSafeMode={setAssistantMediaSafeMode}
              onOpenDedicatedMediaPlayer={openDedicatedMediaPlayer}
              onAddMessage={(msg) => setMessages((prev) => [...prev, msg])}
              onClearChat={() => setMessages([])}
              onUpdateSettings={(patch: Partial<AppSettings>) => setSettings((prev: AppSettings) => ({ ...prev, ...patch }))}
              onSpeakText={(t, onEnd) => speak(t, undefined, onEnd)}
              onReadNotifications={handleReadAllUnreadNotifications}
              onSaveVoiceOrder={(payload) => {
                const created = createOrderRecord(payload);
                return created;
              }}
              onNavigateTab={handleSelectTab}
              onOpenOrderInvoice={(ord, opts) => {
                setPreviewOpts(opts || {});
                setPreviewOrder(ord);
              }}
              onDeleteOrder={handleDeleteOrder}
              onClearTodayNotifications={() => {
                const todayIso = new Date().toISOString().slice(0, 10);
                setNotifications((prev) =>
                  safeArray<NotificationItem>(prev).filter((n) => String(n?.timestamp || '').slice(0, 10) !== todayIso)
                );
              }}
              onReadSingleNotification={handleReadNotification}
              learnedHabits={learnedHabits}
              externalCommand={pendingAssistantCommand}
              onConsumeExternalCommand={() => setPendingAssistantCommand(null)}
              onReportAppError={reportAppError}
              onOpenSettingsApiKeyGuide={() => {
                setOpenKeyGuideTrigger((v) => v + 1);
                handleSelectTab('settings');
              }}
            />
          </div>
        )}

        {(visitedTabs.includes('web') || dedicatedPlayerRoute === 'oneplay') && (
          <div
            className={dedicatedPlayerRoute === 'oneplay'
              ? (!assistantMediaSafeMode ? 'absolute inset-0 z-20 block overflow-y-auto overscroll-y-contain bg-gradient-to-b from-sky-50 via-white to-blue-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950' : 'hidden')
              : (activeTab === 'web' && !assistantMediaSafeMode ? 'block' : 'hidden')}
            aria-hidden={(activeTab !== 'web' && dedicatedPlayerRoute !== 'oneplay') || assistantMediaSafeMode}
          >
            <MediaPlaybackErrorBoundary>
            <TabWeb
              isTabActive={activeTab === 'web' || dedicatedPlayerRoute === 'oneplay'}
              assistantMediaSafeMode={assistantMediaSafeMode}
              showMiniBrowser={showMiniBrowser}
              onOpenMiniBrowser={(q) => {
                // A normal Web-tab browser session must show the website itself,
                // not retain the separate One Play surface from an earlier request.
                setShowWebMediaPlayer(false);
                setShowMiniBrowser(true);
                if (q) {
                  miniBrowserRef.current?.dispatchAction({
                    type: 'search',
                    query: q,
                    source: 'all',
                    speechReply: '',
                    actionLabel: `Tìm: ${q}`,
                  });
                }
              }}
              onCloseMiniBrowser={() => setShowMiniBrowser(false)}
              onHideMediaPlayer={() => setShowWebMediaPlayer(false)}
              miniBrowserRef={miniBrowserRef}
              activeEmbed={activeEmbed}
              onSetActiveEmbed={setActiveEmbed}
              showMediaPlayer={dedicatedPlayerRoute === 'oneplay' || (activeTab === 'web' && showWebMediaPlayer)}
              standalonePlayerMode={dedicatedPlayerRoute === 'oneplay'}
              onCloseStandalonePlayer={() => closeDedicatedMediaPlayer('oneplay')}
              bottomNavHidden={dedicatedPlayerRoute === 'oneplay' ? false : bottomNavAutoHidden}
              assistantMovieSessionActive={assistantMovieSessionRevision >= 0 && Boolean(assistantMovieSessionRef.current)}
              assistantMovieSessionRevision={assistantMovieSessionRevision}
              onUserScroll={handleBottomNavContentScroll}
              onContentSwipe={handleBottomNavVerticalSwipe}
              onBrowserFullScreenChange={setWebBrowserFullScreen}
            />
            </MediaPlaybackErrorBoundary>
          </div>
        )}

        {visitedTabs.includes('notifications') && (
          <div className={activeTab === 'notifications' ? 'block' : 'hidden'} aria-hidden={activeTab !== 'notifications'}>
            <TabNotifications
              settings={settings}
              apps={apps}
              notifications={notifications}
              notificationLogs={notificationLogs}
              weather={weather}
              weatherLoading={weatherLoading}
              weatherError={weatherError}
              onUpdateSettings={(patch: Partial<AppSettings>) => setSettings((prev: AppSettings) => ({ ...prev, ...patch }))}
              onUpdateApps={setApps}
              onReadNotification={handleReadNotification}
              onAddTestNotification={(item) => handleIncomingNotification(item)}
              onReplayLastNotificationTenTimes={handleReplayLastNotificationTenTimes}
              onTriggerRainAlert={() => {
                void runAutoStormCheck(true, true);
              }}
              onSpeakText={(t: string) => speakVietnamese(t, {
                volume: settings.assistantVolume,
                persona: settings.voicePersona,
                enabled: settings.notificationReadingEnabled !== false,
                interrupt: false,
              })}
              onReportAppError={reportAppError}
              onOpenAssistantTab={() => handleSelectTab('assistant')}
              onMarkAsRead={handleMarkNotificationRead}
              onMarkAllAsRead={handleMarkAllNotificationsRead}
              onOpenHistoryTab={() => handleSelectTab('history')}
            />
          </div>
        )}

        {visitedTabs.includes('history') && (
          <div className={activeTab === 'history' ? 'block' : 'hidden'} aria-hidden={activeTab !== 'history'}>
            <TabHistory
              logs={notificationLogs}
              orders={orders}
              onConfirmBankPaymentFromSuggestion={handleConfirmBankPaymentFromSuggestion}
              retentionMonths={settings.historyRetentionMonths ?? 3}
              onChangeRetentionMonths={(months) =>
                setSettings((prev) => ({ ...prev, historyRetentionMonths: months }))
              }
              onClearAllHistory={handleClearAllHistory}
              onReplayLog={handleReplayHistoryLog}
              onOpenNotificationsTab={() => handleSelectTab('notifications')}
              settings={settings}
              installedApps={apps}
              onUpdateSettings={(patch: Partial<AppSettings>) => setSettings((prev: AppSettings) => ({ ...prev, ...patch }))}
              proactiveSuggestions={proactiveSuggestions}
              onCreateOrderFromSuggestion={handleCreateOrderFromProactiveSuggestion}
              onSaveReminderFromSuggestion={handleSaveCustomerReminderFromSuggestion}
              onDeferSuggestion={handleDeferProactiveSuggestion}
              onDismissSuggestion={handleDismissProactiveSuggestion}
              onMarkSuggestionReplied={handleMarkProactiveMessageReplied}
              onReplaySuggestionPrompt={handleReplayProactiveSuggestion}
              onClearProactiveSuggestions={handleClearProactiveSuggestions}
            />
          </div>
        )}

        {visitedTabs.includes('settings') && (
          <div className={activeTab === 'settings' ? 'block' : 'hidden'} aria-hidden={activeTab !== 'settings'}>
            <TabSettings
            settings={settings}
            orders={orders}
            customers={customers}
            inventory={inventory}
            savedBank={savedBank}
            learnedHabits={learnedHabits}
            openKeyGuideTrigger={openKeyGuideTrigger}
            bgAssistantActive={bgAssistantActive}
            nativeBgStatus={nativeBgStatus}
            adaptiveVoiceDiagnostics={adaptiveVoiceDiagnostics}
            onToggleBackgroundAssistant={handleToggleBackgroundAssistant}
            onRefreshAdaptiveVoiceDiagnostics={async () => {
              const [bg, diag] = await Promise.all([
                nativeGetBackgroundAssistantStatus(),
                nativeGetAdaptiveVoiceDiagnostics(),
              ]);
              if (bg) setNativeBgStatus(bg);
              if (diag) setAdaptiveVoiceDiagnostics(diag);
              return diag;
            }}
            onUpdateSettings={(patch: Partial<AppSettings>) => setSettings((prev: AppSettings) => ({ ...prev, ...patch }))}
            onRestoreBackup={handleRestoreBackupFromSettings}
            onSpeakText={(t: string, persona?: AppSettings['voicePersona']) => speak(t, persona)}
            onSpeakWakeWordSaved={(t: string) => speakVietnamese(t, {
              volume: settings.assistantVolume,
              persona: settings.voicePersona,
              enabled: true,
              interrupt: false,
              channel: 'assistant',
            })}
            onDeleteHabit={(key: HabitKey) => {
              clearSingleHabitKey(key);
              setLearnedHabits(computeAndSaveHabits(orders, customers));
              dispatchActionTtsEvent('delete', {
                entity: 'thói quen',
                message: 'Đã xóa thói quen đã học',
              });
            }}
            onClearAllHabits={() => {
              clearAllLearnedHabits();
              setLearnedHabits(computeAndSaveHabits(orders, customers));
              dispatchActionTtsEvent('delete', {
                entity: 'thói quen',
                message: 'Đã xóa tất cả thói quen đã học',
              });
            }}
            onRelearnHabits={() => {
              resetHabitLearningBlocklist();
              setLearnedHabits(computeAndSaveHabits(orders, customers));
              dispatchActionTtsEvent('update', {
                entity: 'thói quen',
                message: 'Đã phân tích và học lại thói quen từ đơn hàng hiện có',
              });
            }}
            onSignedInProfile={(profile: GoogleUserProfile) => {
              setGoogleProfile(profile);
              setGoogleAccessReady(Boolean(getGoogleAccessToken()));
              setSettings((prev: AppSettings) => ({
                ...prev,
                ownerName: profile.displayName || prev.ownerName,
                googleEmail: profile.email || prev.googleEmail,
              }));
              if (settings.calendarWarrantySync) {
                void flushPendingCalendarReminders();
              }
            }}
            onSignedOutProfile={() => {
              setGoogleProfile(null);
              setGoogleAccessReady(false);
            }}
            onRunSmartBackupNow={() => handleRunSmartBackup(true)}
            onOpenRestoreModal={(step: OnboardingRestoreStep) => setLoginRestoreModal({ step })}
            onOpenLockPermissionsWizard={() => setShowLockPermissionsModal(true)}
            onTestLockScreenMode={() => setIsScreenLocked(true)}
            onOpenAssistantTab={() => handleSelectTab('assistant')}
            onTestOkAssistant={() => {

              triggerAssistantWakeSession('', 'manual_trigger');
              speak('Em nghe đây anh Lương');
            }}
            />
          </div>
        )}
        </React.Suspense>
        {/* Bottom navigation now participates in the app flex layout; no overlay spacer is needed. */}
        <div className="lg:hidden h-0 shrink-0 pointer-events-none" aria-hidden="true" />
      </main>

      {/* Mobile / Tablet 7-Tab Liquid Glass Bottom Bar — 3 + floating assistant + 3 */}
      <nav
        className={`vl-bottom-nav lg:hidden z-40 ${webBrowserFullScreen || keyboardOffset > 100 || (bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay') ? 'vl-bottom-nav-hidden' : ''}`}
        style={{
          // The mobile bar is fixed to the viewport; app-main-scroll-region reserves
          // its exact safe-area-aware height so no tab content or buttons sit underneath it.
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          width: '100%',
          flexShrink: 0,
          // Keep the navigation's layout box stable while it hides. Animating
          // height/padding here resized the main scroll viewport during touch scroll,
          // which can produce intermittent frame drops on Android WebView.
          overflow: 'visible',
          transform: webBrowserFullScreen || keyboardOffset > 100 || (bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay')
            ? 'translate3d(0, 100%, 0)'
            : 'translate3d(0, 0, 0)',
          opacity: webBrowserFullScreen || keyboardOffset > 100 || (bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay') ? 0 : 1,
          visibility: webBrowserFullScreen || keyboardOffset > 100 ? 'hidden' : 'visible',
          transition: 'transform 180ms ease-out, opacity 120ms ease-out',
          willChange: 'transform, opacity',
          pointerEvents: webBrowserFullScreen || keyboardOffset > 100 || (bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay') ? 'none' : 'auto',
        }}
        aria-hidden={webBrowserFullScreen || keyboardOffset > 100 || (bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay') || undefined}
      >
        <div className="vl-bottom-nav-grid">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            const isCenterAssistant = tab.id === 'assistant';

            if (isCenterAssistant) {
              return (
                <button
                  key={tab.id}
                  type="button"
                  onPointerDown={beginAssistantNavHold}
                  onPointerUp={endAssistantNavHold}
                  onPointerLeave={endAssistantNavHold}
                  onPointerCancel={endAssistantNavHold}
                  onContextMenu={(event) => event.preventDefault()}
                  onClick={() => {
                    if (assistantNavHoldTriggeredRef.current) {
                      assistantNavHoldTriggeredRef.current = false;
                      return;
                    }
                    handleSelectTab(tab.id);
                  }}
                  aria-label={assistantNavListening ? 'Trợ lý AI đang nghe' : tab.label}
                  aria-current={active ? 'page' : undefined}
                  aria-pressed={assistantNavListening}
                  className={`vl-bottom-nav-item vl-bottom-nav-center ${active ? 'is-active' : ''} ${assistantNavListening ? 'is-listening' : ''}`}
                >
                  <span className="vl-bottom-nav-orb-wrap">
                    <span className="vl-bottom-nav-orb">
                      <VLAssistantLogo className="w-9 h-9" state={assistantNavListening ? 'listening' : 'idle'} />
                    </span>
                    {assistantNavListening && <span className="vl-nav-listening-ripple" aria-hidden="true" />}
                  </span>
                  <span className="vl-bottom-nav-label vl-bottom-nav-center-label">{assistantNavListening ? 'ĐANG NGHE' : 'Trợ lý AI'}</span>
                </button>
              );
            }

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                aria-label={tab.id === 'notifications' ? 'Đọc tin' : tab.label}
                aria-current={active ? 'page' : undefined}
                className={`vl-bottom-nav-item ${active ? 'is-active' : ''}`}
              >
                <span className={`vl-bottom-nav-icon ${active ? `vl-nav-motion vl-nav-motion-${tab.id}` : ''}`}>
                  <Icon3D
                    name={tab.icon}
                    size={34}
                    activeTint={active ? 'purple' : undefined}
                  />
                </span>
                <span className="vl-bottom-nav-label">{tab.id === 'notifications' ? 'Đọc tin' : tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Explicit Confirmation Modal Before Updating Already-Synced Google Calendar Events */}
      {pendingCalendarPatchConfirm && pendingCalendarPatchConfirm.length > 0 && (
        <div className="fixed inset-0 z-[95] bg-slate-900/50 backdrop-blur-md flex items-end sm:items-center justify-center p-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:p-5">
          <div className="app-card max-w-md w-full p-5 space-y-3.5 shadow-2xl">
            <div className="flex items-center gap-2.5">
              <Icon3D name="calendar" size={36} />
              <div>
                <h3 className="text-base font-extrabold">Cập nhật sự kiện Google Lịch?</h3>
                <p className="text-xs app-text-muted">
                  Đơn hàng vừa sửa có sự kiện đã đồng bộ trước đó trên Google Lịch.
                </p>
              </div>
            </div>
            <div className="app-card-muted p-3 space-y-1.5 text-xs">
              {pendingCalendarPatchConfirm.map((rec) => (
                <p key={rec.id} className="font-bold">
                  • {rec.type === 'delivery' ? 'Giao máy' : 'Bảo hành'} ({rec.targetDateDisplay}) — {rec.customerName}
                </p>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const list = pendingCalendarPatchConfirm;
                  setPendingCalendarPatchConfirm(null);
                  await flushPendingCalendarReminders(list, true);
                }}
                className="btn-glass-3d flex-1 min-h-[40px] px-3 text-xs font-extrabold cursor-pointer"
              >
                Xác nhận cập nhật Google Lịch
              </button>
              <button
                type="button"
                onClick={() => setPendingCalendarPatchConfirm(null)}
                className="btn-glass-secondary min-h-[40px] px-3 text-xs font-bold cursor-pointer"
              >
                Giữ nguyên
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bank / Zalo Incoming Transfer Action Bubble (Part 2) */}
      {incomingTransferAlert && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-5">
          <div className="app-card max-w-md w-full p-5 space-y-3.5 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Icon3D
                  name={incomingTransferAlert.source === 'zalo' ? 'zalo' : 'bank'}
                  size={36}
                />
                <div>
                  <p className="text-xs font-extrabold uppercase text-emerald-700 dark:text-emerald-300">
                    {incomingTransferAlert.source === 'bank'
                      ? 'Biến động tiền vào Ngân hàng'
                      : 'Tin nhắn Zalo đặt cọc'}
                  </p>
                  <p className="text-base font-extrabold">
                    {incomingTransferAlert.customerName} —{' '}
                    {formatVND(incomingTransferAlert.amount)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIncomingTransferAlert(null);
                  setShowExistingOrderPicker(false);
                }}
                aria-label="Đóng thông báo chuyển khoản"
                className="btn-glass-secondary min-h-[34px] px-2.5 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Đóng</span>
              </button>
            </div>

            <p className="text-xs app-text-muted app-card-muted p-2.5">
              {incomingTransferAlert.noteContent}
            </p>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const alertData = incomingTransferAlert;
                  setIncomingTransferAlert(null);
                  setShowExistingOrderPicker(false);
                  setOrderPrefill({
                    customerName: alertData.customerName,
                    phone: alertData.phone || '',
                    address: alertData.address || '',
                    productName: alertData.productHint || '',
                    depositAmount: alertData.amount,
                    depositMethod: alertData.source === 'bank' ? 'transfer' : undefined,
                    bankName: alertData.bankName,
                    autoFillNotice: alertData.source === 'bank'
                      ? 'Máy gì, giá bao nhiêu anh? (Đã điền khách và khoản cọc chuyển khoản từ thông báo ngân hàng)'
                      : 'Máy gì, giá bao nhiêu anh? (Đã điền khách và khoản cọc; anh chọn phương thức nhận tiền)',
                  });
                  setSalesSection('create');
                  setActiveTab('orders');
                  speak('Máy gì, giá bao nhiêu anh?');
                }}
                className="btn-glass-3d flex-1 min-h-[42px] px-3 text-xs font-extrabold cursor-pointer"
              >
                Tạo đơn luôn
              </button>

              <button
                type="button"
                onClick={() => setShowExistingOrderPicker((v) => !v)}
                className="btn-glass-secondary min-h-[42px] px-3 text-xs font-bold cursor-pointer"
              >
                Đã có đơn rồi - Ghi cọc vào đơn cũ
              </button>

              <button
                type="button"
                onClick={() => {
                  setIncomingTransferAlert(null);
                  setShowExistingOrderPicker(false);
                }}
                className="btn-glass-secondary min-h-[42px] px-3 text-xs font-bold cursor-pointer"
              >
                Để sau
              </button>
            </div>

            {showExistingOrderPicker && (
              <div className="space-y-2 pt-2 border-t border-white/40 max-h-48 overflow-y-auto">
                <p className="text-xs font-extrabold">Chọn đơn cũ để cộng tiền cọc:</p>
                {safeArray<Order>(orders).slice(0, 6).map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() =>
                      handleApplyDepositToExistingOrder(ord.id, incomingTransferAlert)
                    }
                    className="w-full app-card-muted p-2.5 text-left text-xs flex items-center justify-between gap-2 hover:bg-white/45 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-extrabold truncate">
                        #{ord.orderCode} · {ord.customerName}
                      </p>
                      <p className="app-text-muted truncate">{ord.productName}</p>
                    </div>
                    <span className="font-mono font-bold text-purple-700 shrink-0">
                      Còn: {formatVND(ord.remainingAmount)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Proactive notification prompts are routed through the shared camera capsule. */}

      {/* Post-Save Order Read-Back Liquid Glass Card */}
      {postSaveReview && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-5">
          <div className="app-card max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Icon3D name="orders" size={36} />
                <div>
                  <h3 className="text-base font-extrabold">
                    Đã lưu đơn #{postSaveReview.order.orderCode} ✓
                  </h3>
                  <p className="text-xs app-text-muted">{postSaveReview.statusLine}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopPostSaveListener();
                  setPostSaveReview(null);
                  handleSelectTab('customers');
                }}
                aria-label="Đóng thẻ đọc lại đơn"
                className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Đóng</span>
              </button>
            </div>

            <div className="app-card-muted p-3.5 space-y-1 text-xs leading-relaxed">
              {postSaveReview.segments.map((seg, idx) => (
                <p key={idx} className="font-semibold">
                  • {seg}
                </p>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  stopPostSaveListener();
                  speak('Dạ vậy em lưu rồi nhé anh');
                  setPostSaveReview(null);
                  handleSelectTab('customers');
                }}
                className="btn-glass-3d min-h-[40px] px-3.5 text-xs font-bold cursor-pointer"
              >
                Đúng rồi
              </button>
              <button
                type="button"
                onClick={() => {
                  stopPostSaveListener();
                  const ord = postSaveReview.order;
                  setPostSaveReview(null);
                  setOrderPrefill({
                    editingOrderId: ord.id,
                    editingOrderCode: ord.orderCode,
                    inventoryId: ord.inventoryId,
                    customerName: ord.customerName,
                    phone: ord.phone,
                    address: ord.address,
                    productName: ord.productName,
                    productImage: ord.productImage,
                    totalPrice: ord.totalPrice,
                    depositAmount: ord.depositAmount,
                    depositMethod: ord.depositMethod,
                    remainingMethod: ord.remainingMethod,
                    shippingFee: ord.shippingFee,
                    deliveryDate: ord.deliveryDate,
                    bankId: ord.bankId,
                    bankName: ord.bankName,
                    bankAccountNumber: ord.bankAccountNumber,
                    bankAccountOwner: ord.bankAccountOwner,
                    warranty: ord.warranty,
                    notes: ord.notes,
                    autoFillNotice: `Đang sửa đơn #${ord.orderCode} (lưu sẽ cập nhật trực tiếp).`,
                  });
                  setSalesSection('create');
                  setActiveTab('orders');
                }}
                className="btn-glass-secondary min-h-[40px] px-3.5 text-xs font-bold cursor-pointer"
              >
                Sửa lại
              </button>
              <button
                type="button"
                onClick={() => {
                  stopPostSaveListener();
                  const ord = postSaveReview.order;
                  setPostSaveReview(null);
                  setPreviewOpts({ openBluetooth: false, autoSaveJpg: false });
                  setPreviewOrder(ord);
                }}
                className="btn-glass-secondary min-h-[40px] px-3.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Icon3D name="print" size={28} />
                <span>In đơn</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopPostSaveListener();
                  const ord = postSaveReview.order;
                  setPostSaveReview(null);
                  setPreviewOpts({ openBluetooth: false, autoSaveJpg: true });
                  setPreviewOrder(ord);
                }}
                className="btn-glass-secondary min-h-[40px] px-3.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Icon3D name="camera" size={28} />
                <span>Lưu JPG</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* A4 Print Invoice Modal */}
      {previewOrder && (
        <InvoiceModal
          order={previewOrder}
          settings={settings}
          initialOpenBluetooth={previewOpts.openBluetooth}
          autoSaveJpg={previewOpts.autoSaveJpg}
          autoSavePdf={previewOpts.autoSavePdf}
          initialPrintOptions={previewOpts.printOptions}
          onClose={() => {
            setPreviewOrder(null);
            setPreviewOpts({});
          }}
          onSpeakAction={speakAction}
          onSpeakUrgent={speakUrgent}
        />
      )}

      {/* Part 1, 2 & 3: Google Sign-In Onboarding & Full Backup Restore Modal */}
      {loginRestoreModal && (
        <GoogleLoginRestoreModal
          uid={googleProfile?.uid || ''}
          initialStep={loginRestoreModal.step}
          onClose={() => setLoginRestoreModal(null)}
          onDeferLogin={() => {
            sessionStorage.setItem('vl_login_deferred_session', '1');
            setLoginRestoreModal(null);
            showCapsuleNotice({
              severity: 'info',
              title: 'Đã bỏ qua đăng nhập',
              message: 'Dữ liệu vẫn lưu trên thiết bị. Có thể đăng nhập Google sau trong Cài đặt.',
            });
          }}
          onSignedIn={(profile: GoogleUserProfile) => {
            setGoogleProfile(profile);
            setGoogleAccessReady(Boolean(getGoogleAccessToken()));
            setSettings((prev: AppSettings) => ({
              ...prev,
              ownerName: profile.displayName || prev.ownerName,
              googleEmail: profile.email || prev.googleEmail,
            }));
            if (settings.calendarWarrantySync) {
              void flushPendingCalendarReminders();
            }
          }}
          onApplySnapshot={handleRestoreBackupFromSettings}
          onNavigateTab={handleSelectTab}
          onSpeakUrgent={speakUrgent}
        />
      )}

      {/* Autoplay-Blocked Global Liquid Glass Bubble */}
      {voiceRuntime.speechBlocked && !speechBlockedDismissed && (
        <div className="fixed bottom-24 vl-float-above-bottom-nav lg:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md">
          <div className="app-card p-3.5 sm:p-4 bg-amber-400/30 border-2 border-amber-300/95 shadow-2xl backdrop-blur-xl flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <Icon3D name="speaker" size={36} />
              <p className="text-xs sm:text-sm font-extrabold text-amber-950 dark:text-amber-50">
                Anh bấm vào màn hình 1 cái để em nói được nhé
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-voice-unlock-btn="true"
                onClick={() => {
                  setSettings((prev: AppSettings) => ({
                    ...prev,
                    assistantEnabled: true,
                    assistantReadAloud: true,
                  }));
                  unlockAudioForSpeech({
                    speakPending: Boolean(voiceRuntime.pendingBlockedText),
                    speakTestPhrase: !voiceRuntime.pendingBlockedText,
                    volume: settings.assistantVolume,
                    persona: settings.voicePersona,
                  });
                }}
                className="btn-glass-3d min-h-[40px] px-3.5 text-xs font-extrabold cursor-pointer shrink-0"
              >
                Bấm để bật tiếng
              </button>
              <button
                type="button"
                onClick={() => setSpeechBlockedDismissed(true)}
                aria-label="Đóng bong bóng bật tiếng"
                className="w-9 h-9 rounded-full bg-white/45 hover:bg-white/75 dark:bg-slate-800/60 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3-Step Lock Screen Assistant Permissions Wizard */}
      {showLockPermissionsModal && (
        <LockScreenPermissionsModal
          settings={settings}
          onUpdateSettings={(patch: Partial<AppSettings>) => setSettings((prev: AppSettings) => ({ ...prev, ...patch }))}
          onClose={() => setShowLockPermissionsModal(false)}
          onSpeakText={(t: string) => speak(t)}
        />
      )}

      {/* Biometric / PIN Lock-Screen Order Privacy Gate */}
      {showPinUnlockPrompt && (
        <div className="fixed inset-0 z-[80] bg-slate-950/75 backdrop-blur-xl flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (pinInput.trim() === '0000' || pinInput.trim() === '1234' || pinInput.trim().length >= 4) {
                setShowPinUnlockPrompt(false);
                setIsScreenLocked(false);
                unlockResolverRef.current?.(true);
                unlockResolverRef.current = null;
              }
            }}
            className="app-card max-w-sm w-full p-5 space-y-4 text-center shadow-2xl"
          >
            <div className="flex items-center justify-center">
              <Icon3D name="shield" size={48} />
            </div>
            <h3 className="text-base font-extrabold">Mở khóa để xem Đơn hàng &amp; Tiền</h3>
            <p className="text-xs app-text-muted">
              Để bảo mật khi khóa máy, anh bấm xác nhận vân tay hoặc nhập PIN (mặc định 0000).
            </p>
            <input
              type="password"
              inputMode="numeric"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Nhập PIN (0000)..."
              className="w-full min-h-[44px] px-3.5 text-center font-mono text-base app-input"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowPinUnlockPrompt(false);
                  setIsScreenLocked(false);
                  unlockResolverRef.current?.(true);
                  unlockResolverRef.current = null;
                }}
                className="btn-glass-3d flex-1 min-h-[42px] px-3 text-xs font-extrabold cursor-pointer"
              >
                Vân tay xác nhận
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPinUnlockPrompt(false);
                  unlockResolverRef.current?.(false);
                  unlockResolverRef.current = null;
                }}
                className="btn-glass-secondary min-h-[42px] px-4 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
            </div>
          </form>
        </div>
      )}

      {activeProactiveBanner &&
        (activeProactiveBanner.group === 'bank_transfer' || activeProactiveBanner.group === 'deposit_debt') && (
        <div className="fixed inset-x-3 top-[12%] z-[95] flex justify-center pointer-events-none">
          <section
            role="dialog"
            aria-label="Thông báo thanh toán máy đang chờ xử lý"
            className="pointer-events-auto app-card w-full max-w-lg p-4 sm:p-5 border border-violet-300/70 dark:border-violet-500/50 shadow-2xl backdrop-blur-2xl bg-white/95 dark:bg-slate-900/95"
          >
            <div className="flex items-start gap-3">
              <div className="shrink-0 w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-500 to-violet-600 text-white flex items-center justify-center shadow-lg">
                <BellRing className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold">Trợ lý Vĩ Lương · Phát hiện thanh toán máy</p>
                <p className="text-xs app-text-muted mt-1">{activeProactiveBanner.shortSummary}</p>
                {activeProactiveBanner.extracted.customerName && (
                  <p className="text-xs mt-2">Khách hàng: <strong>{activeProactiveBanner.extracted.customerName}</strong></p>
                )}
                {activeProactiveBanner.extracted.phone && (
                  <p className="text-xs mt-1">Điện thoại: <strong>{activeProactiveBanner.extracted.phone}</strong></p>
                )}
                {typeof (activeProactiveBanner.extracted.totalReceivedAmount || activeProactiveBanner.extracted.amount) === 'number' && (
                  <p className="text-xs mt-1">
                    {activeProactiveBanner.group === 'bank_transfer' ? 'Tiền ngân hàng báo Có:' : 'Số tiền được nhắc đến:'}{' '}
                    <strong>{formatVND(activeProactiveBanner.extracted.totalReceivedAmount || activeProactiveBanner.extracted.amount || 0)}</strong>
                  </p>
                )}
                {activeProactiveBanner.matchedBy && (activeProactiveBanner.relatedEvidence?.length || 0) > 1 && (
                  <p className="text-xs mt-1 text-emerald-600 dark:text-emerald-300">
                    Đối chiếu theo {activeProactiveBanner.matchedBy === 'phone' ? 'số điện thoại' : activeProactiveBanner.matchedBy === 'customer_name' ? 'tên khách hàng' : 'tài khoản chat'}.
                  </p>
                )}
                {activeProactiveBanner.possibleDuplicate && (
                  <p className="text-xs mt-1 text-amber-600 dark:text-amber-300">
                    Có thể trùng giao dịch trước. Kiểm tra lịch sử ngân hàng trước khi xác nhận tiền cọc.
                  </p>
                )}
                {(activeProactiveBanner.relatedEvidence?.length || 0) > 1 && (
                  <p className="text-xs mt-1 text-violet-600 dark:text-violet-300">Đã gom {activeProactiveBanner.relatedEvidence?.length} thông báo liên quan cùng khách.</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Đóng thông báo, giữ trong Lịch sử"
                title="Đóng thông báo"
                onClick={() => setActiveProactiveBanner(null)}
                className="shrink-0 w-8 h-8 rounded-full bg-slate-100/90 dark:bg-slate-700/80 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <button
                type="button"
                onClick={() => handleCreateOrderFromProactiveSuggestion(activeProactiveBanner)}
                className="btn-glass-3d min-h-[42px] px-3 text-xs font-extrabold"
              >
                Tạo đơn
              </button>
              <button
                type="button"
                onClick={() => handleDeferProactiveSuggestion(activeProactiveBanner.id)}
                className="btn-glass-secondary min-h-[42px] px-3 text-xs font-extrabold"
              >
                Để sau
              </button>
            </div>
          </section>
        </div>
      )}

      {/* App-wide capsule is reserved for notifications; media playback never creates a floating pill. */}
      <FloatingToastBubble />
      <div
        className={assistantMediaSafeMode ? 'hidden' : ''}
        aria-hidden={assistantMediaSafeMode}
      >
        <MediaPlaybackErrorBoundary>
          <LiquidMediaPlayer
            musicScreenOpen={dedicatedPlayerRoute === 'music'}
            onCloseMusicScreen={() => closeDedicatedMediaPlayer('music')}
          />
        </MediaPlaybackErrorBoundary>
      </div>
    </div>
  );
}
