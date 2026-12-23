export type ToastSeverity = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  primary?: boolean;
  onClick: () => void;
}

export interface FloatingToastPayload {
  id: string;
  severity: ToastSeverity;
  title?: string;
  message: string;
  durationMs: number;
  details?: string;
  showDiagnosticsButton?: boolean;
  actions?: ToastAction[];
  onDismiss?: () => void;
  createdAt: number;
}

export interface AppErrorHistoryEntry {
  id: string;
  timestamp: string;
  severity: ToastSeverity;
  title: string;
  message: string;
  details?: string;
  source?: string;
}

type ToastListener = (toast: FloatingToastPayload | null) => void;
type ErrorHistoryListener = (entries: AppErrorHistoryEntry[]) => void;

const ERROR_HISTORY_STORAGE_KEY = 'vl_app_error_history_v1';
const MAX_ERROR_HISTORY = 50;

let activeToast: FloatingToastPayload | null = null;
let activeToastCollapsed = false;
const toastQueue: FloatingToastPayload[] = [];
const MAX_QUEUED_NOTICES = 12;
const listeners = new Set<ToastListener>();
const errorHistoryListeners = new Set<ErrorHistoryListener>();
let openDiagnosticsCallback: (() => void) | null = null;

function loadStoredErrorHistory(): AppErrorHistoryEntry[] {
  try {
    const raw = localStorage.getItem(ERROR_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ERROR_HISTORY) : [];
  } catch {
    return [];
  }
}

let errorHistory: AppErrorHistoryEntry[] = loadStoredErrorHistory();

let errorHistoryPersistScheduled = false;

function persistErrorHistory(): void {
  const snapshot = [...errorHistory];
  try {
    window.setTimeout(() => {
      try { localStorage.setItem(ERROR_HISTORY_STORAGE_KEY, JSON.stringify([...errorHistory])); }
      catch { /* Keep the in-memory ring buffer if storage is unavailable. */ }
    }, 0);
  } catch { /* Scheduling failure must not interrupt error handling. */ }

  if (errorHistoryPersistScheduled) return;
  errorHistoryPersistScheduled = true;
  try {
    window.setTimeout(() => {
      errorHistoryPersistScheduled = false;
      const latest = [...errorHistory];
      errorHistoryListeners.forEach((cb) => {
        try { cb(latest); } catch { /* Isolate diagnostics subscribers. */ }
      });
    }, 0);
  } catch {
    errorHistoryPersistScheduled = false;
    errorHistoryListeners.forEach((cb) => {
      try { cb(snapshot); } catch { /* Isolated subscriber failure. */ }
    });
  }
}

export function recordErrorHistory(input: {
  severity?: ToastSeverity;
  title?: string;
  message: string;
  details?: string;
  source?: string;
}): void {
  try {
    const cleanMsg = String(input?.message || '').trim();
    if (!cleanMsg) return;
    const entry: AppErrorHistoryEntry = {
      id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      severity: input.severity || 'error',
      title: String(input.title || (input.severity === 'warning' ? 'Cảnh báo' : 'Lỗi hệ thống')).trim(),
      message: cleanMsg,
      details: input.details ? String(input.details).trim() : undefined,
      source: input.source ? String(input.source).trim() : undefined,
    };
    errorHistory = [entry, ...errorHistory].slice(0, MAX_ERROR_HISTORY);
    persistErrorHistory();
  } catch {
    // Best-effort logger: never throw into the caller or UI.
  }
}

export function getErrorHistory(): AppErrorHistoryEntry[] {
  return [...errorHistory];
}

export function clearErrorHistory(): void {
  errorHistory = [];
  persistErrorHistory();
}

export function subscribeErrorHistory(cb: ErrorHistoryListener): () => void {
  try {
    errorHistoryListeners.add(cb);
    try { cb([...errorHistory]); } catch { /* A subscriber must not break the logger. */ }
  } catch {
    // Subscription failure must not affect the application.
  }
  return () => {
    try { errorHistoryListeners.delete(cb); } catch { /* Best-effort cleanup. */ }
  };
}

export function formatErrorHistoryForCopy(entries: AppErrorHistoryEntry[]): string {
  if (!entries.length) return 'Chưa có lỗi nào được ghi nhận.';
  return entries
    .map((e, i) => {
      const time = new Date(e.timestamp).toLocaleString('vi-VN');
      return `${i + 1}. [${time}] [${e.severity.toUpperCase()}] ${e.title}: ${e.message}${
        e.details && e.details !== e.message ? `\n   Chi tiết: ${e.details}` : ''
      }`;
    })
    .join('\n');
}

function emit() {
  listeners.forEach((cb) => {
    try {
      cb(activeToast);
    } catch {
      // Ignore subscriber error
    }
  });
}

export function registerDiagnosticsDrawerOpener(fn: () => void): () => void {
  openDiagnosticsCallback = fn;
  return () => {
    if (openDiagnosticsCallback === fn) openDiagnosticsCallback = null;
  };
}

export function triggerOpenDiagnosticsDrawer(): void {
  openDiagnosticsCallback?.();
}

/**
 * One application-wide notice bus. All legacy showFloatingToast callers are
 * routed through this FIFO capsule queue so notifications never create their
 * own oversized cards or replace an unread notice.
 */
export function showCapsuleNotice(input: {
  severity?: ToastSeverity;
  title?: string;
  message: string;
  durationMs?: number;
  details?: string;
  showDiagnosticsButton?: boolean;
  actions?: ToastAction[];
  onDismiss?: () => void;
}): FloatingToastPayload {
  const severity: ToastSeverity = input.severity || 'info';
  const message = String(input.message || '').trim();
  const title = String(input.title || '').trim();
  const now = Date.now();
  const duplicate = [activeToast, ...toastQueue].find((item) =>
    Boolean(item) &&
    item!.severity === severity &&
    item!.title === title &&
    item!.message === message &&
    now - item!.createdAt < 1600
  );
  if (duplicate) return duplicate;

  const next: FloatingToastPayload = {
    id: `notice-${now}-${Math.random().toString(36).slice(2, 7)}`,
    severity,
    title: title || undefined,
    message: message || title || 'Có thông báo mới.',
    // Longer reading window for full multi-line content; explicit caller values remain honored.
    durationMs: Math.max(5000, Math.min(15000, input.durationMs ?? 8000)),
    details: input.details,
    showDiagnosticsButton: input.showDiagnosticsButton,
    actions: input.actions,
    onDismiss: input.onDismiss,
    createdAt: now,
  };

  if (severity === 'error' || severity === 'warning') {
    recordErrorHistory({
      severity,
      title: next.title,
      message: next.message,
      details: input.details,
      source: 'capsule',
    });
  }

  if (!activeToast) {
    activeToast = next;
    activeToastCollapsed = false;
    emit();
  } else if (activeToastCollapsed) {
    // Action-bearing notices (for example, delete confirmation) remain active
    // until the user acts or closes them. Passive notices advance FIFO while
    // collapsed so a burst never leaves later notices stranded.
    if (toastQueue.length >= MAX_QUEUED_NOTICES) toastQueue.shift();
    toastQueue.push(next);
    if (!activeToast.actions?.length && !activeToast.onDismiss) {
      activeToast = toastQueue.shift() || next;
      activeToastCollapsed = false;
      emit();
    }
  } else {
    if (toastQueue.length >= MAX_QUEUED_NOTICES) toastQueue.shift();
    toastQueue.push(next);
  }
  return next;
}

/** Backwards-compatible entry point: all legacy notices use the single capsule bus. */
export const showFloatingToast = showCapsuleNotice;

export function dismissFloatingToast(toastId?: string): void {
  if (!activeToast) return;
  if (toastId && activeToast.id !== toastId) return;
  const dismissed = activeToast;
  activeToast = toastQueue.shift() || null;
  activeToastCollapsed = false;
  try { dismissed.onDismiss?.(); } catch { /* A dismiss callback cannot break the notice bus. */ }
  activeToastCollapsed = false;
  emit();
}

export function setFloatingToastCollapsed(toastId: string, collapsed: boolean): void {
  if (!activeToast || activeToast.id !== toastId) return;
  activeToastCollapsed = collapsed;
}

export function advanceFloatingToast(toastId: string): boolean {
  if (!activeToast || activeToast.id !== toastId) return false;
  if (toastQueue.length === 0 || activeToast.actions?.length || activeToast.onDismiss) {
    activeToastCollapsed = true;
    return false;
  }
  activeToast = toastQueue.shift() || activeToast;
  activeToastCollapsed = false;
  emit();
  return true;
}

export function getActiveFloatingToast(): FloatingToastPayload | null {
  return activeToast;
}

export function subscribeFloatingToast(cb: ToastListener): () => void {
  listeners.add(cb);
  cb(activeToast);
  return () => {
    listeners.delete(cb);
  };
}
