import React, { useEffect, useState } from 'react';
import { WeatherState } from '../types/app';
import { FloatingToastPayload, dismissFloatingToast, subscribeFloatingToast, triggerOpenDiagnosticsDrawer } from '../services/toastBus';

interface DynamicWeatherIslandProps {
  enabled: boolean;
  stormBadge: { badgeText: string; pendingDeliveries: number } | null;
  weather: WeatherState | null;
  rainAlertMessage: string | null;
  hidden?: boolean;
  onRefreshWeather?: () => void;
  onDismiss?: () => void;
  onOpenWeb?: () => void;
}

export const DynamicWeatherIsland: React.FC<DynamicWeatherIslandProps> = ({
  enabled,
  stormBadge,
  weather,
  rainAlertMessage,
  hidden = false,
  onRefreshWeather,
  onDismiss,
  onOpenWeb,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [toast, setToast] = useState<FloatingToastPayload | null>(null);
  const [weatherVisible, setWeatherVisible] = useState(true);

  useEffect(() => subscribeFloatingToast(setToast), []);

  const hasStormAlert = Boolean(stormBadge || rainAlertMessage);
  const hasWeather = Boolean(weather || hasStormAlert);
  // One camera capsule is the only compact notification surface. Priority: urgent app toast, media, then weather.
  // Media playback is deliberately excluded: this capsule only shows notices and weather.
  const mode: string | null = toast ? 'toast' : hasWeather && weatherVisible ? 'weather' : null;

  useEffect(() => {
    if (!hasWeather || toast) return;
    setWeatherVisible(true);
    const timer = window.setTimeout(() => setWeatherVisible(false), 5000);
    return () => window.clearTimeout(timer);
  }, [hasWeather, weather?.city, weather?.tempC, weather?.summary, hasStormAlert, stormBadge?.badgeText, toast?.id]);

  useEffect(() => {
    if (!mode) setExpanded(false);
  }, [mode]);

  if (!enabled || hidden || !mode) return null;

  const severityColor = toast?.severity === 'error' ? '#fb7185' : toast?.severity === 'warning' ? '#fbbf24' : toast?.severity === 'success' ? '#34d399' : '#60a5fa';
  const shortWeather = hasStormAlert
    ? (stormBadge?.badgeText?.toLowerCase().includes('mưa') ? 'Cảnh báo mưa' : 'Cảnh báo thời tiết')
    : weather ? `${weather.tempC}°C · ${weather.city}` : 'Thời tiết';
  const capsuleLabel = mode === 'toast' ? (toast?.title || toast?.message || 'Thông báo') : shortWeather;
  const capsuleIcon = mode === 'toast' ? '●' : '☁';

  return (
    <>
      {expanded && <div className="fixed inset-0 z-[54] bg-transparent" onClick={() => setExpanded(false)} aria-hidden="true" />}
      <div className="fixed top-[max(5px,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[76] flex flex-col items-center pointer-events-auto" data-no-tab-swipe="true">
        <div className={`flex max-w-[94vw] items-center gap-2 rounded-full border border-white/20 bg-[#080b16]/95 px-3 py-1.5 text-white shadow-[0_5px_24px_rgba(0,0,0,.55)] backdrop-blur-2xl transition-all duration-200 ${mode === 'toast' && toast?.severity === 'error' ? 'ring-1 ring-rose-400/60' : ''}`}>
          <button type="button" onClick={() => {
            if (mode === 'toast' && toast) triggerOpenDiagnosticsDrawer();
            else setExpanded((v) => !v);
          }} className="flex min-w-0 items-center gap-2 text-left" aria-label={capsuleLabel}>
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black" style={{ color: mode === 'toast' ? severityColor : '#7dd3fc' }}>{capsuleIcon}</span>
            <span className="max-w-[min(58vw,280px)] truncate text-[11px] font-bold">{capsuleLabel}</span>
          </button>
          {mode === 'weather' && onDismiss && (
            <button type="button" onClick={onDismiss} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/15 text-[10px]" aria-label="Ẩn thời tiết">×</button>
          )}
          <button type="button" onClick={() => setExpanded((v) => !v)} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/12 text-[10px]" aria-label="Mở chi tiết">{expanded ? '⌃' : '⌄'}</button>
        </div>

        {expanded && (
          <div role="dialog" className="mt-2 w-[min(92vw,380px)] space-y-2 rounded-[22px] border border-white/20 bg-[#080b16]/97 p-3.5 text-white shadow-2xl backdrop-blur-2xl">
            {mode === 'toast' && toast && (
              <>
                <p className="text-sm font-extrabold">{toast.title || 'Thông báo'}</p>
                <p className="text-xs leading-relaxed text-white/85">{toast.message}</p>
                <div className="flex flex-wrap justify-end gap-2 border-t border-white/10 pt-2">
                  {toast.actions?.map((action, index) => (
                    <button key={`${action.label}-${index}`} type="button" onClick={() => { action.onClick(); dismissFloatingToast(toast.id); }} className={`rounded-full px-3 py-1.5 text-xs font-bold ${action.primary ? 'bg-sky-500 text-white' : 'bg-white/15 text-white'}`}>{action.label}</button>
                  ))}
                  {(toast.details || toast.showDiagnosticsButton) && <button type="button" onClick={() => { triggerOpenDiagnosticsDrawer(); dismissFloatingToast(toast.id); }} className="rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold">Chẩn đoán</button>}
                  <button type="button" onClick={() => dismissFloatingToast(toast.id)} className="rounded-full bg-white/10 px-3 py-1.5 text-xs">Đóng</button>
                </div>
              </>
            )}
            {mode === 'weather' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-extrabold">{stormBadge?.badgeText || (weather ? `Thời tiết ${weather.city} · ${weather.tempC}°C` : 'Cảnh báo thời tiết')}</p>
                  <button type="button" onClick={() => setExpanded(false)} className="rounded-full bg-white/12 px-2 py-1 text-xs">Đóng</button>
                </div>
                {(rainAlertMessage || weather?.summary) && (
                  <p className="text-xs leading-relaxed text-white/85">{rainAlertMessage || weather?.summary}</p>
                )}
                {weather?.sourceName && (
                  <p className="text-[10px] text-white/55">
                    {weather.fromCache ? 'DỮ LIỆU CŨ · ' : ''}Nguồn: {weather.sourceName} · Cập nhật {new Date(weather.checkedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                  </p>
                )}
                {stormBadge && stormBadge.pendingDeliveries > 0 && <p className="text-xs font-bold text-amber-300">Có {stormBadge.pendingDeliveries} đơn cần giao hôm nay.</p>}
                <div className="flex justify-end gap-2 border-t border-white/10 pt-2">
                  {onRefreshWeather && <button type="button" onClick={onRefreshWeather} className="rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold">Cập nhật</button>}
                  {onDismiss && <button type="button" onClick={onDismiss} className="rounded-full bg-rose-500/20 px-3 py-1.5 text-xs font-bold">Ẩn</button>}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
};
