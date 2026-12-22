import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, ChevronLeft, ChevronRight, CalendarDays, Sparkles } from 'lucide-react';
import weatherSunCloud from '../assets/widget-weather-sun-cloud.png';
import { getBridge, isNativeAndroid } from '../utils/capacitorBridge';

const DESIGNS = [
  { name: 'Ngang cổ điển', subtitle: 'Classic 3D', cls: 'from-blue-500/35 to-indigo-950/85' },
  { name: 'Tầng tách rời', subtitle: 'Split Glass', cls: 'from-violet-500/40 to-blue-950/85' },
  { name: 'Tâm điểm 3D', subtitle: 'Hero Center', cls: 'from-indigo-500/45 to-slate-950/90' },
  { name: 'Kính siêu trong', subtitle: 'Ultra Clear', cls: 'from-slate-400/20 to-slate-800/55' },
  { name: 'Chân trời đổi sắc', subtitle: 'Horizon 3D', cls: 'from-orange-400/45 to-purple-950/90' },
  { name: 'Đồng hồ lật', subtitle: 'Flip Clock Weather', cls: 'from-sky-100/70 via-blue-400/25 to-slate-900/90' },
];

export const WeatherCalendarWidgetPicker: React.FC = () => {
  const [selected, setSelected] = useState(0);
  const [notice, setNotice] = useState('Vuốt ngang để xem 6 mẫu kính 3D.');
  const touchX = useRef<number | null>(null);
  const today = useMemo(() => new Date(), []);
  const solar = today.toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit' });
  const lunar = 'Âm lịch Việt Nam · offline';
  const design = DESIGNS[selected];

  useEffect(() => {
    let alive = true;
    if (isNativeAndroid()) {
      const bridge = getBridge();
      if (bridge?.getWeatherWidgetStyle) {
        void bridge.getWeatherWidgetStyle().then((result) => {
          if (alive && result?.ok && typeof result.style === 'number') {
            setSelected(Math.max(0, Math.min(5, result.style)));
          }
        }).catch(() => {});
      }
    }
    return () => { alive = false; };
  }, []);

  const choose = async (index: number) => {
    const next = Math.max(0, Math.min(5, index));
    setSelected(next);
    if (isNativeAndroid()) {
      try {
        const result = await getBridge()?.setWeatherWidgetStyle?.({ style: next });
        setNotice(result?.ok
          ? result.widgetCount
            ? `Đã lưu ${DESIGNS[next].name} và gửi cập nhật tới ${result.widgetCount} widget màn hình chính.`
            : `Đã lưu ${DESIGNS[next].name}. Thêm widget Vĩ Lương từ màn hình chính để sử dụng.`
          : 'Đã chọn mẫu xem trước.');
      } catch { setNotice('Đã chọn mẫu xem trước; widget sẽ đồng bộ khi mở ứng dụng.'); }
    } else setNotice('Đã chọn mẫu xem trước.');
  };

  return (
    <section className="rounded-[24px] border border-white/45 bg-white/25 backdrop-blur-2xl p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div><h3 className="text-sm font-extrabold">Widget Âm lịch & Thời tiết Việt Nam</h3><p className="text-[11px] app-text-muted">6 mẫu Liquid Glass · vuốt để chọn</p></div>
        <span className="text-[10px] font-bold text-violet-600">{selected + 1}/6</span>
      </div>
      <div
        className={`relative overflow-hidden rounded-[24px] border border-white/45 bg-gradient-to-br ${design.cls} p-3 text-white shadow-xl min-h-[150px]`}
        onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
        onTouchEnd={(e) => { if (touchX.current == null) return; const dx = e.changedTouches[0].clientX - touchX.current; if (Math.abs(dx) > 35) void choose(selected + (dx < 0 ? 1 : -1)); touchX.current = null; }}
      >
        <div className="absolute -right-5 -top-8 h-32 w-32 rounded-full bg-white/15 blur-2xl" />
        {selected === 5 ? (
          <div className="relative min-h-[154px]">
            <div className="grid grid-cols-2 gap-3 px-2">
              {[0, 1].map((part) => <div key={part} className="relative flex h-[90px] items-center justify-center overflow-hidden rounded-[20px] border border-white/90 bg-gradient-to-b from-white via-slate-100 to-blue-100 text-[64px] font-light leading-none tracking-[-0.08em] text-slate-800 shadow-[0_5px_14px_rgba(5,25,45,.35)]">
                {part === 0 ? '13' : '43'}<span className="absolute inset-x-0 top-1/2 border-t border-slate-500/50" />
              </div>)}
            </div>
            <img src={weatherSunCloud} alt="Mây thời tiết 3D" className="pointer-events-none absolute left-1/2 top-[54px] h-[78px] w-[118px] -translate-x-1/2 object-contain drop-shadow-xl" />
            <div className="absolute bottom-0 left-1 right-0 flex items-end justify-between gap-2">
              <div className="min-w-0 text-[10px] font-semibold leading-[1.45] text-white drop-shadow-md">
                <div>{solar}</div><div>Âm lịch 14 tháng 11</div><div className="truncate">● Thành phố Hồ Chí Minh</div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span className="text-[36px] font-light leading-none drop-shadow-md">32°</span>
                <span className="whitespace-pre-line text-[12px] leading-5">↑ 32°{'\n'}↓ 23°</span>
                <span className="ml-1 flex h-8 w-8 items-center justify-center rounded-full border border-rose-100 bg-gradient-to-br from-rose-300 via-rose-600 to-rose-950 shadow-lg"><Mic className="h-4 w-4"/></span>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="relative flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[27px] font-light tracking-tight">08:30</div>
                <div className="text-xs font-semibold">{solar} · {lunar}</div>
                <div className="mt-1 text-[11px] text-amber-100">✿ Âm lịch & ngày lễ Việt Nam</div>
              </div>
              <div className="flex flex-col items-center"><img src={weatherSunCloud} alt="Mây trắng 3D và nắng vàng" className="-mt-3 h-16 w-16 object-contain drop-shadow-xl"/><span className="text-xs">28° · Có mây</span></div>
            </div>
            <div className="relative mt-4 flex items-center justify-between gap-2 rounded-2xl border border-white/25 bg-white/15 px-3 py-2 backdrop-blur-xl">
              <span className="truncate text-[11px]">Nhắc nợ · Lịch giao hàng</span>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fuchsia-500 shadow-lg"><Mic className="h-4 w-4"/></span>
            </div>
            <div className="relative mt-2 text-[10px] font-semibold">{design.name} · {design.subtitle}</div>
          </>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => void choose(selected - 1)} className="rounded-full bg-white/50 p-2" aria-label="Mẫu trước"><ChevronLeft className="h-4 w-4"/></button>
        <div className="flex items-center gap-2">{DESIGNS.map((d, i) => <button key={d.subtitle} type="button" onClick={() => void choose(i)} aria-label={`Chọn mẫu ${i + 1}`} className={`h-2.5 rounded-full transition-all ${selected === i ? 'w-6 bg-violet-600' : 'w-2.5 bg-slate-400/60'}`} />)}</div>
        <button type="button" onClick={() => void choose(selected + 1)} className="rounded-full bg-white/50 p-2" aria-label="Mẫu tiếp"><ChevronRight className="h-4 w-4"/></button>
      </div>
      <div className="flex items-center gap-2 text-[11px] app-text-muted"><CalendarDays className="h-4 w-4"/><span>Âm lịch và ngày lễ trên widget Android được tính offline, không cần mạng.</span></div>
      <div className="flex items-center gap-2 text-[11px] app-text-muted"><Sparkles className="h-4 w-4"/><span>{notice}</span></div>
    </section>
  );
};
