import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Eye,
  FileDown,
  Landmark,
  MessageCircle,
  Printer,
  Moon,
  Search,
  ShoppingBag,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { AppSettings, MonitoredApp, NotificationLogEntry, Order } from '../types/app';
import { matchOpenOrdersForTransfer } from '../services/paymentOrderReconciliation';
import {
  PROACTIVE_GROUP_LABELS,
  ProactiveNotifGroup,
  ProactiveNotifStatus,
  ProactiveNotifSuggestion,
} from '../services/proactiveNotificationAssistant';
import { registerBackModalHandler } from '../utils/backNavigation';
import { formatVND } from '../utils/format';
import { Icon3D } from './Icon3D';
import { LiquidCheckbox, LiquidToggle } from './LiquidControls';
import { getBridge, isNativeAndroid } from '../utils/capacitorBridge';

const DEFAULT_REPLY_REMINDER_PACKAGES = ['com.zing.zalo', 'com.facebook.orca', 'com.facebook.mlite', 'com.google.android.apps.messaging'];
const reminderAppKey = (app: Pick<MonitoredApp, 'profileId' | 'packageName'>) =>
  `${String(app.profileId || '0')}:${String(app.packageName || '').trim()}`;
const isReminderCandidate = (app: MonitoredApp) =>
  app.installed !== false && (
    app.category === 'social' ||
    /messag|sms|telegram|whatsapp|viber|zalo|wechat|weixin|tencent\\.mm|line|signal|discord|skype|kakao|snapchat|instagram|threads|imo/i.test(
      `${app.packageName} ${app.name}`
    )
  );

interface TabHistoryProps {
  logs: NotificationLogEntry[];
  orders: Order[];
  onConfirmBankPaymentFromSuggestion: (suggestion: ProactiveNotifSuggestion, orderId: string) => void;
  retentionMonths: 1 | 2 | 3 | 6 | 12;
  onChangeRetentionMonths: (months: 1 | 2 | 3 | 6 | 12) => void;
  onClearAllHistory: () => void;
  onReplayLog: (entry: NotificationLogEntry) => void;
  onOpenNotificationsTab?: () => void;
  settings: AppSettings;
  installedApps: MonitoredApp[];
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  proactiveSuggestions: ProactiveNotifSuggestion[];
  onCreateOrderFromSuggestion: (suggestion: ProactiveNotifSuggestion) => void;
  onSaveReminderFromSuggestion: (suggestion: ProactiveNotifSuggestion) => void;
  onDeferSuggestion: (suggestionId: string) => void;
  onDismissSuggestion: (suggestionId: string) => void;
  onMarkSuggestionReplied: (suggestionId: string) => void;
  onReplaySuggestionPrompt: (suggestion: ProactiveNotifSuggestion) => void;
  onClearProactiveSuggestions: () => void;
}

const PROACTIVE_GROUP_ORDER: ProactiveNotifGroup[] = [
  'bank_transfer',
  'deposit_debt',
  'customer_inquiry',
  'delivery_warranty',
  'missed_call',
  'unanswered_message',
];

const STATUS_LABELS: Record<ProactiveNotifStatus, string> = {
  pending: 'Chưa xử lý',
  deferred: 'Chờ xử lý',
  ordered: 'Đã mở tạo đơn',
  reminded: 'Đã lưu khách & nhắc lịch',
  dismissed: 'Đã bỏ qua',
  replied: 'Đã xử lý',
};

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h);

type HistorySourceFilter = 'all' | 'zalo' | 'messenger' | 'bank' | 'other';
type ReportPeriod = 'today' | '7d' | '1m' | '3m' | '6m' | '1y' | 'all' | 'custom';

function normalizeHistoryText(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

function classifyHistorySource(entry: NotificationLogEntry): Exclude<HistorySourceFilter, 'all'> {
  const source = `${entry.packageName || ''} ${entry.appName || ''}`.toLowerCase();
  if (/zalo|com\.zing\.zalo/.test(source)) return 'zalo';
  if (/messenger|facebook\.orca|facebook\.mlite/.test(source)) return 'messenger';
  if (/bank|vietcombank|vcb|mbbank|mb bank|techcombank|bidv|acb|sacombank|vpbank|tpbank|agribank|vib|shb|hdbank|momo|zalopay|viettelpay/.test(source)) return 'bank';
  return 'other';
}

/** Extract only explicitly currency-labelled or grouped VND amounts; never treat an account/phone number as money. */
function extractHistoryAmount(raw: string): number | null {
  const text = normalizeHistoryText(raw).replace(/,/g, '.');
  const unitMatch = text.match(/(?:\+\s*)?(\d[\d.]*\d|\d+)\s*(trieu|tr|cu|nghin|ngan|k|vnd|dong|d)\b/i);
  if (unitMatch) {
    const numeric = unitMatch[1];
    const number = /\.\d{1,2}$/.test(numeric) ? Number.parseFloat(numeric) : Number(numeric.replace(/\./g, ''));
    if (!Number.isFinite(number) || number <= 0) return null;
    const unit = unitMatch[2].toLowerCase();
    if (unit === 'trieu' || unit === 'tr' || unit === 'cu') return Math.round(number * 1000000);
    if (unit === 'nghin' || unit === 'ngan' || unit === 'k') return Math.round(number * 1000);
    return Math.round(number);
  }

  const plusAmount = text.match(/\+\s*(\d{1,3}(?:\.\d{3})+|\d{5,})/);
  const labelled = text.match(/(?:so tien|amount|ghi co|bao co)\s*[:=]?\s*(\d{1,3}(?:\.\d{3})+|\d{5,})/i);
  const groupedCurrency = text.match(/(\d{1,3}(?:\.\d{3})+)\s*(?:vnd|dong|d)\b/i);
  const token = plusAmount?.[1] || labelled?.[1] || groupedCurrency?.[1];
  if (!token) return null;
  const amount = Number(token.replace(/\./g, ''));
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount) : null;
}

/** A chat message is never bank proof. Only a positive incoming bank alert with an amount counts as a receipt. */
function isVerifiedBankReceipt(entry: NotificationLogEntry): boolean {
  if (classifyHistorySource(entry) !== 'bank') return false;
  const text = normalizeHistoryText(`${entry.content || ''} ${entry.message || ''} ${entry.logLine || ''}`);
  const incoming = /bao co|ghi co|tien vao|nhan duoc|nhan tien|chuyen den|incoming|credit/.test(text)
    || /\+\s*\d/.test(text);
  const outgoing = /bao no|ghi no|chuyen di|rut tien|thanh toan|outgoing|debit/.test(text);
  return incoming && !outgoing && extractHistoryAmount(text) !== null;
}

function extractHistoryBankAccount(raw: string): string {
  const match = normalizeHistoryText(raw).match(/(?:stk|so tai khoan|tai khoan|account|tk)\D{0,12}([0-9*x ]{6,22})/i);
  return match?.[1]?.trim() || '';
}

function extractHistoryTransactionCode(raw: string): string {
  const match = normalizeHistoryText(String(raw || '')).match(/(?:ma giao dich|ma gd|transaction(?:\s*id)?|reference|ref|trace|ft)\s*[:#-]?\s*([a-z0-9-]{5,})/i);
  return match?.[1] || '';
}

function extractHistoryPayer(entry: NotificationLogEntry): string {
  const raw = `${entry.content || ''} ${entry.message || ''}`;
  const labelled = raw.match(/(?:người chuyển|nguoi chuyen|tên người chuyển|ten nguoi chuyen|chủ tài khoản chuyển|chu tai khoan chuyen|sender|from)\s*[:：-]\s*([^,.;\n]{3,60})/i);
  if (labelled?.[1]) return labelled[1].trim();
  const sender = String(entry.sender || '').trim();
  if (sender && !/^(acb|mb bank|mbbank|vietcombank|vcb|techcombank|bidv|ngan hang|bank)$/i.test(sender)) return sender;
  return 'Chưa xác định';
}

function getHistoryDateKey(timestampMs: number): string {
  return new Date(timestampMs).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export const TabHistory: React.FC<TabHistoryProps> = ({
  logs,
  orders,
  onConfirmBankPaymentFromSuggestion,
  retentionMonths,
  onChangeRetentionMonths,
  onClearAllHistory,
  onReplayLog,
  onOpenNotificationsTab,
  settings,
  installedApps,
  onUpdateSettings,
  proactiveSuggestions,
  onCreateOrderFromSuggestion,
  onSaveReminderFromSuggestion,
  onDeferSuggestion,
  onDismissSuggestion,
  onMarkSuggestionReplied,
  onReplaySuggestionPrompt,
  onClearProactiveSuggestions,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [historySourceFilter, setHistorySourceFilter] = useState<HistorySourceFilter>('all');
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>('1y');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [reportOrientation, setReportOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [reportSections, setReportSections] = useState({
    allNotifications: true,
    bankTransactions: true,
    socialMessages: true,
    customerTotals: true,
    transactionDetails: true,
  });
  const [selectedPaymentOrders, setSelectedPaymentOrders] = useState<Record<string, string>>({});
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [viewingSuggestion, setViewingSuggestion] =
    useState<ProactiveNotifSuggestion | null>(null);
  const [suggestionFilter, setSuggestionFilter] = useState<'active' | 'all'>('active');

  // Android WebView may deliver pointer/touch and synthetic click for one tap.
  // Run each suggestion-toolbar action once while keeping mouse/keyboard clicks.
  const lastSuggestionControlActionAtRef = useRef(0);
  const runSuggestionControlAction = (action: () => void) => {
    const now = Date.now();
    if (now - lastSuggestionControlActionAtRef.current < 350) return;
    lastSuggestionControlActionAtRef.current = now;
    action();
  };

  useEffect(() => {
    if (!confirmClearOpen) return;
    return registerBackModalHandler('history-clear-confirm', () => {
      setConfirmClearOpen(false);
      return true;
    });
  }, [confirmClearOpen]);

  useEffect(() => {
    if (!viewingSuggestion) return;
    return registerBackModalHandler('history-proactive-original-modal', () => {
      setViewingSuggestion(null);
      return true;
    });
  }, [viewingSuggestion]);

  const proactiveEnabled = settings.proactiveNotifAssistantEnabled !== false;
  const groupToggles = settings.proactiveNotifGroups || {
    bank_transfer: true,
    deposit_debt: true,
    customer_inquiry: true,
    delivery_warranty: true,
    missed_call: true,
    unanswered_message: true,
  };
  const quietEnabled = Boolean(settings.proactiveQuietHoursEnabled);
  const replyReminderPackages = settings.unansweredReplyReminderPackages ?? DEFAULT_REPLY_REMINDER_PACKAGES;
  const [reminderApps, setReminderApps] = useState<MonitoredApp[]>(
    () => installedApps.filter(isReminderCandidate)
  );
  const [scanningReminderApps, setScanningReminderApps] = useState(false);
  const [reminderScanNote, setReminderScanNote] = useState('');
  const selectedReminderKeys = new Set(replyReminderPackages);
  const isReminderAppSelected = (app: MonitoredApp) => {
    const key = reminderAppKey(app);
    const mainProfile = String(app.profileId || '0') === '0';
    return selectedReminderKeys.has(key)
      || (mainProfile && selectedReminderKeys.has(app.packageName));
  };
  const toggleReminderApp = (app: MonitoredApp) => {
    // Migrate legacy package-only choices to the primary Android profile.
    const current = new Set(replyReminderPackages.map((value) =>
      value.includes(':') ? value : `0:${value}`
    ));
    const key = reminderAppKey(app);
    if (isReminderAppSelected(app)) current.delete(key);
    else current.add(key);
    onUpdateSettings({ unansweredReplyReminderPackages: Array.from(current) });
  };
  useEffect(() => {
    setReminderApps(installedApps.filter(isReminderCandidate));
  }, [installedApps]);
  const handleScanReminderApps = async () => {
    setScanningReminderApps(true);
    setReminderScanNote('Đang quét ứng dụng đã cài đặt và các hồ sơ Android được phép truy cập...');
    try {
      const bridge = getBridge();
      if (!isNativeAndroid() || !bridge?.getInstalledApps) {
        setReminderApps(installedApps.filter(isReminderCandidate));
        setReminderScanNote('Không có quyền quét ứng dụng Android ở môi trường hiện tại. Danh sách đã quét trước đó được giữ nguyên.');
        return;
      }
      const result = await bridge.getInstalledApps();
      const scanned = (Array.isArray(result?.apps) ? result.apps : [])
        .filter((app) => app && app.installed !== false && isReminderCandidate(app as MonitoredApp))
        .map((app) => ({
          ...app,
          profileId: String(app.profileId || result.currentProfileId || '0'),
          profileLabel: app.profileLabel || (String(app.profileId || result.currentProfileId || '0') === '0'
            ? 'Bản gốc • Hồ sơ chính'
            : `Bản kép • Hồ sơ ${String(app.profileId || result.currentProfileId)}`),
          installed: true,
        }))
        .sort((a, b) => String(a.name || a.packageName).localeCompare(String(b.name || b.packageName), 'vi'));
      setReminderApps(scanned);
      setReminderScanNote(result?.profileScanNote
        || `Đã quét ${scanned.length} ứng dụng nhắn tin/mạng xã hội. Ứng dụng mới mặc định chưa được tích chọn.`);
    } catch (error) {
      setReminderScanNote(error instanceof Error
        ? `Không quét được ứng dụng: ${error.message}`
        : 'Không quét được ứng dụng trên thiết bị.');
    } finally {
      setScanningReminderApps(false);
    }
  };
  const quietStart =
    typeof settings.proactiveQuietStartHour === 'number'
      ? settings.proactiveQuietStartHour
      : 22;
  const quietEnd =
    typeof settings.proactiveQuietEndHour === 'number'
      ? settings.proactiveQuietEndHour
      : 7;

  const toggleProactiveGroup = (group: ProactiveNotifGroup) => {
    onUpdateSettings({
      proactiveNotifGroups: {
        ...groupToggles,
        [group]: !groupToggles[group],
      },
    });
  };

  const visibleSuggestions = useMemo(() => {
    const sorted = [...proactiveSuggestions].sort(
      (a, b) => b.timestampMs - a.timestampMs
    );
    if (suggestionFilter === 'active') {
      return sorted.filter(
        (s) => s.status === 'pending' || s.status === 'deferred'
      );
    }
    return sorted;
  }, [proactiveSuggestions, suggestionFilter]);

  const pendingCount = useMemo(
    () =>
      proactiveSuggestions.filter(
        (s) => s.status === 'pending' || s.status === 'deferred'
      ).length,
    [proactiveSuggestions]
  );

  const filteredLogs = useMemo(() => {
    const q = normalizeHistoryText(searchQuery.trim());
    const nowMs = Date.now();
    const todayKey = getHistoryDateKey(nowMs);
    const periodMs = reportPeriod === '7d' ? 7 * 86400000
      : reportPeriod === '1m' ? 30 * 86400000
        : reportPeriod === '3m' ? 90 * 86400000
          : reportPeriod === '6m' ? 180 * 86400000
            : reportPeriod === '1y' ? 365 * 86400000 : Infinity;
    const customFromMs = customFrom ? new Date(`${customFrom}T00:00:00+07:00`).getTime() : null;
    const customToMs = customTo ? new Date(`${customTo}T23:59:59.999+07:00`).getTime() : null;

    return logs.filter((entry) => {
      const timestampMs = typeof entry.timestampMs === 'number' && Number.isFinite(entry.timestampMs)
        ? entry.timestampMs
        : null;
      const raw = `${entry.content || ''} ${entry.message || ''} ${entry.logLine || ''}`;
      const searchable = normalizeHistoryText([
        entry.appName, entry.content, entry.logLine, entry.sender || '', entry.message || '',
        entry.packageName || '', entry.profileId || '',
        extractHistoryAmount(raw)?.toString() || '',
        extractHistoryBankAccount(raw),
        extractHistoryTransactionCode(raw),
      ].join(' '));
      const matchesQuery = !q || searchable.includes(q);
      const source = classifyHistorySource(entry);
      const matchesSource = historySourceFilter === 'all' || source === historySourceFilter;
      let matchesPeriod = true;
      if (reportPeriod === 'today') {
        matchesPeriod = timestampMs !== null && getHistoryDateKey(timestampMs) === todayKey;
      } else if (reportPeriod === 'custom') {
        matchesPeriod = timestampMs !== null
          && (customFromMs === null || timestampMs >= customFromMs)
          && (customToMs === null || timestampMs <= customToMs);
      } else if (Number.isFinite(periodMs)) {
        matchesPeriod = timestampMs !== null && nowMs - timestampMs <= periodMs;
      }
      return matchesQuery && matchesSource && matchesPeriod;
    }).sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));
  }, [logs, searchQuery, historySourceFilter, reportPeriod, customFrom, customTo]);

  const bankReceiptLogs = useMemo(() => filteredLogs.filter(isVerifiedBankReceipt), [filteredLogs]);
  const messageLogs = useMemo(
    () => filteredLogs.filter((entry) => {
      const source = classifyHistorySource(entry);
      return source === 'zalo' || source === 'messenger';
    }),
    [filteredLogs]
  );
  const verifiedReceivedTotal = bankReceiptLogs.reduce((sum, entry) => {
    const raw = `${entry.content || ''} ${entry.message || ''} ${entry.logLine || ''}`;
    return sum + (extractHistoryAmount(raw) || 0);
  }, 0);
  const paymentEvidenceSuggestions = useMemo(
    () => [...proactiveSuggestions]
      .filter((item) => item.group === 'bank_transfer' || item.group === 'deposit_debt')
      .sort((a, b) => b.timestampMs - a.timestampMs),
    [proactiveSuggestions]
  );
  const reportLogs = useMemo(() => filteredLogs.filter((entry) => {
    if (reportSections.allNotifications) return true;
    const source = classifyHistorySource(entry);
    if (source === 'bank') return reportSections.bankTransactions && isVerifiedBankReceipt(entry);
    if (source === 'zalo' || source === 'messenger') return reportSections.socialMessages;
    return false;
  }), [filteredLogs, reportSections]);
  const groupedReceiptsByBank = useMemo(() => {
    const groups = new Map<string, { count: number; amount: number }>();
    bankReceiptLogs.forEach((entry) => {
      const key = entry.appName || 'Ngân hàng khác';
      const current = groups.get(key) || { count: 0, amount: 0 };
      const raw = `${entry.content || ''} ${entry.message || ''} ${entry.logLine || ''}`;
      current.count += 1;
      current.amount += extractHistoryAmount(raw) || 0;
      groups.set(key, current);
    });
    return Array.from(groups.entries()).map(([name, value]) => ({ name, ...value }));
  }, [bankReceiptLogs]);
  const groupedReceiptsByCustomer = useMemo(() => {
    const groups = new Map<string, { count: number; amount: number }>();
    bankReceiptLogs.forEach((entry) => {
      const key = extractHistoryPayer(entry);
      const current = groups.get(key) || { count: 0, amount: 0 };
      const raw = `${entry.content || ''} ${entry.message || ''} ${entry.logLine || ''}`;
      current.count += 1;
      current.amount += extractHistoryAmount(raw) || 0;
      groups.set(key, current);
    });
    return Array.from(groups.entries()).map(([name, value]) => ({ name, ...value }));
  }, [bankReceiptLogs]);

  const formatHistoryDateTime = (entry: NotificationLogEntry) => entry.timestampMs
    ? new Date(entry.timestampMs).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    : entry.time || 'Không rõ thời gian';

  const exportHistoryCsv = () => {
    const rows: string[][] = [
      ['Loai du lieu', 'Thoi gian', 'Nguon', 'Khach hang / nguoi gui', 'Ngan hang', 'So tai khoan', 'So tien VND', 'Ma giao dich', 'Noi dung'],
    ];
    reportLogs.forEach((entry) => {
      const raw = `${entry.content || ''} ${entry.message || ''} ${entry.logLine || ''}`;
      rows.push([
        reportSections.bankTransactions && isVerifiedBankReceipt(entry) ? 'GIAO_DICH_NGAN_HANG_DA_XAC_NHAN' : 'THONG_BAO',
        formatHistoryDateTime(entry),
        entry.appName || '',
        entry.sender || '',
        classifyHistorySource(entry) === 'bank' ? entry.appName || '' : '',
        extractHistoryBankAccount(raw),
        reportSections.bankTransactions && isVerifiedBankReceipt(entry) ? String(extractHistoryAmount(raw) || '') : '',
        extractHistoryTransactionCode(raw),
        entry.content || entry.message || entry.logLine || '',
      ]);
    });
    if (reportSections.bankTransactions) {
      rows.push([]);
      rows.push(['TONG_TIEN_NHAN_THEO_NGAN_HANG', '', 'Ngan hang', '', '', '', 'So tien VND', '', 'So giao dich']);
      groupedReceiptsByBank.forEach((item) => {
        rows.push(['TONG_NGAN_HANG', '', item.name, '', '', '', String(item.amount), '', String(item.count)]);
      });
    }
    if (reportSections.customerTotals && reportSections.bankTransactions) {
      rows.push([]);
      rows.push(['TONG_TIEN_NHAN_THEO_KHACH_HANG', '', '', 'Khach hang', '', '', 'So tien VND', '', 'So giao dich']);
      groupedReceiptsByCustomer.forEach((item) => {
        rows.push(['TONG_KHACH_HANG', '', '', item.name, '', '', String(item.amount), '', String(item.count)]);
      });
    }
    if (reportSections.bankTransactions) {
      rows.push([]);
      rows.push(['TONG_TIEN_NHAN_DA_XAC_NHAN', '', '', '', '', '', String(verifiedReceivedTotal), '', String(bankReceiptLogs.length)]);
    }
    const csv = '\uFEFF' + rows.map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `vi-luong-bao-cao-lich-su-${getHistoryDateKey(Date.now())}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const printHistoryA4 = () => {
    const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
    const reportRangeLabel = reportPeriod === 'today' ? 'Hôm nay'
      : reportPeriod === '7d' ? '7 ngày gần nhất'
        : reportPeriod === '1m' ? '1 tháng' : reportPeriod === '3m' ? '3 tháng'
          : reportPeriod === '6m' ? '6 tháng' : reportPeriod === '1y' ? '1 năm'
            : reportPeriod === 'custom' ? `Từ ${customFrom || 'đầu kỳ'} đến ${customTo || 'hiện tại'}`
              : 'Tất cả thời gian';
    const detailRows = bankReceiptLogs.map((entry) => {
      const raw = `${entry.content || ''} ${entry.message || ''} ${entry.logLine || ''}`;
      return `<tr><td>${escapeHtml(formatHistoryDateTime(entry))}</td><td>${escapeHtml(entry.appName)}</td><td>${escapeHtml(extractHistoryPayer(entry))}</td><td>${escapeHtml(extractHistoryBankAccount(raw))}</td><td>${escapeHtml(formatVND(extractHistoryAmount(raw) || 0))}</td><td>${escapeHtml(extractHistoryTransactionCode(raw))}</td><td>${escapeHtml(entry.content || entry.message || entry.logLine || '')}</td></tr>`;
    }).join('');
    const notificationRows = reportLogs.map((entry) => `<tr><td>${escapeHtml(formatHistoryDateTime(entry))}</td><td>${escapeHtml(entry.appName)}</td><td>${escapeHtml(entry.sender || '')}</td><td>${escapeHtml(entry.content || entry.message || entry.logLine || '')}</td></tr>`).join('');
    const bankSummaryRows = groupedReceiptsByBank.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${item.count}</td><td>${escapeHtml(formatVND(item.amount))}</td></tr>`).join('');
    const customerSummaryRows = groupedReceiptsByCustomer.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${item.count}</td><td>${escapeHtml(formatVND(item.amount))}</td></tr>`).join('');
    const paper = reportOrientation === 'landscape' ? 'landscape' : 'portrait';
    const reportBankCount = reportSections.bankTransactions ? bankReceiptLogs.length : 0;
    const reportMessageCount = reportSections.allNotifications || reportSections.socialMessages ? messageLogs.length : 0;
    const reportReceivedAmount = reportSections.bankTransactions ? verifiedReceivedTotal : 0;
    const summary = `<section class="summary"><div><b>${reportLogs.length}</b><span>Thông báo</span></div><div><b>${reportBankCount}</b><span>Giao dịch ngân hàng xác nhận</span></div><div><b>${reportMessageCount}</b><span>Tin nhắn Zalo / Messenger</span></div><div><b>${escapeHtml(formatVND(reportReceivedAmount))}</b><span>Tổng tiền vào đã xác nhận</span></div></section>`;
    const bankSummary = reportSections.customerTotals && reportSections.bankTransactions
      ? `<h2>Tổng tiền nhận theo ngân hàng</h2><table><thead><tr><th>Ngân hàng</th><th>Số giao dịch</th><th>Tổng tiền nhận</th></tr></thead><tbody>${bankSummaryRows || '<tr><td colspan="3">Không có giao dịch ngân hàng đã xác nhận.</td></tr>'}</tbody></table><h2>Tổng tiền nhận theo khách hàng</h2><table><thead><tr><th>Khách hàng</th><th>Số giao dịch</th><th>Tổng tiền nhận</th></tr></thead><tbody>${customerSummaryRows || '<tr><td colspan="3">Chưa trích xuất được khách hàng từ giao dịch ngân hàng.</td></tr>'}</tbody></table>`
      : '';
    const details = reportSections.transactionDetails && reportSections.bankTransactions
      ? `<h2>Chi tiết giao dịch ngân hàng đã xác nhận</h2><table><thead><tr><th>Ngày giờ</th><th>Ngân hàng</th><th>Người chuyển</th><th>Số tài khoản</th><th>Số tiền</th><th>Mã giao dịch</th><th>Nội dung gốc</th></tr></thead><tbody>${detailRows || '<tr><td colspan="7">Không có giao dịch ngân hàng đã xác nhận.</td></tr>'}</tbody></table>`
      : '';
    const allRows = `<h2>Nhật ký thông báo theo bộ lọc</h2><table><thead><tr><th>Ngày giờ (dd/mm/yyyy hh:mm:ss)</th><th>Nguồn</th><th>Người gửi</th><th>Nội dung gốc</th></tr></thead><tbody>${notificationRows || '<tr><td colspan="4">Không có bản ghi phù hợp.</td></tr>'}</tbody></table>`;
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo lịch sử Vĩ Lương</title><style>@page{size:A4 ${paper};margin:10mm}body{font:10px Arial,sans-serif;color:#172033}.report-toolbar{position:sticky;top:0;z-index:10;display:flex;justify-content:flex-end;gap:8px;padding:10px;margin:-10px -10px 12px;background:#eaf0f8;border-bottom:1px solid #cbd5e1}.report-toolbar button{min-height:42px;padding:8px 18px;border:1px solid #94a3b8;border-radius:10px;background:#1e40af;color:#fff;font-weight:700;font-size:14px}.report-toolbar button.close{background:#334155}@media print{.report-toolbar{display:none}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}h1{font-size:18px;margin:0 0 5px}h2{font-size:13px;margin:16px 0 7px}.meta{margin-bottom:10px;color:#475569}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:10px 0 14px}.summary div{border:1px solid #cbd5e1;padding:8px}.summary b,.summary span{display:block}.summary b{font-size:12px}.summary span{font-size:9px;margin-top:3px}table{width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:8px}th,td{border:1px solid #cbd5e1;padding:5px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eaf0f8}tr{break-inside:avoid}</style></head><body><nav class="report-toolbar"><button onclick="window.print()">In / Lưu PDF</button><button class="close" onclick="try{window.close()}catch(e){};setTimeout(()=>{if(!window.closed){try{window.history.back()}catch(e){};setTimeout(()=>{if(!window.closed){document.body.innerHTML='<main style=&quot;font:16px Arial;padding:24px;text-align:center&quot;><h2>Đã thoát báo cáo</h2><p>Bạn có thể quay lại ứng dụng Vĩ Lương BUSINESS.</p></main>'}},250)}},150)">Thoát báo cáo</button></nav><h1>TRẦN VĨ LƯƠNG – BÁO CÁO LỊCH SỬ THÔNG BÁO & GIAO DỊCH</h1><div class="meta">Khoảng thời gian: ${escapeHtml(reportRangeLabel)} · Lập lúc: ${escapeHtml(new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }))} · Múi giờ: Việt Nam (UTC+7)</div>${summary}${bankSummary}${details}${allRows}<p class="meta">Nguyên tắc xác nhận: tin nhắn khách báo đã chuyển tiền chỉ là thông tin trao đổi; chỉ thông báo giao dịch ngân hàng báo tiền vào mới được tính vào tổng tiền nhận.</p></body></html>`);
    win.document.close();
  };

  const retentionOptions: Array<1 | 2 | 3 | 6 | 12> = [1, 2, 3, 6, 12];

  return (
    <div className="space-y-6 pb-4">
      {/* Section XII: Proactive Notification Detection & Voice Prompting */}
      <div className="app-card p-4 sm:p-5 space-y-4">
        <div className="flex items-start sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-white/50 flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5 text-indigo-600 dark:text-indigo-300" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold leading-snug">
                Trợ lý chủ động phát hiện thông báo ({pendingCount} chờ xử lý)
              </h2>
              <p className="text-xs app-text-muted leading-relaxed">
                Phân tích thông báo mới từ Zalo, Messenger, SMS, ACB để hỏi bằng giọng nói và gợi ý lên đơn hoặc lưu nhắc nhở — luôn chờ anh xác nhận.
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1 shrink-0">
            <LiquidToggle
              checked={proactiveEnabled}
              onChange={() =>
                onUpdateSettings({
                  proactiveNotifAssistantEnabled: !proactiveEnabled,
                })
              }
              ariaLabel="Bật tắt trợ lý chủ động phát hiện thông báo"
            />
            <span className="text-[11px] font-bold app-text-muted">
              {proactiveEnabled ? 'Đang bật' : 'Đang tắt'}
            </span>
          </div>
        </div>

        <div className="app-card-muted p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-extrabold">Giọng nói trợ lý chủ động</p>
            <p className="text-[11px] app-text-muted">Tắt để chỉ hiện bong bóng, không đọc và không mở phiên chờ trả lời.</p>
          </div>
          <LiquidToggle checked={settings.proactiveNotifVoiceEnabled !== false} onChange={() => onUpdateSettings({ proactiveNotifVoiceEnabled: settings.proactiveNotifVoiceEnabled === false })} ariaLabel="Bật tắt giọng nói trợ lý chủ động" />
        </div>

        <div className="app-card-muted p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-extrabold">Bật nhắc tin nhắn chưa trả lời</p>
              <p className="text-[11px] app-text-muted">Chỉ theo dõi và nhắc các ứng dụng được tích chọn bên dưới.</p>
            </div>
            <LiquidToggle
              checked={settings.unansweredMessageReminderEnabled !== false}
              onChange={() => onUpdateSettings({
                unansweredMessageReminderEnabled: settings.unansweredMessageReminderEnabled === false,
              })}
              ariaLabel="Bật tắt nhắc tin nhắn chưa trả lời"
            />
          </div>
          <LiquidCheckbox
            checked={settings.repeatUnansweredMessageReminderEnabled === true}
            onChange={() => onUpdateSettings({
              repeatUnansweredMessageReminderEnabled: settings.repeatUnansweredMessageReminderEnabled !== true,
            })}
            label="Cho phép nhắc lại mỗi 15 phút"
          />
          <p className="text-[11px] app-text-muted">Bật ô này để lặp lại thông báo và lời nhắc bằng giọng nói sau mỗi 15 phút. Tắt ô này chỉ nhắc một lần, không lặp.</p>
          <LiquidCheckbox
            checked={settings.respectDeviceDoNotDisturb === true}
            onChange={() => onUpdateSettings({
              respectDeviceDoNotDisturb: settings.respectDeviceDoNotDisturb !== true,
            })}
            label="Tôn trọng giờ không làm phiền"
          />
          <p className="text-[11px] app-text-muted">Khi điện thoại bật Không làm phiền, trợ lý tạm dừng nhắc. Tin/cuộc gọi phát sinh trong thời gian này vẫn lưu ở Lịch sử nhưng sẽ không được nhắc bù khi hết giờ yên lặng.</p>
          <div className="border-t border-white/10 pt-3 space-y-2.5">
          <div>
            <p className="text-xs font-extrabold">Ứng dụng được phép theo dõi tin nhắn chưa trả lời</p>
            <p className="text-[11px] app-text-muted">Chỉ những ứng dụng được chọn mới được đưa vào danh sách nhắc trả lời. Thông báo ngân hàng, mua sắm và giao hàng không thuộc chức năng này.</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] app-text-muted">Quét ứng dụng thật trên máy như tab Đọc tin. Có icon, package và hồ sơ riêng cho từng bản chính/bản kép.</p>
              <span className="text-[10px] font-bold app-text-muted">{reminderApps.length} ứng dụng nhắn tin được phát hiện</span>
            </div>
            <button
              type="button"
              onClick={() => void handleScanReminderApps()}
              disabled={scanningReminderApps}
              className="btn-glass-3d min-h-[38px] px-3.5 text-xs font-extrabold flex items-center gap-2 shrink-0 disabled:opacity-60"
            >
              <Search className={`w-4 h-4 ${scanningReminderApps ? 'animate-pulse' : ''}`} />
              {scanningReminderApps ? 'Đang quét...' : 'Quét app'}
            </button>
          </div>
          {reminderScanNote && (
            <p role="status" className="rounded-xl border border-sky-300/40 bg-sky-500/5 px-3 py-2 text-[11px] app-text-muted">
              {reminderScanNote}
            </p>
          )}
          {scanningReminderApps ? (
            <p className="py-6 text-center text-xs app-text-muted">Đang quét ứng dụng và icon trên thiết bị...</p>
          ) : (
          <div className="space-y-2.5">
            {reminderApps.map((app) => {
              const key = reminderAppKey(app);
              const checked = isReminderAppSelected(app);
              const label = app.isClone || String(app.profileId || '0') !== '0'
                ? `${app.name} · ${app.profileLabel || 'Ứng dụng kép'}`
                : app.name;
              return (
                <div key={key} className="app-card-muted p-3 flex items-center gap-3">
                  {app.iconBase64 ? (
                    <img
                      src={app.iconBase64}
                      alt=""
                      loading="lazy"
                      className="w-9 h-9 rounded-xl object-cover shrink-0 border border-white/70 bg-white/80"
                    />
                  ) : (
                    <Icon3D name="notifications" size={34} className="shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold leading-tight truncate">{label}</p>
                    <p className="text-[10px] app-text-muted font-mono truncate">{app.packageName}</p>
                    {app.profileLabel && (
                      <p className="text-[10px] font-bold text-violet-600 dark:text-violet-300 truncate">{app.profileLabel}</p>
                    )}
                  </div>
                  <LiquidCheckbox
                    checked={checked}
                    onChange={() => toggleReminderApp(app)}
                    label=""
                  />
                </div>
              );
            })}
            {reminderApps.length === 0 && (
              <p className="py-5 text-center text-xs app-text-muted">Chưa tìm thấy ứng dụng nhắn tin. Bấm Quét app để quét lại.</p>
            )}
            <LiquidCheckbox
              checked={groupToggles.missed_call !== false}
              onChange={() => onUpdateSettings({
                proactiveNotifGroups: { ...groupToggles, missed_call: groupToggles.missed_call === false },
              })}
              label="Cuộc gọi nhỡ"
            />
          </div>
          )}
          </div>
        </div>

        {/* 4 Group Toggles + Quiet Hours */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-7 app-card-muted p-3.5 space-y-2.5">
            <p className="text-xs font-extrabold">
              Nhóm thông báo công việc cần chủ động hỏi:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <LiquidCheckbox
                checked={groupToggles.unanswered_message !== false}
                onChange={() => onUpdateSettings({
                  proactiveNotifGroups: { ...groupToggles, unanswered_message: groupToggles.unanswered_message === false },
                })}
                label="Tin nhắn mới"
              />
              {PROACTIVE_GROUP_ORDER.map((group) => (
                <LiquidCheckbox
                  key={group}
                  checked={groupToggles[group] !== false}
                  onChange={() => toggleProactiveGroup(group)}
                  label={PROACTIVE_GROUP_LABELS[group]}
                />
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 app-card-muted p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Moon className="w-4 h-4 text-purple-600 dark:text-purple-300 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold">Giờ yên tĩnh</p>
                  <p className="text-[11px] app-text-muted">
                    Tạm không phát giọng hỏi, vẫn lưu gợi ý chờ
                  </p>
                </div>
              </div>
              <LiquidToggle
                checked={quietEnabled}
                onChange={() =>
                  onUpdateSettings({ proactiveQuietHoursEnabled: !quietEnabled })
                }
                ariaLabel="Bật tắt giờ yên tĩnh"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 font-bold">
                <span>Từ</span>
                <select
                  value={quietStart}
                  onChange={(e) =>
                    onUpdateSettings({
                      proactiveQuietStartHour: Number(e.target.value),
                    })
                  }
                  disabled={!quietEnabled}
                  className="app-input min-h-[38px] px-2.5 text-xs font-mono disabled:opacity-50"
                >
                  {HOUR_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 font-bold">
                <span>Đến</span>
                <select
                  value={quietEnd}
                  onChange={(e) =>
                    onUpdateSettings({
                      proactiveQuietEndHour: Number(e.target.value),
                    })
                  }
                  disabled={!quietEnabled}
                  className="app-input min-h-[38px] px-2.5 text-xs font-mono disabled:opacity-50"
                >
                  {HOUR_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </div>

        {/* Proactive Suggestions Feed */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={suggestionFilter === 'active'}
                data-history-suggestion-control="pending"
                onPointerUp={(event) => {
                  if (event.pointerType === 'touch' || event.pointerType === 'pen') {
                    event.stopPropagation();
                    runSuggestionControlAction(() => setSuggestionFilter('active'));
                  }
                }}
                onTouchEnd={(event) => {
                  event.stopPropagation();
                  runSuggestionControlAction(() => setSuggestionFilter('active'));
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  runSuggestionControlAction(() => setSuggestionFilter('active'));
                }}
                style={{ touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
                className={`min-h-[42px] px-3 rounded-xl text-xs font-extrabold cursor-pointer select-none ${
                  suggestionFilter === 'active'
                    ? 'btn-glass-3d'
                    : 'btn-glass-secondary opacity-75'
                }`}
              >
                Chờ xử lý ({pendingCount})
              </button>
              <button
                type="button"
                aria-pressed={suggestionFilter === 'all'}
                data-history-suggestion-control="all"
                onPointerUp={(event) => {
                  if (event.pointerType === 'touch' || event.pointerType === 'pen') {
                    event.stopPropagation();
                    runSuggestionControlAction(() => setSuggestionFilter('all'));
                  }
                }}
                onTouchEnd={(event) => {
                  event.stopPropagation();
                  runSuggestionControlAction(() => setSuggestionFilter('all'));
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  runSuggestionControlAction(() => setSuggestionFilter('all'));
                }}
                style={{ touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
                className={`min-h-[42px] px-3 rounded-xl text-xs font-extrabold cursor-pointer select-none ${
                  suggestionFilter === 'all'
                    ? 'btn-glass-3d'
                    : 'btn-glass-secondary opacity-75'
                }`}
              >
                Tất cả gợi ý ({proactiveSuggestions.length})
              </button>
            </div>

            {proactiveSuggestions.length > 0 && (
              <button
                type="button"
                data-history-suggestion-control="clear"
                onPointerUp={(event) => {
                  if (event.pointerType === 'touch' || event.pointerType === 'pen') {
                    event.stopPropagation();
                    runSuggestionControlAction(onClearProactiveSuggestions);
                  }
                }}
                onTouchEnd={(event) => {
                  event.stopPropagation();
                  runSuggestionControlAction(onClearProactiveSuggestions);
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  runSuggestionControlAction(onClearProactiveSuggestions);
                }}
                style={{ touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
                className="btn-glass-secondary min-h-[42px] px-3 text-xs font-bold text-rose-600 dark:text-rose-300 cursor-pointer select-none"
              >
                Dọn danh sách gợi ý
              </button>
            )}
          </div>

          {visibleSuggestions.length === 0 ? (
            <div className="app-card-muted p-4 text-center space-y-1">
              <p className="text-xs sm:text-sm font-bold">
                {proactiveSuggestions.length === 0
                  ? 'Chưa có gợi ý công việc nào từ thông báo mới.'
                  : 'Không còn gợi ý nào đang chờ xử lý.'}
              </p>
              <p className="text-[11px] app-text-muted">
                Khi có thông báo ngân hàng, đặt cọc, khách hỏi giá hoặc giao/sửa máy, gợi ý sẽ lưu tại đây để anh thao tác một chạm.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleSuggestions.map((sug) => {
                const timeLabel = new Date(sug.timestampMs).toLocaleString(
                  'vi-VN',
                  {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  }
                );
                return (
                  <div
                    key={sug.id}
                    className="app-card-muted p-3.5 sm:p-4 space-y-3 border border-white/45"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] app-text-muted font-semibold">
                          <span className="font-extrabold text-indigo-700 dark:text-indigo-300">
                            {sug.appName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{timeLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>{PROACTIVE_GROUP_LABELS[sug.group]}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-extrabold ${
                              sug.status === 'ordered' || sug.status === 'reminded' || sug.status === 'replied'
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : sug.status === 'dismissed'
                                  ? 'text-slate-500'
                                  : 'text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {STATUS_LABELS[sug.status]}
                          </span>
                        </div>
                        <p className="text-sm font-extrabold break-words">
                          {sug.shortSummary}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onReplaySuggestionPrompt(sug)}
                        className="btn-glass-secondary min-h-[38px] px-3 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Volume2 className="w-4 h-4 text-sky-600 dark:text-sky-300" />
                        <span>Nghe câu hỏi</span>
                      </button>
                    </div>

                    <p className="text-xs leading-relaxed bg-white/35 dark:bg-slate-900/35 rounded-xl p-2.5 border border-white/40">
                      “{sug.speechPrompt}”
                    </p>

                    {(sug.extracted.customerName ||
                      sug.extracted.amount ||
                      sug.extracted.productName ||
                      sug.deferReason) && (
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] app-text-muted">
                        {sug.extracted.customerName && (
                          <span>
                            Khách:{' '}
                            <strong className="text-slate-900 dark:text-white">
                              {sug.extracted.customerName}
                            </strong>
                          </span>
                        )}
                        {sug.extracted.phone && (
                          <span className="font-mono">{sug.extracted.phone}</span>
                        )}
                        {typeof (sug.extracted.totalReceivedAmount || sug.extracted.amount) === 'number' &&
                          (sug.extracted.totalReceivedAmount || sug.extracted.amount || 0) > 0 && (
                            <span>
                              {sug.group === 'bank_transfer' ? 'Ngân hàng báo Có:' : 'Số tiền được nhắc:'}{' '}
                              <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                                {formatVND(sug.extracted.totalReceivedAmount || sug.extracted.amount || 0)}
                              </strong>
                            </span>
                          )}
                        {(sug.relatedEvidence?.length || 0) > 1 && (
                          <span className="text-indigo-600 dark:text-indigo-300">
                            Đã gom {sug.relatedEvidence?.length} thông báo
                            {sug.matchedBy ? ` · khớp theo ${sug.matchedBy === 'phone' ? 'số điện thoại' : sug.matchedBy === 'customer_name' ? 'tên khách' : 'tài khoản chat'}` : ''}
                          </span>
                        )}
                        {sug.possibleDuplicate && (
                          <span className="text-amber-600 dark:text-amber-300">
                            Có thể trùng giao dịch · cần kiểm tra
                          </span>
                        )}
                        {sug.extracted.productName && (
                          <span>
                            Sản phẩm:{' '}
                            <strong className="text-slate-900 dark:text-white">
                              {sug.extracted.productName}
                            </strong>
                          </span>
                        )}
                        {sug.deferReason && (
                          <span>Ghi chú phát âm: {sug.deferReason}</span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {(sug.group === 'bank_transfer' || sug.group === 'deposit_debt') && (
                        <button
                          type="button"
                          onClick={() => onCreateOrderFromSuggestion(sug)}
                          className="btn-glass-3d min-h-[42px] px-3.5 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                        >
                          <ShoppingBag className="w-4 h-4" />
                          <span>Tạo đơn máy</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onSaveReminderFromSuggestion(sug)}
                        className="btn-glass-secondary min-h-[42px] px-3 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                      >
                        <CalendarPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />
                        <span>Lưu khách &amp; Nhắc nhở</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setViewingSuggestion(sug)}
                        className="btn-glass-secondary min-h-[42px] px-3 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-4 h-4 text-sky-600 dark:text-sky-300" />
                        <span>Xem thông báo gốc</span>
                      </button>

                      {sug.group === 'unanswered_message' && sug.status !== 'replied' && (
                        <button
                          type="button"
                          onClick={() => onMarkSuggestionReplied(sug.id)}
                          className="btn-glass-secondary min-h-[42px] px-3 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />
                          Đã xử lý
                        </button>
                      )}

                      {sug.status !== 'deferred' && sug.status !== 'replied' && (
                        <button
                          type="button"
                          onClick={() => onDeferSuggestion(sug.id)}
                          className="btn-glass-secondary min-h-[42px] px-3 text-xs font-bold cursor-pointer"
                        >
                          Chờ xử lý
                        </button>
                      )}

                      {sug.status !== 'dismissed' && sug.status !== 'replied' && (
                        <button
                          type="button"
                          onClick={() => onDismissSuggestion(sug.id)}
                          className="btn-glass-secondary min-h-[42px] px-3 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Bỏ qua
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Header + Retention Control */}
      <div className="app-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Icon3D name="history" size={48} className="w-11 h-11 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold truncate">
                Lịch sử thông báo &amp; giao dịch ({logs.length})
              </h2>
              <p className="text-xs app-text-muted">
                Gom thông báo Zalo, Messenger, ngân hàng và đối chiếu tiền vào theo chứng cứ ngân hàng.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenNotificationsTab && (
              <button
                type="button"
                onClick={onOpenNotificationsTab}
                className="btn-glass-secondary min-h-[40px] px-3 text-xs font-bold cursor-pointer"
              >
                ← Thông báo mới
              </button>
            )}
            <button
              type="button"
              disabled={logs.length === 0}
              onClick={() => setConfirmClearOpen(true)}
              className="btn-glass-secondary min-h-[40px] px-3.5 text-xs font-extrabold text-rose-600 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Trash2 className="w-4 h-4" />
              <span>Xóa tất cả lịch sử</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="app-card-muted p-3 text-center">
            <p className="text-xl font-black tabular-nums">{filteredLogs.length}</p>
            <p className="text-[11px] app-text-muted font-bold">Thông báo</p>
          </div>
          <div className="app-card-muted p-3 text-center">
            <p className="text-xl font-black tabular-nums">{bankReceiptLogs.length}</p>
            <p className="text-[11px] app-text-muted font-bold">Giao dịch ngân hàng</p>
          </div>
          <div className="app-card-muted p-3 text-center">
            <p className="text-xl font-black tabular-nums">{messageLogs.length}</p>
            <p className="text-[11px] app-text-muted font-bold">Tin nhắn</p>
          </div>
        </div>

        {/* Retention 1 / 2 / 3 months selector + search bar */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div className="app-card-muted p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <Clock className="w-4 h-4 text-sky-600 dark:text-sky-300 shrink-0" />
              <span>Tự lưu lịch sử trong:</span>
            </div>
            <div className="flex items-center gap-1.5">
              {retentionOptions.map((m) => {
                const active = retentionMonths === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onChangeRetentionMonths(m)}
                    className={`min-h-[34px] px-3 rounded-xl text-xs font-extrabold cursor-pointer transition-all ${
                      active
                        ? 'btn-glass-3d ring-2 ring-white/80'
                        : 'btn-glass-secondary opacity-75 hover:opacity-100'
                    }`}
                  >
                    {m === 12 ? '1 năm' : `${m} tháng`}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative flex items-center">
            <Search className="w-4 h-4 absolute left-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên khách, ngân hàng, số tài khoản, số tiền, mã giao dịch, nội dung..."
              className="app-input w-full min-h-[44px] pl-10 pr-3 text-xs sm:text-sm"
            />
          </div>
        </div>

        <div className="app-card-muted p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold">Lọc nguồn &amp; thời gian báo cáo</p>
            <span className="text-[11px] app-text-muted">{filteredLogs.length} bản ghi phù hợp</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {([
              { id: 'all', label: 'Tất cả', icon: BellRing },
              { id: 'zalo', label: 'Zalo', icon: MessageCircle },
              { id: 'messenger', label: 'Messenger', icon: MessageCircle },
              { id: 'bank', label: 'Ngân hàng', icon: Landmark },
              { id: 'other', label: 'Khác', icon: Eye },
            ] as const).map((item) => {
              const SourceIcon = item.icon;
              return <button key={item.id} type="button" onClick={() => setHistorySourceFilter(item.id)} className={`min-h-[36px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 ${historySourceFilter === item.id ? 'btn-glass-3d' : 'btn-glass-secondary'}`}><SourceIcon className="w-3.5 h-3.5" />{item.label}</button>;
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold app-text-muted">Khoảng thời gian:</span>
            {([
              { id: 'today', label: 'Hôm nay' },
              { id: '7d', label: '7 ngày' },
              { id: '1m', label: '1 tháng' },
              { id: '3m', label: '3 tháng' },
              { id: '6m', label: '6 tháng' },
              { id: '1y', label: '1 năm' },
              { id: 'all', label: 'Tất cả' },
              { id: 'custom', label: 'Tùy chọn' },
            ] as const).map((item) => <button key={item.id} type="button" onClick={() => setReportPeriod(item.id)} className={`min-h-[34px] px-3 rounded-xl text-xs font-extrabold ${reportPeriod === item.id ? 'btn-glass-3d' : 'btn-glass-secondary'}`}>{item.label}</button>)}
          </div>
          {reportPeriod === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-bold app-text-muted space-y-1">Từ ngày
                <input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} className="app-input w-full min-h-[38px] px-2.5 text-xs" />
              </label>
              <label className="text-[11px] font-bold app-text-muted space-y-1">Đến ngày
                <input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} min={customFrom || undefined} className="app-input w-full min-h-[38px] px-2.5 text-xs" />
              </label>
            </div>
          )}
          <div className="space-y-2">
            <p className="text-xs font-extrabold">Chọn nội dung báo cáo</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <LiquidCheckbox checked={reportSections.allNotifications} onChange={() => setReportSections((value) => ({ ...value, allNotifications: !value.allNotifications }))} label="Tất cả thông báo" />
              <LiquidCheckbox checked={reportSections.bankTransactions} onChange={() => setReportSections((value) => ({ ...value, bankTransactions: !value.bankTransactions }))} label="Giao dịch ngân hàng đã xác nhận" />
              <LiquidCheckbox checked={reportSections.socialMessages} onChange={() => setReportSections((value) => ({ ...value, socialMessages: !value.socialMessages }))} label="Tin nhắn Zalo, Messenger" />
              <LiquidCheckbox checked={reportSections.customerTotals} onChange={() => setReportSections((value) => ({ ...value, customerTotals: !value.customerTotals }))} label="Tổng tiền nhận theo khách" />
              <LiquidCheckbox checked={reportSections.transactionDetails} onChange={() => setReportSections((value) => ({ ...value, transactionDetails: !value.transactionDetails }))} label="Chi tiết từng giao dịch" />
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-extrabold">Khổ giấy</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setReportOrientation('portrait')} className={`btn-glass-secondary min-h-[38px] px-4 text-xs font-bold ${reportOrientation === 'portrait' ? 'ring-2 ring-sky-400' : ''}`}>A4 · Dọc</button>
              <button type="button" onClick={() => setReportOrientation('landscape')} className={`btn-glass-secondary min-h-[38px] px-4 text-xs font-bold ${reportOrientation === 'landscape' ? 'ring-2 ring-sky-400' : ''}`}>A4 · Ngang</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!reportLogs.length} onClick={printHistoryA4} className="btn-glass-3d min-h-[40px] px-3.5 text-xs font-extrabold flex items-center gap-2 disabled:opacity-50"><Printer className="w-4 h-4" />In trực tiếp / Lưu PDF A4</button>
            <button type="button" disabled={!reportLogs.length} onClick={exportHistoryCsv} className="btn-glass-secondary min-h-[40px] px-3.5 text-xs font-extrabold flex items-center gap-2 disabled:opacity-50"><FileDown className="w-4 h-4" />Xuất Excel (CSV)</button>
          </div>
          <p className="text-[10px] app-text-muted">Báo cáo chỉ cộng tiền từ thông báo ngân hàng có dấu hiệu tiền vào và số tiền trích xuất được. Tin nhắn Zalo/Messenger chỉ là thông tin trao đổi, không được tính là tiền đã nhận. Bản in A4 dọc/ngang dùng giờ Việt Nam (UTC+7).</p>
        </div>
      </div>

      {/* Linked customer messages and verified bank evidence */ }
      {paymentEvidenceSuggestions.length > 0 && (
        <div className="app-card p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold">Đối chiếu tin nhắn khách với giao dịch ngân hàng</h3>
            <p className="text-[11px] app-text-muted mt-1">Tin nhắn khách báo đã chuyển chỉ là thông tin. Chỉ nguồn ngân hàng báo tiền vào mới xác nhận khoản nhận.</p>
          </div>
          <div className="space-y-3">
            {paymentEvidenceSuggestions.slice(0, 30).map((item) => {
              const evidence = item.relatedEvidence?.length ? item.relatedEvidence : [{
                notificationId: item.notificationId,
                appName: item.appName,
                packageName: item.packageName,
                profileId: item.profileId,
                sender: item.sender,
                message: item.rawMessage,
                timestamp: item.receivedAt,
                amount: item.extracted.amount,
                fingerprint: item.fingerprint,
                kind: item.group,
              }];
              const bankEvidence = evidence.filter((entry) => entry.kind === 'bank_transfer');
              const chatEvidence = evidence.filter((entry) => entry.kind !== 'bank_transfer');
              const uniqueBankEvidence = Array.from(
                new Map(bankEvidence.map((entry) => [entry.notificationId || entry.fingerprint, entry])).values()
              );
              const bankConfirmed = uniqueBankEvidence.length > 0;
              const confirmedAmount = bankConfirmed
                ? (item.extracted.totalReceivedAmount || uniqueBankEvidence.reduce((sum, entry) => sum + (entry.amount || 0), 0))
                : 0;
              const orderMatch = matchOpenOrdersForTransfer(orders, {
                customerName: item.extracted.customerName || item.sender,
                phone: item.extracted.phone,
                productName: item.extracted.productName,
              });
              const candidateOrders = orderMatch.status === 'matched'
                ? [orderMatch.order]
                : orderMatch.status === 'ambiguous' ? orderMatch.candidates : [];
              const selectedOrderId = selectedPaymentOrders[item.id]
                || (orderMatch.status === 'matched' ? orderMatch.order.id : '');
              const selectedOrder = candidateOrders.find((order) => order.id === selectedOrderId);
              const canConfirmPayment = bankConfirmed && !item.possibleDuplicate
                && confirmedAmount > 0 && selectedOrder
                && selectedOrder.remainingAmount > 0.0001
                && confirmedAmount <= selectedOrder.remainingAmount + 0.0001;
              return (
                <div key={item.id} className="app-card-muted p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-extrabold">{item.extracted.customerName || item.sender || 'Khách chưa xác định'}</p>
                    <span className={`text-[10px] font-extrabold rounded-full px-2.5 py-1 ${bankConfirmed ? 'text-emerald-700 bg-emerald-500/10' : 'text-amber-700 bg-amber-500/10'}`}>
                      {bankConfirmed ? 'Có chứng cứ ngân hàng' : 'Chưa xác nhận tiền vào'}
                    </span>
                  </div>
                  {item.matchedBy && <p className="text-[10px] app-text-muted">Đối chiếu theo {item.matchedBy === 'phone' ? 'số điện thoại' : item.matchedBy === 'customer_name' ? 'tên khách' : 'người gửi trong ứng dụng chat'}.</p>}
                  {chatEvidence.map((entry, index) => (
                    <div key={`chat-${entry.fingerprint}-${index}`} className="rounded-xl border border-sky-300/30 bg-sky-500/5 p-2.5">
                      <p className="text-[10px] font-extrabold text-sky-700 dark:text-sky-300">{entry.appName} · Tin khách / tin nhắn</p>
                      <p className="text-xs break-words mt-1">{entry.message}</p>
                      <p className="text-[10px] app-text-muted mt-1">{new Date(entry.timestamp).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>
                    </div>
                  ))}
                  {bankEvidence.map((entry, index) => (
                    <div key={`bank-${entry.fingerprint}-${index}`} className="rounded-xl border border-emerald-300/40 bg-emerald-500/5 p-2.5">
                      <p className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">{entry.appName} · Thông báo ngân hàng</p>
                      <p className="text-xs break-words mt-1">{entry.message}</p>
                      {typeof entry.amount === 'number' && entry.amount > 0 && <p className="text-xs font-extrabold mt-1">Tiền vào theo thông báo: {formatVND(entry.amount)}</p>}
                      <p className="text-[10px] app-text-muted mt-1">{new Date(entry.timestamp).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>
                    </div>
                  ))}
                  {bankConfirmed ? (
                    <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">Tổng tiền vào từ chứng cứ ngân hàng: {formatVND(confirmedAmount)}</p>
                  ) : (
                    <p className="text-xs font-bold text-amber-700 dark:text-amber-300">Chưa có thông báo ngân hàng phù hợp. Không cộng khoản này vào tiền đã nhận và không tự xác nhận đơn.</p>
                  )}
                  {item.possibleDuplicate && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">Có dấu hiệu thông báo trùng; cần đối chiếu mã giao dịch trước khi cộng tiền.</p>}
                  {bankConfirmed && (
                    <div className="space-y-2 border-t border-white/20 pt-2">
                      {candidateOrders.length > 0 ? (
                        <>
                          <label className="block text-[11px] font-extrabold">
                            Chọn đơn còn công nợ để ghi nhận khoản tiền vào
                            <select
                              value={selectedOrderId}
                              onChange={(event) => setSelectedPaymentOrders((current) => ({ ...current, [item.id]: event.target.value }))}
                              className="app-input mt-1 min-h-[40px] w-full px-3 text-xs"
                            >
                              <option value="">-- Chọn đúng đơn hàng --</option>
                              {candidateOrders.map((order) => (
                                <option key={order.id} value={order.id}>
                                  #{order.orderCode} · {order.customerName} · {order.productName} · Còn nợ {formatVND(order.remainingAmount)}
                                </option>
                              ))}
                            </select>
                          </label>
                          {selectedOrder && (
                            <p className="text-[11px] app-text-muted">
                              Sẽ ghi {formatVND(confirmedAmount)} vào đơn #{selectedOrder.orderCode}. Dư nợ hiện tại: {formatVND(selectedOrder.remainingAmount)}.
                            </p>
                          )}
                          <button
                            type="button"
                            disabled={!canConfirmPayment}
                            onClick={() => onConfirmBankPaymentFromSuggestion(item, selectedOrderId)}
                            className="btn-glass-3d min-h-[40px] w-full px-3 text-xs font-extrabold disabled:opacity-45"
                          >
                            Xác nhận ghi nhận tiền vào đơn
                          </button>
                          {selectedOrder && confirmedAmount > selectedOrder.remainingAmount + 0.0001 && (
                            <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">Số tiền thông báo lớn hơn dư nợ. Không tự ghi nhận để tránh sai công nợ.</p>
                          )}
                        </>
                      ) : (
                        <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">Chưa tìm thấy đơn còn công nợ phù hợp. Không tạo đơn mới và không tự cộng tiền.</p>
                      )}
                      {item.possibleDuplicate && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">Giao dịch có khả năng trùng; cần kiểm tra mã giao dịch trước khi ghi nhận.</p>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* History List */}
      {(() => {
        const visibleHistoryLogs = searchQuery.trim() || showAllHistory
          ? filteredLogs
          : filteredLogs.slice(0, 10);
        return (
      <div className="app-card p-4 sm:p-5 space-y-3">
        {filteredLogs.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <Icon3D name="history" size={48} className="mx-auto opacity-80" />
            <p className="text-sm font-extrabold">
              {logs.length === 0
                ? 'Chưa có lịch sử đọc thông báo nào.'
                : 'Không tìm thấy lịch sử khớp từ khóa.'}
            </p>
            <p className="text-xs app-text-muted">
              Các thông báo mới khi đến hoặc khi bấm Đọc thành tiếng / Đánh dấu đã đọc sẽ được lưu tại đây tối đa {retentionMonths === 12 ? '1 năm' : `${retentionMonths} tháng`}.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleHistoryLogs.map((entry, idx) => {
              const dateLabel = formatHistoryDateTime(entry);
              const sourceType = classifyHistorySource(entry);
              return (
                <div
                  key={`${entry.id}-${idx}`}
                  className="app-card-muted p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs app-text-muted">
                      <span className="inline-flex items-center gap-1.5 font-extrabold text-sky-700 dark:text-sky-300">
                        {sourceType === 'bank' ? <Landmark className="w-3.5 h-3.5" /> : (sourceType === 'zalo' || sourceType === 'messenger') ? <MessageCircle className="w-3.5 h-3.5" /> : <BellRing className="w-3.5 h-3.5" />}
                        {entry.appName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{dateLabel}</span>
                      {entry.readAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                            Đã đọc
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-bold break-words">
                      {entry.content}
                    </p>
                    <p className="text-[11px] font-mono app-text-muted break-words">
                      {entry.logLine}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onReplayLog(entry)}
                    className="btn-glass-secondary min-h-[38px] px-3 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer self-start sm:self-center"
                  >
                    <Volume2 className="w-4 h-4 text-sky-600 dark:text-sky-300" />
                    <span>Đọc lại</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {!searchQuery.trim() && filteredLogs.length > 10 && (
          <div className="flex justify-center border-t border-white/20 pt-3">
            <button
              type="button"
              onClick={() => setShowAllHistory((current) => !current)}
              aria-expanded={showAllHistory}
              className="btn-glass-secondary min-h-[38px] px-4 text-xs font-extrabold"
            >
              {showAllHistory ? 'Thu gọn lịch sử' : `Xem tất cả ${filteredLogs.length} thông báo`}
            </button>
          </div>
        )}
      </div>
        );
      })()}

      {/* Original Notification Content Modal */}
      {viewingSuggestion && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="app-card max-w-md w-full p-5 space-y-3.5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-indigo-700 dark:text-indigo-300">
                  {viewingSuggestion.appName} · {PROACTIVE_GROUP_LABELS[viewingSuggestion.group]}
                </p>
                <h3 className="text-base font-extrabold break-words">
                  {viewingSuggestion.sender}
                </h3>
                <p className="text-[11px] font-mono app-text-muted">
                  {new Date(viewingSuggestion.timestampMs).toLocaleString('vi-VN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingSuggestion(null)}
                aria-label="Đóng xem thông báo gốc"
                className="btn-glass-secondary w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="app-card-muted p-3.5 space-y-1.5 text-xs leading-relaxed">
              <p className="font-bold app-text-muted">Nội dung gốc nhận được:</p>
              <p className="text-sm font-semibold break-words whitespace-pre-wrap">
                {viewingSuggestion.rawMessage}
              </p>
            </div>
            {(viewingSuggestion.relatedEvidence?.length || 0) > 1 && (
              <div className="app-card-muted p-3.5 space-y-2 max-h-64 overflow-y-auto">
                <p className="text-xs font-extrabold app-text-muted">
                  Các thông báo đã gom ({viewingSuggestion.relatedEvidence?.length})
                </p>
                {viewingSuggestion.relatedEvidence?.map((evidence) => (
                  <div key={evidence.fingerprint} className="border-t border-white/35 dark:border-white/10 pt-2 first:border-0 first:pt-0">
                    <p className="text-[11px] font-bold">
                      {evidence.appName}{evidence.sender ? ` · ${evidence.sender}` : ''}
                    </p>
                    <p className="text-[10px] app-text-muted">
                      {new Date(evidence.timestamp).toLocaleString('vi-VN')}
                    </p>
                    <p className="text-xs whitespace-pre-wrap break-words mt-1">{evidence.message}</p>
                    {typeof evidence.amount === 'number' && evidence.amount > 0 && (
                      <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 mt-1">
                        {formatVND(evidence.amount)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const s = viewingSuggestion;
                  setViewingSuggestion(null);
                  onSaveReminderFromSuggestion(s);
                }}
                className="btn-glass-secondary min-h-[40px] px-3 text-xs font-extrabold cursor-pointer"
              >
                Lưu khách &amp; Nhắc nhở
              </button>
              <button
                type="button"
                onClick={() => {
                  const s = viewingSuggestion;
                  setViewingSuggestion(null);
                  onCreateOrderFromSuggestion(s);
                }}
                className="btn-glass-3d min-h-[40px] px-3.5 text-xs font-extrabold cursor-pointer"
              >
                Tạo đơn hàng ngay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Clear All History */}
      {confirmClearOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="app-card max-w-sm w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <Icon3D name="history" size={36} />
              <h3 className="text-base font-extrabold">Xác nhận xóa lịch sử?</h3>
            </div>
            <p className="text-xs app-text-muted leading-relaxed">
              Thao tác này sẽ xóa toàn bộ {logs.length} mục lịch sử đọc thông báo đã lưu trên thiết bị và không thể hoàn tác.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="btn-glass-secondary min-h-[40px] px-4 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAllHistory();
                  setConfirmClearOpen(false);
                }}
                className="min-h-[40px] px-4 rounded-2xl bg-rose-600 text-white text-xs font-extrabold shadow-md hover:bg-rose-700 cursor-pointer"
              >
                Xóa tất cả
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
