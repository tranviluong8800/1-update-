import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { InventoryItem, Order } from '../types/app';
import { normalizeInventoryRecords, normalizeOrderRecords, safeArray } from '../utils/businessDataNormalization';
import { stripAccentsLower } from '../utils/assistantEngine';
import { compressImageFileToDataUrl, formatMoneyInput, formatShortVND, formatVND, parseMoneyInput } from '../utils/format';
import { Icon3D } from './Icon3D';
import { registerBackModalHandler } from '../utils/backNavigation';
import { parseInventoryStockInput } from '../utils/inventoryStock';

interface TabInventoryProps {
  inventory: InventoryItem[];
  orders: Order[];
  onAddItem: (item: Omit<InventoryItem, 'id' | 'createdAt'>) => void;
  onUpdateItem: (id: string, item: Omit<InventoryItem, 'id' | 'createdAt'>) => void;
  onDeleteItem: (id: string) => boolean | void;
  onQuickCreateOrder: (item: InventoryItem) => void;
  onSpeakAction: (text: string) => void;
}

interface LearnedMachineTemplate {
  id: string;
  source: 'Kho' | 'Đơn hàng';
  name: string;
  price: number;
  condition?: string;
  imageUrl?: string;
  warranty?: string;
  productionYear?: string;
  imageUrls?: string[];
  videoUrl?: string;
}

const DEFAULT_MACHINE_CONDITION = 'Máy mới 100%, mô tơ liền trục';

export const TabInventory: React.FC<TabInventoryProps> = ({
  inventory: inventoryInput,
  orders: ordersInput,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onQuickCreateOrder,
  onSpeakAction,
}) => {
  const inventory = normalizeInventoryRecords(inventoryInput);
  const orders = normalizeOrderRecords(ordersInput);
  const [name, setName] = useState('');
  const [priceDisplay, setPriceDisplay] = useState('0');
  const [stock, setStock] = useState('1');
  const [condition, setCondition] = useState(DEFAULT_MACHINE_CONDITION);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [productionYear, setProductionYear] = useState('');
  const [warranty, setWarranty] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [search, setSearch] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [inventoryFormExpanded, setInventoryFormExpanded] = useState(false);
  const [inventoryColumns, setInventoryColumns] = useState<1 | 2 | 3>(1);
  const [selectedInventoryId, setSelectedInventoryId] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedInventoryId) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const unregisterBack = registerBackModalHandler('inventory-detail', () => {
      setSelectedInventoryId(null);
      return true;
    });
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
      unregisterBack();
    };
  }, [selectedInventoryId]);
  const [quickActionsItemId, setQuickActionsItemId] = useState<string | null>(null);
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressCancelledRef = useRef(false);

  useEffect(() => {
    if (!quickActionsItemId) return;
    const closeActions = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-inventory-quick-actions="true"]')) return;
      setQuickActionsItemId(null);
    };
    window.addEventListener('pointerdown', closeActions, true);
    return () => window.removeEventListener('pointerdown', closeActions, true);
  }, [quickActionsItemId]);

  const learnedTemplates = useMemo<LearnedMachineTemplate[]>(() => {
    const map = new Map<string, LearnedMachineTemplate>();

    for (const item of inventory) {
      const cleanName = item.name.trim();
      if (!cleanName) continue;
      const key = stripAccentsLower(cleanName);
      if (!map.has(key)) {
        map.set(key, {
          id: `inv:${item.id}`,
          source: 'Kho',
          name: cleanName,
          price: item.price,
          condition: item.condition,
          imageUrl: item.imageUrl || item.imageUrls?.[0],
          imageUrls: item.imageUrls,
          videoUrl: item.videoUrl,
          warranty: item.warranty,
          productionYear: item.productionYear,
        });
      }
    }

    for (const ord of orders) {
      const cleanName = ord.productName.trim();
      if (!cleanName) continue;
      const key = stripAccentsLower(cleanName);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          id: `ord:${ord.id}`,
          source: 'Đơn hàng',
          name: cleanName,
          price: ord.totalPrice,
          condition: ord.warranty?.trim()
            ? `Bảo hành ${ord.warranty.trim()}`
            : DEFAULT_MACHINE_CONDITION,
          imageUrl: ord.productImage,
          warranty: ord.warranty,
        });
      } else {
        if (!existing.imageUrl && ord.productImage) {
          existing.imageUrl = ord.productImage;
        }
        if (existing.price <= 0 && ord.totalPrice > 0) {
          existing.price = ord.totalPrice;
        }
      }
    }

    return Array.from(map.values());
  }, [inventory, orders]);

  const handleSelectLearnedTemplate = (templateId: string) => {
    const found = learnedTemplates.find((m) => m.id === templateId);
    if (!found) return;
    setName(found.name);
    if (found.price > 0) {
      setPriceDisplay(formatMoneyInput(found.price));
    }
    if (found.condition) {
      setCondition(found.condition);
    }
    setImageUrls(found.imageUrls?.length ? found.imageUrls : found.imageUrl ? [found.imageUrl] : []);
    setVideoUrl(found.videoUrl || '');
    setWarranty(found.warranty || '');
    setProductionYear(found.productionYear || '');
  };

  const readFileAsDataUrl = (file: File): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp.'));
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Tệp rỗng.'));
    reader.readAsDataURL(file);
  });

  const persistVideoFile = async (file: File): Promise<string> => {
    if (!file.type.startsWith('video/')) throw new Error('Vui lòng chọn tệp video hợp lệ.');
    if (file.size > 25 * 1024 * 1024) throw new Error('Video vượt quá 25 MB. Vui lòng chọn video ngắn hơn.');
    const dataUrl = await readFileAsDataUrl(file);
    if (Capacitor.isNativePlatform()) {
      const safeDataUrl = String(dataUrl || '');
      const base64 = safeDataUrl.slice(safeDataUrl.indexOf(',') + 1);
      const safeName = String(file.name || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'machine-video.mp4';
      const path = `inventory-media/${Date.now()}-${safeName}`;
      await Filesystem.writeFile({ path, data: base64, directory: Directory.Data, recursive: true });
      const saved = await Filesystem.getUri({ path, directory: Directory.Data });
      return Capacitor.convertFileSrc(saved.uri);
    }
    if (file.size > 3 * 1024 * 1024) {
      throw new Error('Trên trình duyệt, video tối đa 3 MB; trong APK Android hỗ trợ đến 25 MB.');
    }
    return dataUrl;
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((file) => file.type.startsWith('image/'));
    if (!files.length) return;
    setMediaError('');
    try {
      const compressed = await Promise.all(files.map((file) => compressImageFileToDataUrl(file)));
      setImageUrls((prev) => [...safeArray<string>(prev), ...safeArray<string>(compressed)].slice(0, 8));
    } catch (error) {
      setMediaError(error instanceof Error ? error.message : 'Không thể tải ảnh.');
    } finally {
      e.target.value = '';
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMediaError('');
    try {
      const savedUrl = await persistVideoFile(file);
      setVideoUrl(savedUrl);
    } catch (error) {
      setMediaError(error instanceof Error ? error.message : 'Không thể lưu video.');
    } finally {
      e.target.value = '';
    }
  };

  const handleEditItem = (item: InventoryItem) => {
    setEditingItemId(item.id);
    setInventoryFormExpanded(true);
    setName(item.name || '');
    setPriceDisplay(formatMoneyInput(item.price || 0));
    setStock(String(Math.max(0, Number.isFinite(Number(item.stock)) ? Number(item.stock) : 1)));
    setCondition(item.condition || '');
    setImageUrls(item.imageUrls?.length ? item.imageUrls : item.imageUrl ? [item.imageUrl] : []);
    setVideoUrl(item.videoUrl || '');
    setProductionYear(item.productionYear || '');
    setWarranty(item.warranty || '');
    setMediaError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const beginCardLongPress = (item: InventoryItem, event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    clearLongPressTimer();
    longPressTriggeredRef.current = false;
    longPressCancelledRef.current = false;
    longPressStartRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      if (longPressCancelledRef.current) return;
      longPressTriggeredRef.current = true;
      setQuickActionsItemId(item.id);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate?.(25);
    }, 500);
  };

  const moveCardLongPress = (event: React.PointerEvent<HTMLElement>) => {
    const start = longPressStartRef.current;
    if (!start || longPressTriggeredRef.current) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) {
      longPressCancelledRef.current = true;
      clearLongPressTimer();
    }
  };

  const finishCardLongPress = () => {
    clearLongPressTimer();
    longPressStartRef.current = null;
  };

  const changeItemStock = (item: InventoryItem, delta: number) => {
    const nextStock = Math.max(0, Math.min(999999, (Number(item.stock) || 0) + delta));
    onUpdateItem(item.id, {
      name: item.name,
      price: item.price,
      stock: nextStock,
      imageUrl: item.imageUrl,
      imageUrls: item.imageUrls,
      videoUrl: item.videoUrl,
      productionYear: item.productionYear,
      warranty: item.warranty,
      condition: item.condition,
    });
  };

  const resetInventoryForm = () => {
    setEditingItemId(null);
    setInventoryFormExpanded(false);
    setName('');
    setPriceDisplay('0');
    setStock('1');
    setCondition(DEFAULT_MACHINE_CONDITION);
    setImageUrls([]);
    setVideoUrl('');
    setProductionYear('');
    setWarranty('');
    setMediaError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = parseMoneyInput(priceDisplay);
    if (!name.trim() || numericPrice <= 0) return;
    const payload = {
      name: name.trim(),
      price: numericPrice,
      stock: parseInventoryStockInput(stock, editingItemId ? 0 : 1),
      imageUrl: imageUrls[0] || undefined,
      imageUrls: imageUrls.length ? imageUrls : undefined,
      videoUrl: videoUrl || undefined,
      productionYear: productionYear.trim() || undefined,
      warranty: warranty.trim() || undefined,
      condition: condition.trim() || undefined,
    };
    if (editingItemId) {
      onUpdateItem(editingItemId, payload);
      onSpeakAction(`Đã cập nhật máy ${payload.name}`);
    } else {
      onAddItem(payload);
    }
    resetInventoryForm();
  };

  const filtered = inventory.filter(
    (item) =>
      item.name.toLowerCase().includes(search.toLowerCase()) ||
      (item.condition || '').toLowerCase().includes(search.toLowerCase()) ||
      (item.productionYear || '').includes(search) ||
      (item.warranty || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="min-w-0 space-y-3 pb-28">
      {/* Compact inventory header and collapsed add form */}
      <section className="app-card min-w-0 overflow-hidden rounded-[24px] border border-white/70 bg-gradient-to-r from-blue-50/90 via-white/80 to-violet-100/90 p-3 shadow-lg backdrop-blur-xl">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-base font-black text-slate-800">Kho máy ({inventory.length} loại · {inventory.reduce((sum, item) => sum + item.stock, 0)} máy)</h2>
            {editingItemId && <p className="truncate text-[10px] font-semibold text-violet-700">Đang sửa: {name}</p>}
          </div>
          <button type="button" aria-expanded={inventoryFormExpanded} onClick={() => setInventoryFormExpanded((expanded) => !expanded)} className="btn-glass-3d min-h-[38px] shrink-0 rounded-xl px-3 text-xs font-extrabold">
            {inventoryFormExpanded ? 'Đóng' : '+ Thêm máy'}
          </button>
        </div>
        <div hidden={!inventoryFormExpanded} className="mt-3 border-t border-white/70 pt-3">
          <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-bold">
            Gợi ý từ máy đã tạo ({learnedTemplates.length})
          </label>
          <select
            aria-label="Chọn nhanh từ máy đã tạo trong Kho và Đơn hàng"
            value=""
            onChange={(e) => handleSelectLearnedTemplate(e.target.value)}
            className="w-full min-h-[42px] px-3 text-xs app-input cursor-pointer"
          >
            <option value="">
              {learnedTemplates.length > 0
                ? `-- Chọn từ Kho & Đơn đã tạo (${learnedTemplates.length}) --`
                : '-- Chưa có gợi ý (tự học từ Kho & Đơn đã tạo) --'}
            </option>
            {learnedTemplates.map((m) => (
              <option key={m.id} value={m.id}>
                [{m.source}] {m.name}
                {m.price > 0 ? ` (${formatVND(m.price)})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold">Tên máy / Model</label>
          <input
            type="text"
            required
            list="inventory-machine-suggestions"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nhập tên máy anh bán..."
            className="w-full min-h-[44px] px-3.5 text-sm app-input"
          />
          <datalist id="inventory-machine-suggestions">
            {learnedTemplates.map((m) => (
              <option key={m.id} value={m.name} />
            ))}
          </datalist>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-bold">Giá bán (VNĐ)</label>
            <div className="relative">
              <input
                type="text"
                inputMode="numeric"
                required
                value={priceDisplay}
                onChange={(e) => setPriceDisplay(formatMoneyInput(e.target.value))}
                placeholder="5.000.000"
                className="w-full min-h-[44px] pl-3.5 pr-8 text-sm font-mono font-bold tabular-nums app-input"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold app-text-muted">
                ₫
              </span>
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold">Số lượng</label>
            <input
              type="number"
              min={editingItemId ? 0 : 1}
              max={999999}
              step="any"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              className="w-full min-h-[44px] px-3.5 text-sm font-mono font-bold tabular-nums app-input"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold">Tình trạng / Ghi chú</label>
          <input
            type="text"
            value={condition}
            onChange={(e) => setCondition(e.target.value)}
            placeholder="VD: Mới 100%, mô tơ liền trục, bảo hành 12 tháng"
            className="w-full min-h-[44px] px-3.5 text-sm app-input"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-bold">Năm sản xuất</label>
            <input
              type="number"
              inputMode="numeric"
              min={1950}
              max={new Date().getFullYear() + 1}
              value={productionYear}
              onChange={(e) => setProductionYear(e.target.value)}
              placeholder="Ví dụ: 2024"
              className="w-full min-h-[44px] px-3.5 text-sm app-input"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold">Thời gian bảo hành</label>
            <input
              type="text"
              value={warranty}
              onChange={(e) => setWarranty(e.target.value)}
              placeholder="Để trống nếu không có"
              className="w-full min-h-[44px] px-3.5 text-sm app-input"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-bold block">Hình ảnh máy</label>
          <label className="btn-glass-secondary min-h-[48px] px-4 py-2.5 flex items-center justify-center gap-2.5 text-sm font-bold cursor-pointer">
            <Icon3D name="camera" size={28} />
            <span>{imageUrls.length ? `Thêm ảnh máy (${imageUrls.length}/8)` : 'Thêm hình ảnh máy'}</span>
            <input type="file" accept="image/*" multiple onChange={handleImageUpload} className="hidden" />
          </label>
          {imageUrls.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {imageUrls.map((url, index) => (
                <div key={`${index}-${String(url ?? '').slice(0, 20)}`} className="relative">
                  <img src={url} alt={`Ảnh máy ${index + 1}`} className="w-full h-24 object-cover rounded-xl border border-white/60" />
                  <button type="button" onClick={() => setImageUrls((prev) => prev.filter((_, i) => i !== index))} aria-label={`Xóa ảnh ${index + 1}`} className="absolute top-1 right-1 rounded-full bg-slate-900/80 text-white w-6 h-6 text-xs">×</button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <label className="text-xs font-bold block">Video máy (không bắt buộc)</label>
          <label className="btn-glass-secondary min-h-[48px] px-4 py-2.5 flex items-center justify-center gap-2.5 text-sm font-bold cursor-pointer">
            <Icon3D name="web" size={28} />
            <span>{videoUrl ? 'Đã thêm video máy' : 'Thêm video máy'}</span>
            <input type="file" accept="video/*" onChange={handleVideoUpload} className="hidden" />
          </label>
          {videoUrl && <video src={videoUrl} controls playsInline preload="metadata" className="w-full max-h-48 rounded-xl bg-black" />}
          {mediaError && <p role="alert" className="text-xs font-semibold text-red-600">{mediaError}</p>}
        </div>

        <button
          type="submit"
          className="btn-glass-3d w-full min-h-[48px] px-4 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Icon3D name="save" size={28} />
          <span>{editingItemId ? 'Lưu thay đổi' : 'Lưu máy vào kho'}</span>
        </button>
        {editingItemId && (
          <button type="button" onClick={resetInventoryForm} className="btn-glass-secondary w-full min-h-[44px] px-4 text-sm font-bold">
            Hủy sửa
          </button>
        )}
          </form>
        </div>
        <div className="mt-3 flex min-w-0 items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Icon3D name="search" size={32} />
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm tên máy..." className="w-full min-w-0 min-h-[40px] rounded-xl px-3 text-sm app-input" />
          </div>
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Số cột danh sách kho hàng">
            {([1, 2, 3] as const).map((columns) => (
              <button key={columns} type="button" aria-pressed={inventoryColumns === columns} onClick={() => setInventoryColumns(columns)} className={`min-h-[34px] min-w-[34px] rounded-xl border px-2 text-xs font-black transition-colors ${inventoryColumns === columns ? 'border-violet-500 bg-violet-500 text-white shadow-md' : 'border-white/70 bg-white/55 text-slate-700'}`}>{columns}</button>
            ))}
          </div>
        </div>
      </section>

      {/* Inventory Grid */}
      <div className="min-w-0 space-y-3">

        {filtered.length === 0 ? (
          <div className="app-card p-10 text-center space-y-3">
            <Icon3D name="inventory" size={48} />
            <p className="text-sm app-text-muted">Không tìm thấy máy nào phù hợp trong kho.</p>
          </div>
        ) : (
          <div className="grid w-full min-w-0 gap-2.5" style={{ gridTemplateColumns: `repeat(${inventoryColumns}, minmax(0, 1fr))` }}>
            {filtered.map((item) => {
              const image = item.imageUrls?.[0] || item.imageUrl;
              return (
                <article key={item.id} className="app-card app-card-interactive relative flex min-w-0 w-full flex-col overflow-hidden rounded-[22px] border border-white/80 bg-gradient-to-br from-white/95 via-blue-50/90 to-violet-50/90 shadow-md">
                  <button
                    type="button"
                    onPointerDown={(event) => { event.stopPropagation(); beginCardLongPress(item, event); }}
                    onPointerMove={moveCardLongPress}
                    onPointerUp={finishCardLongPress}
                    onPointerLeave={finishCardLongPress}
                    onPointerCancel={finishCardLongPress}
                    onContextMenu={(event) => { event.preventDefault(); }}
                    onClick={() => { if (longPressTriggeredRef.current) { longPressTriggeredRef.current = false; return; } setQuickActionsItemId(null); setSelectedInventoryId(item.id); }}
                    className={(inventoryColumns === 1 ? "flex min-w-0 items-center gap-3 p-3 text-left" : inventoryColumns === 2 ? "flex min-w-0 flex-col gap-2 p-2 text-left" : "flex min-w-0 flex-col gap-1.5 p-1.5 text-left") + " select-none touch-callout-none"}
                  >
                    <div className={inventoryColumns === 1 ? "relative h-28 w-32 shrink-0 overflow-hidden rounded-xl bg-white/70" : inventoryColumns === 2 ? "relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-white/70" : "relative aspect-square w-full overflow-hidden rounded-lg bg-white/70"}>
                      {image ? <img src={image} alt={item.name} className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : <div className="flex h-full w-full items-center justify-center"><Icon3D name="inventory" size={32} /></div>}
                      {inventoryColumns === 2 && <span className="absolute right-1 top-1 rounded-full border border-white/70 bg-slate-950/70 px-2 py-0.5 text-[10px] font-black text-white shadow">SL: {item.stock}</span>}
                    </div>
                    <div className="min-w-0 flex-1">
                      {inventoryColumns === 1 ? (
                        <>
                          <p className="line-clamp-2 break-words text-sm font-black leading-snug text-slate-900">{item.name}</p>
                          <p className="mt-1 text-[11px] font-semibold text-slate-600">Tồn kho: {item.stock} máy</p>
                          {item.condition && <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">{item.condition}</p>}
                          {item.warranty && <p className="mt-0.5 text-[10px] text-slate-500">BH: {item.warranty}</p>}
                          <p className="mt-1 whitespace-nowrap text-base font-black text-violet-700">{formatVND(item.price)}</p>
                        </>
                      ) : (
                        <>
                          <p className={inventoryColumns === 3 ? "line-clamp-2 min-h-[2.5em] break-words text-[12px] font-black leading-snug text-slate-900" : "line-clamp-2 min-h-[2.5em] break-words text-sm font-black leading-snug text-slate-900"}>{item.name}</p>
                          <p className={inventoryColumns === 3 ? "mt-1 whitespace-nowrap text-sm font-black text-violet-700" : "mt-1 whitespace-nowrap text-base font-black text-violet-700"}>{formatShortVND(item.price).replace(/đ$/, '')}đ</p>
                        </>
                      )}
                    </div>
                  </button>
                  {quickActionsItemId === item.id && <div data-inventory-quick-actions="true" className="absolute inset-x-1 bottom-1 z-30 flex items-center justify-center gap-1.5 rounded-xl border border-white/70 bg-slate-950/95 p-1.5 shadow-xl backdrop-blur-xl select-none" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}><button type="button" onClick={() => { setQuickActionsItemId(null); handleEditItem(item); }} className="min-h-[30px] rounded-lg bg-white px-2.5 text-[11px] font-black text-blue-900">✏️ Sửa</button><button type="button" onClick={() => { setQuickActionsItemId(null); setConfirmDeleteItemId(item.id); }} className="min-h-[30px] rounded-lg bg-rose-500 px-2.5 text-[11px] font-black text-white">🗑️ Xóa</button><button type="button" onClick={() => setQuickActionsItemId(null)} className="min-h-[30px] rounded-lg bg-white/15 px-2.5 text-[11px] font-bold text-white">Đóng</button></div>}
                </article>
              );
            })}
          </div>
        )}
      </div>
      {confirmDeleteItemId && (() => {
        const target = inventory.find((entry) => entry.id === confirmDeleteItemId);
        if (!target) return null;
        return createPortal(
          <div className="fixed inset-0 z-[2147483600] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setConfirmDeleteItemId(null); }} onPointerDown={(event) => event.stopPropagation()}>
            <section role="alertdialog" aria-modal="true" aria-labelledby="inventory-delete-title" className="w-full max-w-sm rounded-2xl border border-white/80 bg-gradient-to-br from-white via-blue-50 to-violet-100 p-4 text-slate-900 shadow-2xl">
              <h2 id="inventory-delete-title" className="text-base font-black">Xác nhận xóa máy?</h2>
              <p className="mt-2 text-sm font-bold">{target.name}</p>
              <p className="mt-1 text-sm text-slate-600">Tồn kho hiện tại: {target.stock} máy.</p>
              <p className="mt-1 break-all text-[10px] text-slate-500">Mã bản ghi: {target.id}</p>
              <p className="mt-3 text-xs text-red-700">Máy sẽ bị xóa khỏi kho. Thao tác này không thể tự hoàn tác.</p>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setConfirmDeleteItemId(null); }} className="btn-glass-secondary min-h-[36px] rounded-lg px-3 text-[11px] font-bold">Hủy</button>
                <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); const deleted = onDeleteItem(target.id); if (deleted === false) return; setConfirmDeleteItemId(null); setQuickActionsItemId(null); }} className="btn-glass-danger min-h-[36px] rounded-lg px-3 text-[11px] font-black">Xác nhận xóa</button>
              </div>
            </section>
          </div>,
          document.body
        );
      })()}
      {selectedInventoryId && (() => {
        const item = inventory.find((entry) => entry.id === selectedInventoryId);
        if (!item) return null;
        const images = item.imageUrls?.length ? item.imageUrls : item.imageUrl ? [item.imageUrl] : [];
        return createPortal(
          <div
            className="vl-inventory-detail-overlay fixed inset-0 z-[2147482500] flex items-center justify-center bg-slate-950/60 backdrop-blur-md"
            style={{ paddingTop: 'max(10px, env(safe-area-inset-top))', paddingRight: '10px', paddingBottom: 'max(10px, env(safe-area-inset-bottom))', paddingLeft: '10px' }}
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết máy trong kho"
            onClick={(event) => { if (event.target === event.currentTarget) setSelectedInventoryId(null); }}
            onTouchStart={(event) => event.stopPropagation()}
            onTouchMove={(event) => event.stopPropagation()}
            onTouchEnd={(event) => event.stopPropagation()}
            onTouchCancel={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onPointerMove={(event) => event.stopPropagation()}
            onPointerUp={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
          >
            <div
              className="vl-inventory-detail-panel mx-auto flex w-full max-w-[680px] min-h-0 flex-col overflow-hidden rounded-[24px] border border-white/90 bg-gradient-to-br from-white via-blue-50 to-violet-100 p-0 text-slate-900 shadow-2xl"
              style={{ maxHeight: 'calc(100dvh - max(20px, env(safe-area-inset-top)) - max(20px, env(safe-area-inset-bottom)))' }}
            >
              <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/80 bg-white/65 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="text-[10px] font-black tracking-wider text-violet-700">CHI TIẾT KHO MÁY</p>
                  <h2 className="line-clamp-2 text-lg font-black">{item.name}</h2>
                </div>
                <button type="button" aria-label="Đóng chi tiết" onClick={() => setSelectedInventoryId(null)} className="btn-glass-secondary flex h-9 w-9 shrink-0 items-center justify-center rounded-full">✕</button>
              </header>

              <div className="vl-inventory-detail-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2.5" style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}>
                {images.length ? (
                  <div className="grid grid-cols-2 gap-2">
                    {images.map((url,index) => (
                      <img
                        key={url + index}
                        src={url}
                        alt={item.name + " " + (index + 1)}
                        className="w-full rounded-xl border border-white object-contain bg-white/70"
                        style={{ height: 'clamp(100px, 17dvh, 180px)' }}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex h-28 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-violet-500">
                    <Icon3D name="inventory" size={36}/>
                  </div>
                )}

                <div className="mt-2.5 rounded-2xl border border-white/90 bg-white/80 p-3 shadow-md">
                  <p className="text-2xl font-black text-violet-700">{formatVND(item.price)}</p>
                  <div className="mt-2.5 flex items-center justify-between gap-3">
                    <span className="text-sm font-bold text-slate-600">Số lượng tồn</span>
                    <div className="flex items-center gap-3">
                      <button type="button" aria-label="Giảm tồn kho" onClick={() => changeItemStock(item, -1)} className="h-10 w-10 rounded-xl border border-blue-200 bg-blue-50 text-xl font-black text-blue-800">−</button>
                      <strong className="min-w-8 text-center text-lg tabular-nums">{item.stock}</strong>
                      <button type="button" aria-label="Tăng tồn kho" onClick={() => changeItemStock(item, 1)} className="h-10 w-10 rounded-xl border border-violet-200 bg-violet-100 text-xl font-black text-violet-800">+</button>
                    </div>
                  </div>
                  {item.condition && <p className="mt-2.5 text-sm leading-relaxed text-slate-700">{item.condition}</p>}
                  {item.productionYear && <p className="mt-1 text-sm text-slate-600">Năm sản xuất: {item.productionYear}</p>}
                  {item.warranty && <p className="mt-1 text-sm text-slate-600">Bảo hành: {item.warranty}</p>}
                  {item.videoUrl && <video src={item.videoUrl} controls playsInline preload="metadata" className="mt-3 max-h-48 w-full rounded-xl bg-black"/>}
                </div>
              </div>

              <footer className="grid shrink-0 grid-cols-3 gap-2 border-t border-white/80 bg-white/75 p-2.5">
                <button type="button" onClick={() => { setSelectedInventoryId(null); onSpeakAction("Chọn " + item.name + " để tạo đơn"); onQuickCreateOrder(item); }} className="btn-glass-3d min-h-[42px] rounded-xl text-xs font-black">Tạo đơn nhanh</button>
                <button type="button" onClick={() => { setSelectedInventoryId(null); handleEditItem(item); }} className="btn-glass-secondary min-h-[42px] rounded-xl text-xs font-black">Sửa</button>
                <button type="button" onClick={() => { setSelectedInventoryId(null); setConfirmDeleteItemId(item.id); }} className="btn-glass-danger min-h-[42px] rounded-xl text-xs font-black">Xóa</button>
              </footer>
            </div>
          </div>,
          document.body
        );
      })()}
    </div>
  );
};
