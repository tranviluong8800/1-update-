import {
  AppSettings,
  BankAccountSaved,
  CalendarReminderRecord,
  ChatMessage,
  Customer,
  InventoryItem,
  LearnedHabits,
  LocalBackupFileEntry,
  MonitoredApp,
  NotificationItem,
  NotificationLogEntry,
  Order,
} from '../types/app';
import {
  loadProactiveSuggestions,
  ProactiveNotifSuggestion,
  saveProactiveSuggestions,
} from './proactiveNotificationAssistant';
import { getGoogleAccessToken, saveGoogleAccessToken } from './googleAuth';
import { isNativeAndroid, nativeGoogleDriveRequest } from '../utils/capacitorBridge';
import { assertNativeBusinessRecordArrays } from '../utils/businessDataValidation';
import { ClassificationConfig } from './classificationStore';
import { CustomerInquiryRecord, loadCustomerInquiries, saveCustomerInquiries } from '../utils/customerInquiryStore';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export const DEFAULT_DRIVE_FOLDER_NAME = 'ViLuongBUSINESS/Backup';
export const PHONE_BACKUP_DIR = '/Download/ViLuongBUSINESS/Backup/';
const LOCAL_BACKUP_ARCHIVE_KEY = 'vl_local_backup_files';

export interface LocalDatabaseSnapshot {
  app: string;
  version: string;
  exportedAt: string;
  orders: Order[];
  customers: Customer[];
  inventory: InventoryItem[];
  settings?: AppSettings;
  savedBank?: BankAccountSaved;
  monitoredApps?: MonitoredApp[];
  notifications?: NotificationItem[];
  notificationLogs?: NotificationLogEntry[];
  proactiveSuggestions?: ProactiveNotifSuggestion[];
  customerInquiries?: CustomerInquiryRecord[];
  chatMessages?: ChatMessage[];
  learnedHabits?: LearnedHabits | null;
  clearedHabitKeys?: string[];
  calendarReminders?: CalendarReminderRecord[];
  classification?: ClassificationConfig;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface DriveUploadResult {
  file: DriveBackupFile;
  folderId: string;
  folderName: string;
  overwritten: boolean;
}

export interface SmartBackupResult {
  fileName: string;
  ddmmyyyy: string;
  timeLabel: string;
  sizeBytes: number;
  overwrittenToday: boolean;
  driveUploaded: boolean;
  driveError: string | null;
  deletedDates: string[];
  totalRevenue: number;
}

function requireAccessToken(): string {
  const token = getGoogleAccessToken();
  if (!token) {
    throw new Error('AUTH_REQUIRED');
  }
  return token;
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function formatBackupDateParts(date: Date = new Date()): {
  dd: string;
  mm: string;
  yyyy: string;
  ddmmyyyy: string;
  dateKey: string;
  displayDate: string;
  timeLabel: string;
  fileName: string;
  isFirstOfMonth: boolean;
} {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = String(date.getFullYear());
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ddmmyyyy = `${dd}${mm}${yyyy}`;
  return {
    dd,
    mm,
    yyyy,
    ddmmyyyy,
    dateKey: `${yyyy}-${mm}-${dd}`,
    displayDate: `${dd}/${mm}`,
    timeLabel: `${hh}:${min}`,
    fileName: `ViLuongBUSINESS backup ${ddmmyyyy}.json`,
    isFirstOfMonth: dd === '01',
  };
}

export function parseBackupDateFromFileName(fileName: string): {
  dateKey: string;
  ddmmyyyy: string;
  displayDate: string;
  isFirstOfMonth: boolean;
} | null {
  const m = fileName.match(/ViLuongBUSINESS\s+backup\s+(\d{2})(\d{2})(\d{4})\.json$/i);
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  return {
    dateKey: `${yyyy}-${mm}-${dd}`,
    ddmmyyyy: `${dd}${mm}${yyyy}`,
    displayDate: `${dd}/${mm}`,
    isFirstOfMonth: dd === '01',
  };
}

const BACKUP_CREDENTIAL_KEY_NAMES = new Set([
  'firebaseconfig',
  'credential',
  'credentials',
  'secret',
  'privatekey',
  'password',
  'passwordmasked',
  'maskedpassword',
]);

function isBackupCredentialField(key: string): boolean {
  const normalized = key.replace(/[^a-z0-9]/gi, '').toLowerCase();
  // Preserve the explicitly masked legacy display field; all actual credential
  // fields are removed, including nested fields from older settings versions.
  if (normalized === 'googlepasswordmasked'
    || normalized === 'passwordmasked'
    || normalized === 'maskedpassword') return false;

  return normalized.includes('apikey')
    || normalized.endsWith('token')
    || BACKUP_CREDENTIAL_KEY_NAMES.has(normalized)
    || normalized.endsWith('secret')
    || normalized.endsWith('password');
}

function stripBackupCredentialFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripBackupCredentialFields);
  if (!value || typeof value !== 'object') return value;

  const sanitized: Record<string, unknown> = {};
  for (const [key, nestedValue] of Object.entries(value as Record<string, unknown>)) {
    if (isBackupCredentialField(key)) continue;
    sanitized[key] = stripBackupCredentialFields(nestedValue);
  }
  return sanitized;
}

/** Remove credential-shaped fields without changing unrelated business settings. */
export function sanitizeBackupSettings<T>(settings: T): T {
  return stripBackupCredentialFields(settings) as T;
}

export function collectLocalDatabase(): LocalDatabaseSnapshot {
  return {
    app: 'VĨ LƯƠNG BUSINESS',
    version: '1.0.0',
    exportedAt: new Date().toISOString(),
    orders: safeJsonParse<Order[]>(localStorage.getItem('vl_orders'), []),
    customers: safeJsonParse<Customer[]>(localStorage.getItem('vl_customers'), []),
    inventory: safeJsonParse<InventoryItem[]>(localStorage.getItem('vl_inventory'), []),
    settings: sanitizeBackupSettings(safeJsonParse<AppSettings | undefined>(localStorage.getItem('vl_settings'), undefined)),
    savedBank: safeJsonParse<BankAccountSaved | undefined>(localStorage.getItem('vl_saved_bank'), undefined),
    monitoredApps: safeJsonParse<MonitoredApp[] | undefined>(localStorage.getItem('vl_monitored_apps'), undefined),
    notifications: safeJsonParse<NotificationItem[] | undefined>(localStorage.getItem('vl_notifications'), undefined),
    notificationLogs: safeJsonParse<NotificationLogEntry[]>(localStorage.getItem('vl_notification_logs'), []),
    proactiveSuggestions: loadProactiveSuggestions(),
    customerInquiries: loadCustomerInquiries(),
    chatMessages: safeJsonParse<ChatMessage[] | undefined>(localStorage.getItem('vl_chat_messages'), undefined),
    learnedHabits: safeJsonParse<LearnedHabits | null | undefined>(localStorage.getItem('vl_learned_habits'), null),
    clearedHabitKeys: safeJsonParse<string[] | undefined>(localStorage.getItem('vl_cleared_habit_keys'), []),
    calendarReminders: safeJsonParse<CalendarReminderRecord[] | undefined>(
      localStorage.getItem('vl_calendar_reminders'),
      undefined
    ),
    classification: safeJsonParse<ClassificationConfig | undefined>(localStorage.getItem('vl_classification_config'), undefined),
  };
}

function escapeCsvCell(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function serializeDatabaseToJson(snapshot: LocalDatabaseSnapshot): string {
  // Re-sanitize at the serialization boundary so callers that construct a
  // snapshot directly cannot bypass credential filtering in collectLocalDatabase().
  const safeSnapshot: LocalDatabaseSnapshot = {
    ...snapshot,
    settings: sanitizeBackupSettings(snapshot.settings),
  };
  return JSON.stringify(safeSnapshot, null, 2);
}

export function serializeDatabaseToCsv(snapshot: LocalDatabaseSnapshot): string {
  const lines: string[] = [
    'LoaiDuLieu,MaHoacID,Ten,SDT,DiaChiHoacTinhTrang,SanPham,GiaTriVND,DaCocHoacTonKho,ConLai,HinhThucHoacNgay',
  ];

  snapshot.orders.forEach((o) => {
    lines.push(
      [
        'DON_HANG',
        o.orderCode,
        o.customerName,
        o.phone,
        o.address,
        o.productName,
        o.totalPrice,
        o.depositAmount,
        o.remainingAmount,
        `${o.depositMethod === 'transfer' ? o.bankName || 'Chuyển khoản' : o.depositMethod === 'cash' ? 'Tiền mặt' : 'Chưa chọn'} | ${o.deliveryDate}`,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  snapshot.customers.forEach((c) => {
    lines.push(
      [
        'KHACH_HANG',
        c.id,
        c.name,
        c.phone,
        c.address,
        c.lastProduct,
        c.totalSpent,
        c.orderCount,
        c.totalDebt,
        c.lastOrderDate,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  snapshot.inventory.forEach((i) => {
    lines.push(
      [
        'KHO_MAY',
        i.id,
        i.name,
        '',
        i.condition || '',
        i.name,
        i.price,
        i.stock,
        0,
        i.createdAt,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  return '\uFEFF' + lines.join('\r\n');
}

export function downloadLocalExport(format: 'json' | 'csv'): { fileName: string; snapshot: LocalDatabaseSnapshot } {
  const snapshot = collectLocalDatabase();
  const parts = formatBackupDateParts();
  const fileName =
    format === 'json'
      ? parts.fileName
      : `ViLuongBUSINESS backup ${parts.ddmmyyyy}.csv`;
  const content = format === 'json' ? serializeDatabaseToJson(snapshot) : serializeDatabaseToCsv(snapshot);
  const mimeType = format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8';

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);

  return { fileName, snapshot };
}

export function downloadBackupEntryToDisk(entry: LocalBackupFileEntry): void {
  const blob = new Blob([entry.snapshotJson], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = entry.fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Local phone /Download/ViLuongBUSINESS/Backup/ vault management (zero trash files, overwrites same-day file).
 */
export function getLocalBackupFiles(): LocalBackupFileEntry[] {
  const list = safeJsonParse<LocalBackupFileEntry[]>(localStorage.getItem(LOCAL_BACKUP_ARCHIVE_KEY), []);
  return [...list].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

function saveLocalBackupFiles(entries: LocalBackupFileEntry[]): void {
  const list = [...entries];
  while (list.length > 0) {
    try {
      localStorage.setItem(LOCAL_BACKUP_ARCHIVE_KEY, JSON.stringify(list));
      return;
    } catch {
      // If localStorage is near quota (e.g. many machine photos), keep most recent entries
      if (list.length === 1) {
        return;
      }
      list.pop();
    }
  }
}

export function upsertAndPruneLocalBackup(
  snapshot: LocalDatabaseSnapshot,
  date: Date = new Date()
): {
  entry: LocalBackupFileEntry;
  overwrittenToday: boolean;
  deletedDates: string[];
} {
  const parts = formatBackupDateParts(date);
  const jsonText = serializeDatabaseToJson(snapshot);
  const sizeBytes = new Blob([jsonText]).size;

  const existing = getLocalBackupFiles();
  const overwrittenToday = existing.some((f) => f.fileName === parts.fileName);

  const newEntry: LocalBackupFileEntry = {
    fileName: parts.fileName,
    path: `${PHONE_BACKUP_DIR}${parts.fileName}`,
    dateKey: parts.dateKey,
    ddmmyyyy: parts.ddmmyyyy,
    isFirstOfMonth: parts.isFirstOfMonth,
    updatedAt: date.toISOString(),
    sizeBytes,
    snapshotJson: jsonText,
  };

  // Deduplicate exact same-day / same-filename entry cleanly (NO (1).json or copy.json)
  const merged = [
    newEntry,
    ...existing.filter((f) => f.fileName !== parts.fileName && f.dateKey !== parts.dateKey),
  ].sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  // Retention rule: keep max 7 most recent + 1st of month (DD === '01')
  const keptTop7 = new Set(merged.slice(0, 7).map((f) => f.fileName));
  const firstOfMonthOutsideTop7 = merged.find(
    (f) => f.isFirstOfMonth && !keptTop7.has(f.fileName)
  );
  if (firstOfMonthOutsideTop7) {
    keptTop7.add(firstOfMonthOutsideTop7.fileName);
  }

  const kept: LocalBackupFileEntry[] = [];
  const deletedDates: string[] = [];
  for (const item of merged) {
    if (keptTop7.has(item.fileName)) {
      kept.push(item);
    } else {
      const dd = item.ddmmyyyy.slice(0, 2);
      const mm = item.ddmmyyyy.slice(2, 4);
      deletedDates.push(`${dd}/${mm}`);
    }
  }

  saveLocalBackupFiles(kept);
  return { entry: newEntry, overwrittenToday, deletedDates };
}

function formatGoogleDriveApiError(status: number, rawBody: string, statusText: string): string {
  let parsed: any = null;
  try {
    parsed = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    parsed = null;
  }

  const apiError = parsed?.error || parsed;
  const reasons = Array.isArray(apiError?.errors)
    ? apiError.errors.map((item: any) => String(item?.reason || '')).filter(Boolean)
    : [];
  const details = Array.isArray(apiError?.details) ? apiError.details : [];
  const detailReasons = details
    .map((item: any) => String(item?.reason || item?.metadata?.reason || ''))
    .filter(Boolean);
  const allReasons = [...reasons, ...detailReasons];
  const message = String(apiError?.message || '');

  if (
    status === 403 &&
    (allReasons.includes('accessNotConfigured') ||
      allReasons.includes('SERVICE_DISABLED') ||
      /has not been used in project|is disabled/i.test(message))
  ) {
    return 'Google Drive API chưa được bật trong dự án Google Cloud đang kết nối. Chủ dự án cần mở Google Cloud Console → APIs & Services → Library → Google Drive API → Enable. Sau khi bật, chờ vài phút rồi thử kết nối lại.';
  }

  if (status === 403) {
    return 'Google Drive từ chối quyền truy cập (403). Kiểm tra quyền Google Drive/OAuth của tài khoản rồi thử kết nối lại.';
  }
  if (status === 404) return 'Không tìm thấy tài nguyên Google Drive (404).';
  if (status >= 500) return 'Máy chủ Google Drive đang gặp lỗi. Vui lòng thử lại sau.';
  return `Google Drive gặp lỗi (${status}): ${message || statusText || 'Không rõ nguyên nhân'}`;
}

async function driveFetchJson<T>(url: string, init: RequestInit): Promise<T> {
  if (isNativeAndroid()) {
    const headers = init.headers as Record<string, string> | undefined;
    const contentType = headers
      ? Object.entries(headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1] || ''
      : '';
    const nativeResponse = await nativeGoogleDriveRequest({
      url,
      method: String(init.method || 'GET').toUpperCase(),
      contentType,
      body: typeof init.body === 'string' ? init.body : '',
    });

    const nativePayloadLimitExceeded = Boolean(
      nativeResponse?.status === 0 && /giới hạn.*24/i.test(nativeResponse.error || '')
    );
    const nativeRedirect = Boolean(
      nativeResponse && nativeResponse.status >= 300 && nativeResponse.status < 400
    );
    if (nativeResponse && !nativePayloadLimitExceeded && !nativeRedirect) {
      if (nativeResponse.status === 401) {
        await saveGoogleAccessToken(null);
        throw new Error('AUTH_REQUIRED');
      }
      if (!nativeResponse.ok) {
        if (nativeResponse.status === 0) {
          throw new Error(nativeResponse.error || 'Không thể kết nối Google Drive từ Android Native.');
        }
        throw new Error(formatGoogleDriveApiError(
          nativeResponse.status,
          nativeResponse.body || '',
          nativeResponse.error || ''
        ));
      }
      if (nativeResponse.status === 204 || !nativeResponse.body) {
        return {} as T;
      }
      try {
        return JSON.parse(nativeResponse.body) as T;
      } catch {
        throw new Error('Google Drive Native trả về dữ liệu JSON không hợp lệ.');
      }
    }
    // For a payload beyond the Native bridge size cap, keep the previous
    // WebView transport as a compatibility fallback; never discard a backup.
  }

  // Web and compatibility fallback: continue using the existing browser transport.
  const response = await fetch(url, init);
  if (response.status === 401) {
    void saveGoogleAccessToken(null);
    throw new Error('AUTH_REQUIRED');
  }
  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(formatGoogleDriveApiError(response.status, errBody, response.statusText));
  }
  if (response.status === 204) {
    return {} as T;
  }
  return (await response.json()) as T;
}

async function ensureSingleDriveFolder(
  token: string,
  name: string,
  parentId?: string
): Promise<{ id: string; name: string }> {
  const cleanName = name.trim();
  const parentClause = parentId ? ` and '${escapeDriveQueryValue(parentId)}' in parents` : '';
  const query = `name = '${escapeDriveQueryValue(cleanName)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentClause}`;

  const searchUrl = `${DRIVE_FILES_API}?q=${encodeURIComponent(query)}&fields=files(id,name)&spaces=drive`;
  const existing = await driveFetchJson<{ files?: Array<{ id: string; name: string }> }>(searchUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (existing.files && existing.files.length > 0) {
    return existing.files[0];
  }

  const metadata: Record<string, unknown> = {
    name: cleanName,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) {
    metadata.parents = [parentId];
  }

  return await driveFetchJson<{ id: string; name: string }>(DRIVE_FILES_API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(metadata),
  });
}

/**
 * Resolves folder paths like "ViLuongBUSINESS/Backup" into nested Google Drive folder IDs.
 */
export async function ensureBackupFolder(
  folderPath: string = DEFAULT_DRIVE_FOLDER_NAME
): Promise<{ id: string; name: string }> {
  const token = requireAccessToken();
  const segments = folderPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    segments.push('ViLuongBUSINESS', 'Backup');
  }

  let parentId: string | undefined;
  let currentFolder = { id: '', name: segments[0] };
  for (const seg of segments) {
    currentFolder = await ensureSingleDriveFolder(token, seg, parentId);
    parentId = currentFolder.id;
  }

  return {
    id: currentFolder.id,
    name: segments.join('/'),
  };
}

export async function listDriveBackups(
  folderName: string = DEFAULT_DRIVE_FOLDER_NAME
): Promise<{ folderId: string; folderName: string; files: DriveBackupFile[] }> {
  const token = requireAccessToken();
  const folder = await ensureBackupFolder(folderName);
  const query = `'${escapeDriveQueryValue(folder.id)}' in parents and trashed = false`;
  const url = `${DRIVE_FILES_API}?q=${encodeURIComponent(query)}&orderBy=modifiedTime desc&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)`;

  const res = await driveFetchJson<{ files?: DriveBackupFile[] }>(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  let files = res.files ?? [];

  // Fallback: also inspect legacy folder "VĨ LƯƠNG BUSINESS Backups" if main folder is empty on first restore
  if (files.length === 0 && folderName === DEFAULT_DRIVE_FOLDER_NAME) {
    try {
      const legacyFolder = await ensureSingleDriveFolder(token, 'VĨ LƯƠNG BUSINESS Backups');
      const legacyQ = `'${escapeDriveQueryValue(legacyFolder.id)}' in parents and trashed = false`;
      const legacyUrl = `${DRIVE_FILES_API}?q=${encodeURIComponent(legacyQ)}&orderBy=modifiedTime desc&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)`;
      const legacyRes = await driveFetchJson<{ files?: DriveBackupFile[] }>(legacyUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (legacyRes.files && legacyRes.files.length > 0) {
        files = legacyRes.files;
      }
    } catch {
      // Ignore legacy lookup errors
    }
  }

  return {
    folderId: folder.id,
    folderName: folder.name,
    files,
  };
}

export async function uploadBackupToDrive(options: {
  folderName?: string;
  format: 'json' | 'csv';
  customFileName?: string;
  overwriteFileId?: string;
  snapshot?: LocalDatabaseSnapshot;
}): Promise<DriveUploadResult> {
  const token = requireAccessToken();
  const folder = await ensureBackupFolder(options.folderName || DEFAULT_DRIVE_FOLDER_NAME);
  const snapshot = options.snapshot || collectLocalDatabase();

  const content =
    options.format === 'json'
      ? serializeDatabaseToJson(snapshot)
      : serializeDatabaseToCsv(snapshot);
  const contentType = options.format === 'json' ? 'application/json' : 'text/csv';

  const parts = formatBackupDateParts();
  const targetFileName =
    options.customFileName?.trim() ||
    (options.format === 'json'
      ? parts.fileName
      : `ViLuongBUSINESS backup ${parts.ddmmyyyy}.csv`);

  // Check if canonical same-day file already exists when no explicit overwriteFileId was passed
  let overwriteId = options.overwriteFileId;
  if (!overwriteId && options.format === 'json') {
    const existingList = await listDriveBackups(options.folderName || DEFAULT_DRIVE_FOLDER_NAME);
    const sameDay = existingList.files.find(
      (f) => f.name.toLowerCase() === targetFileName.toLowerCase()
    );
    if (sameDay) {
      overwriteId = sameDay.id;
    }
  }

  if (overwriteId) {
    const updateUrl = `${DRIVE_UPLOAD_API}/${encodeURIComponent(overwriteId)}?uploadType=media&fields=id,name,mimeType,size,modifiedTime,webViewLink`;
    const updated = await driveFetchJson<DriveBackupFile>(updateUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
      },
      body: content,
    });
    return {
      file: updated,
      folderId: folder.id,
      folderName: folder.name,
      overwritten: true,
    };
  }

  const metadata = {
    name: targetFileName,
    parents: [folder.id],
    mimeType: contentType,
  };

  const boundary = `viluong_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${contentType}; charset=UTF-8`,
    '',
    content,
    `--${boundary}--`,
  ].join('\r\n');

  const uploadUrl = `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`;
  const created = await driveFetchJson<DriveBackupFile>(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  return {
    file: created,
    folderId: folder.id,
    folderName: folder.name,
    overwritten: false,
  };
}

/**
 * Prunes Drive files inside ViLuongBUSINESS/Backup to max 7 recent + 1 first-of-month file.
 */
async function pruneOldDriveBackups(folderName: string = DEFAULT_DRIVE_FOLDER_NAME): Promise<string[]> {
  const token = getGoogleAccessToken();
  if (!token) return [];
  const { files } = await listDriveBackups(folderName);
  const dated = files
    .map((f) => ({
      file: f,
      parsed: parseBackupDateFromFileName(f.name),
    }))
    .filter((x) => x.parsed !== null) as Array<{
      file: DriveBackupFile;
      parsed: NonNullable<ReturnType<typeof parseBackupDateFromFileName>>;
    }>;

  dated.sort((a, b) => b.parsed.dateKey.localeCompare(a.parsed.dateKey));

  const keptIds = new Set(dated.slice(0, 7).map((d) => d.file.id));
  const extraFirstOfMonth = dated.find(
    (d) => d.parsed.isFirstOfMonth && !keptIds.has(d.file.id)
  );
  if (extraFirstOfMonth) keptIds.add(extraFirstOfMonth.file.id);

  const deletedDates: string[] = [];
  for (const item of dated) {
    if (!keptIds.has(item.file.id)) {
      try {
        await deleteDriveBackup(item.file.id);
        deletedDates.push(item.parsed.displayDate);
      } catch {
        // Ignore single delete failures
      }
    }
  }
  return deletedDates;
}

/**
 * Unified Smart Backup:
 * - Names file: ViLuongBUSINESS backup DDMMYYYY.json
 * - Same-day backup ALWAYS overwrites existing file (zero trash (1).json / copy.json)
 * - Keeps max 7 recent + 1 first-of-month file; auto-deletes older files
 * - Saves to local phone archive (/Download/ViLuongBUSINESS/Backup/) + uploads to Google Drive if signed in
 */
export async function runSmartBackup(options?: {
  uploadToDrive?: boolean;
  triggerFileDownload?: boolean;
  snapshot?: LocalDatabaseSnapshot;
}): Promise<SmartBackupResult> {
  const now = new Date();
  const parts = formatBackupDateParts(now);
  const snapshot = options?.snapshot || collectLocalDatabase();
  const totalRevenue = snapshot.orders.reduce((s, o) => s + (o.totalPrice || 0), 0);

  const localRes = upsertAndPruneLocalBackup(snapshot, now);
  const deletedSet = new Set<string>(localRes.deletedDates);

  let driveUploaded = false;
  let driveError: string | null = null;
  let overwrittenToday = localRes.overwrittenToday;

  if (options?.uploadToDrive !== false) {
    if (!getGoogleAccessToken()) {
      driveError = 'Chưa có phiên Google Drive hợp lệ. Hãy đăng nhập Google để đồng bộ bản sao lưu.';
    } else {
      try {
        const uploadRes = await uploadBackupToDrive({
          folderName: DEFAULT_DRIVE_FOLDER_NAME,
          format: 'json',
          customFileName: parts.fileName,
          snapshot,
        });
        driveUploaded = true;
        if (uploadRes.overwritten) overwrittenToday = true;

        const driveDeleted = await pruneOldDriveBackups(DEFAULT_DRIVE_FOLDER_NAME);
        driveDeleted.forEach((d) => deletedSet.add(d));
      } catch (error) {
        // The local backup remains safe, but surface the Drive failure to the caller.
        const rawError = error instanceof Error ? error.message : String(error || 'Không rõ lỗi Google Drive');
        driveError = rawError === 'AUTH_REQUIRED'
          ? 'Phiên Google Drive đã hết hạn. Hãy đăng nhập Google lại để tiếp tục đồng bộ.'
          : rawError;
      }
    }
  }

  if (options?.triggerFileDownload) {
    downloadBackupEntryToDisk(localRes.entry);
  }

  return {
    fileName: parts.fileName,
    ddmmyyyy: parts.ddmmyyyy,
    timeLabel: parts.timeLabel,
    sizeBytes: localRes.entry.sizeBytes,
    overwrittenToday,
    driveUploaded,
    driveError,
    deletedDates: Array.from(deletedSet),
    totalRevenue,
  };
}

export function parseBackupSnapshotText(rawText: string): LocalDatabaseSnapshot {
  let parsed: Partial<LocalDatabaseSnapshot>;
  try {
    parsed = JSON.parse(rawText) as Partial<LocalDatabaseSnapshot>;
  } catch {
    throw new Error('Chỉ có thể khôi phục trực tiếp từ file sao lưu định dạng JSON hợp lệ.');
  }

  if (
    !Array.isArray(parsed.orders)
    || !Array.isArray(parsed.customers)
    || !Array.isArray(parsed.inventory)
  ) {
    throw new Error('File sao lưu không đầy đủ: bắt buộc phải có đủ đơn hàng, khách hàng và kho để tránh ghi đè dữ liệu bằng danh sách rỗng.');
  }
  assertNativeBusinessRecordArrays({
    vl_orders: parsed.orders,
    vl_customers: parsed.customers,
    vl_inventory: parsed.inventory,
  });

  return {
    app: parsed.app || 'VĨ LƯƠNG BUSINESS',
    version: parsed.version || '1.0.0',
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    orders: parsed.orders,
    customers: parsed.customers,
    inventory: parsed.inventory,
    settings: parsed.settings,
    savedBank: parsed.savedBank,
    monitoredApps: Array.isArray(parsed.monitoredApps) ? parsed.monitoredApps : undefined,
    notifications: Array.isArray(parsed.notifications) ? parsed.notifications : undefined,
    notificationLogs: Array.isArray(parsed.notificationLogs) ? parsed.notificationLogs : undefined,
    proactiveSuggestions: Array.isArray(parsed.proactiveSuggestions) ? parsed.proactiveSuggestions : undefined,
    chatMessages: Array.isArray(parsed.chatMessages) ? parsed.chatMessages : undefined,
    learnedHabits: parsed.learnedHabits !== undefined ? parsed.learnedHabits : undefined,
    clearedHabitKeys: Array.isArray(parsed.clearedHabitKeys) ? parsed.clearedHabitKeys : undefined,
    calendarReminders: Array.isArray(parsed.calendarReminders) ? parsed.calendarReminders : undefined,
    classification: parsed.classification,
  };
}

export async function fetchDriveBackupPayload(fileId: string): Promise<LocalDatabaseSnapshot> {
  // Keep the existing signed-in gate. On Android, the Native bridge attaches
  // its Keystore-backed token internally so the raw token never enters this request.
  requireAccessToken();
  const url = `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`;

  if (isNativeAndroid()) {
    const nativeResponse = await nativeGoogleDriveRequest({
      url,
      method: 'GET',
    });
    const nativePayloadLimitExceeded = Boolean(
      nativeResponse?.status === 0 && /giới hạn.*24/i.test(nativeResponse.error || '')
    );
    const nativeRedirect = Boolean(
      nativeResponse && nativeResponse.status >= 300 && nativeResponse.status < 400
    );
    if (nativeResponse && !nativePayloadLimitExceeded && !nativeRedirect) {
      if (nativeResponse.status === 401) {
        await saveGoogleAccessToken(null);
        throw new Error('AUTH_REQUIRED');
      }
      if (!nativeResponse.ok) {
        if (nativeResponse.status === 0) {
          throw new Error(nativeResponse.error || 'Không thể tải bản sao lưu qua Google Drive Native.');
        }
        throw new Error(`Không thể tải file sao lưu (${nativeResponse.status}). ${nativeResponse.body || nativeResponse.error || ''}`);
      }
      return parseBackupSnapshotText(nativeResponse.body || '');
    }
    // Large backup download: fall through to the established browser transport
    // instead of rejecting data that the old WebView implementation could handle.
  }

  // Browser fallback is retained for the web build and older compatible runtimes.
  const token = getGoogleAccessToken();
  if (!token) throw new Error('AUTH_REQUIRED');
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) {
    await saveGoogleAccessToken(null);
    throw new Error('AUTH_REQUIRED');
  }
  if (!response.ok) {
    throw new Error(`Không thể tải file sao lưu (${response.status}).`);
  }

  const rawText = await response.text();
  return parseBackupSnapshotText(rawText);
}

export function overwriteLocalDatabase(snapshot: LocalDatabaseSnapshot): LocalDatabaseSnapshot {
  // Older Drive backups may contain credential-shaped fields added by a prior app
  // version. Sanitize settings at restore as well as at export/serialization.
  const safeSnapshot: LocalDatabaseSnapshot = {
    ...snapshot,
    settings: stripBackupCredentialFields(snapshot.settings) as AppSettings | undefined,
  };
  // Validate before the first localStorage write so malformed backup rows cannot
  // partially overwrite the current account's business data.
  assertNativeBusinessRecordArrays({
    vl_orders: snapshot.orders,
    vl_customers: snapshot.customers,
    vl_inventory: snapshot.inventory,
  });
  localStorage.setItem('vl_orders', JSON.stringify(snapshot.orders));
  localStorage.setItem('vl_customers', JSON.stringify(snapshot.customers));
  localStorage.setItem('vl_inventory', JSON.stringify(snapshot.inventory));
  if (safeSnapshot.settings) {
    localStorage.setItem('vl_settings', JSON.stringify(safeSnapshot.settings));
  }
  if (snapshot.savedBank) {
    localStorage.setItem('vl_saved_bank', JSON.stringify(snapshot.savedBank));
  }
  if (snapshot.monitoredApps) {
    localStorage.setItem('vl_monitored_apps', JSON.stringify(snapshot.monitoredApps));
  }
  if (snapshot.notifications) {
    localStorage.setItem('vl_notifications', JSON.stringify(snapshot.notifications));
  }
  if (snapshot.notificationLogs !== undefined) {
    localStorage.setItem('vl_notification_logs', JSON.stringify(snapshot.notificationLogs));
  }
  if (snapshot.proactiveSuggestions !== undefined) {
    saveProactiveSuggestions(snapshot.proactiveSuggestions);
  }
  if (snapshot.customerInquiries !== undefined) {
    saveCustomerInquiries(snapshot.customerInquiries);
  }
  if (snapshot.chatMessages) {
    localStorage.setItem('vl_chat_messages', JSON.stringify(snapshot.chatMessages));
  }
  if (snapshot.learnedHabits) {
    localStorage.setItem('vl_learned_habits', JSON.stringify(snapshot.learnedHabits));
  }
  if (snapshot.clearedHabitKeys) {
    localStorage.setItem('vl_cleared_habit_keys', JSON.stringify(snapshot.clearedHabitKeys));
  }
  if (snapshot.calendarReminders) {
    localStorage.setItem('vl_calendar_reminders', JSON.stringify(snapshot.calendarReminders));
  }
  // classification is included in the JSON backup; restore it to the same key
  // consumed by classificationStore so custom customer/inventory groups survive restore.
  if (snapshot.classification) {
    localStorage.setItem('vl_classification_config', JSON.stringify(snapshot.classification));
  }
  return safeSnapshot;
}

export async function restoreFromGoogleDrive(fileId: string): Promise<LocalDatabaseSnapshot> {
  const payload = await fetchDriveBackupPayload(fileId);
  return overwriteLocalDatabase(payload);
}

export async function deleteDriveBackup(fileId: string): Promise<void> {
  const token = requireAccessToken();
  const url = `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`;
  await driveFetchJson<unknown>(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}
