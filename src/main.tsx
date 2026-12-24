import React from 'react';
import { createRoot } from 'react-dom/client';
import { SplashScreen } from '@capacitor/splash-screen';
import App from './App.tsx';
import { installUserScopedStorage } from './services/userDataScope';
import { recordErrorHistory } from './services/toastBus';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg = error instanceof Error ? error.message : String(error || 'Lỗi khởi tạo ứng dụng');
    return { hasError: true, errorMessage: msg };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[AppErrorBoundary]', error);
    recordErrorHistory({
      severity: 'error',
      title: 'Lỗi giao diện React',
      message: error instanceof Error ? error.message : String(error || 'Lỗi không xác định'),
      details: info.componentStack || undefined,
      source: 'react-error-boundary',
    });
    void SplashScreen.hide().catch(() => {});
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-white text-slate-900 flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-sm w-full rounded-3xl border border-slate-200 bg-slate-50 p-6 shadow-xl space-y-4">
            <h2 className="text-lg font-extrabold text-slate-900">
              VĨ LƯƠNG BUSINESS — Khôi phục màn hình
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Ứng dụng vừa gặp sự cố tạm thời khi tải dữ liệu: {this.state.errorMessage}
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full min-h-[44px] rounded-2xl bg-indigo-600 text-white text-sm font-bold cursor-pointer"
              >
                Tải lại ứng dụng
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    sessionStorage.clear();
                  } catch {
                    // Ignore
                  }
                  window.location.reload();
                }}
                className="w-full min-h-[42px] rounded-2xl bg-white border border-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
              >
                Làm mới phiên chạy
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    const error = event.error;
    recordErrorHistory({
      severity: 'error',
      title: 'Lỗi JavaScript',
      message: event.message || (error instanceof Error ? error.message : 'Lỗi JavaScript không xác định'),
      details: [event.filename ? `Tệp: ${event.filename}` : '', event.lineno ? `Dòng: ${event.lineno}` : '', event.colno ? `Cột: ${event.colno}` : '', error instanceof Error ? error.stack || '' : ''].filter(Boolean).join('\\n'),
      source: 'window-error',
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    // Keep the existing WebView protection and also persist the rejected promise.
    console.warn('[App unhandledrejection]', event.reason);
    const reason = event.reason;
    recordErrorHistory({
      severity: 'error',
      title: 'Tác vụ bất đồng bộ bị lỗi',
      message: reason instanceof Error ? reason.message : String(reason || 'Promise bị từ chối không rõ nguyên nhân'),
      details: reason instanceof Error ? reason.stack : undefined,
      source: 'unhandledrejection',
    });
  });
}

installUserScopedStorage();

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
}
