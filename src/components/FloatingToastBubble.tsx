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
  setFloatingToastCollapsed,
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
  getMediaPlayerState,
  MediaPlayerState,
  nextMusicTrack,
  nextVideoTrack,
  seekMusicTo,
  seekVideoTo,
  subscribeMediaPlayerState,
  toggleMusicPlayPause,
  toggleVideoPlayPause,
  stopMusic,
  stopVideo,
} from '../services/mediaPlayerStore';
import {
  AdaptiveVoiceDiagnosticsSnapshot,
  isNativeAndroid,
  nativeGetAdaptiveVoiceDiagnostics,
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

interface FloatingToastBubbleProps {
  /**
   * The visible Web tab owns the media transport UI. This only hides duplicate
   * media controls inside the capsule; notification toasts remain independent.
   */
  webTabOwnsMediaControls?: boolean;
}

export const FloatingToastBubble: React.FC<FloatingToastBubbleProps> = ({
  webTabOwnsMediaControls = false,
}) => {
  const [toast, setToast] = useState<FloatingToastPayload | null>(null);
  const [collapsed, setCollapsed] = useState(true);
  const [mediaState, setMediaState] = useState<MediaPlayerState>(() => getMediaPlayerState());
  const marqueeRef = useRef<HTMLSpanElement | null>(null);
  const [marqueeOverflow, setMarqueeOverflow] = useState(false);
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

  useEffect(() => {
    const unsub = subscribeFloatingToast((next) => {
      setExiting(false);
      setPaused(false);
      setCollapsed(!next);
      setSwipeOffset({ x: 0, y: 0 });
      setToast(next);
      if (next) { startedAtRef.current = 0; remainingRef.current = next.durationMs; }
    });
    const unsubMedia = subscribeMediaPlayerState(setMediaState);
    return () => { unsub(); unsubMedia(); };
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
    if (!toast || collapsed || diagOpen) return;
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
      const advanced = advanceFloatingToast(toast.id);
      if (!advanced) setCollapsed(true);
    }, waitMs);
    return () => {
      window.clearTimeout(timer);
      if (startedAtRef.current > 0) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
        startedAtRef.current = 0;
      }
    };
  }, [toast, collapsed, paused, diagOpen]);

  const expandCapsule = () => {
    remainingRef.current = toast?.durationMs ?? 8000;
    setCollapsed(false);
    if (toast) setFloatingToastCollapsed(toast.id, false);
  };

  const handleCloseToast = () => {
    if (!toast) return;
    setExiting(true);
    const currentId = toast.id;
    window.setTimeout(() => dismissFloatingToast(currentId), 120);
  };

  const activeChannel = mediaState.activeChannel === 'video' ? mediaState.video : mediaState.music;
  // Transport controls have exactly one foreground owner:
  // - Tab Web while its in-app media player is visible.
  // - The fullscreen music surface while musicViewMode is "full".
  // Only the transport section is suppressed. Notification toasts continue
  // through the independent toast render path below.
  const webTabOwnsActiveMediaControls =
    webTabOwnsMediaControls && Boolean(activeChannel.currentTrack);
  const musicFullscreenOwnsControls =
    mediaState.musicViewMode === 'full' && Boolean(mediaState.music.currentTrack);
  const hideActiveMediaControls =
    webTabOwnsActiveMediaControls || musicFullscreenOwnsControls;
  // Media playback must never create an app-wide floating capsule.
  // Keep the typed media state for player commands, but do not project it into this overlay.
  const mediaTrack: typeof activeChannel.currentTrack = hideActiveMediaControls ? null : null;
  const mediaPlaying = Boolean(activeChannel.isPlaying);
  const mediaDuration = Math.max(0, Number(activeChannel.durationSec || 0));
  const mediaPosition = Math.max(0, Math.min(mediaDuration || 0, Number(activeChannel.currentTimeSec || 0)));
  const mediaHasNext = activeChannel.queue.length > 1;
  const toggleMedia = () => {
    if (mediaState.activeChannel === 'video') toggleVideoPlayPause(true);
    else toggleMusicPlayPause(true);
  };
  const nextMedia = () => {
    if (mediaState.activeChannel === 'video') nextVideoTrack();
    else nextMusicTrack();
  };
  const seekMedia = (value: number) => {
    if (mediaState.activeChannel === 'video') seekVideoTo(value);
    else seekMusicTo(value);
  };

  useEffect(() => {
    const measure = () => {
      const node = marqueeRef.current;
      setMarqueeOverflow(Boolean(node && node.parentElement && node.scrollWidth > node.parentElement.clientWidth + 4));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [mediaTrack?.title, mediaTrack?.artist, marqueeOverflow]);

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
      {toast && (
        <div
          data-no-tab-swipe="true"
          role="status"
          aria-live={toast?.severity === 'error' ? 'assertive' : 'polite'}
          className={`vl-camera-pill fixed left-1/2 z-[999] px-1 overflow-hidden transition-[opacity,transform] duration-300 ease-out ${collapsed ? 'w-auto' : 'w-[min(92vw,420px)]'} ${exiting ? 'opacity-0 -translate-y-2' : 'opacity-100 translate-y-0'}`}
          style={{
            position: 'fixed',
            top: 'var(--notice-top, calc(var(--pill-top, 8px) + var(--pill-height, 34px) + 8px))',
            left: 'var(--cutout-center-x, 50%)',
            transform: 'translateX(-50%)',
            zIndex: 999,
            overflow: 'hidden',
            contain: 'layout paint',
            isolation: 'isolate',
            boxSizing: 'border-box',
            maxWidth: '94vw',
            touchAction: 'pan-y',
          }}
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
          onPointerLeave={() => setPaused(false)}
        >
          {collapsed ? (
            <button
              type="button"
              aria-label="Mở thông báo"
              onClick={expandCapsule}
              className={`vl-camera-capsule-collapsed relative flex h-[var(--pill-height,34px)] min-w-[112px] max-w-[min(76vw,210px)] items-center gap-[6px] overflow-hidden rounded-full border border-white/55 px-3 text-white shadow-[0_0_18px_rgba(105,92,255,.42)] backdrop-blur-2xl ${mediaTrack ? (mediaPlaying ? 'is-playing' : 'is-paused') : ''}`}
              style={{ width: 'max(112px, min(210px, calc(var(--cutout-width, 84px) + 28px)))', height: 'var(--pill-height, 34px)' }}
            >
              {mediaTrack ? (
                <span className="vl-capsule-equalizer" aria-label={mediaPlaying ? 'Đang phát' : 'Đang tạm dừng'}>
                  <i/><i/><i/><i/>
                </span>
              ) : toast ? <SeverityIcon severity={toast.severity} /> : <Music2 className="h-4 w-4"/>}
              {mediaTrack && (
                <span className="max-w-[118px] truncate text-[10px] font-bold">{mediaTrack.title}</span>
              )}
              {!mediaTrack && toast && <span className="max-w-[128px] truncate text-[10px] font-bold">{toast.title || toast.message}</span>}
              {toast && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300 shadow-[0_0_8px_2px_rgba(103,232,249,.8)]"/>}
            </button>
          ) : (
            <div className={`vl-camera-capsule-expanded relative flex min-w-0 max-h-[42dvh] flex-col gap-2 overflow-x-hidden overflow-y-auto overscroll-contain rounded-[24px] border border-white/65 p-3 shadow-[0_12px_38px_rgba(60,70,150,.3)] backdrop-blur-2xl ${mediaTrack ? (mediaPlaying ? 'is-playing' : 'is-paused') : ''} ${toast ? SEVERITY_STYLES[toast.severity].shell : 'bg-gradient-to-br from-white/95 via-sky-50/95 to-violet-50/95 text-slate-800'}`}>
              {toast && (
                <div className="flex min-w-0 items-center gap-2">
                  <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${SEVERITY_STYLES[toast.severity].iconWrap}`}>
                    <SeverityIcon severity={toast.severity}/>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="whitespace-normal break-words text-[12px] font-extrabold leading-4">{toast.title || 'Thông báo'}</p>
                    <p className="whitespace-pre-wrap break-words text-[11px] leading-[1.45] opacity-90">{toast.message}</p>
                    {toast.details && toast.details.trim() !== toast.message.trim() && (
                      <p className="mt-1 whitespace-pre-wrap break-words border-t border-slate-300/50 pt-1 text-[10px] leading-[1.4] opacity-80">{toast.details}</p>
                    )}
                  </div>
                  {toast.showDiagnosticsButton && (
                    <button type="button" onClick={triggerOpenDiagnosticsDrawer} aria-label="Mở chẩn đoán" className="rounded-full bg-white/70 p-2 text-violet-700"><Activity className="h-4 w-4"/></button>
                  )}
                  <button type="button" onClick={handleCloseToast} aria-label="Đóng thông báo" className="shrink-0 rounded-full border border-white/80 bg-white/75 p-1.5 text-slate-600 shadow-sm"><X className="h-4 w-4"/></button>
                </div>
              )}
              {toast?.actions && toast.actions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {toast.actions.map((action, index) => (
                    <button
                      key={`${toast.id}-action-${index}`}
                      type="button"
                      onClick={() => { try { action.onClick(); } finally { dismissFloatingToast(toast.id); } }}
                      className={`max-w-full truncate rounded-full border px-3 py-1.5 text-[10px] font-extrabold ${action.primary ? 'border-violet-300 bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-md' : 'border-white/80 bg-white/75 text-slate-700'}`}
                    >{action.label}</button>
                  ))}
                </div>
              )}
              {mediaTrack && (
                <div className="min-w-0 border-t border-white/60 pt-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Music2 className="h-4 w-4 shrink-0 text-violet-600"/>
                    <div className={`vl-capsule-marquee min-w-0 flex-1 ${marqueeOverflow ? 'is-overflowing' : ''}`} aria-label={`${mediaTrack.title}${mediaTrack.artist ? ` · ${mediaTrack.artist}` : ''}`}>
                      <span ref={marqueeRef} className="vl-capsule-marquee-track">
                        <span>{mediaTrack.title}{mediaTrack.artist ? ` · ${mediaTrack.artist}` : ''}</span>
                        {marqueeOverflow && <span aria-hidden="true">{mediaTrack.title}{mediaTrack.artist ? ` · ${mediaTrack.artist}` : ''}</span>}
                      </span>
                    </div>
                    <button type="button" onClick={toggleMedia} aria-label={mediaPlaying ? 'Tạm dừng' : 'Phát'} className="rounded-full bg-violet-600 p-2 text-white shadow-md">
                      {mediaPlaying ? <Pause className="h-4 w-4"/> : <Play className="h-4 w-4"/>}
                    </button>
                    <button type="button" onClick={nextMedia} disabled={!mediaHasNext} aria-label="Qua bài hoặc video" className="rounded-full border border-white/80 bg-white/80 p-2 text-violet-700 disabled:opacity-35">
                      <SkipForward className="h-4 w-4"/>
                    </button>
                    <button
                      type="button"
                      onClick={() => mediaState.activeChannel === 'video' ? stopVideo(true) : stopMusic(true)}
                      aria-label="Đóng trình phát và dừng media"
                      title="Đóng trình phát"
                      className="rounded-full border border-rose-200/80 bg-white/80 p-2 text-rose-600"
                    >
                      <X className="h-4 w-4"/>
                    </button>
                  </div>
                  <input
                    aria-label="Tiến trình phát media"
                    type="range"
                    min={0}
                    max={Math.max(1, mediaDuration)}
                    step={1}
                    value={mediaPosition}
                    onChange={(event) => seekMedia(Number(event.target.value))}
                    disabled={!mediaDuration}
                    className="mt-2 h-1 w-full accent-violet-600"
                  />
                  <div className="flex items-center justify-between text-[9px] font-semibold text-slate-500">
                    <span>{Math.floor(mediaPosition / 60)}:{String(Math.floor(mediaPosition % 60)).padStart(2, '0')}</span>
                    <span>{mediaDuration ? `${Math.floor(mediaDuration / 60)}:${String(Math.floor(mediaDuration % 60)).padStart(2, '0')}` : '--:--'}</span>
                    <button type="button" onClick={() => { setCollapsed(true); if (toast) setFloatingToastCollapsed(toast.id, true); }} className="rounded-full bg-white/70 px-2 py-1 text-violet-700">Thu nhỏ</button>
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9px] font-bold uppercase tracking-wide text-violet-600">{toast ? (toast.severity === 'success' ? 'XONG' : toast.severity === 'warning' ? 'LƯU Ý' : toast.severity === 'error' ? 'LỖI' : 'TIN NHẮN') : 'ĐANG PHÁT'}</span>
                <button type="button" onClick={() => { setCollapsed(true); if (toast) setFloatingToastCollapsed(toast.id, true); }} aria-label="Thu nhỏ viên nang" className="rounded-full border border-white/80 bg-white/70 px-3 py-1 text-[10px] font-bold text-violet-700">
                  Thu nhỏ
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {diagOpen && (
        <div
          data-no-tab-swipe="true"
          className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-950/60 p-3 backdrop-blur-md sm:items-center"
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
