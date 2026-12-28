import { InvoiceTemplateId, Order, SavedWifiPrinter } from '../types/app';
import {
  getBridge,
  isNativeAndroid,
  nativeGetBluetoothStatus,
  nativeRequestEnableBluetooth,
} from './capacitorBridge';
import { formatVND } from './format';

export type { InvoiceTemplateId };

export const SAVED_BT_PRINTER_KEY = 'vl_saved_bt_printer';
export const SAVED_WIFI_PRINTER_KEY = 'vl_saved_wifi_printer_v1';
export const INVOICE_TEMPLATE_STORAGE_KEY = 'vl_invoice_template_v1';
export const INVOICE_FIELDS_STORAGE_KEY = 'vl_invoice_fields_v1';
export const CUSTOM_INVOICE_LAYOUTS_KEY = 'vl_custom_invoice_layouts_v1';

export type PrintPaperSize = '58mm' | '80mm' | '110mm' | 'A4' | 'A5' | '100x150mm' | 'custom';

export interface PrintFieldsSelection {
  showWarranty: boolean;
  showMachinePrice: boolean;
  showDeposit: boolean;
  showRemaining: boolean;
  showSalesHeader: boolean;
  showFragileNotice: boolean;
}

export const DEFAULT_PRINT_FIELDS: PrintFieldsSelection = {
  showWarranty: true,
  showMachinePrice: true,
  showDeposit: true,
  showRemaining: true,
  showSalesHeader: true,
  showFragileNotice: true,
};

export function getSavedPrintFields(): PrintFieldsSelection {
  try {
    const raw = localStorage.getItem(INVOICE_FIELDS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINT_FIELDS };
    const parsed = JSON.parse(raw) as Partial<PrintFieldsSelection>;
    return {
      showWarranty: parsed.showWarranty !== false,
      showMachinePrice: parsed.showMachinePrice !== false,
      showDeposit: parsed.showDeposit !== false,
      showRemaining: parsed.showRemaining !== false,
      showSalesHeader: parsed.showSalesHeader !== false,
      showFragileNotice: parsed.showFragileNotice !== false,
    };
  } catch {
    return { ...DEFAULT_PRINT_FIELDS };
  }
}

export function savePrintFields(fields: PrintFieldsSelection): void {
  try {
    localStorage.setItem(INVOICE_FIELDS_STORAGE_KEY, JSON.stringify(fields));
  } catch {
    // Ignore storage unavailability
  }
}

export interface InvoiceTemplateMeta {
  id: InvoiceTemplateId;
  name: string;
  shortLabel: string;
  description: string;
  accentHex: string;
  paperBadge: 'A4' | 'A5' | 'K80' | 'K58' | 'K110' | '100x150mm';
  category: 'Phổ thông' | 'Nhiệt K58/K80' | 'Vận chuyển & Cọc' | 'Doanh nghiệp & VIP';
  headingText: string;
}

export const INVOICE_TEMPLATES: InvoiceTemplateMeta[] = [
  {
    id: 'standard',
    name: 'Mẫu 1 · Chuẩn Vĩ Lương',
    shortLabel: 'Chuẩn Vĩ Lương',
    description: 'Bố cục hiện đại quen thuộc, rõ nét, chữ ký góc phải',
    accentHex: '#7c3aed',
    paperBadge: 'A4',
    category: 'Phổ thông',
    headingText: 'PHIẾU BÁN HÀNG — VĨ LƯƠNG BUSINESS',
  },
  {
    id: 'classic_table',
    name: 'Mẫu 2 · Bảng Đóng Khung',
    shortLabel: 'Bảng Đóng Khung',
    description: 'Bảng kẻ ô trang trọng, 2 cột chữ ký Khách & Người bán',
    accentHex: '#1d4ed8',
    paperBadge: 'A4',
    category: 'Phổ thông',
    headingText: 'HÓA ĐƠN BÁN HÀNG',
  },
  {
    id: 'thermal_k80',
    name: 'Mẫu 3 · Bill Khổ Nhiệt K80',
    shortLabel: 'Bill Nhiệt K80',
    description: 'Biên nhận thu gọn nét đứt, tối ưu in nhanh khổ 80mm',
    accentHex: '#0f172a',
    paperBadge: 'K80',
    category: 'Nhiệt K58/K80',
    headingText: 'BIÊN NHẬN BÁN HÀNG K80',
  },
  {
    id: 'warranty_handover',
    name: 'Mẫu 4 · Bàn Giao & Bảo Hành',
    shortLabel: 'Phiếu Bảo Hành',
    description: 'Nhấn mạnh thông số máy, bảo hành & điều khoản kiểm tra',
    accentHex: '#0d9488',
    paperBadge: 'A4',
    category: 'Phổ thông',
    headingText: 'PHIẾU BÀN GIAO & BẢO HÀNH MÁY',
  },
  {
    id: 'minimal_vip',
    name: 'Mẫu 5 · Tối Giản VIP',
    shortLabel: 'Tối Giản VIP',
    description: 'Phong cách studio sang trọng, chia 2 cột thanh lịch',
    accentHex: '#be185d',
    paperBadge: 'A4',
    category: 'Doanh nghiệp & VIP',
    headingText: 'PHIẾU XÁC NHẬN ĐƠN HÀNG VIP',
  },
  {
    id: 'thermal_k58',
    name: 'Mẫu 6 · Bill Nhiệt Mini K58',
    shortLabel: 'Bill Mini K58',
    description: 'Siêu gọn 32 ký tự/dòng cho máy in cầm tay K58',
    accentHex: '#334155',
    paperBadge: 'K58',
    category: 'Nhiệt K58/K80',
    headingText: 'BIÊN NHẬN MINI K58',
  },
  {
    id: 'thermal_k58_bold',
    name: 'Mẫu 21 · K58 Chữ Đậm Rõ',
    shortLabel: 'K58 Đậm Rõ',
    description: 'Chữ đậm, cỡ dễ đọc, tối ưu bill nhiệt 58mm',
    accentHex: '#111827',
    paperBadge: 'K58',
    category: 'Nhiệt K58/K80',
    headingText: 'PHIẾU BÁN HÀNG K58',
  },
  {
    id: 'thermal_k58_photo',
    name: 'Mẫu 22 · K58 Có Hình Máy',
    shortLabel: 'K58 Có Hình',
    description: 'Bill 58mm chữ đậm, kèm ảnh máy thu nhỏ',
    accentHex: '#1d4ed8',
    paperBadge: 'K58',
    category: 'Nhiệt K58/K80',
    headingText: 'PHIẾU MÁY K58',
  },
  {
    id: 'thermal_k110_photo',
    name: 'Mẫu 23 · K110 Hình Máy Lớn',
    shortLabel: '110mm Có Hình',
    description: 'Phiếu rộng 110mm, ảnh máy lớn và thông tin đầy đủ',
    accentHex: '#0f766e',
    paperBadge: 'K110',
    category: 'Nhiệt K58/K80',
    headingText: 'PHIẾU BÀN GIAO MÁY',
  },
  {
    id: 'corporate_vat',
    name: 'Mẫu 7 · Doanh Nghiệp / Chứng Từ',
    shortLabel: 'Doanh Nghiệp VAT',
    description: 'Bố cục hành chính chuẩn kế toán, cột mã & thành tiền rõ ràng',
    accentHex: '#1e3a8a',
    paperBadge: 'A4',
    category: 'Doanh nghiệp & VIP',
    headingText: 'CHỨNG TỪ GIAO DỊCH BÁN MÁY',
  },
  {
    id: 'a5_compact',
    name: 'Mẫu 8 · Phiếu A5 Nửa Tờ',
    shortLabel: 'Phiếu A5 Gọn',
    description: 'Khổ A5 tiết kiệm giấy, đầy đủ mục khách hàng & thanh toán',
    accentHex: '#0369a1',
    paperBadge: 'A5',
    category: 'Phổ thông',
    headingText: 'PHIẾU XUẤT BÁN HÀNG (KHỔ A5)',
  },
  {
    id: 'shipping_cod_label',
    name: 'Mẫu 9 · Tem Giao Hàng COD',
    shortLabel: 'Tem Giao COD',
    description: 'Nhãn dán kiện hàng 100x150mm, tô đậm tên, SĐT & tiền thu hộ',
    accentHex: '#b45309',
    paperBadge: '100x150mm',
    category: 'Vận chuyển & Cọc',
    headingText: 'PHIẾU GỬI HÀNG & THU HỘ COD',
  },
  {
    id: 'deposit_receipt',
    name: 'Mẫu 10 · Biên Nhận Đặt Cọc',
    shortLabel: 'Biên Nhận Cọc',
    description: 'Tập trung xác nhận số tiền đã đặt cọc và hẹn ngày giao máy',
    accentHex: '#047857',
    paperBadge: 'A5',
    category: 'Vận chuyển & Cọc',
    headingText: 'BIÊN NHẬN ĐẶT CỌC GIỮ MÁY',
  },
  {
    id: 'installment_ledger',
    name: 'Mẫu 11 · Sổ Công Nợ & Trả Góp',
    shortLabel: 'Công Nợ / Góp',
    description: 'Bảng theo dõi tổng tiền, đã thanh toán & dư nợ còn phải thu',
    accentHex: '#c2410c',
    paperBadge: 'A4',
    category: 'Vận chuyển & Cọc',
    headingText: 'PHIẾU ĐỐI SOÁT CÔNG NỢ ĐƠN HÀNG',
  },
  {
    id: 'tech_service_ticket',
    name: 'Mẫu 12 · Phiếu Kỹ Thuật & Bảo Trì',
    shortLabel: 'Kỹ Thuật / Sửa',
    description: 'Ghi chú tình trạng vận hành, kiểm tra phụ kiện & thời hạn BH',
    accentHex: '#4338ca',
    paperBadge: 'A5',
    category: 'Phổ thông',
    headingText: 'PHIẾU BÀN GIAO KỸ THUẬT & BẢO TRÌ',
  },
  {
    id: 'showroom_luxury',
    name: 'Mẫu 13 · Showroom Sang Trọng',
    shortLabel: 'Showroom Gold',
    description: 'Viền vàng đồng cổ điển kết hợp xanh than đẳng cấp',
    accentHex: '#92400e',
    paperBadge: 'A4',
    category: 'Doanh nghiệp & VIP',
    headingText: 'GIẤY CHỨNG NHẬN BÀN GIAO THIẾT BỊ',
  },
  {
    id: 'modern_gradient',
    name: 'Mẫu 14 · Hiện Đại Sapphire',
    shortLabel: 'Hiện Đại 3D',
    description: 'Header chuyển sắc xanh lam tím hiện đại, nổi bật con số',
    accentHex: '#2563eb',
    paperBadge: 'A4',
    category: 'Phổ thông',
    headingText: 'PHIẾU ĐƠN HÀNG ĐIỆN TỬ',
  },
  {
    id: 'factory_wholesale',
    name: 'Mẫu 15 · Xuất Xưởng Giá Sỉ',
    shortLabel: 'Xuất Xưởng Sỉ',
    description: 'Dành cho đơn giao xưởng, liệt kê rõ quy cách & vận chuyển',
    accentHex: '#374151',
    paperBadge: 'A4',
    category: 'Doanh nghiệp & VIP',
    headingText: 'PHIẾU XUẤT KHO XƯỞNG MÁY MAY',
  },
  {
    id: 'qr_banking_focus',
    name: 'Mẫu 16 · Chuyển Khoản Ngân Hàng',
    shortLabel: 'Nổi Bật STK',
    description: 'Phóng to khung tài khoản ngân hàng giúp khách chuyển khoản nhanh',
    accentHex: '#0284c7',
    paperBadge: 'A5',
    category: 'Vận chuyển & Cọc',
    headingText: 'PHIẾU THANH TOÁN CHUYỂN KHOẢN',
  },
  {
    id: 'two_copy_carbon',
    name: 'Mẫu 17 · Hóa Đơn 2 Liên (Giao / Lưu)',
    shortLabel: 'Hóa Đơn 2 Liên',
    description: 'Chia rõ Liên 1 giao khách & Liên 2 cửa hàng lưu trên 1 trang',
    accentHex: '#7c2d12',
    paperBadge: 'A4',
    category: 'Phổ thông',
    headingText: 'PHIẾU BÁN HÀNG 2 LIÊN',
  },
  {
    id: 'dark_monochrome',
    name: 'Mẫu 18 · Đen Trắng Tương Phản Cao',
    shortLabel: 'Đen Trắng Đậm',
    description: 'Nét in đen đậm siêu rõ cho mọi máy in laser & nhiệt',
    accentHex: '#111827',
    paperBadge: 'A4',
    category: 'Nhiệt K58/K80',
    headingText: 'HÓA ĐƠN BÁN HÀNG ĐẬM NÉT',
  },
  {
    id: 'gift_vip_care',
    name: 'Mẫu 19 · Tri Ân Khách Thân Thiết',
    shortLabel: 'Tri Ân VIP',
    description: 'Kèm lời cảm ơn trang trọng & ưu đãi hỗ trợ kỹ thuật dài hạn',
    accentHex: '#9f1239',
    paperBadge: 'A4',
    category: 'Doanh nghiệp & VIP',
    headingText: 'PHIẾU TRI ÂN & BẢO HÀNH KHÁCH VIP',
  },
  {
    id: 'bilingual_en_vi',
    name: 'Mẫu 20 · Song Ngữ Việt - Anh',
    shortLabel: 'Việt - Anh',
    description: 'Bilingual Sales Invoice (VI/EN) cho khách hàng & đối tác quốc tế',
    accentHex: '#0f766e',
    paperBadge: 'A4',
    category: 'Doanh nghiệp & VIP',
    headingText: 'HÓA ĐƠN BÁN HÀNG / SALES INVOICE',
  },
];

export function getSavedInvoiceTemplateId(fallback?: InvoiceTemplateId): InvoiceTemplateId {
  try {
    const raw = localStorage.getItem(INVOICE_TEMPLATE_STORAGE_KEY) as InvoiceTemplateId | null;
    if (raw && INVOICE_TEMPLATES.some((t) => t.id === raw)) {
      return raw;
    }
  } catch {
    // Ignore storage unavailability
  }
  if (fallback && INVOICE_TEMPLATES.some((t) => t.id === fallback)) {
    return fallback;
  }
  return 'standard';
}

export function saveInvoiceTemplateId(templateId: InvoiceTemplateId): void {
  try {
    localStorage.setItem(INVOICE_TEMPLATE_STORAGE_KEY, templateId);
  } catch {
    // Ignore storage unavailability
  }
}

export interface SavedBluetoothPrinter {
  id: string;
  name: string;
  address: string;
  source: 'capacitor' | 'web_bluetooth';
  signal?: number;
  paired?: boolean;
  connectedAt: string;
}

export function getSavedWifiPrinter(): SavedWifiPrinter | null {
  try {
    const raw = localStorage.getItem(SAVED_WIFI_PRINTER_KEY);
    return raw ? (JSON.parse(raw) as SavedWifiPrinter) : null;
  } catch {
    return null;
  }
}

export function saveWifiPrinter(printer: SavedWifiPrinter): void {
  try {
    localStorage.setItem(SAVED_WIFI_PRINTER_KEY, JSON.stringify(printer));
  } catch {
    // Ignore storage error
  }
}

export function clearSavedWifiPrinter(): void {
  try {
    localStorage.removeItem(SAVED_WIFI_PRINTER_KEY);
  } catch {
    // Ignore storage error
  }
}

export interface PrintOptionsConfig {
  paperSize: PrintPaperSize;
  customWidthMm: number;
  copies: 1 | 2;
  includeImage: boolean;
  includeSignature: boolean;
  includeBankLogo: boolean;
  templateId?: InvoiceTemplateId;
  fields?: PrintFieldsSelection;
  /** Per-order alternate product photo; excluded from saved layout presets. */
  productImageOverride?: string;
}

export interface SavedInvoiceLayout {
  id: string;
  name: string;
  savedAt: string;
  options: PrintOptionsConfig;
}

export function getSavedInvoiceLayouts(): SavedInvoiceLayout[] {
  try {
    const raw = localStorage.getItem(CUSTOM_INVOICE_LAYOUTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SavedInvoiceLayout =>
      Boolean(item && typeof item.id === 'string' && typeof item.name === 'string' &&
        item.options && typeof item.options === 'object')
    ).slice(0, 30);
  } catch {
    return [];
  }
}

export function saveInvoiceLayout(layout: SavedInvoiceLayout): SavedInvoiceLayout[] {
  const layouts = getSavedInvoiceLayouts().filter((item) => item.id !== layout.id);
  const next = [layout, ...layouts].slice(0, 30);
  try {
    localStorage.setItem(CUSTOM_INVOICE_LAYOUTS_KEY, JSON.stringify(next));
  } catch {
    throw new Error('Không thể lưu mẫu riêng. Bộ nhớ ứng dụng có thể đã đầy.');
  }
  return next;
}

export function deleteInvoiceLayout(id: string): SavedInvoiceLayout[] {
  const next = getSavedInvoiceLayouts().filter((item) => item.id !== id);
  try { localStorage.setItem(CUSTOM_INVOICE_LAYOUTS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

export interface SavedInvoiceLayout {
  id: string;
  name: string;
  savedAt: string;
  options: PrintOptionsConfig;
}

export function getSavedInvoiceLayouts(): SavedInvoiceLayout[] {
  try {
    const raw = localStorage.getItem(CUSTOM_INVOICE_LAYOUTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SavedInvoiceLayout =>
      Boolean(item && typeof item.id === 'string' && typeof item.name === 'string' &&
        item.options && typeof item.options === 'object')
    ).slice(0, 30);
  } catch {
    return [];
  }
}

export function saveInvoiceLayout(layout: SavedInvoiceLayout): SavedInvoiceLayout[] {
  const layouts = getSavedInvoiceLayouts().filter((item) => item.id !== layout.id);
  const next = [layout, ...layouts].slice(0, 30);
  try {
    localStorage.setItem(CUSTOM_INVOICE_LAYOUTS_KEY, JSON.stringify(next));
  } catch {
    throw new Error('Không thể lưu mẫu riêng. Bộ nhớ ứng dụng có thể đã đầy.');
  }
  return next;
}

export function deleteInvoiceLayout(id: string): SavedInvoiceLayout[] {
  const next = getSavedInvoiceLayouts().filter((item) => item.id !== id);
  try {
    localStorage.setItem(CUSTOM_INVOICE_LAYOUTS_KEY, JSON.stringify(next));
  } catch {
    // Keep the in-memory list usable even if storage is unavailable.
  }
  return next;
}

export const THERMAL_PRINTER_SERVICE_UUIDS = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
];

export const SUPPORTED_THERMAL_BRANDS = [
  'Xprinter',
  'Gprinter',
  'KPOS',
  'Epson',
  'Sunmi',
  'Bixolon',
  'Rongta',
  'Zywell',
];

interface WebBluetoothGattCharacteristic {
  properties?: { write?: boolean; writeWithoutResponse?: boolean };
  writeValueWithResponse?: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
  writeValue?: (data: BufferSource) => Promise<void>;
}

interface WebBluetoothGattService {
  getCharacteristics(): Promise<WebBluetoothGattCharacteristic[]>;
}

interface WebBluetoothGattServer {
  connected: boolean;
  connect(): Promise<WebBluetoothGattServer>;
  getPrimaryServices(): Promise<WebBluetoothGattService[]>;
}

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: WebBluetoothGattServer;
}

interface NavigatorWithBluetooth {
  bluetooth?: {
    getAvailability?: () => Promise<boolean>;
    requestDevice: (options: {
      filters?: Array<{ namePrefix?: string; services?: string[] }>;
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<WebBluetoothDevice>;
  };
}

let activeWebBluetoothDevice: WebBluetoothDevice | null = null;

export function getSavedBluetoothPrinter(): SavedBluetoothPrinter | null {
  try {
    const raw = localStorage.getItem(SAVED_BT_PRINTER_KEY);
    return raw ? (JSON.parse(raw) as SavedBluetoothPrinter) : null;
  } catch {
    return null;
  }
}

export function saveBluetoothPrinter(printer: SavedBluetoothPrinter): void {
  localStorage.setItem(SAVED_BT_PRINTER_KEY, JSON.stringify(printer));
}

export function clearSavedBluetoothPrinter(): void {
  localStorage.removeItem(SAVED_BT_PRINTER_KEY);
  activeWebBluetoothDevice = null;
}

export function isWebBluetoothSupported(): boolean {
  const nav = navigator as unknown as NavigatorWithBluetooth;
  return Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
}

export async function checkBluetoothAvailability(): Promise<{
  supported: boolean;
  enabled: boolean;
  nativeAndroid: boolean;
  permissionGranted?: boolean;
  requiresConnectPermission?: boolean;
}> {
  const native = isNativeAndroid();
  const nav = navigator as unknown as NavigatorWithBluetooth;
  if (native) {
    const status = await nativeGetBluetoothStatus();
    if (status) {
      return {
        supported: Boolean(status.supported),
        enabled: Boolean(status.enabled),
        nativeAndroid: true,
        permissionGranted: status.permissionGranted,
        requiresConnectPermission: status.requiresConnectPermission,
      };
    }
    return { supported: true, enabled: false, nativeAndroid: true };
  }
  if (nav.bluetooth) {
    try {
      const available = nav.bluetooth.getAvailability
        ? await nav.bluetooth.getAvailability()
        : true;
      return { supported: true, enabled: available, nativeAndroid: false };
    } catch {
      return { supported: true, enabled: false, nativeAndroid: false };
    }
  }
  return { supported: false, enabled: false, nativeAndroid: false };
}

export async function requestEnableSystemBluetooth(): Promise<{
  supported: boolean;
  enabled: boolean;
  requested: boolean;
  cancelled?: boolean;
  permissionRequired?: boolean;
  error?: string;
}> {
  if (isNativeAndroid()) {
    const res = await nativeRequestEnableBluetooth();
    if (res) return res;
    return {
      supported: true,
      enabled: false,
      requested: false,
      error: 'Không kết nối được cầu Android Bluetooth.',
    };
  }
  return {
    supported: isWebBluetoothSupported(),
    enabled: false,
    requested: false,
    error: 'Trình duyệt web không thể tự bật công tắc Bluetooth hệ thống. Vui lòng bật Bluetooth trong Cài đặt thiết bị.',
  };
}

export async function scanNearbyPrinters(): Promise<{
  devices: SavedBluetoothPrinter[];
  usedWebBluetoothPicker: boolean;
  error?: string;
}> {
  const bridge = getBridge();
  if (bridge) {
    try {
      const res = await bridge.scanBluetoothPrinters() as Awaited<ReturnType<typeof bridge.scanBluetoothPrinters>> & {
        error?: string;
        permissionDenied?: boolean;
        discoveryCompleted?: boolean;
      };
      const rawDevices = (res.devices || []) as Array<{
        name?: string;
        address?: string;
        paired?: boolean;
      }>;
      const mapped: SavedBluetoothPrinter[] = rawDevices.map((d, idx) => ({
        id: d.address || `cap-${idx}`,
        name: d.name || 'Máy in Bluetooth ESC/POS',
        address: d.address || '',
        source: 'capacitor',
        // Signal is unknown for classic Bluetooth discovery; do not imply a measured RSSI.
        signal: undefined,
        paired: d.paired,
        connectedAt: new Date().toISOString(),
      }));
      const scanError = res.error
        || (res.permissionDenied ? 'Chưa cấp đủ quyền Bluetooth để quét thiết bị.' : '')
        || (mapped.length === 0 && res.discoveryCompleted
          ? 'Không tìm thấy máy in Bluetooth ở gần. Hãy bật máy in và chế độ ghép đôi rồi quét lại.'
          : '');
      return {
        devices: mapped,
        usedWebBluetoothPicker: false,
        ...(scanError ? { error: scanError } : {}),
      };
    } catch (err) {
      return {
        devices: [],
        usedWebBluetoothPicker: false,
        error: err instanceof Error ? err.message : 'Không quét được Bluetooth Android',
      };
    }
  }

  const nav = navigator as unknown as NavigatorWithBluetooth;
  if (nav.bluetooth) {
    try {
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: THERMAL_PRINTER_SERVICE_UUIDS,
      });
      activeWebBluetoothDevice = device;
      const item: SavedBluetoothPrinter = {
        id: device.id,
        name: device.name || 'Máy in nhiệt Bluetooth',
        address: device.id,
        source: 'web_bluetooth',
        signal: 95,
        connectedAt: new Date().toISOString(),
      };
      return { devices: [item], usedWebBluetoothPicker: true };
    } catch (err) {
      const message =
        err instanceof Error && err.name === 'NotFoundError'
          ? 'Bạn đã đóng hộp thoại chọn thiết bị Bluetooth.'
          : err instanceof Error
            ? err.message
            : 'Không thể mở trình quét Web Bluetooth.';
      return { devices: [], usedWebBluetoothPicker: true, error: message };
    }
  }

  return {
    devices: [],
    usedWebBluetoothPicker: false,
    error: 'Trình duyệt hiện tại chưa hỗ trợ Web Bluetooth API. Hãy mở Cài đặt Bluetooth hoặc dùng app Android.',
  };
}

export async function connectToBluetoothPrinter(
  printer: SavedBluetoothPrinter
): Promise<{ connected: boolean; error?: string }> {
  if (printer.source === 'capacitor') {
    saveBluetoothPrinter({ ...printer, connectedAt: new Date().toISOString() });
    return { connected: true };
  }

  if (activeWebBluetoothDevice && activeWebBluetoothDevice.id === printer.id && activeWebBluetoothDevice.gatt) {
    try {
      if (!activeWebBluetoothDevice.gatt.connected) {
        await activeWebBluetoothDevice.gatt.connect();
      }
      saveBluetoothPrinter({ ...printer, connectedAt: new Date().toISOString() });
      return { connected: true };
    } catch (err) {
      return {
        connected: false,
        error: err instanceof Error ? err.message : 'Không kết nối được GATT tới máy in',
      };
    }
  }

  saveBluetoothPrinter({ ...printer, connectedAt: new Date().toISOString() });
  return { connected: true };
}

export function openSystemBluetoothSettings(): void {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('android')) {
    const a = document.createElement('a');
    a.href = 'intent:#Intent;action=android.settings.BLUETOOTH_SETTINGS;end';
    a.click();
  }
}

export function stripVietnameseForThermal(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function buildOrderLinesForEscPos(
  order: Order,
  ownerName: string,
  options: PrintOptionsConfig
): string[] {
  const tplId: InvoiceTemplateId = options.templateId || 'standard';
  const lineWidth =
    tplId === 'thermal_k58' || tplId === 'thermal_k58_bold' || tplId === 'thermal_k58_photo' || options.paperSize === '58mm'
      ? 32
      : options.paperSize === '110mm' || tplId === 'thermal_k110_photo'
        ? 64
        : options.paperSize === '80mm' || tplId === 'thermal_k80'
          ? 48
          : options.paperSize === 'custom' && options.customWidthMm < 68
            ? 32
            : options.paperSize === 'custom' && options.customWidthMm >= 100
              ? 64
              : 48;
  const divider =
    tplId === 'classic_table' ||
    tplId === 'corporate_vat' ||
    tplId === 'dark_monochrome' ||
    tplId === 'shipping_cod_label'
      ? '='.repeat(lineWidth)
      : '-'.repeat(lineWidth);
  const fields: PrintFieldsSelection = { ...DEFAULT_PRINT_FIELDS, ...(options.fields || {}) };
  const tplMeta = INVOICE_TEMPLATES.find((t) => t.id === tplId);
  const lines: string[] = [];

  if (fields.showSalesHeader) {
    lines.push((tplMeta?.headingText || 'PHIEU BAN HANG').toUpperCase());
    lines.push('VI LUONG BUSINESS');
    lines.push(divider);
  }

  const isEn = tplId === 'bilingual_en_vi';
  const codePart = order.orderCode?.trim()
    ? `${isEn ? 'Order/Ma' : 'Ma don'}: ${order.orderCode.startsWith('#') ? order.orderCode : '#' + order.orderCode}`
    : '';
  const datePart = order.deliveryDate?.trim()
    ? `${isEn ? 'Delivery/Giao' : 'Ngay giao'}: ${order.deliveryDate}`
    : '';
  if (codePart && datePart) lines.push(`${codePart} - ${datePart}`);
  else if (codePart) lines.push(codePart);
  else if (datePart) lines.push(datePart);

  if (order.customerName?.trim()) {
    const phonePart = order.phone?.trim() ? ` (${order.phone.trim()})` : '';
    lines.push(`${isEn ? 'Customer/Khach' : 'Khach hang'}: ${order.customerName.trim()}${phonePart}`);
  }
  if (order.address?.trim()) {
    lines.push(`${isEn ? 'Address/Dia chi' : 'Dia chi'}: ${order.address.trim()}`);
  }
  if (order.productName?.trim()) {
    lines.push(`${isEn ? 'Item/May' : 'May'}: ${order.productName.trim()}`);
  }
  if (fields.showWarranty && order.warranty?.trim()) {
    lines.push(`${isEn ? 'Warranty/BH' : 'Bao hanh'}: ${order.warranty.trim()}`);
  }

  const depositAmt = order.depositAmount;
  // remainingAmount is the live outstanding balance after all partial receipts.
  // paymentRemaining.amount is historical payment metadata and may be stale.
  const remainingAmt = order.remainingAmount;
  const showShippingLine = fields.showMachinePrice && (order.shippingFee || 0) > 0;
  const showPriceLine = fields.showMachinePrice && order.totalPrice > 0;
  const showDepositLine = fields.showDeposit && depositAmt > 0;
  const showRemainingLine = fields.showRemaining && remainingAmt > 0;
  const hasAnyPrice = showShippingLine || showPriceLine || showDepositLine || showRemainingLine;

  if (hasAnyPrice) {
    lines.push(divider);
  }

  if (showShippingLine) {
    lines.push(`${isEn ? 'Shipping/Ship' : 'Phi van chuyen'}: ${formatVND(order.shippingFee).replace('₫', 'd')}`);
  }
  if (showPriceLine) {
    lines.push(`${isEn ? 'Total/Tong' : 'Tong tien'}: ${formatVND(order.totalPrice).replace('₫', 'd')}`);
  }

  if (showDepositLine) {
    if (order.paymentDeposit?.method === 'transfer') {
      const bankParts = [
        order.paymentDeposit.bankName?.trim(),
        order.paymentDeposit.accountNumber?.trim(),
        order.paymentDeposit.accountName?.trim(),
      ].filter(Boolean);
      const bankSuffix = bankParts.length > 0 ? ` - ${bankParts.join(' - ')}` : '';
      lines.push(
        `${isEn ? 'Deposit/Da coc' : 'Da coc'}: ${formatVND(depositAmt).replace('₫', 'd')} (Chuyen khoan${bankSuffix})`
      );
    } else {
      const methodText = order.depositMethod === 'transfer' ? 'Chuyen khoan' : order.depositMethod === 'cash' ? 'Tien mat' : 'Chua chon';
      lines.push(`${isEn ? 'Deposit/Da coc' : 'Da coc'}: ${formatVND(depositAmt).replace('₫', 'd')} (${methodText})`);
    }
  }

  const partialReceipts = Array.isArray(order.paymentTransactions) ? order.paymentTransactions : [];
  if (partialReceipts.length > 0) {
    lines.push('Cac lan thu no:');
    partialReceipts.forEach((receipt) => {
      const method = receipt.method === 'transfer' ? 'Chuyen khoan' : 'Tien mat';
      const date = receipt.paidAt ? new Date(receipt.paidAt).toLocaleString('vi-VN') : '';
      lines.push(`- ${date ? date + ' · ' : ''}${method}: ${formatVND(receipt.amount).replace('₫', 'd')}`);
    });
  }

  if (showRemainingLine) {
    const lastReceipt = partialReceipts.length > 0 ? partialReceipts[partialReceipts.length - 1] : undefined;
    const currentRemainingMethod = order.remainingMethod || lastReceipt?.method || order.paymentRemaining?.method;
    const currentRemainingDetail = lastReceipt?.method === 'transfer' ? lastReceipt : order.paymentRemaining;
    if (currentRemainingMethod === 'transfer') {
      const bankParts = [
        currentRemainingDetail?.bankName?.trim(),
        currentRemainingDetail?.accountNumber?.trim(),
        currentRemainingDetail?.accountName?.trim(),
      ].filter(Boolean);
      const bankSuffix = bankParts.length > 0 ? ` - ${bankParts.join(' - ')}` : '';
      lines.push(
        `${isEn ? 'Balance/Con lai' : 'Con lai'}: ${formatVND(remainingAmt).replace('₫', 'd')} (Chuyen khoan${bankSuffix})`
      );
    } else {
      const methodText =
        currentRemainingMethod === 'cod'
          ? 'COD'
          : currentRemainingMethod === 'cash' ? 'Tien mat' : 'Chua chon';
      lines.push(`${isEn ? 'Balance/Con lai' : 'Con lai'}: ${formatVND(remainingAmt).replace('₫', 'd')} (${methodText})`);
    }
  }

  lines.push(divider);
  if (
    (tplId === 'warranty_handover' || tplId === 'tech_service_ticket') &&
    fields.showWarranty
  ) {
    lines.push('Luu y: Kiem tra may day du truoc khi nhan.');
    lines.push(divider);
  }
  if (tplId === 'shipping_cod_label' && showRemainingLine) {
    lines.push(`THU HO (COD): ${formatVND(remainingAmt).replace('₫', 'd')}`);
    lines.push(divider);
  }
  if (options.includeSignature) {
    lines.push(
      tplId === 'classic_table' || tplId === 'two_copy_carbon'
        ? 'Khach hang ky          Nguoi lap phieu'
        : isEn
          ? 'Authorized Signature / Xac nhan'
          : 'Nguoi lap phieu / Xac nhan'
    );
    lines.push('');
  }
  lines.push(ownerName || 'Tran Vi Luong');
  if (fields.showFragileNotice) {
    lines.push('='.repeat(lineWidth));
    lines.push('LUU Y: HANG DE VO!!! XIN NHE TAY');
    lines.push('='.repeat(lineWidth));
  }
  lines.push('');
  lines.push('');

  return lines.map((l) => stripVietnameseForThermal(l));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function buildEscPosRasterImage(source: string, maxWidthDots: number): Promise<Uint8Array | null> {
  if (typeof document === 'undefined' || !source) return null;
  try {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Không đọc được ảnh máy để in nhiệt.'));
    });
    image.src = source;
    if (!image.complete || image.naturalWidth <= 0) {
      await Promise.race([
        loaded,
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error('Hết thời gian tải ảnh máy.')), 6000)),
      ]);
    }
    const maxHeightDots = maxWidthDots >= 800 ? 900 : maxWidthDots <= 384 ? 420 : 620;
    const scale = Math.min(1, maxWidthDots / Math.max(1, image.naturalWidth), maxHeightDots / Math.max(1, image.naturalHeight));
    const width = Math.max(8, Math.floor((image.naturalWidth * scale) / 8) * 8);
    const height = Math.max(1, Math.round(image.naturalHeight * (width / image.naturalWidth)));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const bytesPerRow = Math.ceil(width / 8);
    const raster = new Uint8Array(bytesPerRow * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        const luminance = Math.round(0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]);
        if (luminance < 175) raster[y * bytesPerRow + Math.floor(x / 8)] |= 0x80 >> (x % 8);
      }
    }
    const header = new Uint8Array([
      0x1d, 0x76, 0x30, 0x00,
      bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff,
      height & 0xff, (height >> 8) & 0xff,
    ]);
    const output = new Uint8Array(header.length + raster.length + 1);
    output.set(header, 0);
    output.set(raster, header.length);
    output[output.length - 1] = 0x0a;
    return output;
  } catch {
    // If a remote image disallows canvas access, retain the existing text-only print path.
    return null;
  }
}

export function escPosPayloadToBase64(payload: Uint8Array): string {
  return bytesToBase64(payload);
}

export async function buildOrderEscPosPayload(
  order: Order,
  ownerName: string,
  options: PrintOptionsConfig
): Promise<Uint8Array> {
  const source = options.productImageOverride || order.productImage || '';
  const imageEnabled = options.includeImage && Boolean(source) &&
    (options.templateId === 'thermal_k58_photo' || options.templateId === 'thermal_k110_photo');
  const maxWidthDots =
    options.paperSize === '58mm' || options.templateId === 'thermal_k58' ||
    options.templateId === 'thermal_k58_bold' || options.templateId === 'thermal_k58_photo'
      ? 384
      : options.paperSize === '110mm' || options.templateId === 'thermal_k110_photo'
        ? 832
        : options.paperSize === '80mm' || options.templateId === 'thermal_k80'
          ? 576
          : options.paperSize === 'custom'
            ? Math.max(384, Math.min(832, Math.round(options.customWidthMm * 8)))
            : 576;
  const raster = imageEnabled ? await buildEscPosRasterImage(source, maxWidthDots) : null;
  const isK58 = options.paperSize === '58mm' || options.templateId === 'thermal_k58' ||
    options.templateId === 'thermal_k58_bold' || options.templateId === 'thermal_k58_photo';
  const text = new TextEncoder().encode(buildOrderLinesForEscPos(order, ownerName, options).join('\n') + '\n\n\n');
  const init = new Uint8Array([0x1b, 0x40]);
  const k58EmphasisOn = new Uint8Array([0x1b, 0x45, 0x01, 0x1d, 0x21, 0x01]);
  const emphasisOff = new Uint8Array([0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00]);
  const cut = new Uint8Array([0x1d, 0x56, 0x41, 0x10]);
  const centerImage = new Uint8Array([0x1b, 0x61, 0x01]);
  const leftAlign = new Uint8Array([0x1b, 0x61, 0x00]);
  const pieces = [
    init,
    ...(raster ? [centerImage, raster, leftAlign] : []),
    ...(isK58 ? [k58EmphasisOn] : []),
    text,
    ...(isK58 ? [emphasisOff] : []),
    cut,
  ];
  const output = new Uint8Array(pieces.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of pieces) { output.set(part, offset); offset += part.length; }
  return output;
}

export async function printOrderViaBluetooth(params: {
  printer: SavedBluetoothPrinter | null;
  order: Order;
  ownerName: string;
  options: PrintOptionsConfig;
}): Promise<{ ok: boolean; reason?: 'NO_PRINTER' | 'ERROR'; message: string }> {
  const { printer, order, ownerName, options } = params;
  if (!printer) {
    return { ok: false, reason: 'NO_PRINTER', message: 'Chưa kết nối máy in' };
  }

  const singlePayload = await buildOrderEscPosPayload(order, ownerName, options);
  let fullPayload = singlePayload;
  if (options.copies === 2) {
    fullPayload = new Uint8Array(singlePayload.length * 2);
    fullPayload.set(singlePayload, 0);
    fullPayload.set(singlePayload, singlePayload.length);
  }

  // 1. Native Capacitor Android ESC/POS Socket Print
  const bridge = getBridge();
  if (bridge && printer.source === 'capacitor') {
    try {
      const res = await bridge.printEscPos({
        address: printer.address,
        text: '',
        escPosBase64: bytesToBase64(fullPayload),
      });
      if (!res.printed) {
        return {
          ok: false,
          reason: 'NO_PRINTER',
          message: 'Chưa kết nối máy in Bluetooth. Vui lòng kiểm tra lại kết nối.',
        };
      }
      return { ok: true, message: `Đã gửi lệnh in tới ${printer.name}` };
    } catch {
      return {
        ok: false,
        reason: 'NO_PRINTER',
        message: 'Chưa kết nối máy in',
      };
    }
  }

  // 2. Web Bluetooth GATT Print
  if (activeWebBluetoothDevice && activeWebBluetoothDevice.gatt) {
    try {
      const server = activeWebBluetoothDevice.gatt.connected
        ? activeWebBluetoothDevice.gatt
        : await activeWebBluetoothDevice.gatt.connect();
      const services = await server.getPrimaryServices();
      let writableChar: WebBluetoothGattCharacteristic | null = null;
      for (const service of services) {
        const chars = await service.getCharacteristics();
        const found = chars.find(
          (c) => c.properties?.write || c.properties?.writeWithoutResponse
        );
        if (found) {
          writableChar = found;
          break;
        }
      }
      if (!writableChar) {
        return {
          ok: false,
          reason: 'NO_PRINTER',
          message: 'Chưa kết nối máy in (không tìm thấy kênh ghi ESC/POS)',
        };
      }

      const combined = fullPayload;

      // Chunk in 20-byte BLE packets
      const chunkSize = 20;
      for (let i = 0; i < combined.length; i += chunkSize) {
        const chunk = combined.slice(i, i + chunkSize);
        if (writableChar.writeValueWithoutResponse) {
          await writableChar.writeValueWithoutResponse(chunk);
        } else if (writableChar.writeValueWithResponse) {
          await writableChar.writeValueWithResponse(chunk);
        } else if (writableChar.writeValue) {
          await writableChar.writeValue(chunk);
        }
      }

      return { ok: true, message: `Đã gửi lệnh in ESC/POS tới ${printer.name}` };
    } catch {
      return {
        ok: false,
        reason: 'NO_PRINTER',
        message: 'Chưa kết nối máy in',
      };
    }
  }

  return {
    ok: false,
    reason: 'NO_PRINTER',
    message: 'Chưa kết nối máy in',
  };
}
