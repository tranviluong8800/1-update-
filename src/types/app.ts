export type TabId =
  | 'overview'
  | 'orders'
  | 'customers'
  | 'inventory'
  | 'assistant'
  | 'web'
  | 'notifications'
  | 'history'
  | 'settings';

export type ThemeId = 'white' | 'cobalt' | 'sky' | 'liquid' | 'frosted';

export type PaymentMethod = 'cash' | 'transfer';
export type RemainingMethod = 'cash' | 'transfer' | 'cod';

export interface PaymentDetail {
  method: PaymentMethod;
  amount: number;
  bankName?: string;
  bankCode?: string;
  bankLogo?: string;
  accountNumber?: string;
  accountName?: string;
  /** Local receipt date/time, stored as ISO timestamp. */
  paidAt?: string;
}

/** A separately recorded receipt against the outstanding order balance. */
export interface PaymentTransaction extends PaymentDetail {
  id: string;
  paidAt: string;
}

export type VoicePersonaId =
  | 'gentle_girl'
  | 'northern_standard'
  | 'deep_male'
  | 'stephen_chow'
  | 'kid_cheerful';

export interface InventoryItem {
  id: string;
  name: string;
  price: number;
  stock: number;
  imageUrl?: string;
  imageUrls?: string[];
  videoUrl?: string;
  productionYear?: string;
  warranty?: string;
  condition?: string;
  createdAt: string;
}

export interface Order {
  id: string;
  orderCode: string;
  customerId?: string;
  /** Native/React stock linkage. Optional for legacy orders created before inventory tracking. */
  inventoryId?: string;
  quantity?: number;
  stockDeducted?: boolean;
  customerName: string;
  phone: string;
  address: string;
  productName: string;
  productImage?: string;
  totalPrice: number;
  depositAmount: number;
  depositMethod?: PaymentMethod;
  shippingFee: number;
  shippingPaidBy?: 'customer' | 'owner';
  shippingPayment?: PaymentDetail;
  remainingAmount: number;
  remainingMethod?: RemainingMethod;
  deliveryDate: string;
  bankId?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountOwner?: string;
  paymentDeposit?: PaymentDetail;
  paymentRemaining?: PaymentDetail;
  /** New partial receipts; optional so existing saved orders remain readable. */
  paymentTransactions?: PaymentTransaction[];
  warranty?: string;
  notes?: string;
  createdAt: string;
  status: 'paid' | 'partial' | 'pending';
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  /** Previous phone numbers retained to keep historical orders linked after an edit. */
  phoneAliases?: string[];
  address: string;
  lastProduct: string;
  lastOrderCode: string;
  lastOrderDate: string;
  totalSpent: number;
  totalDebt: number;
  orderCount: number;
}

export interface CalendarReminderRecord {
  id: string;
  orderId: string;
  orderCode: string;
  customerName: string;
  phone: string;
  productName: string;
  type: 'delivery' | 'warranty';
  targetDateIso: string;
  targetDateDisplay: string;
  title: string;
  description: string;
  location: string;
  syncStatus: 'pending' | 'synced' | 'error';
  googleEventId?: string;
  googleEventUrl?: string;
  lastError?: string;
  updatedAt: string;
}

export interface BankAccountSaved {
  bankId: string;
  bankName: string;
  accountNumber: string;
  accountOwner: string;
}

export interface MonitoredApp {
  profileId?: string;
  profileLabel?: string;
  isClone?: boolean;
  packageName: string;
  name: string;
  category: 'social' | 'bank' | 'system' | 'business' | 'delivery' | 'weather' | 'calendar' | 'alarm';
  isSystem: boolean;
  installed: boolean;
  selected: boolean;
  iconBase64?: string;
}

export interface NotificationItem {
  id: string;
  profileId?: string;
  packageName: string;
  appName: string;
  sender: string;
  message: string;
  timestamp: string;
  readAloud: boolean;
}

export interface NotificationLogEntry {
  id: string;
  appName: string;
  content: string;
  time: string;
  logLine: string;
  timestampMs?: number;
  packageName?: string;
  profileId?: string;
  sender?: string;
  message?: string;
  readAt?: string;
  source?: 'native' | 'internal';
  assistantWorkEligible?: boolean;
  assistantWorkScanned?: boolean;
  /** Native background/lock-screen Assistant Work already issued its prompt for this event. */
  assistantWorkBackgroundHandled?: boolean;
  /** Event arrived while Android Do Not Disturb was active and must not be replayed later. */
  dndSuppressedAtArrival?: boolean;
}

export interface AssistantPlaceCard {
  name: string;
  rating?: string;
  reviews?: string;
  status: string;
  address: string;
  image: string;
  phone?: string;
  website?: string;
  directionsQuery: string;
}

export interface AssistantShoppingItem {
  store: string;
  title: string;
  price: string;
  image: string;
  deepLink: string;
  fallbackWeb: string;
  badgeColor: string;
}

export interface VoiceOrderDraft {
  id: string;
  customerName: string;
  phone: string;
  address: string;
  productName: string;
  productImage?: string;
  totalPrice: number;
  depositAmount: number;
  depositExplicitNone?: boolean;
  depositMethod?: PaymentMethod;
  remainingMethod?: RemainingMethod;
  shippingFee: number;
  deliveryDate: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountOwner?: string;
  warranty?: string;
  notes?: string;
  missingFields: Array<'customerName' | 'productName' | 'totalPrice' | 'depositAmount'>;
}

export interface ParsedTransferAlert {
  id: string;
  source: 'bank' | 'zalo';
  senderRaw: string;
  customerName: string;
  phone?: string;
  address?: string;
  amount: number;
  bankName?: string;
  productHint?: string;
  noteContent: string;
  notificationId: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  music?: {
    title: string;
    artist: string;
    videoId?: string;
  };
  places?: Array<{
    title: string;
    uri: string;
  }>;
  placeCards?: AssistantPlaceCard[];
  shoppingItems?: AssistantShoppingItem[];
  embedType?: 'maps_search' | 'maps_directions' | 'shopping' | 'youtube';
  embedUrl?: string;
  embedDestination?: string;
  pendingMessage?: {
    contactName: string;
    phone?: string;
    channel: 'zalo' | 'messenger' | 'sms';
    text: string;
  };
  pendingCall?: {
    contactName: string;
    phone: string;
  };
  pendingOrderDraft?: VoiceOrderDraft;
  savedOrderSummary?: {
    orderId: string;
    orderCode: string;
    customerName: string;
    remainingAmount: number;
  };
  todayNotificationsSummary?: {
    items: NotificationItem[];
    totalBankIn: number;
  };
  matchingOrders?: Order[];
  pendingDeleteOrder?: {
    orderId: string;
    orderCode: string;
    customerName: string;
    productName: string;
  };
  webQuery?: string;
  actionSummary?: string;
  /** Exact playable media item retained with this chat message for one-tap replay. */
  mediaPlayback?: {
    kind: 'movie' | 'music';
    track: import('../services/mediaSearchService').MediaTrackItem;
    /** Saved music queue lets the chat card restore the original playlist after app restart. */
    queue?: import('../services/mediaSearchService').MediaTrackItem[];
    currentIndex?: number;
  };
  lotteryStations?: Array<{
    id: string;
    name: string;
    region?: string;
    regionLabel?: string;
    drawTime?: string;
  }>;
  lotteryResult?: LotteryResultPayload;
  mediaOptions?: Array<{
    id: string;
    label: string;
    url: string;
  }>;
  movieInfo?: {
    title: string;
    year?: string;
    genre?: string;
    summary: string;
    thumbnailUrl?: string;
    links: Array<{ label: string; url: string }>;
  };
  productResults?: Array<{
    title: string;
    priceText: string;
    source: string;
    url: string;
    image?: string;
  }>;
}

export type InvoiceTemplateId =
  | 'standard'
  | 'classic_table'
  | 'thermal_k80'
  | 'warranty_handover'
  | 'minimal_vip'
  | 'thermal_k58'
  | 'corporate_vat'
  | 'a5_compact'
  | 'shipping_cod_label'
  | 'deposit_receipt'
  | 'installment_ledger'
  | 'tech_service_ticket'
  | 'showroom_luxury'
  | 'modern_gradient'
  | 'factory_wholesale'
  | 'qr_banking_focus'
  | 'two_copy_carbon'
  | 'dark_monochrome'
  | 'gift_vip_care'
  | 'bilingual_en_vi'
  | 'thermal_k58_bold'
  | 'thermal_k58_photo'
  | 'thermal_k110_photo';

export interface WifiPrinterDevice {
  name: string;
  ip: string;
  port: number;
  serviceType?: string;
}

export interface SavedWifiPrinter {
  id: string;
  name: string;
  ip: string;
  port: number;
  paperSize?: 'A4' | 'A5' | '58mm' | '80mm';
  mode?: 'escpos_tcp' | 'android_print_manager';
  isDefault?: boolean;
  lastTestedAt?: string;
  lastConnectedAt?: string;
}

export interface PocketDetectionState {
  supported: boolean;
  enabled: boolean;
  inPocket: boolean;
}

export interface LotteryPrizeEntry {
  label: string;
  numbers: string[];
}

export interface LotteryResultPayload {
  ok?: boolean;
  status: 'available' | 'not_drawn_yet' | 'source_unavailable' | 'station_not_found';
  isTodayResult?: boolean;
  station?: {
    id: string;
    name: string;
    region?: string;
    regionLabel?: string;
    drawTime?: string;
  };
  stationName?: string;
  region?: string;
  drawDate?: string;
  displayDate?: string;
  weekdayLabel?: string;
  latestAvailableDate?: string;
  prizes?: LotteryPrizeEntry[];
  sourceName?: string;
  sourceUrl?: string;
  fromCache?: boolean;
  message: string;
}

export interface WeatherState {
  city: string;
  tempC: number;
  condition: string;
  weatherCode?: number;
  humidity: number;
  windKmh: number;
  willRainSoon: boolean;
  summary: string;
  checkedAt: string;
  fromCache?: boolean;
  dataNote?: string;
  sourceName?: string;
  officialAlerts?: Array<{ headline: string; severity: string; area: string; expiresAt?: string }>;
  fishing?: { score: number; rating: string; bestHours: string[]; detail: string; pressureTrendHpa?: number; pressureAvailable: boolean; alertMessage?: string };
}

export interface GlobalErrorAlert {
  id: string;
  kind:
    | 'api_key_expired'
    | 'wifi_offline'
    | 'wifi_weak'
    | 'wifi_restored'
    | 'bluetooth_off'
    | 'printer_not_found'
    | 'mic_permission'
    | 'notif_permission'
    | 'jpg_failed'
    | 'habit_reminder'
    | 'ai_error';
  severity: 'warning' | 'error' | 'info' | 'success';
  errorCategory?: string;
  title: string;
  message: string;
  actions?: Array<{
    label: string;
    actionId: string;
    primary?: boolean;
  }>;
}

export interface LearnedHabits {
  topProduct: {
    name: string;
    count: number;
    typicalPrice: number;
  } | null;
  topDeliveryHour: {
    hour: number;
    count: number;
  } | null;
  commonDeposit: {
    amount: number;
    count: number;
  } | null;
  topCustomer: {
    name: string;
    phone: string;
    orderCount: number;
    totalSpent: number;
  } | null;
  updatedAt: string;
}

export interface GoogleUserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  signedInAt: string;
}

export interface LocalBackupFileEntry {
  fileName: string;
  path: string;
  dateKey: string; // YYYY-MM-DD
  ddmmyyyy: string; // DDMMYYYY
  isFirstOfMonth: boolean;
  updatedAt: string;
  sizeBytes: number;
  snapshotJson: string;
}

export interface AppSettings {
  ownerName: string;
  ownerPhone?: string;
  shopAddress?: string;
  shopLat?: number;
  shopLon?: number;
  shopAddressConfigured?: boolean;
  businessName: string;
  googleEmail: string;
  googlePasswordMasked: string;
  firebaseProjectId: string;
  firebaseSyncEnabled: boolean;
  driveBackupEnabled: boolean;
  autoBackupEnabled?: boolean;
  /** Include notification history in scheduled Google Drive backups. */
  autoSyncNotificationHistory?: boolean;
  autoSyncCustomersToContacts?: boolean;
  autoBackupHour?: number;
  lastBackupFileName?: string;
  lastBackupTime?: string;
  lastAutoBackupDate?: string;
  calendarWarrantySync: boolean;
  lastSyncedAt?: string;
  theme: ThemeId;
  assistantEnabled: boolean;
  assistantReadAloud: boolean;
  notificationReadMode?: NotificationReadMode;
  notificationReadingEnabled?: boolean;
  actionVoiceFeedback: boolean;
  buttonVoicePromptsEnabled?: boolean;
  readOrderBackAfterSave?: boolean;
  autoOrderFromBankEnabled?: boolean;
  proactiveNotifAssistantEnabled?: boolean;
  proactiveNotifVoiceEnabled?: boolean;
  /** Master switch for unanswered-message reminders, separate from missed calls and general notification reading. */
  unansweredMessageReminderEnabled?: boolean;
  /** Repeat message reminders every 15 minutes until the user opens the notification or confirms it handled. */
  repeatUnansweredMessageReminderEnabled?: boolean;
  /** Suppress proactive reminders for events arriving while Android Do Not Disturb is active. */
  respectDeviceDoNotDisturb?: boolean;
  /** Package allowlist for unanswered-message reminders; independent from the general notification reader. */
  unansweredReplyReminderPackages?: string[];
  proactiveNotifGroups?: {
    bank_transfer: boolean;
    deposit_debt: boolean;
    customer_inquiry: boolean;
    delivery_warranty: boolean;
    /** Independent Assistant Work switches for call and message notifications. */
    missed_call?: boolean;
    unanswered_message?: boolean;
  };
  proactiveQuietHoursEnabled?: boolean;
  proactiveQuietStartHour?: number;
  proactiveQuietEndHour?: number;
  stormAlertEnabled?: boolean;
  historyRetentionMonths?: 1 | 2 | 3 | 6 | 12;
  apiSaverMode?: boolean;
  onlinePriorityMode?: 'prefer_online' | 'auto';
  preferredAiProvider?: string;
  wakeWordEnabled: boolean;
  customWakeWord?: string;
  backgroundAssistantEverywhere?: boolean;
  lockScreenAssistantEnabled?: boolean;
  micSensitivityBoostPercent?: number;
  noiseFilterMinDb?: number;
  shakeAndPowerFallbackEnabled?: boolean;
  lockScreenPermissionsDone?: boolean;
  tingSoundEnabled?: boolean;
  pocketDetectionEnabled?: boolean;
  antiSelfAudioEnabled?: boolean;
  assistantVolume: number;
  mediaVolume: number;
  voicePersona: VoicePersonaId;
  speechRate?: number;
  voicePitch?: number;
  nativeTtsVoiceName?: string;
  nativeTtsEngine?: string;
  shareSpeechRateWithNotifications?: boolean;
  readNotificationsDuringDnd?: boolean;
  manualWeatherLocation?: string;
  downloadedVoices: VoicePersonaId[];
  hourlyAnnouncementHours: number[];
  weatherAlertEnabled: boolean;
  weatherRepeatMinutes: 15 | 30;
  businessLogoUrl: string;
  signatureImageUrl: string;
  defaultInvoiceTemplate?: InvoiceTemplateId;
  defaultWifiPrinter?: SavedWifiPrinter | null;
  wifiPrinters?: SavedWifiPrinter[];
  permissions: {
    notifications: boolean;
    microphone: boolean;
    background247: boolean;
    lockScreen: boolean;
    overlay?: boolean;
    batteryUnrestricted?: boolean;
    gps: boolean;
    gpsPermanentlyDenied?: boolean;
    installedApps: boolean;
    contactsAndSms: boolean;
  };
}

export type AiProviderType =
  | 'gemini'
  | 'openai'
  | 'openrouter'
  | 'groq'
  | 'deepseek'
  | 'anthropic'
  | 'custom';

export type ApiKeySlotStatus = 'active' | 'cooldown' | 'disabled' | 'error';

export type ApiRoutingMode = 'priority' | 'round_robin';

export interface ApiKeySlot {
  id: string;
  slotIndex: number;
  provider: AiProviderType;
  label: string;
  apiKey: string;
  model: string;
  baseUrl?: string;
  priority: number;
  enabled: boolean;
  status: ApiKeySlotStatus;
  cooldownUntil?: number;
  lastError?: string;
  lastErrorCode?: number;
  lastErrorAt?: number;
  lastUsedAt?: number;
  successCount?: number;
  failCount?: number;
}

export interface ApiKeyManagerConfig {
  routingMode: ApiRoutingMode;
  cooldownMinutes: number;
  roundRobinCursor: number;
  slots: ApiKeySlot[];
}

export type NotificationReadMode = 'all' | 'selected' | 'important' | 'off';

export interface ServiceApiKeys {
  gemini: string;
  openWeather: string;
  youtube: string;
  googleMaps: string;
}

