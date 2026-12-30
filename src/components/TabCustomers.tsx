import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarReminderRecord, Customer, GoogleUserProfile, Order } from '../types/app';
import { stripAccentsLower } from '../utils/assistantEngine';
import { normalizeCustomerRecords, normalizeOrderRecords, safeArray } from '../utils/businessDataNormalization';
import { registerBackModalHandler } from '../utils/backNavigation';
import { formatShortVND, formatVND, normalizeVNPhone } from '../utils/format';
import { buildGoogleCalendarPrefillUrl } from '../services/googleCalendar';
import { syncCustomerToGoogleContacts } from '../services/googleContacts';
import { isNativeAndroid, nativeCallPhone, nativeOpenZalo, nativePrintWithAndroidPrintManager, nativeRequestWriteContactsPermission, nativeSyncCustomerToPhoneContacts } from '../utils/capacitorBridge';
import { showFloatingToast } from '../services/toastBus';
import { Icon3D } from './Icon3D';
import { OsmMapModal } from './OsmMapModal';

export interface CustomerCalendarSyncActionResult {
  ok: boolean;
  authRequired?: boolean;
  syncedCount: number;
  needsConfirmCount: number;
  message: string;
}

interface TabCustomersProps {
  customers: Customer[];
  orders: Order[];
  calendarReminders: CalendarReminderRecord[];
  googleProfile: GoogleUserProfile | null;
  hasGoogleAccessToken: boolean;
  shopAddress?: string;
  shopLat?: number;
  shopLon?: number;
  shopAddressConfigured?: boolean;
  onOpenShopSettings?: () => void;
  onOrderForCustomer: (customer: Customer) => void;
  onEditOrder?: (order: Order) => void;
  onDeleteOrder?: (orderId: string) => boolean | void;
  onDeleteCustomer?: (customer: Customer) => boolean | void;
  onUpdateCustomer?: (customerId: string, updates: { name: string; phone: string; address: string }) => boolean | void;
  onSpeakAction: (text: string) => void;
  onSyncCustomerCalendar: (
    customer: Customer,
    options?: { allowPatchExisting?: boolean }
  ) => Promise<CustomerCalendarSyncActionResult>;
  onSignInAndSyncCustomer: (customer: Customer) => Promise<CustomerCalendarSyncActionResult>;
  onSyncSingleReminder: (
    reminder: CalendarReminderRecord,
    allowPatchExisting?: boolean
  ) => Promise<{ ok: boolean; authRequired?: boolean; message: string }>;
}

function doesRecordBelongToCustomer(
  rec: { customerId?: string; phone?: string; customerName?: string },
  customer: Customer,
  allCustomers: Customer[]
): boolean {
  const recordCustomerId = String(rec.customerId || '').trim();
  if (recordCustomerId) return recordCustomerId === customer.id;

  const recordPhone = normalizeVNPhone(rec.phone || '');
  const placeholderPhone = normalizeVNPhone('0900000000');
  const hasRealPhone = Boolean(recordPhone && recordPhone !== placeholderPhone);

  if (hasRealPhone) {
    const phoneMatches = allCustomers.filter((item) =>
      [item.phone, ...(item.phoneAliases || [])]
        .some((value) => normalizeVNPhone(value || '') === recordPhone)
    );
    return phoneMatches.length === 1 && phoneMatches[0].id === customer.id;
  }

  const recordName = stripAccentsLower(rec.customerName || '');
  if (!recordName || recordName !== stripAccentsLower(customer.name || '')) return false;
  const sameNameCustomers = allCustomers.filter(
    (item) => stripAccentsLower(item.name || '') === recordName
  );
  return sameNameCustomers.length === 1 && sameNameCustomers[0].id === customer.id;
}

const GoogleLogoSvg: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const TabCustomers: React.FC<TabCustomersProps> = ({
  customers: customersInput,
  orders: ordersInput,
  calendarReminders: calendarRemindersInput,
  googleProfile,
  hasGoogleAccessToken,
  shopAddress,
  shopLat,
  shopLon,
  shopAddressConfigured = false,
  onOpenShopSettings,
  onOrderForCustomer,
  onEditOrder,
  onDeleteOrder,
  onDeleteCustomer,
  onUpdateCustomer,
  onSpeakAction,
  onSyncCustomerCalendar,
  onSignInAndSyncCustomer,
  onSyncSingleReminder,
}) => {
  const customers = normalizeCustomerRecords(customersInput);
  const orders = normalizeOrderRecords(ordersInput);
  const calendarReminders = safeArray<CalendarReminderRecord>(calendarRemindersInput);
  const [search, setSearch] = useState('');
  const [customerColumns, setCustomerColumns] = useState<1 | 2 | 3>(1);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [mapTarget, setMapTarget] = useState<Customer | null>(null);
  const [calendarTarget, setCalendarTarget] = useState<Customer | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [contactsSyncBusy, setContactsSyncBusy] = useState(false);
  const [contactsSyncFeedback, setContactsSyncFeedback] = useState('');
  const [syncFeedback, setSyncFeedback] = useState<string>('');
  const [confirmPatchPending, setConfirmPatchPending] = useState(false);
  const [heldCustomerId, setHeldCustomerId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [confirmDeleteCustomerId, setConfirmDeleteCustomerId] = useState<string | null>(null);
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [customerEditDraft, setCustomerEditDraft] = useState({ name: '', phone: '', address: '' });
  const [customerPrintPreview, setCustomerPrintPreview] = useState<{ title: string; html: string } | null>(null);
  const customerHoldTriggeredRef = useRef(false);

  useEffect(() => {
    if (!selectedCustomerId) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const unregisterBack = registerBackModalHandler('customers-detail', () => {
      setSelectedCustomerId(null);
      setConfirmDeleteCustomerId(null);
      setEditingCustomerId(null);
      return true;
    });
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
      unregisterBack();
    };
  }, [selectedCustomerId]);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);

  const clearCustomerHold = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartRef.current = null;
  };

  const startCustomerHold = (event: React.PointerEvent<HTMLDivElement>, customerId: string) => {
    customerHoldTriggeredRef.current = false;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, textarea, select')) return;
    clearCustomerHold();
    holdStartRef.current = { x: event.clientX, y: event.clientY };
    holdTimerRef.current = setTimeout(() => {
      customerHoldTriggeredRef.current = true;
      setHeldCustomerId(customerId);
      setConfirmDeleteOrderId(null);
      holdTimerRef.current = null;
    }, 600);
  };

  const moveCustomerHold = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!holdTimerRef.current || !holdStartRef.current) return;
    const dx = event.clientX - holdStartRef.current.x;
    const dy = event.clientY - holdStartRef.current.y;
    if (Math.hypot(dx, dy) > 12) clearCustomerHold();
  };

  useEffect(() => {
    if (!heldCustomerId) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-customer-quick-actions="true"]')) return;
      event.stopPropagation();
      event.preventDefault();
      customerHoldTriggeredRef.current = true;
      setHeldCustomerId(null);
      setConfirmDeleteOrderId(null);
    };
    window.addEventListener('pointerdown', closeOutside, true);
    return () => window.removeEventListener('pointerdown', closeOutside, true);
  }, [heldCustomerId]);

  const beginCustomerEdit = (customer: Customer) => {
    clearCustomerHold();
    setHeldCustomerId(null);
    setSelectedCustomerId(customer.id);
    setEditingCustomerId(customer.id);
    setCustomerEditDraft({ name: customer.name || '', phone: customer.phone || '', address: customer.address || '' });
  };

  const saveCustomerEdit = (customerId: string) => {
    const name = customerEditDraft.name.trim();
    if (!name || !onUpdateCustomer) return;
    const updated = onUpdateCustomer(customerId, {
      name,
      phone: customerEditDraft.phone.trim(),
      address: customerEditDraft.address.trim(),
    });
    if (updated === false) return;
    setEditingCustomerId(null);
  };

  useEffect(() => {
    if (!calendarTarget) return;
    return registerBackModalHandler('customers-calendar-modal', () => {
      setCalendarTarget(null);
      return true;
    });
  }, [calendarTarget]);

  const filtered = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.phone.includes(search) ||
      c.lastProduct.toLowerCase().includes(search.toLowerCase())
  );

  const customerReminders = useMemo(() => {
    if (!calendarTarget) return [];
    const matchingOrderIds = new Set(
      orders
        .filter((o) => doesRecordBelongToCustomer(o, calendarTarget, customers))
        .map((o) => o.id)
    );
    return calendarReminders
      .filter(
        (r) =>
          matchingOrderIds.has(r.orderId) ||
          doesRecordBelongToCustomer(r, calendarTarget, customers)
      )
      .sort((a, b) => {
        if (a.targetDateIso !== b.targetDateIso) {
          return a.targetDateIso.localeCompare(b.targetDateIso);
        }
        return a.type === 'delivery' ? -1 : 1;
      });
  }, [calendarTarget, calendarReminders, orders, customers]);

  const customerOrdersWithoutWarranty = useMemo(() => {
    if (!calendarTarget) return [];
    return orders.filter(
      (o) =>
        doesRecordBelongToCustomer(o, calendarTarget, customers) &&
        !o.warranty?.trim() &&
        !o.notes?.toLowerCase().includes('bảo hành')
    );
  }, [calendarTarget, orders, customers]);

  const openCalendarModalForCustomer = (customer: Customer) => {
    setCalendarTarget(customer);
    setSyncFeedback('');
    setConfirmPatchPending(false);
    onSpeakAction(`Đang mở lịch giao máy và bảo hành của ${customer.name}`);
  };

  const handleSyncAllClick = async (allowPatchExisting = false) => {
    if (!calendarTarget || syncBusy) return;
    setSyncBusy(true);
    setSyncFeedback('');
    try {
      const res = await onSyncCustomerCalendar(calendarTarget, { allowPatchExisting });
      setSyncFeedback(res.message);
      if (res.needsConfirmCount > 0 && !allowPatchExisting) {
        setConfirmPatchPending(true);
      } else {
        setConfirmPatchPending(false);
      }
      if (res.ok && res.syncedCount > 0) {
        onSpeakAction(res.message);
      }
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSignInAndSyncClick = async () => {
    if (!calendarTarget || syncBusy) return;
    setSyncBusy(true);
    setSyncFeedback('');
    try {
      const res = await onSignInAndSyncCustomer(calendarTarget);
      setSyncFeedback(res.message);
      if (res.needsConfirmCount > 0) {
        setConfirmPatchPending(true);
      }
      if (res.ok) {
        onSpeakAction(res.message);
      }
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSyncCustomerToGoogleContacts = async (customer: Customer) => {
    if (contactsSyncBusy) return;
    setContactsSyncBusy(true);
    setContactsSyncFeedback('');
    try {
      let message = '';
      let ok = false;
      if (isNativeAndroid()) {
        const granted = await nativeRequestWriteContactsPermission();
        if (!granted) {
          message = 'Chưa được cấp quyền Danh bạ. Hãy cho phép Vĩ Lương Business đọc và ghi danh bạ điện thoại.';
        } else {
          const result = await nativeSyncCustomerToPhoneContacts(customer.name, customer.phone, customer.address || '');
          ok = Boolean(result.created || result.alreadyExists);
          message = result.message || result.error || (result.alreadyExists
            ? 'Số điện thoại đã có trong Danh bạ điện thoại.'
            : result.created ? 'Đã lưu khách hàng vào Danh bạ điện thoại.' : 'Không thể lưu vào Danh bạ điện thoại.');
          if (result.permissionRequired) {
            ok = false;
            message = 'Thiếu quyền đọc/ghi Danh bạ. Vui lòng cấp quyền trong Cài đặt ứng dụng.';
          }
        }
      } else {
        const result = await syncCustomerToGoogleContacts(customer.name, customer.phone);
        ok = result.ok;
        message = result.message;
      }
      setContactsSyncFeedback(message);
      showFloatingToast({ severity: ok ? 'success' : 'error', title: 'Danh bạ điện thoại', message });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không thể đồng bộ danh bạ điện thoại.';
      setContactsSyncFeedback(message);
      showFloatingToast({ severity: 'error', title: 'Danh bạ điện thoại', message });
    } finally {
      setContactsSyncBusy(false);
    }
  };

  const handlePrintCustomerProfile = async () => {
    const customer = customers.find((item) => item.id === selectedCustomerId);
    if (!customer) {
      showFloatingToast({ severity: 'error', title: 'In hồ sơ', message: 'Không tìm thấy khách hàng đang mở.' });
      return;
    }
    const panel = document.querySelector('.customer-detail-print-panel');
    if (!(panel instanceof HTMLElement)) {
      showFloatingToast({ severity: 'error', title: 'In hồ sơ', message: 'Không tìm thấy nội dung hồ sơ để xem trước.' });
      return;
    }
    const clone = panel.cloneNode(true) as HTMLElement;
    const sourceNodes = [panel, ...Array.from(panel.querySelectorAll<HTMLElement>('*'))];
    const cloneNodes = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>('*'))];
    sourceNodes.forEach((source, index) => {
      const target = cloneNodes[index];
      if (!target) return;
      const computed = window.getComputedStyle(source);
      for (let i = 0; i < computed.length; i += 1) {
        const property = computed.item(i);
        target.style.setProperty(property, computed.getPropertyValue(property), computed.getPropertyPriority(property));
      }
    });
    clone.querySelectorAll('button, input, textarea, select').forEach((node) => node.remove());
    clone.querySelectorAll<HTMLElement>('.vl-customer-detail-scroll').forEach((node) => {
      node.style.maxHeight = 'none'; node.style.height = 'auto'; node.style.overflow = 'visible';
    });
    clone.style.width = '100%'; clone.style.maxWidth = 'none'; clone.style.maxHeight = 'none';
    clone.style.height = 'auto'; clone.style.overflow = 'visible'; clone.style.border = '0'; clone.style.borderRadius = '0';
    const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>@page{size:A4;margin:12mm}html,body{margin:0;padding:0;background:#fff;color:#111;font-family:Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}*{box-sizing:border-box}img{max-width:100%;height:auto;object-fit:contain}button{display:none!important}</style></head><body>' + clone.outerHTML + '</body></html>';
    setCustomerPrintPreview({ title: 'Ho_so_khach_hang_' + customer.name.replace(/[^a-zA-Z0-9_-]+/g, '_'), html });
  };

  const confirmPrintCustomerProfile = async () => {
    if (!customerPrintPreview) return;
    if (isNativeAndroid()) {
      const result = await nativePrintWithAndroidPrintManager({ title: customerPrintPreview.title, html: customerPrintPreview.html, paperSize: 'A4', orientation: 'portrait' });
      if (!result.started) {
        showFloatingToast({ severity: 'error', title: 'In hồ sơ', message: result.error || 'Không mở được trình in Android.' });
        return;
      }
      setCustomerPrintPreview(null);
      return;
    }
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      showFloatingToast({ severity: 'error', title: 'In hồ sơ', message: 'Trình duyệt đã chặn cửa sổ in.' });
      return;
    }
    printWindow.document.open(); printWindow.document.write(customerPrintPreview.html); printWindow.document.close();
    printWindow.focus(); printWindow.print(); setCustomerPrintPreview(null);
  };

  const pendingEditUpdatesCount = customerReminders.filter(
    (r) => Boolean(r.googleEventId) && r.syncStatus !== 'synced'
  ).length;
  const newUnsyncedCount = customerReminders.filter(
    (r) => !r.googleEventId && r.syncStatus !== 'synced'
  ).length;

  return (
    <div className="space-y-5">
      <style>{'@media print { body * { visibility: hidden !important; } .customer-detail-print-surface, .customer-detail-print-surface * { visibility: visible !important; } .customer-detail-print-surface { position: absolute !important; inset: 0 !important; overflow: visible !important; background: white !important; padding: 0 !important; } .customer-detail-print-surface > div { min-height: 0 !important; max-width: none !important; box-shadow: none !important; border: 0 !important; } .customer-detail-print-surface button { display: none !important; } }'} </style>
      <div className="app-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <Icon3D name="customers" size={48} />
          <div>
            <h2 className="text-lg font-extrabold">Khách hàng tự động lưu ({customers.length})</h2>
            <p className="text-xs app-text-muted mt-0.5">
              Bấm Zalo để mở thẳng cuộc trò chuyện, bấm Lịch để xem &amp; đồng bộ ngày giao máy, bảo hành lên Google Lịch.
            </p>
          </div>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[300px]">
          <div className="flex items-center gap-2">
            <Icon3D name="search" size={36} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, SĐT, máy..."
              className="w-full min-h-[44px] px-4 text-sm app-input"
            />
          </div>
          <div className="flex items-center justify-end gap-1.5" role="group" aria-label="Số cột danh sách khách hàng">
            <span className="mr-1 text-[11px] font-semibold app-text-muted">Bố cục:</span>
            {([1, 2, 3] as const).map((columns) => (
              <button
                key={columns}
                type="button"
                aria-pressed={customerColumns === columns}
                onClick={() => setCustomerColumns(columns)}
                className={`min-h-[32px] min-w-[54px] rounded-lg border px-2 text-[11px] font-extrabold transition-colors ${customerColumns === columns ? 'border-violet-500 bg-violet-500 text-white shadow-md' : 'border-white/50 bg-white/35 app-text-muted'}`}
              >
                {columns} cột
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="app-card p-12 text-center space-y-2">
          <Icon3D name="customers" size={48} />
          <p className="text-sm app-text-muted">Chưa có khách hàng khớp tìm kiếm.</p>
        </div>
      ) : (
        <div
          className="customers-card-grid grid w-full min-w-0"
          style={{ gridTemplateColumns: `repeat(${customerColumns}, minmax(0, 1fr))` }}
        >
          {filtered.map((customer) => {
            const matchingForCard = calendarReminders.filter((r) => doesRecordBelongToCustomer(r, customer, customers));
            const allSynced = matchingForCard.length > 0 && matchingForCard.every((r) => r.syncStatus === 'synced');
            const matchingOrders = orders.filter((o) => doesRecordBelongToCustomer(o, customer, customers));
            const sortedOrders = [...matchingOrders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            const latestOrder = sortedOrders[0];
            const currentDebt = matchingOrders.length ? matchingOrders.reduce((sum, order) => sum + Math.max(0, order.remainingAmount || 0), 0) : Math.max(0, customer.totalDebt || 0);
            const callCustomer = () => {
              const digits = (customer.phone || '').replace(/[^\d]/g, '');
              if (digits.length < 8) {
                const msg = 'Khách ' + customer.name + ' chưa có số điện thoại hợp lệ.';
                onSpeakAction(msg);
                showFloatingToast({ severity: 'warning', title: 'Thiếu số điện thoại', message: msg });
                return;
              }
              onSpeakAction('Đang gọi ' + customer.name);
              void nativeCallPhone(customer.phone, customer.name);
            };
            const zaloCustomer = () => { onSpeakAction('Đang mở Zalo của ' + customer.name); nativeOpenZalo(customer.phone); };
            const productName = (latestOrder && latestOrder.productName) || customer.lastProduct || 'Chưa có thông tin máy';
            const imageClass = customerColumns === 1 ? 'h-[116px] w-[116px] shrink-0' : customerColumns === 2 ? 'aspect-[4/3] w-full' : 'aspect-[4/3] w-full max-h-[92px]';
            const image = (
              <div className={imageClass + ' overflow-hidden rounded-xl border border-white/70 bg-gradient-to-br from-blue-500 to-violet-500 flex items-center justify-center'}>
                {latestOrder && latestOrder.productImage ? <img src={latestOrder.productImage} alt={productName} className="h-full w-full object-cover" /> : <Icon3D name="inventory" size={customerColumns === 3 ? 28 : 36} />}
              </div>
            );
            return (
              <div
                key={customer.id}
                role="button"
                tabIndex={0}
                onClickCapture={(event) => {
                  if (!customerHoldTriggeredRef.current) return;
                  customerHoldTriggeredRef.current = false;
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('button, a, input, textarea, select')) return;
                  setSelectedCustomerId(customer.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedCustomerId(customer.id); }
                }}
                onPointerDown={(event) => startCustomerHold(event, customer.id)}
                onPointerMove={moveCustomerHold}
                onPointerUp={clearCustomerHold}
                onPointerCancel={clearCustomerHold}
                onPointerLeave={clearCustomerHold}
                onContextMenu={(event) => event.preventDefault()}
                className={'app-card app-card-interactive min-w-0 w-full overflow-hidden border select-none touch-pan-y ' + (customerColumns === 1 ? 'p-3 sm:p-4 space-y-3' : customerColumns === 2 ? 'p-2 space-y-2' : 'p-1.5 space-y-1.5') + ' ' + (currentDebt > 0 ? 'border-red-500/70 ring-1 ring-red-400/25' : 'border-blue-300/70 ring-1 ring-violet-300/25')}
                style={{ minWidth: 0, overflow: 'hidden' }}
              >
                {heldCustomerId === customer.id && (
                  <div data-customer-quick-actions="true" className="rounded-xl border border-purple-400/50 bg-purple-500/10 p-1.5 space-y-1.5 select-none" onClick={(event) => event.stopPropagation()} onPointerDown={(event) => { event.stopPropagation(); customerHoldTriggeredRef.current = false; }}>
                    <p className="truncate px-1 text-[10px] font-extrabold">THAO TÁC · {customer.name}</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {onUpdateCustomer && <button type="button" onClick={() => beginCustomerEdit(customer)} className="btn-glass-3d min-h-[30px] rounded-lg px-2 text-[11px] font-extrabold">✏️ Sửa</button>}
                      {onDeleteCustomer && <button type="button" onClick={() => { setHeldCustomerId(null); setConfirmDeleteCustomerId(customer.id); }} className="min-h-[30px] rounded-lg bg-rose-500 px-2 text-[11px] font-extrabold text-white">🗑️ Xóa</button>}
                      <button type="button" onClick={() => setHeldCustomerId(null)} className="btn-glass-secondary min-h-[30px] rounded-lg px-2 text-[11px] font-bold">Đóng</button>
                    </div>
                  </div>
                )}
                {customerColumns === 1 ? (
                  <>
                    <div className="flex min-w-0 items-start gap-3">
                      {image}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex min-w-0 items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="truncate text-base font-extrabold">{customer.name}</h3>
                            <p className="truncate text-xs font-mono tabular-nums app-text-muted">{customer.phone || 'Chưa có SĐT'}</p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-[10px] app-text-muted">Tổng mua</p>
                            <p className="whitespace-nowrap text-sm font-extrabold font-mono tabular-nums">{formatVND(customer.totalSpent)}</p>
                          </div>
                        </div>
                        {currentDebt > 0 && <div className="inline-flex max-w-full items-center gap-1 rounded-full border border-red-400/40 bg-red-500/10 px-2 py-1 text-[11px] font-extrabold text-red-700 dark:text-red-300">Còn nợ {formatVND(currentDebt)}</div>}
                        <p className="line-clamp-2 text-xs font-bold">{productName}</p>
                        <p className="truncate text-[11px] app-text-muted">Đơn gần nhất: #{(latestOrder && latestOrder.orderCode) || customer.lastOrderCode || '—'}</p>
                        {customer.address && <p className="line-clamp-2 text-[11px] app-text-muted">{customer.address}</p>}
                      </div>
                    </div>

                  </>
                ) : customerColumns === 2 ? (
                  <>
                    <div className="flex min-w-0 items-center justify-between gap-1.5">
                      <h3 className="min-w-0 truncate text-sm font-extrabold">{customer.name}</h3>
                      {currentDebt > 0 && <span className="max-w-[44%] shrink-0 truncate rounded-full border border-red-400/40 bg-red-500/10 px-2 py-0.5 text-[10px] font-extrabold text-red-700 dark:text-red-300">Nợ {formatShortVND(currentDebt)}</span>}
                    </div>
                    {image}
                    <p className="truncate text-[11px] font-mono tabular-nums app-text-muted">{customer.phone || 'Chưa có SĐT'}</p>
                    <p className="line-clamp-2 min-h-[30px] text-xs font-bold">{productName}</p>
                    <div className="flex min-w-0 items-end justify-between gap-1">
                      <span className="text-[10px] app-text-muted">Tổng mua</span>
                      <strong className="whitespace-nowrap text-xs font-extrabold font-mono tabular-nums text-blue-700 dark:text-blue-300">{formatShortVND(customer.totalSpent)}</strong>
                    </div>

                  </>
                ) : (
                  <>
                    <div className="flex min-w-0 items-center gap-1">
                      <h3 className="min-w-0 flex-1 truncate text-[11px] font-extrabold leading-tight">{customer.name}</h3>
                      {currentDebt > 0 && <span className="max-w-[48%] shrink-0 truncate rounded-full border border-red-400/40 bg-red-500/10 px-1.5 py-0.5 text-[9px] font-extrabold text-red-700 dark:text-red-300">Nợ {formatShortVND(currentDebt)}</span>}
                    </div>
                    {image}
                    <div className="flex min-w-0 items-center justify-between gap-1">
                      <span className="text-[9px] app-text-muted">Tổng mua</span>
                      <strong className="whitespace-nowrap text-[10px] font-extrabold font-mono tabular-nums text-blue-700 dark:text-blue-300">{formatShortVND(customer.totalSpent)}</strong>
                    </div>

                  </>
                )}
                <div className="grid w-full min-w-0 grid-cols-5 gap-1 pt-1" onClick={(event) => event.stopPropagation()}>
                  <button type="button" title="Gọi" aria-label="Gọi khách hàng" disabled={!customer.phone} onClick={callCustomer} className="btn-glass-secondary flex min-w-0 min-h-[34px] w-full flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg px-0.5 text-[9px] font-bold disabled:opacity-40"><span aria-hidden="true">☎️</span>{customerColumns === 1 && <span>Gọi</span>}</button>
                  <button type="button" title="Zalo" aria-label="Mở Zalo" disabled={!customer.phone} onClick={zaloCustomer} className="btn-glass-3d flex min-w-0 min-h-[34px] w-full flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg px-0.5 text-[9px] font-bold disabled:opacity-40"><span aria-hidden="true">💬</span>{customerColumns === 1 && <span>Zalo</span>}</button>
                  <button type="button" title={customer.address ? 'Bản đồ' : 'Chưa có địa chỉ'} aria-label="Bản đồ" disabled={!customer.address} onClick={() => setMapTarget(customer)} className="btn-glass-secondary flex min-w-0 min-h-[34px] w-full flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg px-0.5 text-[9px] font-bold disabled:opacity-35"><span aria-hidden="true">📍</span>{customerColumns === 1 && <span>Bản đồ</span>}</button>
                  <button type="button" title={`Lịch giao máy và bảo hành: ${matchingForCard.length}${matchingForCard.length > 0 && !allSynced ? ' · Còn chờ đồng bộ' : ''}`} aria-label={`Lịch, ${matchingForCard.length} sự kiện${matchingForCard.length > 0 && !allSynced ? ', còn chờ đồng bộ' : ''}`} onClick={() => openCalendarModalForCustomer(customer)} className="btn-glass-secondary flex min-w-0 min-h-[34px] w-full flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg px-0.5 text-[9px] font-bold"><span aria-hidden="true">📅</span>{customerColumns === 1 && <span>Lịch{matchingForCard.length ? ` · ${matchingForCard.length}` : ''}{matchingForCard.length > 0 && !allSynced ? ' •' : ''}</span>}</button>
                  <button type="button" title="Bán thêm" aria-label="Bán thêm cho khách" onClick={() => onOrderForCustomer(customer)} className="btn-glass-secondary flex min-w-0 min-h-[34px] w-full flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg px-0.5 text-[9px] font-bold"><span aria-hidden="true">➕</span>{customerColumns === 1 && <span>Bán thêm</span>}</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedCustomerId && (() => {
        const customer = customers.find((item) => item.id === selectedCustomerId);
        if (!customer) return null;
        const matchingOrders = orders.filter((order) => doesRecordBelongToCustomer(order, customer, customers));
        const debt = matchingOrders.length ? matchingOrders.reduce((sum, order) => sum + Math.max(0, order.remainingAmount || 0), 0) : Math.max(0, customer.totalDebt || 0);
        const sortedCustomerOrders = [...matchingOrders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const latestOrder = sortedCustomerOrders[0];
        const debtOrder = sortedCustomerOrders.find((order) => (order.remainingAmount || 0) > 0);
        return createPortal(
          <div
            className="customer-detail-print-surface fixed inset-0 z-[2147482500] flex items-center justify-center bg-slate-950/60 backdrop-blur-md"
            style={{ paddingTop: 'max(10px, env(safe-area-inset-top))', paddingRight: '10px', paddingBottom: 'max(10px, env(safe-area-inset-bottom))', paddingLeft: '10px' }}
            role="dialog"
            aria-modal="true"
            aria-label="Hồ sơ khách hàng"
            onClick={(event) => { if (event.target === event.currentTarget) { setSelectedCustomerId(null); setConfirmDeleteCustomerId(null); setEditingCustomerId(null); } }}
            onTouchStart={(event) => event.stopPropagation()}
            onTouchMove={(event) => event.stopPropagation()}
            onTouchEnd={(event) => event.stopPropagation()}
            onTouchCancel={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onPointerMove={(event) => event.stopPropagation()}
            onPointerUp={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
          >
            <div className="vl-customer-detail-panel customer-detail-print-panel mx-auto flex w-full max-w-[680px] min-h-0 flex-col overflow-hidden rounded-[24px] border border-white/90 bg-gradient-to-br from-white via-blue-50 to-violet-100 text-slate-900 shadow-2xl" style={{ maxHeight: 'calc(100dvh - max(20px, env(safe-area-inset-top)) - max(20px, env(safe-area-inset-bottom)))' }}>
              <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/80 bg-white/65 px-4 py-2.5">
                <div className="min-w-0"><p className="text-[10px] font-bold tracking-wider text-slate-500">HỒ SƠ KHÁCH HÀNG</p><h2 className="truncate text-lg font-extrabold">{customer.name}</h2></div>
                <button type="button" aria-label="Đóng hồ sơ khách hàng" onClick={() => { setSelectedCustomerId(null); setConfirmDeleteCustomerId(null); setEditingCustomerId(null); }} className="btn-glass-secondary flex h-9 w-9 shrink-0 items-center justify-center rounded-full">✕</button>
              </header>
              <div className="vl-customer-detail-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2.5" style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}>
              {editingCustomerId === customer.id && (
                <form onSubmit={(event) => { event.preventDefault(); saveCustomerEdit(customer.id); }} className="mb-3 space-y-2 rounded-2xl border border-violet-300/70 bg-white/85 p-3 text-slate-900 shadow-sm">
                  <h3 className="text-sm font-extrabold">Sửa thông tin khách hàng</h3>
                  <label className="block text-[11px] font-bold">Tên khách hàng<input value={customerEditDraft.name} onChange={(event) => setCustomerEditDraft((prev) => ({ ...prev, name: event.target.value }))} className="app-input mt-1 min-h-[38px] w-full rounded-lg px-2 text-sm" required /></label>
                  <label className="block text-[11px] font-bold">Số điện thoại<input type="tel" value={customerEditDraft.phone} onChange={(event) => setCustomerEditDraft((prev) => ({ ...prev, phone: event.target.value }))} className="app-input mt-1 min-h-[38px] w-full rounded-lg px-2 text-sm" /></label>
                  <label className="block text-[11px] font-bold">Địa chỉ<textarea value={customerEditDraft.address} onChange={(event) => setCustomerEditDraft((prev) => ({ ...prev, address: event.target.value }))} className="app-input mt-1 min-h-[64px] w-full rounded-lg p-2 text-sm" /></label>
                  <div className="flex gap-2">
                    <button type="submit" className="btn-glass-3d min-h-[34px] flex-1 rounded-lg px-3 text-xs font-extrabold">Lưu thông tin</button>
                    <button type="button" onClick={() => setEditingCustomerId(null)} className="btn-glass-secondary min-h-[34px] rounded-lg px-3 text-xs font-bold">Hủy</button>
                  </div>
                </form>
              )}
              <div className={debt > 0 ? "rounded-[26px] border-2 border-red-500 bg-red-50 p-4" : "rounded-[26px] border-2 border-emerald-500 bg-emerald-50 p-4"}>
                <p className="font-mono text-sm">{customer.phone}</p>{customer.address && <p className="mt-2 text-sm">{customer.address}</p>}
                <p className="mt-3 text-xs text-slate-500">Tổng mua</p><p className="text-xl font-extrabold">{formatVND(customer.totalSpent)}</p>
                {debt > 0 && <p className="mt-2 text-lg font-extrabold text-red-700">CÔNG NỢ: {formatVND(debt)}</p>}
                <p className="mt-2 text-sm">{customer.orderCount} đơn hàng · Máy gần nhất: {latestOrder?.productName || customer.lastProduct || "Chưa có"}</p>
              </div>
              {latestOrder?.productImage && <img src={latestOrder.productImage} alt={latestOrder.productName} className="mx-auto mt-2.5 block w-full rounded-2xl border border-white bg-white/60 object-contain" style={{ height: 'clamp(112px, 18dvh, 190px)' }} />}
              <div className="mt-3 space-y-2">
                <h3 className="font-extrabold">Lịch sử đơn hàng</h3>
                {matchingOrders.map((order) => (
                  <div key={order.id} className="rounded-2xl border border-white bg-white/70 p-3">
                    <p className="font-bold">#{order.orderCode} · {order.productName}</p>
                    <p className="text-sm">{formatVND(order.totalPrice)} · Còn nợ {formatVND(order.remainingAmount)}</p>
                    {confirmDeleteOrderId === order.id ? (
                      <div className="mt-2 space-y-2 rounded-xl border border-red-300 bg-red-50 p-2" role="alertdialog" aria-modal="true" aria-label={`Xác nhận xóa đơn ${order.orderCode}`}>
                        <p className="break-words text-[11px] font-bold text-red-800">Xóa đơn <b>#{order.orderCode}</b> của <b>{customer.name}</b> · {order.productName}? Mã bản ghi: <code>{order.id}</code></p>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => { const deleted = onDeleteOrder?.(order.id); if (deleted === false) return; setConfirmDeleteOrderId(null); setHeldCustomerId(null); }} className="min-h-[32px] rounded-lg bg-red-600 px-3 text-[11px] font-extrabold text-white">Xác nhận xóa</button>
                          <button type="button" onClick={() => setConfirmDeleteOrderId(null)} className="btn-glass-secondary min-h-[32px] rounded-lg px-3 text-[11px] font-bold">Hủy</button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={() => { setSelectedCustomerId(null); onEditOrder?.(order); }} className="btn-glass-secondary rounded-xl px-3 py-2 text-xs">Sửa đơn</button>
                        <button type="button" onClick={() => { setSelectedCustomerId(null); onOrderForCustomer(customer); }} className="btn-glass-3d rounded-xl px-3 py-2 text-xs">Bán thêm</button>
                        {onDeleteOrder && <button type="button" onClick={() => setConfirmDeleteOrderId(order.id)} className="rounded-xl border border-red-400/60 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">Xóa đơn</button>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => void nativeCallPhone(customer.phone, customer.name)} className="btn-glass-secondary min-h-[44px] rounded-2xl">Gọi</button>
                <button type="button" onClick={() => void nativeOpenZalo(customer.phone)} className="btn-glass-3d min-h-[44px] rounded-2xl">Zalo</button>
                <button type="button" onClick={() => void handlePrintCustomerProfile()} className="btn-glass-secondary min-h-[44px] rounded-2xl">In hồ sơ</button>
                <button type="button" disabled={!debtOrder || !onEditOrder} onClick={() => { if (debtOrder) { setSelectedCustomerId(null); onEditOrder?.(debtOrder); } }} className="btn-glass-secondary min-h-[44px] rounded-2xl disabled:opacity-40">Thu nợ</button>
                <button type="button" disabled={!latestOrder || !onEditOrder} onClick={() => { if (latestOrder) { setSelectedCustomerId(null); onEditOrder?.(latestOrder); } }} className="btn-glass-secondary min-h-[44px] rounded-2xl disabled:opacity-40">Sửa đơn</button>
                <button type="button" onClick={() => { setSelectedCustomerId(null); setMapTarget(customer); }} className="btn-glass-secondary min-h-[44px] rounded-2xl">Maps</button>
                <button type="button" onClick={() => { setSelectedCustomerId(null); openCalendarModalForCustomer(customer); }} className="btn-glass-secondary min-h-[44px] rounded-2xl">Lịch Google</button>
                <button type="button" disabled={contactsSyncBusy || !customer.phone} onClick={() => void handleSyncCustomerToGoogleContacts(customer)} className="btn-glass-secondary min-h-[44px] rounded-2xl disabled:opacity-50">{contactsSyncBusy ? 'Đang đồng bộ...' : 'Google Danh bạ'}</button>
                <button type="button" onClick={() => onOrderForCustomer(customer)} className="btn-glass-3d min-h-[44px] rounded-2xl">Bán thêm</button>
                {contactsSyncFeedback && <p className="col-span-2 text-xs app-text-muted">{contactsSyncFeedback}</p>}
              </div>
              {onDeleteCustomer && (
                <div className="mt-3 border-t border-red-300/60 pt-3">
                  <button type="button" onClick={() => setConfirmDeleteCustomerId(customer.id)} className="min-h-[36px] w-full rounded-xl border border-red-500/50 bg-red-500/10 text-xs font-extrabold text-red-700 dark:text-red-300">Xóa hồ sơ khách hàng</button>
                </div>
              )}
              </div>
            </div>
          </div>,
          document.body
        );
      })()}
      {confirmDeleteCustomerId && (() => {
        const targetCustomer = customers.find((item) => item.id === confirmDeleteCustomerId);
        if (!targetCustomer) return null;
        return createPortal(
          <div className="fixed inset-0 z-[2147483600] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setConfirmDeleteCustomerId(null); }} onPointerDown={(event) => event.stopPropagation()}>
            <section role="alertdialog" aria-modal="true" aria-labelledby="customer-delete-title" className="w-full max-w-sm rounded-2xl border border-white/80 bg-gradient-to-br from-white via-blue-50 to-violet-100 p-4 text-slate-900 shadow-2xl">
              <h2 id="customer-delete-title" className="text-base font-black">Xác nhận xóa khách hàng?</h2>
              <p className="mt-2 text-sm font-bold">{targetCustomer.name}</p>
              <p className="mt-1 text-xs text-slate-600">{targetCustomer.phone || 'Chưa có số điện thoại'}</p>
              <p className="mt-1 break-all text-[10px] text-slate-500">Mã bản ghi: {targetCustomer.id}</p>
              <p className="mt-3 text-xs text-red-700">Hồ sơ khách sẽ bị xóa. Lịch sử các đơn hàng đã tạo vẫn được giữ nguyên.</p>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setConfirmDeleteCustomerId(null)} className="btn-glass-secondary min-h-[36px] rounded-lg px-3 text-[11px] font-bold">Hủy</button>
                <button type="button" onClick={() => { const deleted = onDeleteCustomer?.(targetCustomer); if (deleted === false) return; if (selectedCustomerId === targetCustomer.id) setSelectedCustomerId(null); setEditingCustomerId(null); setHeldCustomerId(null); setConfirmDeleteCustomerId(null); }} className="btn-glass-danger min-h-[36px] rounded-lg px-3 text-[11px] font-black">Xác nhận xóa</button>
              </div>
            </section>
          </div>,
          document.body
        );
      })()}
      <OsmMapModal
        isOpen={Boolean(mapTarget)}
        destinationAddress={mapTarget?.address || ''}
        destinationLabel={mapTarget?.name || 'Khách hàng'}
        customerPhone={mapTarget?.phone}
        shopAddress={shopAddress}
        shopLat={shopLat}
        shopLon={shopLon}
        shopAddressConfigured={shopAddressConfigured}
        onOpenShopSettings={() => {
          setMapTarget(null);
          onOpenShopSettings?.();
        }}
        onClose={() => setMapTarget(null)}
        onSpeakAction={onSpeakAction}
      />

      {calendarTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] bg-slate-950/65 backdrop-blur-lg flex items-end sm:items-center justify-center p-3 pt-[max(12px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))] sm:p-5"
            onClick={() => setCalendarTarget(null)}
          >
            <div
              className="app-card max-w-lg w-full max-h-[88vh] min-h-[70dvh] flex flex-col overflow-hidden shadow-2xl bg-slate-50/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100 border border-white/70 dark:border-slate-600/70 backdrop-blur-2xl"
              style={{ height: '78dvh', minHeight: 'min(70dvh, calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 24px))', maxHeight: 'calc(100dvh - max(20px, env(safe-area-inset-top)) - max(20px, env(safe-area-inset-bottom)))' }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="p-4 sm:p-5 border-b border-slate-300 dark:border-slate-700 flex items-start justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <Icon3D name="calendar" size={36} />
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold truncate">
                      Lịch Giao Máy &amp; Bảo Hành
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 truncate">
                      {calendarTarget.name} · {calendarTarget.phone}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCalendarTarget(null)}
                  className="btn-glass-secondary min-h-[36px] px-3 text-xs font-bold cursor-pointer shrink-0"
                >
                  Đóng
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 min-h-0 overscroll-contain">
                {/* Google Connection & Sync Controls */}
                <div className="app-card-muted p-3.5 space-y-3 bg-white/90 dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 shadow-sm">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-bold">
                      {hasGoogleAccessToken
                        ? `Google Lịch: ${googleProfile?.email || 'Đã kết nối'}`
                        : googleProfile
                          ? `Phiên Google (${googleProfile.email}) cần cấp lại quyền đồng bộ`
                          : 'Chưa đăng nhập Google Lịch'}
                    </span>
                    <span
                      className={`font-extrabold ${
                        customerReminders.length > 0 &&
                        customerReminders.every((r) => r.syncStatus === 'synced')
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {customerReminders.filter((r) => r.syncStatus === 'synced').length}/
                      {customerReminders.length} đã đồng bộ
                    </span>
                  </div>

                  {!hasGoogleAccessToken ? (
                    <button
                      type="button"
                      disabled={syncBusy}
                      onClick={handleSignInAndSyncClick}
                      className="w-full min-h-[44px] px-4 rounded-xl bg-white text-[#1f1f1f] border border-[#747775] hover:bg-slate-50 active:scale-[0.99] transition-all flex items-center justify-center gap-2.5 text-sm font-bold shadow-sm cursor-pointer disabled:opacity-60"
                    >
                      <GoogleLogoSvg />
                      <span>
                        {syncBusy
                          ? 'Đang đăng nhập & đồng bộ...'
                          : 'Đăng nhập Google & Đồng bộ lịch ngay'}
                      </span>
                    </button>
                  ) : (
                    customerReminders.some((r) => r.syncStatus !== 'synced') && (
                      <button
                        type="button"
                        disabled={syncBusy}
                        onClick={() => handleSyncAllClick(false)}
                        className="btn-glass-3d w-full min-h-[42px] px-4 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        <Icon3D name="calendar" size={28} />
                        <span>
                          {syncBusy
                            ? 'Đang đồng bộ lên Google Lịch...'
                            : newUnsyncedCount > 0
                              ? `Đồng bộ ${newUnsyncedCount} sự kiện lên Google Lịch`
                              : 'Kiểm tra & đồng bộ Google Lịch'}
                        </span>
                      </button>
                    )
                  )}

                  {(confirmPatchPending || pendingEditUpdatesCount > 0) && hasGoogleAccessToken && (
                    <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/50 space-y-2 text-xs">
                      <p className="font-bold text-amber-950 dark:text-amber-100">
                        Có {pendingEditUpdatesCount} sự kiện đã đồng bộ trước đó vừa thay đổi ngày hoặc thông tin khi sửa đơn. Anh có muốn cập nhật lại trên Google Lịch không?
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={syncBusy}
                          onClick={() => handleSyncAllClick(true)}
                          className="btn-glass-3d min-h-[36px] px-3 text-xs font-extrabold cursor-pointer"
                        >
                          Xác nhận cập nhật Google Lịch
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmPatchPending(false)}
                          className="btn-glass-secondary min-h-[36px] px-3 text-xs font-bold cursor-pointer"
                        >
                          Để sau
                        </button>
                      </div>
                    </div>
                  )}

                  {syncFeedback && (
                    <p className="text-xs font-bold text-purple-800 dark:text-purple-200 leading-relaxed">
                      {syncFeedback}
                    </p>
                  )}
                </div>

                {/* Reminders List */}
                {customerReminders.length === 0 ? (
                  <div className="app-card-muted p-6 text-center space-y-3 bg-white/90 dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 shadow-sm">
                    <p className="text-base font-extrabold text-slate-900 dark:text-slate-100">Chưa có lịch hẹn nào cho khách này</p>
                    <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                      Khi anh tạo hoặc cập nhật đơn hàng, lịch ngày giao máy và ngày bảo hành sẽ tự động được lưu tại đây.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {customerReminders.map((rem) => {
                      const isWarranty = rem.type === 'warranty';
                      const prefillUrl = rem.googleEventUrl || buildGoogleCalendarPrefillUrl(rem);
                      return (
                        <div key={rem.id} className="app-card-muted p-4 space-y-3 bg-white/90 dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 shadow-sm">
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2 text-sm font-extrabold">
                                <span
                                  className={
                                    isWarranty
                                      ? 'text-purple-700 dark:text-purple-300'
                                      : 'text-sky-700 dark:text-sky-300'
                                  }
                                >
                                  {isWarranty ? '🛡️ Ngày bảo hành' : '🚚 Ngày giao máy'}
                                </span>
                                <span className="text-xs text-slate-600 dark:text-slate-300 font-mono">#{rem.orderCode}</span>
                              </div>
                              <p className="text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">{rem.productName}</p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-base font-mono font-extrabold text-purple-800 dark:text-purple-200">
                                {rem.targetDateDisplay}
                              </p>
                              <p
                                className={`text-xs font-bold ${
                                  rem.syncStatus === 'synced'
                                    ? 'text-emerald-700 dark:text-emerald-300'
                                    : rem.syncStatus === 'error'
                                      ? 'text-rose-600 dark:text-rose-300'
                                      : 'text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {rem.syncStatus === 'synced'
                                  ? 'Đã đồng bộ Google Lịch ✓'
                                  : rem.syncStatus === 'error'
                                    ? 'Lỗi đồng bộ'
                                    : 'Đã lưu · Chờ đồng bộ'}
                              </p>
                            </div>
                          </div>

                          {rem.lastError && rem.syncStatus !== 'synced' && (
                            <p className="text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                              {rem.lastError}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {rem.syncStatus !== 'synced' && hasGoogleAccessToken && (
                              <button
                                type="button"
                                disabled={syncBusy}
                                onClick={async () => {
                                  setSyncBusy(true);
                                  try {
                                    const res = await onSyncSingleReminder(
                                      rem,
                                      Boolean(rem.googleEventId)
                                    );
                                    setSyncFeedback(res.message);
                                    if (res.ok) onSpeakAction(res.message);
                                  } finally {
                                    setSyncBusy(false);
                                  }
                                }}
                                className="btn-glass-3d min-h-[36px] px-3 text-xs font-extrabold cursor-pointer disabled:opacity-60"
                              >
                                {rem.googleEventId ? 'Cập nhật Google Lịch' : 'Đồng bộ ngay'}
                              </button>
                            )}

                            <a
                              href={prefillUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-glass-secondary min-h-[36px] px-3 text-xs font-bold inline-flex items-center gap-1.5"
                            >
                              <Icon3D name="calendar" size={28} />
                              <span>
                                {rem.syncStatus === 'synced'
                                  ? 'Xem trên Google Lịch'
                                  : 'Mở nhanh Google Lịch'}
                              </span>
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Helpful prompt if customer has an order missing warranty */}
                {customerOrdersWithoutWarranty.length > 0 && onEditOrder && (
                  <div className="app-card-muted p-3.5 space-y-2 border border-dashed border-purple-400/50">
                    <p className="text-xs font-bold">
                      Đơn chưa điền ngày/thời hạn bảo hành:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {customerOrdersWithoutWarranty.map((ord) => (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => {
                            setCalendarTarget(null);
                            onEditOrder(ord);
                          }}
                          className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                        >
                          Sửa #{ord.orderCode} để thêm bảo hành
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
      {customerPrintPreview && (
        <div className="fixed inset-0 z-[90] flex flex-col bg-slate-950/80 p-3 sm:p-5" role="dialog" aria-modal="true" aria-label="Xem trước hồ sơ khách hàng">
          <div className="mx-auto flex h-full w-full max-w-4xl min-h-0 flex-col overflow-hidden rounded-2xl border border-white/30 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <div className="min-w-0"><p className="text-sm font-extrabold text-slate-900">Xem trước hồ sơ khách hàng</p><p className="truncate text-[11px] text-slate-500">{customerPrintPreview.title}</p></div>
              <button type="button" onClick={() => setCustomerPrintPreview(null)} className="btn-glass-secondary min-h-[38px] rounded-xl px-3 text-xs font-bold">Đóng</button>
            </div>
            <iframe title="Bản xem trước hồ sơ khách hàng" srcDoc={customerPrintPreview.html} className="min-h-0 flex-1 w-full bg-white" />
            <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 bg-white p-3">
              <button type="button" onClick={() => setCustomerPrintPreview(null)} className="btn-glass-secondary min-h-[42px] rounded-xl px-4 text-sm font-bold">Quay lại</button>
              <button type="button" onClick={() => void confirmPrintCustomerProfile()} className="btn-glass-3d min-h-[42px] rounded-xl px-5 text-sm font-extrabold">In hồ sơ</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
