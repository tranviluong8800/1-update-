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
 * Displays a single floating toast bubble (immediately replacing any previous toast, never stacking).
 * Automatically dismisses cleanly (never sticky forever).
 */
export function showFloatingToast(input: {
  severity?: ToastSeverity;
  title?: string;
  message: string;
  durationMs?: number;
  details?: string;
  showDiagnosticsButton?: boolean;
  actions?: ToastAction[];
}): FloatingToastPayload {
  const severity: ToastSeverity = input.severity || 'info';
  const next: FloatingToastPayload = {
    id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    severity,
    title: input.title,
    message: input.message,
    // All in-app capsule notifications share the requested five-second display window.
    durationMs: 5000,
    details: input.details,
    showDiagnosticsButton: input.showDiagnosticsButton,
    actions: input.actions,
    createdAt: Date.now(),
  };

  if (severity === 'error' || severity === 'warning') {
    recordErrorHistory({
      severity,
      title: input.title,
      message: input.message,
      details: input.details,
      source: 'toast',
    });
  }

  activeToast = next;
  emit();
  return next;
}

export function dismissFloatingToast(toastId?: string): void {
  if (!activeToast) return;
  if (toastId && activeToast.id !== toastId) return;
  activeToast = null;
  emit();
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
