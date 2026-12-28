import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clipboard,
  Info,
  Trash2,
  X,
  Music2,
  Pause,
  Play,
  SkipForward,
} from 'lucide-react';
import {
  AiDiagnosticEntry,
  clearAiDiagnostics,
  subscribeAiDiagnostics,
} from '../utils/aiDiagnostics';
import {
  AppErrorHistoryEntry,
  clearErrorHistory,
  dismissFloatingToast,
  advanceFloatingToast,
  FloatingToastPayload,
  formatErrorHistoryForCopy,
  registerDiagnosticsDrawerOpener,
  subscribeErrorHistory,
  subscribeFloatingToast,
  triggerOpenDiagnosticsDrawer,
  showCapsuleNotice,
} from '../services/toastBus';
import { registerBackModalHandler } from '../utils/backNavigation';
import {
  AdaptiveVoiceDiagnosticsSnapshot,
  isNativeAndroid,
  nativeGetAdaptiveVoiceDiagnostics,
  nativeShowAppLiveUpdateNotice,
  nativeCancelAppLiveUpdateNotice,
} from '../utils/capacitorBridge';

const SEVERITY_STYLES: Record<
  FloatingToastPayload['severity'],
  { shell: string; bar: string; iconWrap: string }
> = {
  info: {
    shell: 'border-sky-200/80 bg-white/90 text-slate-800 shadow-sky-300/35',
    bar: 'bg-sky-500',
    iconWrap: 'bg-sky-100 text-sky-700',
  },
  success: {
    shell: 'border-emerald-200/80 bg-white/90 text-slate-800 shadow-emerald-300/35',
    bar: 'bg-emerald-500',
    iconWrap: 'bg-emerald-100 text-emerald-700',
  },
  warning: {
    shell: 'border-violet-200/90 bg-white/92 text-slate-800 shadow-violet-300/40',
    bar: 'bg-violet-500',
    iconWrap: 'bg-violet-100 text-violet-700',
  },
  error: {
    shell: 'border-fuchsia-200/90 bg-white/94 text-slate-800 shadow-fuchsia-300/40',
    bar: 'bg-fuchsia-500',
    iconWrap: 'bg-fuchsia-100 text-fuchsia-700',
  },
};

function SeverityIcon({ severity }: { severity: FloatingToastPayload['severity'] }) {
  if (severity === 'success') return <CheckCircle2 className="h-4 w-4" />;
  if (severity === 'warning') return <AlertTriangle className="h-4 w-4" />;
  if (severity === 'error') return <AlertCircle className="h-4 w-4" />;
  return <Info className="h-4 w-4" />;
}

export const FloatingToastBubble: React.FC = () => {
  const [toast, setToast] = useState<FloatingToastPayload | null>(null);
  const [paused, setPaused] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [detailText, setDetailText] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<AiDiagnosticEntry[]>([]);
  const [errorHistory, setErrorHistory] = useState<AppErrorHistoryEntry[]>([]);
  const [voiceDiag, setVoiceDiag] = useState<AdaptiveVoiceDiagnosticsSnapshot | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);
  const [swipeOffset, setSwipeOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const remainingRef = useRef<number>(5000);
  const startedAtRef = useRef<number>(0);
  const touchSwipeRef = useRef<{ active: boolean; startX: number; startY: number }>({
    active: false,
    startX: 0,
    startY: 0,
  });

  // Keep native Android Live Update promotion, but render the in-app notice only
  // once through DynamicWeatherIsland. A second bottom toast used to cover the player
  // and bottom navigation on compact screens.
  useEffect(() => {
    if (!toast || !isNativeAndroid()) return;
    void nativeShowAppLiveUpdateNotice({
      title: toast.title || 'VĨ LƯƠNG BUSINESS',
      message: toast.message,
      severity: toast.severity,
      durationMs: toast.durationMs,
    });
    return () => {
      void nativeCancelAppLiveUpdateNotice();
    };
  }, [toast]);

  useEffect(() => {
    const unsub = subscribeFloatingToast((next) => {
      setExiting(false);
      setPaused(false);
      setSwipeOffset({ x: 0, y: 0 });
      setToast(next);
      if (next) { startedAtRef.current = 0; remainingRef.current = next.durationMs; }
    });
    return unsub;
  }, []);

  useEffect(() => {
    return registerDiagnosticsDrawerOpener(() => {
      setDetailText(null);
      setDiagOpen(true);
    });
  }, []);

  useEffect(() => {
    return subscribeAiDiagnostics(setDiagnostics);
  }, []);

  useEffect(() => {
    return subscribeErrorHistory(setErrorHistory);
  }, []);

  useEffect(() => {
    if (!diagOpen) return;
    if (isNativeAndroid()) {
      void nativeGetAdaptiveVoiceDiagnostics().then((snap) => {
        if (snap) setVoiceDiag(snap);
      });
    }
    return registerBackModalHandler('ai-diagnostics-modal', () => {
      setDiagOpen(false);
      setDetailText(null);
      return true;
    });
  }, [diagOpen]);

  // Respect each notice's configured reading time. Pointer contact subtracts
  // only elapsed time, so the countdown pauses while the user is touching it.
  useEffect(() => {
    if (!toast || diagOpen) return;
    if (paused) {
      if (startedAtRef.current > 0) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
        startedAtRef.current = 0;
      }
      return;
    }
    const waitMs = Math.max(0, remainingRef.current);
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      startedAtRef.current = 0;
      remainingRef.current = toast.durationMs;
      setExiting(false);
      advanceFloatingToast(toast.id);
    }, waitMs);
    return () => {
      window.clearTimeout(timer);
      if (startedAtRef.current > 0) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
        startedAtRef.current = 0;
      }
    };
  }, [toast, paused, diagOpen]);

  const handleCloseToast = () => {
    if (!toast) return;
    // X clears the current notice and its queued notices; it never minimizes to a corner pill.
    dismissFloatingToast(toast.id, true);
  };

  const handleCopyAllDiagnostics = async () => {
    const errPart = formatErrorHistoryForCopy(errorHistory);
    const aiPart =
      diagnostics.length > 0
        ? diagnostics
            .map(
              (d) =>
                `- [${new Date(d.timestamp).toLocaleString('vi-VN')}] ${d.provider}${
                  d.model ? ` (${d.model})` : ''
                } · ${d.ok ? 'OK' : `${d.category.toUpperCase()} HTTP ${d.httpStatus}`} · ${d.message}`
            )
            .join('\n')
        : 'Chưa có nhật ký AI.';
    const voicePart = voiceDiag
      ? `\n\n=== CHẨN ĐOÁN MIC NỀN & ADAPTIVE VOICE ENGINE ===\nThiết bị: ${voiceDiag.manufacturer} ${voiceDiag.model} (Android SDK ${voiceDiag.sdkInt})\nChế độ hiện tại: ${voiceDiag.activeEngineMode} — ${voiceDiag.activeEngineDetail}\nSoundTrigger API: ${voiceDiag.soundTriggerApiPresent ? 'Có' : 'Không'} | Modules: ${voiceDiag.soundTriggerModulesCount} | DSP hỗ trợ thực: ${voiceDiag.dspHardwareSupported ? 'Có' : 'Không'}\nQuyền Mic: ${voiceDiag.recordAudioGranted ? 'Đã cấp' : 'CHƯA CẤP'} | Default Assistant: ${voiceDiag.isDefaultAssistant ? 'Có' : 'Không'} | AudioRecord OK: ${voiceDiag.audioRecordProbeOk ? 'Có' : 'Lỗi (' + voiceDiag.audioRecordProbeError + ')'}\nLocal KWS (Vosk): ${voiceDiag.kwsAvailable ? 'Sẵn sàng' : 'Chưa sẵn sàng'} (${voiceDiag.kwsStatusReason})\nKết luận: ${voiceDiag.summaryNote}`
      : '';
    const combined = `=== LỊCH SỬ LỖI HỆ THỐNG ===\n${errPart}\n\n=== NHẬT KÝ AI & KẾT NỐI ===\n${aiPart}${voicePart}`;
    try {
      await navigator.clipboard.writeText(combined);
      setCopiedDiag(true);
      window.setTimeout(() => setCopiedDiag(false), 2000);
      showCapsuleNotice({ severity: 'success', title: 'Sao chép', message: 'Đã sao chép toàn bộ nhật ký chẩn đoán.' });
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <>
      {/* In-app notices are rendered once by DynamicWeatherIsland at the top safe area. */}
      {diagOpen && (
        <div
          data-no-tab-swipe="true"
          className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-slate-950/60 px-3 pt-[max(12px,calc(env(safe-area-inset-top)+12px))] pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-md sm:items-center sm:py-5"
          onClick={() => {
            setDiagOpen(false);
            setDetailText(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/25 bg-slate-900/95 text-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-sky-400" />
                <div>
                  <h3 className="text-sm font-bold">Lịch sử lỗi &amp; Chẩn đoán hệ thống</h3>
                  <p className="text-[11px] text-slate-400">
                    Tự động ẩn API key và token bảo mật
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {(diagnostics.length > 0 || errorHistory.length > 0) && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleCopyAllDiagnostics()}
                      className="flex items-center gap-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/20 cursor-pointer"
                    >
                      {copiedDiag ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Clipboard className="h-3.5 w-3.5" />}
                      {copiedDiag ? 'Đã chép' : 'Sao chép'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearAiDiagnostics();
                        clearErrorHistory();
                      }}
                      className="flex items-center gap-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-rose-500/30 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Xóa
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDiagOpen(false);
                    setDetailText(null);
                  }}
                  aria-label="Đóng chẩn đoán"
                  className="rounded-xl p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {voiceDiag && (
                <div className="rounded-2xl border border-cyan-400/35 bg-cyan-500/10 p-3 text-xs leading-relaxed text-cyan-50 space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-300">
                    Adaptive Voice Engine &amp; Mic Nền ({voiceDiag.manufacturer} {voiceDiag.model})
                  </p>
                  <p className="text-[11px]">
                    Chế độ: <strong>{voiceDiag.activeEngineMode}</strong> · Local KWS:{' '}
                    <strong>{voiceDiag.kwsAvailable ? 'Sẵn sàng' : 'Fallback'}</strong> · DSP thực:{' '}
                    <strong>{voiceDiag.dspHardwareSupported ? 'Có' : 'Chưa hỗ trợ/quyền'}</strong>
                  </p>
                  <p className="text-[11px]">
                    Quyền Mic: <strong>{voiceDiag.recordAudioGranted ? 'Đã cấp ✓' : 'Chưa cấp ✕'}</strong> ·{' '}
                    AudioRecord: <strong>{voiceDiag.audioRecordProbeOk ? 'OK' : voiceDiag.audioRecordProbeError || 'Lỗi'}</strong> ·{' '}
                    Đọc thông báo: <strong>{voiceDiag.notificationListenerConnected ? 'Đang kết nối' : 'Chờ cấp quyền'}</strong>
                  </p>
                  {voiceDiag.summaryNote && (
                    <p className="text-[10px] text-cyan-100/90 break-words">{voiceDiag.summaryNote}</p>
                  )}
                </div>
              )}

              {detailText && (
                <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-100">
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-amber-300">
                    Chi tiết thông báo gần nhất
                  </p>
                  <p className="break-words">{detailText}</p>
                </div>
              )}

              {errorHistory.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-rose-300">
                    Cảnh báo &amp; Lỗi đã ghi nhận ({errorHistory.length})
                  </p>
                  {errorHistory.map((item) => (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-3 text-xs ${
                        item.severity === 'error'
                          ? 'border-rose-400/35 bg-rose-500/12'
                          : 'border-amber-400/35 bg-amber-500/12'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">{item.title}</span>
                        <span className="text-[10px] text-slate-300">
                          {new Date(item.timestamp).toLocaleString('vi-VN')}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-[11px] text-slate-100">{item.message}</p>
                      {item.details && item.details !== item.message && (
                        <p className="mt-1 break-words text-[10px] text-slate-300">{item.details}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-sky-300">
                  Nhật ký kết nối AI ({diagnostics.length})
                </p>
                {diagnostics.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-5 text-center text-xs text-slate-400">
                    Chưa ghi nhận yêu cầu AI nào trong phiên này.
                  </div>
                ) : (
                  diagnostics.map((entry) => (
                    <div
                      key={entry.id}
                      className={`rounded-2xl border p-3 text-xs ${
                        entry.ok
                          ? 'border-emerald-400/25 bg-emerald-500/10'
                          : 'border-rose-400/30 bg-rose-500/10'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-bold text-white">
                          {entry.provider}
                          {entry.model ? ` · ${entry.model}` : ''}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                            entry.ok
                              ? 'bg-emerald-400/20 text-emerald-200'
                              : 'bg-rose-400/25 text-rose-200'
                          }`}
                        >
                          {entry.ok ? 'OK' : entry.category.toUpperCase()} · HTTP {entry.httpStatus || 0}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-[11px] text-slate-200">{entry.message}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                        <span>{new Date(entry.timestamp).toLocaleTimeString('vi-VN')}</span>
                        <span>{entry.latencyMs} ms</span>
                        <span>Lần thử #{entry.attempt}</span>
                        <span className="truncate max-w-full">{entry.endpoint}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
