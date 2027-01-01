import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { VIETNAMESE_BANKS } from '../data/banks';
import { OWNER_IDENTITY } from '../data/defaults';
import {
  AppSettings,
  BankAccountSaved,
  Customer,
  GlobalErrorAlert,
  InventoryItem,
  LearnedHabits,
  Order,
  PaymentDetail,
  PaymentTransaction,
  PaymentMethod,
  RemainingMethod,
} from '../types/app';
import { stripAccentsLower } from '../utils/assistantEngine';
import { normalizeCustomerRecords, normalizeInventoryRecords, normalizeOrderRecords, safeArray } from '../utils/businessDataNormalization';
import { getReturnedOrderStockQuantity } from '../utils/orderStock';
import {
  compressImageFileToDataUrl,
  formatMoneyInput,
  formatShortVND,
  formatVND,
  extractVNPhoneNumber,
  isValidVNPhone,
  normalizeVNPhoneInput,
  normalizeVietnameseAddress,
  normalizeVietnamesePersonName,
  parseMoneyInput,
} from '../utils/format';
import { formatVNMoneySpeech } from '../utils/tts';
import { createUnifiedSpeechRecCtor, isNativeAndroid, nativeCallPhone, nativeOpenZalo, nativePickDeviceContact } from '../utils/capacitorBridge';
import {
  matchCustomerDetails,
  parseVoiceOrderDraft,
} from '../utils/voiceBusinessParser';
import { Icon3D } from './Icon3D';
import { OrderActionBubble, useLongPressOrder } from './OrderActionBubble';
import { OsmMapModal } from './OsmMapModal';
import { BankLogoBadge, PaymentMethodBottomSheet } from './PaymentMethodBottomSheet';
import { registerBackModalHandler } from '../utils/backNavigation';
import {
  AllApiKeysExhaustedError,
  executeUnifiedOrderParse,
  hasConfiguredClientSlots,
  isNetworkConnected,
  ONLINE_AI_TIMEOUT_MS,
} from '../services/apiKeyManager';
import { audioTaskManager } from '../services/audioTaskManager';
import { showCapsuleNotice } from '../services/toastBus';

const ORDER_DRAFT_STORAGE_KEY = 'vl_order_draft';

// Calendar date in the phone's local timezone (not UTC).
const getPhoneLocalDateInputValue = (date = new Date()): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

interface OrderDraftState {
  editingOrderId: string | null;
  editingOrderCode: string | null;
  prefillNotice: string;
  warranty: string;
  customerName: string;
  phone: string;
  address: string;
  productName: string;
  selectedInventoryId?: string;
  productImage: string;
  totalPriceStr: string;
  depositStr: string;
  depositMethod?: PaymentMethod;
  shippingStr: string;
  shippingPaidBy?: 'customer' | 'owner';
  shippingPayment?: PaymentDetail;
  remainingMethod?: RemainingMethod;
  deliveryDate: string;
  deliveryDateManuallySet?: boolean;
  notes: string;
  selectedBankId: string;
  bankAccountNumber: string;
  bankAccountOwner: string;
  paymentDeposit?: PaymentDetail;
  paymentRemaining?: PaymentDetail;
  paymentTransactions?: PaymentTransaction[];
  manualRemainingStr?: string | null;
  manualRemainingCollectedBaseline?: number;
  aiPasteText: string;
}

function loadOrderDraft(): Partial<OrderDraftState> | null {
  try {
    const raw =
      localStorage.getItem(ORDER_DRAFT_STORAGE_KEY) ||
      sessionStorage.getItem(ORDER_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OrderDraftState>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveOrderDraft(draft: OrderDraftState) {
  const serialized = JSON.stringify(draft);
  try {
    sessionStorage.setItem(ORDER_DRAFT_STORAGE_KEY, serialized);
  } catch {
    try {
      sessionStorage.setItem(
        ORDER_DRAFT_STORAGE_KEY,
        JSON.stringify({ ...draft, productImage: '' })
      );
    } catch {
      // Ignore sessionStorage quota failure
    }
  }
  try {
    localStorage.setItem(ORDER_DRAFT_STORAGE_KEY, serialized);
  } catch {
    try {
      localStorage.setItem(
        ORDER_DRAFT_STORAGE_KEY,
        JSON.stringify({ ...draft, productImage: '' })
      );
    } catch {
      // Ignore localStorage quota failure
    }
  }
}

function clearOrderDraftStorage() {
  try {
    localStorage.removeItem(ORDER_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
  try {
    sessionStorage.removeItem(ORDER_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export interface OrderPrefill {
  editingOrderId?: string;
  editingOrderCode?: string;
  customerName?: string;
  phone?: string;
  address?: string;
  productName?: string;
  inventoryId?: string;
  productImage?: string;
  totalPrice?: number;
  depositAmount?: number;
  depositMethod?: PaymentMethod;
  remainingMethod?: RemainingMethod;
  shippingFee?: number;
  deliveryDate?: string;
  bankId?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountOwner?: string;
  paymentDeposit?: PaymentDetail;
  paymentRemaining?: PaymentDetail;
  warranty?: string;
  notes?: string;
  autoFillNotice?: string;
}

type ValidationField =
  | 'customerName'
  | 'phone'
  | 'productName'
  | 'totalPrice'
  | 'depositAmount'
  | 'paymentSplit'
  | 'deliveryDate';

interface FieldValidationIssue {
  field: ValidationField;
  message: string;
  speech: string;
}

interface TabOrdersProps {
  orders: Order[];
  customers: Customer[];
  inventory: InventoryItem[];
  savedBank: BankAccountSaved;
  settings: AppSettings;
  learnedHabits?: LearnedHabits | null;
  isActive?: boolean;
  prefill: OrderPrefill | null;
  onClearPrefill: () => void;
  onSaveOrder: (
    order: Omit<Order, 'id' | 'orderCode' | 'createdAt' | 'status'>,
    opts?: { skipActionTts?: boolean }
  ) => Order;
  onUpdateOrder?: (
    id: string,
    order: Omit<Order, 'id' | 'orderCode' | 'createdAt' | 'status'>,
    opts?: { skipActionTts?: boolean }
  ) => Order | null;
  onDeleteOrder?: (orderId: string) => boolean | void;
  onSaveBankAccount: (bank: BankAccountSaved) => void;
  onPreviewOrder: (order: Order) => void;
  onSpeakAction: (text: string) => void;
  onSpeakUrgent: (text: string) => void;
  onAfterSaveOrder?: (savedOrder: Order, isEdit: boolean) => void;
  onReportAppError?: (kind: GlobalErrorAlert['kind'], customMsg?: string) => void;
  onOpenShopSettings?: () => void;
}

export const TabOrders: React.FC<TabOrdersProps> = ({
  orders: ordersInput,
  customers: customersInput,
  inventory: inventoryInput,
  savedBank,
  settings,
  learnedHabits,
  isActive = true,
  prefill,
  onClearPrefill,
  onSaveOrder,
  onUpdateOrder,
  onDeleteOrder,
  onSaveBankAccount,
  onPreviewOrder,
  onSpeakAction,
  onSpeakUrgent,
  onAfterSaveOrder,
  onReportAppError,
  onOpenShopSettings,
}) => {
  const orders = normalizeOrderRecords(ordersInput);
  const customers = normalizeCustomerRecords(customersInput);
  const inventory = normalizeInventoryRecords(inventoryInput);
  const initialDraftRef = useRef<Partial<OrderDraftState> | null>(undefined);
  if (initialDraftRef.current === undefined) {
    initialDraftRef.current = loadOrderDraft();
  }
  const initialDraft = initialDraftRef.current;

  const [editingOrderId, setEditingOrderId] = useState<string | null>(
    initialDraft?.editingOrderId ?? null
  );
  const [editingOrderCode, setEditingOrderCode] = useState<string | null>(
    initialDraft?.editingOrderCode ?? null
  );
  const [orderFormExpanded, setOrderFormExpanded] = useState(false);
  const [savedOrderColumns, setSavedOrderColumns] = useState<1 | 2 | 3>(1);
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  // Keep order detail independent from the transformed/scrolling tab container.
  // Also prevent the app's global tab-swipe gesture from competing with modal scrolling.
  useEffect(() => {
    if (!selectedOrderId) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const unregisterBack = registerBackModalHandler('orders-detail', () => {
      setSelectedOrderId(null);
      return true;
    });
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
      unregisterBack();
    };
  }, [selectedOrderId]);
  const [prefillNotice, setPrefillNotice] = useState<string>(
    initialDraft?.prefillNotice ?? ''
  );
  const [habitFillNotice, setHabitFillNotice] = useState<string>('');
  const [habitSuggestedPrice, setHabitSuggestedPrice] = useState<{
    name: string;
    price: number;
  } | null>(null);
  const [warranty, setWarranty] = useState(initialDraft?.warranty ?? '');

  const [customerName, setCustomerName] = useState(initialDraft?.customerName ?? '');
  const [phone, setPhone] = useState(initialDraft?.phone ?? '');
  const [address, setAddress] = useState(initialDraft?.address ?? '');
  const [productName, setProductName] = useState(initialDraft?.productName ?? '');
  const [selectedInventoryId, setSelectedInventoryId] = useState(initialDraft?.selectedInventoryId || '');
  const [productImage, setProductImage] = useState(initialDraft?.productImage ?? '');

  const [totalPriceStr, setTotalPriceStr] = useState(initialDraft?.totalPriceStr ?? '0');
  const [depositStr, setDepositStr] = useState(initialDraft?.depositStr ?? '0');
  const [depositMethod, setDepositMethod] = useState<PaymentMethod | undefined>(initialDraft?.paymentDeposit?.method);
  const [shippingStr, setShippingStr] = useState(initialDraft?.shippingStr ?? '0');
  const [shippingPaidBy, setShippingPaidBy] = useState<'customer' | 'owner'>(initialDraft?.shippingPaidBy || 'customer');
  const [remainingMethod, setRemainingMethod] = useState<RemainingMethod | undefined>(initialDraft?.paymentRemaining?.method);
  const [deliveryDate, setDeliveryDate] = useState(() => {
    const today = getPhoneLocalDateInputValue();
    return initialDraft?.deliveryDateManuallySet && initialDraft.deliveryDate
      ? initialDraft.deliveryDate
      : today;
  });
  const [deliveryDateManuallySet, setDeliveryDateManuallySet] = useState(
    Boolean(initialDraft?.deliveryDateManuallySet || initialDraft?.editingOrderId)
  );
  const [notes, setNotes] = useState(initialDraft?.notes ?? '');

  const [selectedBankId, setSelectedBankId] = useState(
    initialDraft?.paymentDeposit?.method === 'transfer' || initialDraft?.paymentRemaining?.method === 'transfer' || initialDraft?.shippingPayment?.method === 'transfer'
      ? initialDraft?.selectedBankId || ''
      : ''
  );
  const [bankAccountNumber, setBankAccountNumber] = useState(initialDraft?.bankAccountNumber || '');
  const [bankAccountOwner, setBankAccountOwner] = useState(initialDraft?.bankAccountOwner || '');

  const [paymentDeposit, setPaymentDeposit] = useState<PaymentDetail | undefined>(
    initialDraft?.paymentDeposit
  );
  const [paymentRemaining, setPaymentRemaining] = useState<PaymentDetail | undefined>(
    initialDraft?.paymentRemaining
  );
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransaction[]>(initialDraft?.paymentTransactions || []);
  const [manualRemainingStr, setManualRemainingStr] = useState<string | null>(initialDraft?.manualRemainingStr ?? null);
  const [manualRemainingCollectedBaseline, setManualRemainingCollectedBaseline] = useState<number>(initialDraft?.manualRemainingCollectedBaseline ?? (initialDraft?.paymentTransactions || []).reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0));
  const [editingPaymentTransactionId, setEditingPaymentTransactionId] = useState<string | null>(null);
  const [shippingPayment, setShippingPayment] = useState<PaymentDetail | undefined>(initialDraft?.shippingPayment);
  const [activePaymentSheet, setActivePaymentSheet] = useState<'deposit' | 'remaining' | 'shipping' | null>(null);

  const [aiPasteText, setAiPasteText] = useState(initialDraft?.aiPasteText ?? '');
  const [aiParsing, setAiParsing] = useState(false);
  const aiParseLockRef = useRef(false);
  const aiParseFeedbackSpokenRef = useRef(false);
  const [aiError, setAiError] = useState('');
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  // Keep the order microphone session separate and alive across short SpeechRecognition segments.
  const voiceOrderRecognitionRef = useRef<any>(null);
  const voiceOrderTranscriptRef = useRef('');
  const voiceOrderPendingInterimRef = useRef('');
  const voiceOrderSilenceTimerRef = useRef<number | null>(null);
  const voiceOrderRestartTimerRef = useRef<number | null>(null);
  const voiceOrderSessionActiveRef = useRef(false);
  const voiceOrderSessionIdRef = useRef(0);
  const voiceOrderSpeechActiveRef = useRef(false);
  const voiceOrderFinalizingRef = useRef(false);

  useEffect(() => {
    return () => {
      const wasActive = voiceOrderSessionActiveRef.current;
      voiceOrderSessionActiveRef.current = false;
      voiceOrderSessionIdRef.current += 1;
      voiceOrderFinalizingRef.current = true;
      if (voiceOrderSilenceTimerRef.current !== null) {
        window.clearTimeout(voiceOrderSilenceTimerRef.current);
        voiceOrderSilenceTimerRef.current = null;
      }
      if (voiceOrderRestartTimerRef.current !== null) {
        window.clearTimeout(voiceOrderRestartTimerRef.current);
        voiceOrderRestartTimerRef.current = null;
      }
      const recognition = voiceOrderRecognitionRef.current;
      voiceOrderRecognitionRef.current = null;
      if (recognition) {
        try {
          recognition.onresult = null;
          recognition.onerror = null;
          recognition.onend = null;
          recognition.onspeechstart = null;
          recognition.onspeechend = null;
          recognition.stop();
        } catch {
          // The recognition service may already be stopped during unmount.
        }
      }
      if (wasActive) audioTaskManager.endListening();
    };
  }, []);

  const [showNameSug, setShowNameSug] = useState(false);
  const [showAddressSug, setShowAddressSug] = useState(false);
  const [showOrderMapModal, setShowOrderMapModal] = useState(false);
  const [mapOrderOverride, setMapOrderOverride] = useState<{ address: string; name: string; phone?: string } | null>(null);
  const [contactPickerOpen, setContactPickerOpen] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [deviceContacts, setDeviceContacts] = useState<Array<{ name: string; phone: string }>>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [contactError, setContactError] = useState('');

  useEffect(() => {
    if (!activePaymentSheet) return;
    return registerBackModalHandler('orders-payment-sheet', () => {
      setActivePaymentSheet(null);
      return true;
    });
  }, [activePaymentSheet]);

  const closeContactPicker = useCallback(() => {
    setContactPickerOpen(false);
    setLoadingContacts(false);
    setContactSearch('');
    setContactError('');
  }, []);

  const openSavedOrderMap = useCallback((order: Order) => {
    const destination = String(order.address || '').trim();
    if (!destination) {
      onSpeakAction(`Đơn của ${order.customerName || 'khách hàng'} chưa có địa chỉ giao hàng. Anh vui lòng bổ sung địa chỉ trước khi mở bản đồ.`);
      return;
    }
    setMapOrderOverride({
      address: destination,
      name: order.customerName?.trim() || 'Điểm giao hàng',
      phone: order.phone?.trim() || undefined,
    });
    setShowOrderMapModal(true);
    onSpeakAction(`Đang mở bản đồ, xác định vị trí hiện tại và tìm địa chỉ giao hàng của ${order.customerName || 'khách hàng'}.`);
  }, [onSpeakAction]);

  useEffect(() => {
    if (!contactPickerOpen) return;
    return registerBackModalHandler('orders-contact-picker', () => {
      closeContactPicker();
      return true;
    });
  }, [contactPickerOpen, closeContactPicker]);

  const applyPickedContact = (pickedName: string, pickedPhone: string) => {
    const normalizedPhone = normalizeVNPhoneInput(pickedPhone);
    if (normalizedPhone) {
      setPhone(normalizedPhone);
      setFieldIssues((prev) => ({ ...prev, phone: undefined }));
    }
    if (!customerName.trim() && pickedName.trim()) {
      setCustomerName(pickedName.trim());
      setFieldIssues((prev) => ({ ...prev, customerName: undefined }));
    }
    closeContactPicker();
    onSpeakAction(
      `Đã điền số ${pickedName ? `của ${pickedName}` : normalizedPhone} từ danh bạ`
    );
  };

  const handlePickPhoneFromContacts = async () => {
    closeContactPicker();
    const shopList = customers
      .filter((c) => Boolean(c.phone && c.phone.trim()))
      .map((c) => ({ name: c.name, phone: c.phone }));

    if (isNativeAndroid()) {
      try {
        // Android's system picker returns only the contact explicitly selected
        // by the user and does not require granting broad READ_CONTACTS access.
        const picked = await nativePickDeviceContact();
        if (picked?.selected && picked.phone?.trim()) {
          applyPickedContact(picked.name || '', picked.phone);
          return;
        }
        if (picked?.cancelled) return;

        const fallbackMessage = picked?.empty
          ? 'Danh bạ máy chưa có số điện thoại — bạn có thể chọn khách cũ hoặc nhập số thủ công.'
          : picked?.error
            || 'Chưa chọn được liên hệ từ danh bạ máy — bạn có thể chọn khách cũ hoặc nhập số thủ công.';
        setDeviceContacts(shopList);
        setContactError(fallbackMessage);
        setContactPickerOpen(true);
        showCapsuleNotice({
          severity: 'warning',
          title: 'Danh bạ thiết bị',
          message: fallbackMessage,
          durationMs: 3600,
        });
      } catch {
        const fallbackMessage = 'Không mở được danh bạ máy — bạn vẫn có thể chọn khách cũ hoặc nhập số thủ công.';
        setDeviceContacts(shopList);
        setContactError(fallbackMessage);
        setContactPickerOpen(true);
        showCapsuleNotice({
          severity: 'warning',
          title: 'Danh bạ thiết bị',
          message: fallbackMessage,
        });
      }
      return;
    }

    // Web preview fallback: pick from saved shop customer contacts.
    setDeviceContacts(shopList);
    setContactError(shopList.length
      ? 'Bản xem trước chỉ hiển thị khách đã lưu trong cửa hàng.'
      : 'Chưa có khách lưu sẵn — bạn có thể nhập tên và số điện thoại thủ công.');
    setContactPickerOpen(true);
  };

  // Real-time & submit validation state
  const [fieldIssues, setFieldIssues] = useState<Partial<Record<ValidationField, FieldValidationIssue>>>({});
  const [bypassedValidation, setBypassedValidation] = useState(false);

  const lastSpokenIssueSigRef = useRef<string>('');
  const liveDebounceRef = useRef<number | null>(null);
  const habitAutoPricedRef = useRef<string>('');
  const formRef = useRef<HTMLFormElement | null>(null);
  const orderHistoryRef = useRef<HTMLDivElement | null>(null);
  const skipInitialLiveSpeechRef = useRef(true);

  const { pressingOrderId, bubbleAnchor, closeBubble, getCardHandlers, openBubbleForOrder } = useLongPressOrder();

  useEffect(() => {
    if (!bubbleAnchor) return;
    return registerBackModalHandler('orders-action-bubble', () => {
      closeBubble();
      return true;
    });
  }, [bubbleAnchor, closeBubble]);

  const fieldRefs = useRef<Record<ValidationField, HTMLElement | null>>({
    customerName: null,
    phone: null,
    productName: null,
    totalPrice: null,
    depositAmount: null,
    paymentSplit: null,
    deliveryDate: null,
  });

  const hasUnsavedDraft = Boolean(
    customerName.trim() ||
      phone.trim() ||
      address.trim() ||
      productName.trim() ||
      productImage ||
      totalPriceStr.trim() ||
      depositStr.trim() ||
      shippingStr.trim() ||
      warranty.trim() ||
      notes.trim() ||
      paymentDeposit ||
      paymentRemaining ||
      paymentTransactions.length > 0 ||
      shippingPayment ||
      aiPasteText.trim()
  );

  // Auto-persist unsaved form draft so switching tabs, opening Phiếu bán hàng,
  // picking images, or returning to the app never wipes user input before Lưu đơn.
  useEffect(() => {
    if (!hasUnsavedDraft && !editingOrderId) {
      clearOrderDraftStorage();
      return;
    }
    saveOrderDraft({
      editingOrderId,
      editingOrderCode,
      prefillNotice,
      warranty,
      customerName,
      phone,
      address,
      productName,
      selectedInventoryId,
      productImage,
      totalPriceStr,
      depositStr,
      depositMethod,
      shippingStr,
      shippingPaidBy,
      shippingPayment,
      remainingMethod,
      deliveryDate,
       deliveryDateManuallySet,
      notes,
      selectedBankId,
      bankAccountNumber,
      bankAccountOwner,
      paymentDeposit,
      paymentRemaining,
      paymentTransactions,
      manualRemainingStr,
      manualRemainingCollectedBaseline,
      aiPasteText,
    });
  }, [
    hasUnsavedDraft,
    editingOrderId,
    editingOrderCode,
    prefillNotice,
    warranty,
    customerName,
    phone,
    address,
    productName,
    selectedInventoryId,
    productImage,
    totalPriceStr,
    depositStr,
    depositMethod,
    shippingStr,
    shippingPaidBy,
    shippingPayment,
    remainingMethod,
    deliveryDate,
     deliveryDateManuallySet,
    notes,
    selectedBankId,
    bankAccountNumber,
    bankAccountOwner,
    paymentDeposit,
    paymentRemaining,
    paymentTransactions,
    manualRemainingStr,
    manualRemainingCollectedBaseline,
    aiPasteText,
  ]);

  const resetOrderForm = () => {
    setOrderFormExpanded(false);
    setEditingOrderId(null);
    setEditingOrderCode(null);
    setPrefillNotice('');
    setHabitFillNotice('');
    setHabitSuggestedPrice(null);
    setFieldIssues({});
    setBypassedValidation(false);
    habitAutoPricedRef.current = '';
    setCustomerName('');
    setPhone('');
    setAddress('');
    setProductName('');
    setSelectedInventoryId('');
    setProductImage('');
    setTotalPriceStr('0');
    setDepositStr('0');
    setShippingStr('0');
    setShippingPaidBy('customer');
    setShippingPayment(undefined);
    setSelectedBankId('');
    setBankAccountNumber('');
    setBankAccountOwner('');
    setDepositMethod(undefined);
    setRemainingMethod(undefined);
    setDeliveryDate(getPhoneLocalDateInputValue());
    setDeliveryDateManuallySet(false);
    setWarranty('');
    setNotes('');
    setAiPasteText('');
    setPaymentDeposit(undefined);
    setPaymentRemaining(undefined);
    setPaymentTransactions([]);
    setManualRemainingStr(null);
    setManualRemainingCollectedBaseline(0);
    setEditingPaymentTransactionId(null);
    setShippingPayment(undefined);
    clearOrderDraftStorage();
  };

  useEffect(() => {
    if (editingOrderId || prefill) setOrderFormExpanded(true);
  }, [editingOrderId, prefill]);

  useEffect(() => {
    if (prefill) {
      const isEditingTarget = Boolean(prefill.editingOrderId);
      setManualRemainingStr(null);
      setManualRemainingCollectedBaseline(0);
      setEditingOrderId(prefill.editingOrderId || null);
      setEditingOrderCode(prefill.editingOrderCode || null);
      setPrefillNotice(prefill.autoFillNotice || '');
      setBypassedValidation(false);
      setFieldIssues({});
      if (isEditingTarget) {
        setCustomerName(normalizeVietnamesePersonName(prefill.customerName || ''));
        setPhone(prefill.phone || '');
        setAddress(normalizeVietnameseAddress(prefill.address || ''));
        setProductName(prefill.productName || '');
        setSelectedInventoryId(prefill.inventoryId || '');
        setProductImage(prefill.productImage || '');
        setTotalPriceStr(
          prefill.totalPrice && prefill.totalPrice > 0 ? formatMoneyInput(prefill.totalPrice) : '0'
        );
        setDepositStr(
          prefill.depositAmount && prefill.depositAmount > 0
            ? formatMoneyInput(prefill.depositAmount)
            : '0'
        );
        setShippingStr(
          prefill.shippingFee && prefill.shippingFee > 0
            ? formatMoneyInput(prefill.shippingFee)
            : ''
        );
        setWarranty(prefill.warranty || '');
        setNotes(prefill.notes || '');
      } else {
        if (prefill.customerName !== undefined) setCustomerName(prefill.customerName);
        if (prefill.phone !== undefined) setPhone(prefill.phone);
        if (prefill.address !== undefined) setAddress(prefill.address);
        if (prefill.productName !== undefined) setProductName(prefill.productName);
        if (prefill.inventoryId !== undefined) setSelectedInventoryId(prefill.inventoryId);
        if (prefill.productImage !== undefined) setProductImage(prefill.productImage);
        if (prefill.totalPrice !== undefined) {
          setTotalPriceStr(prefill.totalPrice > 0 ? formatMoneyInput(prefill.totalPrice) : '0');
        }
        if (prefill.depositAmount !== undefined) {
          setDepositStr(prefill.depositAmount > 0 ? formatMoneyInput(prefill.depositAmount) : '0');
        }
        if (prefill.shippingFee !== undefined) {
          setShippingStr(prefill.shippingFee > 0 ? formatMoneyInput(prefill.shippingFee) : '0');
        }
        if (prefill.warranty !== undefined) setWarranty(prefill.warranty);
        if (prefill.notes !== undefined) setNotes(prefill.notes);
      }
      if (prefill.depositMethod) setDepositMethod(prefill.depositMethod);
      if (prefill.remainingMethod) setRemainingMethod(prefill.remainingMethod);
      if (prefill.deliveryDate) {
         setDeliveryDate(prefill.deliveryDate);
        setDeliveryDateManuallySet(true);
       }
      if (prefill.bankAccountNumber !== undefined) setBankAccountNumber(prefill.bankAccountNumber);
      if (prefill.bankAccountOwner !== undefined) setBankAccountOwner(prefill.bankAccountOwner);

      if (prefill.paymentDeposit) {
        setPaymentDeposit(prefill.paymentDeposit);
      } else if (isEditingTarget) {
        setPaymentDeposit(undefined);
      }

      if (prefill.paymentRemaining) {
        setPaymentRemaining(prefill.paymentRemaining);
      } else if (isEditingTarget) {
        setPaymentRemaining(undefined);
      }
      onClearPrefill();
    }
  }, [prefill, onClearPrefill, savedBank]);

  const startEditingOrder = (order: Order) => {
    setEditingOrderId(order.id);
    setEditingOrderCode(order.orderCode);
    setPrefillNotice(
      `Đang sửa lại đơn #${order.orderCode} (lưu sẽ cập nhật trực tiếp, không tạo trùng).`
    );
    setHabitFillNotice('');
    setHabitSuggestedPrice(null);
    setBypassedValidation(false);
    setFieldIssues({});

    setCustomerName(normalizeVietnamesePersonName(order.customerName || ''));
    setPhone(order.phone || '');
    setAddress(normalizeVietnameseAddress(order.address || ''));
    setProductName(order.productName || '');
    setSelectedInventoryId(order.inventoryId || '');
    setProductImage(order.productImage || '');
    setTotalPriceStr(order.totalPrice > 0 ? formatMoneyInput(order.totalPrice) : '0');
    setDepositStr(order.depositAmount > 0 ? formatMoneyInput(order.depositAmount) : '0');
    setShippingStr(order.shippingFee > 0 ? formatMoneyInput(order.shippingFee) : '0');
    setDepositMethod(order.depositMethod);
    setRemainingMethod(order.remainingMethod);
    setDeliveryDate(order.deliveryDate || getPhoneLocalDateInputValue());
     setDeliveryDateManuallySet(true);
    setWarranty(order.warranty || '');
    setNotes(order.notes || '');

    const matchedBank =
      VIETNAMESE_BANKS.find(
        (b) =>
          b.id === order.bankId ||
          (order.bankName && b.shortName.toLowerCase().includes(order.bankName.toLowerCase()))
      ) ||
      VIETNAMESE_BANKS.find((b) => b.id === savedBank.bankId) ||
      VIETNAMESE_BANKS[0];

    setSelectedBankId(matchedBank.id);
    setBankAccountNumber(order.bankAccountNumber || '');
    setBankAccountOwner(order.bankAccountOwner || '');

    if (order.paymentDeposit) {
      setPaymentDeposit(order.paymentDeposit);
    } else if (order.depositAmount > 0) {
      setPaymentDeposit(
        order.depositMethod === 'transfer'
          ? {
              method: 'transfer',
              amount: order.depositAmount,
              bankName: order.bankName || matchedBank.shortName,
              bankCode: matchedBank.code,
              bankLogo: matchedBank.logo,
              accountNumber: order.bankAccountNumber || savedBank.accountNumber,
              accountName: order.bankAccountOwner || savedBank.accountOwner,
            }
          : { method: 'cash', amount: order.depositAmount }
      );
    } else {
      setPaymentDeposit(undefined);
    }

    setPaymentRemaining(order.paymentRemaining);
    const existingTransactions = Array.isArray(order.paymentTransactions) ? order.paymentTransactions : [];
    setPaymentTransactions(existingTransactions);
    setManualRemainingStr(formatMoneyInput(Math.max(0, Number(order.remainingAmount) || 0)));
    setManualRemainingCollectedBaseline(existingTransactions.reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0));
    setEditingPaymentTransactionId(null);
    setShippingPayment(order.shippingPayment);
    setShippingPaidBy(order.shippingPaidBy || 'customer');
    setOrderFormExpanded(true);
    onSpeakAction(`Mở sửa đơn ${order.orderCode} của ${order.customerName}`);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const totalPrice = parseMoneyInput(totalPriceStr);
  const depositAmount = parseMoneyInput(depositStr);
  const shippingFee = parseMoneyInput(shippingStr);
  const shippingAdjustment = shippingPaidBy === 'customer' ? shippingFee : 0;
  const remainingCollected = paymentTransactions.reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0);
  const calculatedRemainingAmount = Math.max(0, totalPrice + shippingAdjustment - depositAmount - remainingCollected);
  const manualRemainingDelta = remainingCollected - manualRemainingCollectedBaseline;
  const remainingAmount = manualRemainingStr !== null ? Math.max(0, parseMoneyInput(manualRemainingStr) - manualRemainingDelta) : calculatedRemainingAmount;
  const handleManualRemainingChange = (value: string) => { setManualRemainingCollectedBaseline(remainingCollected); setManualRemainingStr(formatMoneyInput(value)); setBypassedValidation(false); };
  const handleManualRemainingBlur = () => { if (manualRemainingStr !== null) setManualRemainingStr(formatMoneyInput(manualRemainingStr)); };


  useEffect(() => {
    setShippingPayment((prev) => shippingFee <= 0 ? undefined : prev && prev.amount !== shippingFee ? { ...prev, amount: shippingFee } : prev);
  }, [shippingFee]);

  const selectedBank = VIETNAMESE_BANKS.find((b) => b.id === selectedBankId);

  const validateLiveRules = (): Partial<Record<ValidationField, FieldValidationIssue>> => {
    const issues: Partial<Record<ValidationField, FieldValidationIssue>> = {};
    const expectedTotal = totalPrice + (shippingPaidBy === 'customer' ? shippingFee : 0);
    const effectiveDep = paymentDeposit ? paymentDeposit.amount : depositAmount;
    const effectiveRem = remainingAmount;

    if (totalPrice > 0 && effectiveDep > expectedTotal) {
      issues.depositAmount = {
        field: 'depositAmount',
        message: `Tiền cọc (${formatVND(effectiveDep)}) đang lớn hơn giá máy (${formatVND(totalPrice)}).`,
        speech: `Anh Lương ơi, tiền cọc ${formatVNMoneySpeech(effectiveDep)} lớn hơn giá máy ${formatVNMoneySpeech(totalPrice)} rồi anh, anh kiểm tra lại đi, cọc không được lớn hơn giá máy đâu`,
      };
    } else if (
      totalPrice > 0 &&
      manualRemainingStr === null &&
      (paymentDeposit || paymentRemaining || paymentTransactions.length > 0) &&
      effectiveDep + remainingCollected + effectiveRem !== expectedTotal
    ) {
      issues.paymentSplit = {
        field: 'paymentSplit',
        message: `Cọc ${formatVND(effectiveDep)} + Đã thu ${formatVND(remainingCollected)} + Còn nợ ${formatVND(effectiveRem)} ≠ Tổng ${formatVND(expectedTotal)}`,
        speech: `Anh ơi, tiền cọc cộng các lần đã thu và số còn nợ không khớp tổng đơn, anh kiểm tra lại giúp em`,
      };
    }

    if (phone.trim()) {
      const hasLetters = /[a-zA-Z]/.test(phone);
      if (hasLetters || !isValidVNPhone(phone)) {
        issues.phone = {
          field: 'phone',
          message: 'SĐT Việt Nam chưa hợp lệ. Hỗ trợ 0..., +84..., 84..., 0084...; có thể nhập khoảng trắng hoặc dấu gạch nối.',
          speech: 'SĐT anh nhập chưa đúng định dạng Việt Nam',
        };
      }
    }

    const todayIso = getPhoneLocalDateInputValue();
    if (deliveryDate && deliveryDate < todayIso && !editingOrderId) {
      issues.deliveryDate = {
        field: 'deliveryDate',
        message: `Ngày giao ${deliveryDate} là ngày đã qua.`,
        speech: 'Ngày giao anh chọn đã qua rồi anh',
      };
    }

    return issues;
  };

  // Real-time check while typing (never waits for Lưu đơn!)
  useEffect(() => {
    if (!isActive) return;
    if (skipInitialLiveSpeechRef.current) {
      skipInitialLiveSpeechRef.current = false;
      return;
    }
    if (liveDebounceRef.current) window.clearTimeout(liveDebounceRef.current);

    liveDebounceRef.current = window.setTimeout(() => {
      const liveIssues = validateLiveRules();
      setFieldIssues((prev) => {
        const merged: Partial<Record<ValidationField, FieldValidationIssue>> = { ...liveIssues };
        if (prev.customerName && !customerName.trim()) merged.customerName = prev.customerName;
        if (prev.productName && !productName.trim()) merged.productName = prev.productName;
        if (prev.totalPrice && totalPrice <= 0) merged.totalPrice = prev.totalPrice;
        return merged;
      });

      const firstLive =
        liveIssues.depositAmount ||
        liveIssues.paymentSplit ||
        liveIssues.phone ||
        liveIssues.deliveryDate;

      if (firstLive) {
        const sig = `${firstLive.field}:${firstLive.message}`;
        if (lastSpokenIssueSigRef.current !== sig && !bypassedValidation) {
          lastSpokenIssueSigRef.current = sig;
          onSpeakUrgent(firstLive.speech);
        }
      } else {
        lastSpokenIssueSigRef.current = '';
      }
    }, 1800);

    return () => {
      if (liveDebounceRef.current) window.clearTimeout(liveDebounceRef.current);
    };
  }, [
    isActive,
    totalPrice,
    depositAmount,
    shippingFee,
    paymentDeposit,
    paymentRemaining,
    paymentTransactions,
    phone,
    deliveryDate,
    editingOrderId,
    bypassedValidation,
  ]);

  // Habit Learning: Offer optional 1-tap suggested price (never silently auto-fill money amounts)
  useEffect(() => {
    if (!isActive || editingOrderId || !learnedHabits?.topProduct) return;
    const typedNorm = stripAccentsLower(productName);
    const topNorm = stripAccentsLower(learnedHabits.topProduct.name);
    if (
      typedNorm.length >= 4 &&
      (typedNorm === topNorm || topNorm.includes(typedNorm) || typedNorm.includes(topNorm)) &&
      totalPrice <= 0 &&
      habitAutoPricedRef.current !== topNorm
    ) {
      habitAutoPricedRef.current = topNorm;
      const p = learnedHabits.topProduct.typicalPrice;
      if (p > 0) {
        setHabitSuggestedPrice({ name: learnedHabits.topProduct.name, price: p });
        setHabitFillNotice(
          `Anh hay bán ${learnedHabits.topProduct.name} (giá quen ${formatVND(p)}). Bấm áp dụng nếu anh muốn điền nhanh.`
        );
      }
    }
  }, [isActive, editingOrderId, productName, totalPrice, learnedHabits]);

  const matchingCustomers = customers.filter(
    (c) =>
      customerName.trim().length > 0 &&
      (c.name.toLowerCase().includes(customerName.toLowerCase()) || c.phone.includes(customerName))
  );

  const uniqueAddresses = Array.from(
    new Set([
      ...customers.map((c) => c.address).filter(Boolean),
      'Đường Tên Lửa, Bình Trị Đông B, Bình Tân, TP.HCM',
      'Kinh Dương Vương, An Lạc, Bình Tân, TP.HCM',
      'Quốc Lộ 1A, Bình Hưng Hòa, Bình Tân, TP.HCM',
      '293 Nguyễn Văn Linh, Phúc Lợi, Long Biên, Hà Nội',
    ])
  ).filter((a) => address.trim().length > 0 && a.toLowerCase().includes(address.toLowerCase()));

  const hasUsableParsedOrder = (parsed: Record<string, unknown> | null | undefined): boolean => {
    if (!parsed) return false;
    return Boolean(
      (typeof parsed.customerName === 'string' && parsed.customerName.trim()) ||
      (typeof parsed.phone === 'string' && parsed.phone.trim()) ||
      (typeof parsed.address === 'string' && parsed.address.trim()) ||
      (typeof parsed.productName === 'string' && parsed.productName.trim()) ||
      (typeof parsed.totalPrice === 'number' && parsed.totalPrice > 0) ||
      (typeof parsed.shippingFee === 'number' && parsed.shippingFee > 0) ||
      (typeof parsed.depositAmount === 'number' && parsed.depositAmount > 0) ||
      (typeof parsed.notes === 'string' && parsed.notes.trim())
    );
  };

  const applyAiParsedOrder = (parsed: Record<string, unknown>) => {
    if (typeof parsed.customerName === 'string' && parsed.customerName) setCustomerName(parsed.customerName);
    if (typeof parsed.phone === 'string' && parsed.phone) setPhone(parsed.phone);
    if (typeof parsed.address === 'string' && parsed.address) setAddress(parsed.address);
    if (typeof parsed.productName === 'string' && parsed.productName) {
      setProductName(parsed.productName);
      const matchedInv = inventory.find((i) =>
        i.name.toLowerCase().includes(String(parsed.productName).toLowerCase())
      );
      if (matchedInv?.imageUrl) setProductImage(matchedInv.imageUrl);
    }
    if (typeof parsed.totalPrice === 'number' && parsed.totalPrice > 0) {
      setManualRemainingStr(null);
      setTotalPriceStr(formatMoneyInput(parsed.totalPrice));
    }
    if (typeof parsed.depositAmount === 'number' && parsed.depositAmount > 0) {
      setManualRemainingStr(null);
      setDepositStr(formatMoneyInput(parsed.depositAmount));
    }
    if (typeof parsed.shippingFee === 'number' && parsed.shippingFee > 0) {
      setManualRemainingStr(null);
      setShippingStr(formatMoneyInput(parsed.shippingFee));
    }
    if (parsed.paymentType === 'cash') setDepositMethod('cash');
    if (parsed.paymentType === 'transfer') setDepositMethod('transfer');
    if (typeof parsed.bankName === 'string' && parsed.bankName) {
      const foundBank = VIETNAMESE_BANKS.find(
        (b) =>
          b.shortName.toLowerCase().includes(String(parsed.bankName).toLowerCase()) ||
          b.code.toLowerCase() === String(parsed.bankName).toLowerCase()
      );
      if (foundBank) setSelectedBankId(foundBank.id);
    }
    if (typeof parsed.warranty === 'string' && parsed.warranty) setWarranty(parsed.warranty);
    if (typeof parsed.notes === 'string' && parsed.notes) setNotes(parsed.notes);
    if (!aiParseFeedbackSpokenRef.current) {
      aiParseFeedbackSpokenRef.current = true;
      onSpeakAction('Đã phân tích và điền thông tin đơn hàng');
    }
  };

  const tryParseOrderLocally = (content: string): boolean => {
    const draft = parseVoiceOrderDraft(
      `tạo đơn ${content}`,
      customers,
      inventory,
      savedBank,
      null
    );
    const phoneHit = extractVNPhoneNumber(content);
    const matchedCust = draft?.customerName
      ? matchCustomerDetails(draft.customerName, customers)
      : null;

    if (draft && (draft.customerName || draft.productName || draft.totalPrice > 0)) {
      applyAiParsedOrder({
        customerName: matchedCust?.name || draft.customerName || '',
        phone: phoneHit || matchedCust?.phone || draft.phone || '',
        address: draft.address || matchedCust?.address || '',
        productName: draft.productName || '',
        totalPrice: draft.totalPrice || 0,
        depositAmount: draft.depositAmount || 0,
        shippingFee: draft.shippingFee || 0,
        paymentType: draft.depositMethod || 'cash',
        bankName: draft.bankName,
        warranty: draft.warranty || '',
      });
      return true;
    }
    return false;
  };

  const handleAiParseText = async (overrideText?: string) => {
    const content = (overrideText ?? aiPasteText).trim();
    if (!content || aiParseLockRef.current) return;
    aiParseLockRef.current = true;
    aiParseFeedbackSpokenRef.current = false;
    setAiError('');

    const connected = await isNetworkConnected();
    if (!connected) {
      if (!tryParseOrderLocally(content)) {
        setAiError('Đã nhận giọng nói nhưng chưa trích xuất được thông tin đơn hàng. Anh kiểm tra nội dung rồi thử lại nhé.');
      }
      onReportAppError?.('wifi_offline');
      aiParseLockRef.current = false;
      return;
    }

    // Only run local-first short-circuit when user explicitly chose [Tự động] mode
    if (settings.onlinePriorityMode === 'auto' && settings.apiSaverMode) {
      const localSuccess = tryParseOrderLocally(content);
      if (localSuccess) { aiParseLockRef.current = false; return; }
    }

    setAiParsing(true);
    try {
      if (hasConfiguredClientSlots()) {
        try {
          const unified = await executeUnifiedOrderParse({ text: content });
          const parsedOrder = unified.order || {};
          if (hasUsableParsedOrder(parsedOrder)) {
            applyAiParsedOrder(parsedOrder);
          } else if (!tryParseOrderLocally(content)) {
            setAiError('Đã nhận giọng nói nhưng chưa trích xuất được thông tin đơn hàng. Anh kiểm tra nội dung rồi thử lại nhé.');
          }
          return;
        } catch (err: unknown) {
          if (err instanceof AllApiKeysExhaustedError) {
            onReportAppError?.('api_key_expired', err.message);
            tryParseOrderLocally(content);
            return;
          }
        }
      }

      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), ONLINE_AI_TIMEOUT_MS);
      try {
        const res = await fetch('/api/ai/parse-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: content,
            preferredProvider: settings.preferredAiProvider || 'gemini',
          }),
          signal: controller.signal,
        });
        const data = await res.json();
        if (res.status === 429 || data.quotaExhausted) {
          onReportAppError?.('api_key_expired');
          tryParseOrderLocally(content);
          return;
        }
        if (!res.ok || !data.ok) {
          onReportAppError?.('api_key_expired');
          tryParseOrderLocally(content);
          return;
        }
        const parsedOrder = data.order || {};
        if (hasUsableParsedOrder(parsedOrder)) {
          applyAiParsedOrder(parsedOrder);
        } else if (!tryParseOrderLocally(content)) {
          setAiError('Đã nhận giọng nói nhưng chưa trích xuất được thông tin đơn hàng. Anh kiểm tra nội dung rồi thử lại nhé.');
        }
      } finally {
        window.clearTimeout(timer);
      }
    } catch {
      const stillConnected = await isNetworkConnected();
      onReportAppError?.(stillConnected ? 'api_key_expired' : 'wifi_offline');
      tryParseOrderLocally(content);
    } finally {
      setAiParsing(false);
      aiParseLockRef.current = false;
    }
  };

  const handleAiScanImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || aiParseLockRef.current) return;
    aiParseLockRef.current = true;
    aiParseFeedbackSpokenRef.current = false;
    const connected = await isNetworkConnected();
    if (!connected) {
      onReportAppError?.('wifi_offline');
      aiParseLockRef.current = false;
      return;
    }
    setAiParsing(true);
    setAiError('');
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const imgData = typeof reader.result === 'string' ? reader.result : '';
        if (hasConfiguredClientSlots()) {
          try {
            const unified = await executeUnifiedOrderParse({
              imageBase64: imgData,
              mimeType: file.type || 'image/jpeg',
            });
            applyAiParsedOrder(unified.order || {});
            return;
          } catch (err: unknown) {
            if (err instanceof AllApiKeysExhaustedError) {
              onReportAppError?.('api_key_expired', err.message);
              return;
            }
          }
        }

        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), ONLINE_AI_TIMEOUT_MS);
        try {
          const res = await fetch('/api/ai/parse-order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageBase64: imgData,
              mimeType: file.type || 'image/jpeg',
            }),
            signal: controller.signal,
          });
          const data = await res.json();
          if (res.status === 429 || data.quotaExhausted || !res.ok || !data.ok) {
            onReportAppError?.('api_key_expired');
            return;
          }
          applyAiParsedOrder(data.order || {});
        } finally {
          window.clearTimeout(timer);
        }
      } catch {
        const stillConnected = await isNetworkConnected();
        onReportAppError?.(stillConnected ? 'api_key_expired' : 'wifi_offline');
      } finally {
        setAiParsing(false);
        aiParseLockRef.current = false;
      }
    };
    reader.onerror = () => { setAiParsing(false); aiParseLockRef.current = false; setAiError('Không đọc được ảnh đơn hàng. Anh thử chọn lại ảnh nhé.'); };
    reader.readAsDataURL(file);
  };

  const clearVoiceOrderSilenceTimeout = () => {
    if (voiceOrderSilenceTimerRef.current !== null) {
      window.clearTimeout(voiceOrderSilenceTimerRef.current);
      voiceOrderSilenceTimerRef.current = null;
    }
  };

  const finishVoiceOrderCapture = (sessionId = voiceOrderSessionIdRef.current) => {
    if (
      sessionId !== voiceOrderSessionIdRef.current ||
      !voiceOrderSessionActiveRef.current ||
      voiceOrderFinalizingRef.current
    ) return;

    voiceOrderFinalizingRef.current = true;
    voiceOrderSessionActiveRef.current = false;
    voiceOrderSessionIdRef.current += 1;
    clearVoiceOrderSilenceTimeout();
    if (voiceOrderRestartTimerRef.current !== null) {
      window.clearTimeout(voiceOrderRestartTimerRef.current);
      voiceOrderRestartTimerRef.current = null;
    }

    const recognition = voiceOrderRecognitionRef.current;
    voiceOrderRecognitionRef.current = null;
    try { recognition?.stop(); } catch { /* Recognition may already have ended. */ }

    const finalized = voiceOrderTranscriptRef.current.trim();
    const pending = voiceOrderPendingInterimRef.current.trim();
    const transcript = pending && !finalized.toLowerCase().endsWith(pending.toLowerCase())
      ? [finalized, pending].filter(Boolean).join(' ').trim()
      : finalized;

    voiceOrderPendingInterimRef.current = '';
    voiceOrderSpeechActiveRef.current = false;
    setIsListeningVoice(false);
    audioTaskManager.endListening();

    if (transcript) {
      setAiPasteText(transcript);
      void handleAiParseText(transcript);
    } else {
      setAiError('Chưa nhận được nội dung đơn hàng. Anh bấm mic và nói lại giúp em nhé.');
    }
  };

  const armVoiceOrderSilenceTimeout = (sessionId: number) => {
    if (
      sessionId !== voiceOrderSessionIdRef.current ||
      !voiceOrderSessionActiveRef.current ||
      voiceOrderSpeechActiveRef.current
    ) return;
    clearVoiceOrderSilenceTimeout();
    // The ten-second countdown starts after the last detected speech, never when the mic is first opened.
    voiceOrderSilenceTimerRef.current = window.setTimeout(
      () => finishVoiceOrderCapture(sessionId),
      10_000
    );
  };

  const handleVoiceOrder = () => {
    if (voiceOrderSessionActiveRef.current) {
      finishVoiceOrderCapture(voiceOrderSessionIdRef.current);
      return;
    }

    const SpeechRec = createUnifiedSpeechRecCtor();
    if (!SpeechRec) {
      setAiError('Trình duyệt này chưa hỗ trợ thu âm trực tiếp. Anh hãy dán chữ hoặc dùng trên Android APK.');
      return;
    }

    if (voiceOrderSilenceTimerRef.current !== null) {
      window.clearTimeout(voiceOrderSilenceTimerRef.current);
      voiceOrderSilenceTimerRef.current = null;
    }
    if (voiceOrderRestartTimerRef.current !== null) {
      window.clearTimeout(voiceOrderRestartTimerRef.current);
      voiceOrderRestartTimerRef.current = null;
    }

    voiceOrderTranscriptRef.current = '';
    voiceOrderPendingInterimRef.current = '';
    voiceOrderSpeechActiveRef.current = false;
    voiceOrderFinalizingRef.current = false;
    voiceOrderSessionActiveRef.current = true;
    const sessionId = ++voiceOrderSessionIdRef.current;

    setIsListeningVoice(true);
    setAiError('');
    setAiPasteText('');
    audioTaskManager.beginListening(true);
    onSpeakAction('Đang nghe anh đọc thông tin đơn hàng. Anh cứ nói hết nội dung, em chỉ phân tích sau khi anh im lặng đủ 10 giây.');

    const sessionIsCurrent = () =>
      voiceOrderSessionActiveRef.current &&
      !voiceOrderFinalizingRef.current &&
      sessionId === voiceOrderSessionIdRef.current;

    const scheduleRecognitionRestart = (delayMs: number) => {
      if (!sessionIsCurrent()) return;
      if (voiceOrderRestartTimerRef.current !== null) {
        window.clearTimeout(voiceOrderRestartTimerRef.current);
      }
      voiceOrderRestartTimerRef.current = window.setTimeout(() => {
        voiceOrderRestartTimerRef.current = null;
        if (sessionIsCurrent()) startRecognition();
      }, delayMs);
    };

    const appendFinalTranscript = (text: string) => {
      const value = text.trim();
      if (!value) return;
      const current = voiceOrderTranscriptRef.current.trim();
      if (
        current === value ||
        current.toLowerCase().endsWith((' ' + value).toLowerCase())
      ) return;
      voiceOrderTranscriptRef.current = current ? current + ' ' + value : value;
    };

    const startRecognition = () => {
      if (!sessionIsCurrent()) return;
      const recognition: any = new SpeechRec();
      voiceOrderRecognitionRef.current = recognition;
      recognition.lang = 'vi-VN';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onspeechstart = () => {
        if (!sessionIsCurrent()) return;
        voiceOrderSpeechActiveRef.current = true;
        clearVoiceOrderSilenceTimeout();
      };

      recognition.onspeechend = () => {
        if (!sessionIsCurrent()) return;
        voiceOrderSpeechActiveRef.current = false;
        armVoiceOrderSilenceTimeout(sessionId);
      };

      recognition.onresult = (event: any) => {
        if (!sessionIsCurrent()) return;
        let heardSpeech = false;
        const interimParts: string[] = [];

        for (let i = event.resultIndex ?? 0; i < (event.results?.length ?? 0); i++) {
          const result = event.results[i];
          const text = result?.[0]?.transcript?.trim();
          if (!text) continue;
          heardSpeech = true;
          if (result.isFinal) {
            appendFinalTranscript(text);
            voiceOrderPendingInterimRef.current = '';
          } else {
            interimParts.push(text);
          }
        }

        if (interimParts.length) {
          voiceOrderPendingInterimRef.current = interimParts.join(' ').trim();
        }

        if (heardSpeech) {
          if (voiceOrderSpeechActiveRef.current) clearVoiceOrderSilenceTimeout();
          else armVoiceOrderSilenceTimeout(sessionId);
        }

        const finalText = voiceOrderTranscriptRef.current.trim();
        const interimText = voiceOrderPendingInterimRef.current.trim();
        const preview = [finalText, interimText].filter(Boolean).join(' ').trim();
        if (preview) setAiPasteText(preview);
      };

      recognition.onerror = (ev: any) => {
        if (!sessionIsCurrent()) return;
        if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          voiceOrderSessionActiveRef.current = false;
          voiceOrderSessionIdRef.current += 1;
          voiceOrderFinalizingRef.current = true;
          clearVoiceOrderSilenceTimeout();
          if (voiceOrderRestartTimerRef.current !== null) {
            window.clearTimeout(voiceOrderRestartTimerRef.current);
            voiceOrderRestartTimerRef.current = null;
          }
          const failedRecognition = voiceOrderRecognitionRef.current;
          voiceOrderRecognitionRef.current = null;
          try { failedRecognition?.stop(); } catch { /* Ignore permission shutdown errors. */ }
          setIsListeningVoice(false);
          audioTaskManager.endListening();
          onReportAppError?.('mic_permission');
        } else if (ev?.error !== 'no-speech' && ev?.error !== 'aborted') {
          setAiError('Micro bị gián đoạn. Em đang tiếp tục nghe đơn hàng...');
        }
      };

      recognition.onend = () => {
        if (!sessionIsCurrent()) return;
        if (voiceOrderRecognitionRef.current === recognition) {
          voiceOrderRecognitionRef.current = null;
        }
        // Some Android speech services end a segment after one phrase. Keep the same
        // order session alive and restart recognition without finalizing the order.
        if (voiceOrderSpeechActiveRef.current) {
          voiceOrderSpeechActiveRef.current = false;
          armVoiceOrderSilenceTimeout(sessionId);
        }
        scheduleRecognitionRestart(180);
      };

      try {
        recognition.start();
      } catch {
        if (voiceOrderRecognitionRef.current === recognition) {
          voiceOrderRecognitionRef.current = null;
        }
        scheduleRecognitionRestart(350);
      }
    };

    startRecognition();
  };

  const handleProductImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setProductImage(compressed);
    } catch {
      // Ignore invalid image file
    }
  };

  const focusField = (field: ValidationField) => {
    const el = fieldRefs.current[field];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (typeof (el as HTMLInputElement).focus === 'function') {
        (el as HTMLInputElement).focus();
      }
    }
  };

  const collectSubmitIssues = (): Partial<Record<ValidationField, FieldValidationIssue>> => {
    const issues = validateLiveRules();

    if (!customerName.trim()) {
      issues.customerName = {
        field: 'customerName',
        message: 'Anh chưa nhập tên khách hàng.',
        speech: 'Anh chưa nhập tên khách',
      };
    }

    if (!phone.trim()) {
      issues.phone = {
        field: 'phone',
        message: 'Anh chưa nhập SĐT khách (hỗ trợ 0..., +84..., 84..., 0084...).',
        speech: 'SĐT anh nhập sai rồi, SĐT phải 10 số',
      };
    }

    if (!productName.trim()) {
      issues.productName = {
        field: 'productName',
        message: 'Anh chưa nhập tên máy.',
        speech: 'Anh chưa nhập tên máy',
      };
    }

    if (totalPrice <= 0) {
      issues.totalPrice = {
        field: 'totalPrice',
        message: 'Giá bán máy đang bằng 0 hoặc còn trống.',
        speech: 'Anh chưa nhập giá máy kìa',
      };
    }

    return issues;
  };

  const executeOrderSave = () => {
    const selectedName = stripAccentsLower(productName.trim());
    const exactInventoryMatches = inventory.filter((item) =>
      stripAccentsLower(item.name) === selectedName
    );
    const selectedInventory = selectedInventoryId
      ? inventory.find((item) => item.id === selectedInventoryId)
      : exactInventoryMatches.length === 1 ? exactInventoryMatches[0] : undefined;
    if (selectedInventoryId && (
      !selectedInventory
      || stripAccentsLower(selectedInventory.name) !== selectedName
    )) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Máy trong kho',
        message: 'Máy đã chọn không còn khớp với tên máy. Vui lòng chọn lại máy từ Kho.',
      });
      return;
    }
    if (selectedInventory) {
      const existingOrder = editingOrderId
        ? orders.find((order) => order.id === editingOrderId)
        : undefined;
      const requiredQuantity = Math.max(1, Math.floor(Number(existingOrder?.quantity) || 1));
      // Existing orders retain their saved quantity; new orders default to one unit.
      // The returnedStock helper mirrors App.tsx reconciliation for the old deduction.
      const returnedQuantity = getReturnedOrderStockQuantity(existingOrder, selectedInventory, inventory);
      const availableQuantity = Number(selectedInventory.stock || 0) + returnedQuantity;
      if (availableQuantity < requiredQuantity) {
        showCapsuleNotice({
          severity: 'warning',
          title: 'Không đủ tồn kho',
          message: `Máy ${selectedInventory.name} chỉ còn ${Math.max(0, availableQuantity)} chiếc, không đủ để lưu đơn này.`,
        });
        return;
      }
    }

    const finalDepositMethod = paymentDeposit?.method || depositMethod;
    const finalDepositAmount = paymentDeposit ? paymentDeposit.amount : depositAmount;
    const finalRemainingMethod = paymentRemaining?.method || remainingMethod;
    const finalRemainingAmount = remainingAmount;
    // Preserve legacy payment metadata; new receipts are stored separately.
    const finalPaymentRemaining = paymentRemaining;
    const finalShippingPayment = shippingPayment ? { ...shippingPayment, amount: shippingFee } : undefined;

    const transferDetail =
      paymentDeposit?.method === 'transfer'
        ? paymentDeposit
        : [...paymentTransactions].reverse().find((item) => item.method === 'transfer') ||
          (paymentRemaining?.method === 'transfer' ? paymentRemaining : shippingPayment?.method === 'transfer' ? shippingPayment : undefined);

    const transferBankId = (transferDetail?.bankCode || selectedBank?.id || '').toLowerCase();
    const transferBankName = transferDetail?.bankName || selectedBank?.shortName || '';
    if (transferDetail?.accountNumber?.trim() && transferBankId && transferBankName) {
      onSaveBankAccount({
        bankId: transferBankId,
        bankName: transferBankName,
        accountNumber: transferDetail.accountNumber.trim(),
        accountOwner: transferDetail.accountName?.trim() || '',
      });
    }

    const orderPayload: Omit<Order, 'id' | 'orderCode' | 'createdAt' | 'status'> = {
      customerName: customerName.trim() || 'Khách lẻ',
      phone: phone.trim() || '0900000000',
      address: address.trim(),
      productName: productName.trim() || 'Máy chưa đặt tên',
      inventoryId: inventory.some((item) =>
        item.id === selectedInventoryId
          && stripAccentsLower(item.name) === stripAccentsLower(productName.trim())
      ) ? selectedInventoryId : undefined,
      productImage: productImage || undefined,
      totalPrice,
      depositAmount: finalDepositAmount,
      depositMethod: finalDepositMethod,
      shippingFee,
      shippingPaidBy,
      shippingPayment: finalShippingPayment,
      remainingAmount: finalRemainingAmount,
      remainingMethod: finalRemainingMethod,
      deliveryDate,
      bankId: transferDetail ? (transferDetail.bankCode || selectedBank?.id || undefined)?.toLowerCase() : undefined,
      bankName: transferDetail?.bankName || selectedBank?.shortName || undefined,
      bankAccountNumber: transferDetail?.accountNumber?.trim() || undefined,
      bankAccountOwner: transferDetail?.accountName?.trim() || undefined,
      paymentDeposit,
      paymentRemaining: finalPaymentRemaining,
      paymentTransactions,
      warranty: warranty.trim() || undefined,
      notes: notes.trim() || undefined,
    };

    const wasEdit = Boolean(editingOrderId && onUpdateOrder);
    let saved: Order | null = null;
    try {
      saved = wasEdit && editingOrderId && onUpdateOrder
        ? onUpdateOrder(editingOrderId, orderPayload, { skipActionTts: true })
        : onSaveOrder(orderPayload, { skipActionTts: true });
    } catch (error) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Không thể lưu đơn hàng',
        message: error instanceof Error ? error.message : 'Vui lòng kiểm tra lại máy và số lượng tồn kho.',
      });
      return;
    }
    if (!saved) {
      showCapsuleNotice({
        severity: 'warning',
        title: 'Không thể cập nhật đơn hàng',
        message: 'Đơn hàng không còn tồn tại hoặc dữ liệu đã thay đổi. Vui lòng tải lại danh sách.',
      });
      return;
    }
    showCapsuleNotice({
      severity: 'success',
      title: wasEdit ? 'Đã cập nhật đơn hàng' : 'Đã lưu đơn hàng',
      message: `Đơn hàng ${saved.orderCode ? '#' + saved.orderCode : ''} đã được ${wasEdit ? 'cập nhật' : 'lưu'} thành công.`,
    });

    resetOrderForm();

    // The form collapses after a successful save. Move the viewport to the
    // saved-order section after React commits the layout so Android WebView
    // does not keep the old scroll anchor and visibly jump/shake.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        orderHistoryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    if (saved && onAfterSaveOrder) {
      onAfterSaveOrder(saved, wasEdit);
    } else {
      onSpeakAction('Đã lưu đơn hàng và cập nhật sang danh sách khách');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const issues = collectSubmitIssues();
    const issueList = Object.values(issues).filter((x): x is FieldValidationIssue => Boolean(x));

    if (issueList.length > 0 && !bypassedValidation) {
      setFieldIssues(issues);
      const firstIssue = issueList[0];
      showCapsuleNotice({
        severity: 'warning',
        title: 'Thông tin đơn hàng',
        message: firstIssue.message,
        actions: [
          {
            label: 'Sửa ngay',
            primary: true,
            onClick: () => {
              setBypassedValidation(false);
              focusField(firstIssue.field);
            },
          },
          {
            label: 'Vẫn lưu',
            onClick: () => {
              setBypassedValidation(true);
              setFieldIssues({});
              executeOrderSave();
            },
          },
        ],
      });
      focusField(firstIssue.field);
      return;
    }

    executeOrderSave();
  };

  const renderFieldErrorBubble = (_field: ValidationField) => null;

  return (
    <div className="space-y-6">
      {/* Compact toolbar: order form is opt-in, saved orders remain visible by default. */}
      <div className="app-card p-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOrderFormExpanded((value) => !value)} className="btn-glass-3d min-h-[42px] px-3.5 text-xs font-extrabold flex items-center gap-2">
          <Icon3D name="orders" size={28} />
          <span>{orderFormExpanded ? 'Đóng form' : '+ Tạo đơn mới'}</span>
        </button>
        <div className="min-w-[145px] flex-1">
          <input type="search" value={orderSearch} onChange={(event) => setOrderSearch(event.target.value)} placeholder="Tìm tên, SĐT, mã đơn, máy..." aria-label="Tìm đơn đã lưu" className="app-input min-h-[42px] w-full rounded-xl px-3 text-xs" />
        </div>
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Số cột danh sách đơn đã lưu">
          {([1, 2, 3] as const).map((columns) => (
            <button key={columns} type="button" aria-pressed={savedOrderColumns === columns} onClick={() => setSavedOrderColumns(columns)} className={'min-h-[36px] min-w-[38px] rounded-lg border px-2 text-xs font-extrabold ' + (savedOrderColumns === columns ? 'border-violet-500 bg-violet-500 text-white shadow-md' : 'border-white/50 bg-white/35 app-text-muted')}>{columns}</button>
          ))}
        </div>
      </div>
      {orderFormExpanded && (
        <>
      {/* AI Smart Order Parser Card */}
      <div className="app-card p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Icon3D name="sparkle" size={48} />
            <div>
              <h2 className="text-base font-extrabold">Tạo đơn bằng AI thông minh</h2>
              <p className="text-xs app-text-muted">
                Dán tin nhắn Zalo, nói giọng nói hoặc quét ảnh — Ưu tiên phân tích nội bộ không tốn API Key.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleVoiceOrder}
              className={`${isListeningVoice ? 'btn-glass-3d' : 'btn-glass-secondary'} min-h-[42px] px-3.5 py-2 text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap`}
            >
              <Icon3D name="mic" size={28} />
              <span>{isListeningVoice ? 'Đang nghe...' : 'Giọng nói tạo đơn'}</span>
            </button>
            <label className="btn-glass-secondary min-h-[42px] px-3.5 py-2 text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap">
              <Icon3D name="camera" size={28} />
              <span>Quét ảnh đơn</span>
              <input type="file" accept="image/*" onChange={handleAiScanImage} className="hidden" />
            </label>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <textarea
            rows={2}
            value={aiPasteText}
            onChange={(e) => setAiPasteText(e.target.value)}
            placeholder='VD: "Anh Sơn 0909123456 ở Bình Tân chốt máy chặt da giá 5tr cọc 500k chuyển khoản ACB"'
            className="flex-1 p-3.5 text-sm app-input resize-none"
          />
          <button
            type="button"
            onClick={() => handleAiParseText()}
            disabled={aiParsing || !aiPasteText.trim()}
            className="btn-glass-3d min-h-[48px] px-5 text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Icon3D name="sparkle" size={28} className={aiParsing ? 'animate-spin' : ''} />
            <span>{aiParsing ? 'Đang phân tích...' : 'Phân tích & Điền'}</span>
          </button>
        </div>
        {aiError && <p className="text-xs text-red-600 font-bold">{aiError}</p>}
      </div>

        <form
          ref={formRef}
          noValidate
          onSubmit={handleSubmit}
          className="app-card p-3 md:p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/40 pb-3">
            <div className="flex items-center gap-3">
              <Icon3D name="orders" size={36} />
              <h2 className="text-lg font-extrabold">
                {editingOrderId
                  ? `Đang sửa đơn #${editingOrderCode || ''}`
                  : 'Thông tin đơn hàng mới'}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {editingOrderId ? (
                <button
                  type="button"
                  onClick={() => {
                    resetOrderForm();
                    onSpeakAction('Đã hủy sửa đơn');
                  }}
                  className="btn-glass-secondary min-h-[32px] px-3 text-xs font-bold cursor-pointer"
                >
                  Hủy sửa
                </button>
              ) : hasUnsavedDraft ? (
                <button
                  type="button"
                  onClick={() => {
                    resetOrderForm();
                    onSpeakAction('Đã xóa nháp đơn hàng');
                  }}
                  className="btn-glass-secondary min-h-[32px] px-3 text-xs font-bold cursor-pointer"
                >
                  Xóa nháp
                </button>
              ) : null}
              <span className="text-xs app-text-muted font-semibold">
                {editingOrderId ? 'Lưu đè vào đơn cũ (không tạo trùng)' : 'Lưu xong tự đọc lại đơn'}
              </span>
              <button type="button" onClick={() => setOrderFormExpanded(false)} className="btn-glass-secondary min-h-[36px] shrink-0 px-3 text-xs font-extrabold">Thu gọn</button>
            </div>
          </div>

          <div className="space-y-3">
          {/* Fixed Seller Identity Auto-filled (Part 2) */}
          <div className="app-card-muted px-2.5 py-2 flex items-center gap-2 text-[11px] min-w-0">
            <Icon3D name="bank" size={28} />
            <span className="min-w-0 flex-1 truncate font-bold">
              {settings.ownerName || OWNER_IDENTITY.fullName} · {(settings.shopAddress || OWNER_IDENTITY.shopAddress).replace(/\bQuận\s+/gi, '')}
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono font-extrabold text-violet-700 dark:text-violet-300">{savedBank.bankName} · {savedBank.accountNumber}</span>
          </div>

          {prefillNotice && !editingOrderId && (
            <div className="p-3 rounded-2xl bg-violet-500/20 border border-white/70 text-xs font-extrabold text-violet-900 dark:text-violet-100">
              {prefillNotice}
            </div>
          )}

          {habitFillNotice && (
            <div className="p-3 rounded-2xl bg-emerald-500/18 border border-emerald-400/60 text-xs font-extrabold text-emerald-900 dark:text-emerald-100 flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 flex-1">💡 {habitFillNotice}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {habitSuggestedPrice && habitSuggestedPrice.price > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTotalPriceStr(formatMoneyInput(habitSuggestedPrice.price));
                      onSpeakAction(
                        `Đã áp dụng giá ${formatVNMoneySpeech(habitSuggestedPrice.price)}`
                      );
                      setHabitFillNotice('');
                      setHabitSuggestedPrice(null);
                    }}
                    className="btn-glass-3d min-h-[30px] px-2.5 text-[11px] font-extrabold cursor-pointer"
                  >
                    Áp dụng {formatVND(habitSuggestedPrice.price)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setHabitFillNotice('');
                    setHabitSuggestedPrice(null);
                  }}
                  aria-label="Đóng gợi ý giá"
                  className="w-6 h-6 rounded-full bg-white/40 hover:bg-white/70 dark:bg-slate-800/60 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 relative">
              <label className="text-xs font-bold">Tên khách hàng</label>
              <input
                ref={(el) => {
                  fieldRefs.current.customerName = el;
                }}
                type="text"
                value={customerName}
                onFocus={() => setShowNameSug(true)}
                onBlur={() => { setCustomerName((v) => normalizeVietnamesePersonName(v)); setTimeout(() => setShowNameSug(false), 180); }}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  setShowNameSug(true);
                  setBypassedValidation(false);
                }}
                placeholder="Nhập tên khách..."
                className={`w-full min-h-[44px] px-3.5 text-sm app-input ${
                  fieldIssues.customerName ? 'input-error-shake' : ''
                }`}
              />
              {renderFieldErrorBubble('customerName')}
              {showNameSug && matchingCustomers.length > 0 && (
                <div className="absolute z-20 left-0 right-0 top-full mt-1 app-card overflow-hidden">
                  {safeArray<Customer>(matchingCustomers).slice(0, 4).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setCustomerName(c.name);
                        setPhone(c.phone);
                        if (c.address) setAddress(c.address);
                        setShowNameSug(false);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs hover:bg-white/30 flex items-center justify-between cursor-pointer"
                    >
                      <span className="font-bold">{c.name}</span>
                      <span className="font-mono app-text-muted">{c.phone}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold">Số điện thoại / Zalo</label>
              <div className="flex items-center gap-1.5">
                <input
                  ref={(el) => {
                    fieldRefs.current.phone = el;
                  }}
                  type="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(normalizeVNPhoneInput(e.target.value));
                    setBypassedValidation(false);
                  }}
                  onBlur={() => {
                    if (phone.trim()) {
                      setPhone((prev) => normalizeVNPhoneInput(prev));
                    }
                  }}
                  placeholder="+84909xxxxxx hoặc 0909xxxxxx"
                  className={`flex-1 min-w-0 min-h-[44px] px-3.5 text-sm font-mono app-input ${
                    fieldIssues.phone ? 'input-error-shake' : ''
                  }`}
                />
                <button
                  type="button"
                  onClick={handlePickPhoneFromContacts}
                  title="Chọn số từ Danh bạ điện thoại"
                  aria-label="Mở danh bạ điện thoại"
                  className="btn-glass-secondary min-h-[44px] px-3 flex items-center gap-1 text-xs font-extrabold cursor-pointer shrink-0"
                >
                  <span>📒</span>
                  <span className="hidden sm:inline">Danh bạ</span>
                </button>
              </div>
              {renderFieldErrorBubble('phone')}
            </div>
          </div>

          <div className="space-y-1.5 relative">
            <label className="text-xs font-bold">Địa chỉ giao máy</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={address}
                onFocus={() => setShowAddressSug(true)}
                onBlur={() => { setAddress((v) => normalizeVietnameseAddress(v)); setTimeout(() => setShowAddressSug(false), 180); }}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setShowAddressSug(true);
                }}
                placeholder="Số nhà, đường, quận/huyện..."
                className="flex-1 min-h-[44px] px-3.5 text-sm app-input"
              />
              <button
                type="button"
                onClick={() => {
                  onSpeakAction('Đang mở bản đồ OpenStreetMap chỉ đường');
                  setShowOrderMapModal(true);
                }}
                title="Mở bản đồ OpenStreetMap chỉ đường & chọn vị trí"
                className="btn-glass-secondary min-h-[44px] px-3.5 flex items-center gap-1.5 text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                <Icon3D name="address" size={28} />
                <span>Maps</span>
              </button>
            </div>
            {showAddressSug && uniqueAddresses.length > 0 && (
              <div className="absolute z-20 left-0 right-16 top-full mt-1 app-card overflow-hidden">
                {safeArray<string>(uniqueAddresses).slice(0, 4).map((addr) => (
                  <button
                    key={addr}
                    type="button"
                    onClick={() => {
                      setAddress(addr);
                      setShowAddressSug(false);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs hover:bg-white/30 cursor-pointer"
                  >
                    {addr}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold">Tên máy & Hình ảnh máy</label>
              <select
                aria-label="Chọn nhanh máy từ Kho"
                value={selectedInventoryId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedInventoryId(val);
                  const foundInv = inventory.find((i) => i.id === val);
                  if (foundInv) {
                    setProductName(foundInv.name);
                    setManualRemainingStr(null);
                    setTotalPriceStr(formatMoneyInput(foundInv.price));
                    if (foundInv.imageUrl) setProductImage(foundInv.imageUrl);
                    const condWarranty = foundInv.condition?.match(
                      /bảo hành\s+([^,.;]+)/i
                    )?.[1];
                    if (condWarranty) {
                      setWarranty(condWarranty.trim());
                    }
                  }
                }}
                className="text-xs px-3 py-1.5 app-input cursor-pointer"
              >
                <option value="">
                  {inventory.length > 0
                    ? `-- Chọn nhanh từ Kho (${inventory.length}) --`
                    : '-- Kho chưa có máy (thêm ở tab Kho) --'}
                </option>
                {inventory.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({formatVND(i.price)})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-2 items-center">
              <input
                ref={(el) => {
                  fieldRefs.current.productName = el;
                }}
                type="text"
                value={productName}
                onChange={(e) => {
                  setProductName(e.target.value);
                  setSelectedInventoryId('');
                  setBypassedValidation(false);
                }}
                placeholder="VD: Máy chặt da, Máy gò mũi giày..."
                className={`flex-1 min-h-[44px] px-3.5 text-sm app-input ${
                  fieldIssues.productName ? 'input-error-shake' : ''
                }`}
              />
              {productImage && <img src={productImage} alt="Ảnh máy" className="h-10 w-10 shrink-0 rounded-lg border border-white/70 object-cover" referrerPolicy="no-referrer" />}
              <label className="btn-glass-secondary min-h-[40px] px-2.5 flex items-center gap-1.5 text-xs font-bold cursor-pointer whitespace-nowrap">
                <Icon3D name="camera" size={28} />
                <span>{productImage ? 'Đổi ảnh' : 'Ảnh máy'}</span>
                <input type="file" accept="image/*" onChange={handleProductImageUpload} className="hidden" />
              </label>
            </div>
            {renderFieldErrorBubble('productName')}
            {productImage && <p className="text-[10px] app-text-muted">Ảnh sẽ tự động gắn vào Phiếu bán hàng khi in.</p>}
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold flex items-center gap-1.5">Giá bán máy (₫) {fieldIssues.totalPrice && <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-black">!</span>}</label>
              <input
                ref={(el) => { fieldRefs.current.totalPrice = el; }}
                type="text"
                inputMode="numeric"
                value={totalPriceStr}
                onChange={(e) => { setManualRemainingStr(null); setTotalPriceStr(formatMoneyInput(e.target.value)); setBypassedValidation(false); }}
                onBlur={() => setTotalPriceStr((v) => v.trim() ? formatMoneyInput(v) : '0')}
                placeholder="0"
                className={`w-full min-h-[44px] px-3.5 text-sm font-mono font-bold tabular-nums app-input ${fieldIssues.totalPrice ? 'input-error-shake border-red-500 bg-red-50/50' : ''}`}
              />
              {totalPrice > 0 && <p className="text-xs font-mono font-bold text-purple-700 dark:text-purple-300">= {formatVND(totalPrice)}</p>}
              {renderFieldErrorBubble('totalPrice')}
            </div>

            <div className="space-y-2">
              <details className="app-card-muted rounded-2xl p-3">
                <summary className="flex min-h-[38px] cursor-pointer list-none items-center justify-between gap-3 text-sm font-extrabold"><span>Tiền khách cọc · {formatVND(depositAmount)}</span><span className="text-xs app-text-muted">Mở ▾</span></summary>
                <div className="mt-3 grid grid-cols-2 items-end gap-2.5">
                  <div className="min-w-0 space-y-1.5"><label className="text-xs font-bold">Số tiền cọc (₫)</label>
                    <input ref={(el) => { fieldRefs.current.depositAmount = el; }} type="text" inputMode="numeric" value={depositStr}
                      onChange={(e) => { const formatted = formatMoneyInput(e.target.value); setManualRemainingStr(null); setDepositStr(formatted); setBypassedValidation(false); if (paymentDeposit) setPaymentDeposit({ ...paymentDeposit, amount: parseMoneyInput(formatted) }); }}
                      onBlur={() => setDepositStr((v) => v.trim() ? formatMoneyInput(v) : '0')} placeholder="0"
                      className={`app-input min-h-[44px] w-full px-3 text-sm font-mono font-bold tabular-nums ${fieldIssues.depositAmount ? 'input-error-shake border-red-500 bg-red-50/50' : ''}`} />
                    {renderFieldErrorBubble('depositAmount')}
                  </div>
                  <div className="min-w-0 space-y-1.5"><label className="text-xs font-bold">Hình thức nhận cọc (thu một lần)</label>
                    <button type="button" onClick={() => { setEditingPaymentTransactionId(null); setActivePaymentSheet('deposit'); }} className="app-card min-h-[44px] w-full rounded-xl px-2.5 py-2 text-left text-[11px] font-bold">
                      {!paymentDeposit ? 'Chọn tiền mặt / chuyển khoản' : paymentDeposit.method === 'cash' ? 'Tiền mặt' : ['Chuyển khoản', paymentDeposit.bankName, paymentDeposit.accountNumber, paymentDeposit.accountName].filter(Boolean).join(' · ')}
                    </button>
                  </div>
                </div>
              </details>
              <details className="app-card-muted rounded-2xl p-3">
                <summary className="flex min-h-[38px] cursor-pointer list-none items-center justify-between gap-3 text-sm font-extrabold"><span>Phí vận chuyển · {formatVND(shippingFee)}</span><span className="text-xs app-text-muted">Mở ▾</span></summary>
                <div className="mt-3 space-y-3">
                  <div className="space-y-1.5"><label className="text-xs font-bold">Phí vận chuyển (₫)</label>
                    <input type="text" inputMode="numeric" value={shippingStr} onChange={(e) => { setManualRemainingStr(null); setShippingStr(formatMoneyInput(e.target.value)); }} onBlur={() => setShippingStr((v) => v.trim() ? formatMoneyInput(v) : '0')} placeholder="0" className="app-input min-h-[44px] w-full px-3 text-sm font-mono font-bold tabular-nums" />
                  </div>
                  <div className="flex flex-wrap items-center gap-2"><span className="text-[11px] font-bold app-text-muted">Bên trả phí:</span>
                    <button type="button" onClick={() => { setManualRemainingStr(null); setShippingPaidBy('customer'); }} className={`min-h-[34px] rounded-xl px-3 text-[11px] font-extrabold ${shippingPaidBy === 'customer' ? 'btn-glass-3d' : 'btn-glass-secondary'}`}>Khách trả</button>
                    <button type="button" onClick={() => { setManualRemainingStr(null); setShippingPaidBy('owner'); }} className={`min-h-[34px] rounded-xl px-3 text-[11px] font-extrabold ${shippingPaidBy === 'owner' ? 'btn-glass-3d' : 'btn-glass-secondary'}`}>Chủ trả</button>
                  </div>
                  <div className="space-y-1.5"><label className="text-xs font-bold">Thông tin nhận phí vận chuyển</label>
                    <button type="button" onClick={() => { setEditingPaymentTransactionId(null); setActivePaymentSheet('shipping'); }} className="app-card min-h-[44px] w-full rounded-xl px-2.5 py-2 text-left text-[11px] font-bold">
                      {!shippingPayment ? 'Chọn tiền mặt / chuyển khoản' : shippingPayment.method === 'cash' ? 'Tiền mặt' : ['Chuyển khoản', shippingPayment.bankName, shippingPayment.accountNumber, shippingPayment.accountName].filter(Boolean).join(' · ')}
                    </button>
                  </div>
                </div>
              </details>
              <div className="app-card-muted rounded-2xl p-3 space-y-2">
                <label className="flex min-h-[30px] items-center justify-between gap-2 text-sm font-extrabold"><span>Thanh toán còn lại · Còn nợ</span><span className="text-[10px] app-text-muted">Có thể chỉnh sửa</span></label>
                <div className="flex items-center gap-2">
                  <input type="text" inputMode="numeric" aria-label="Chỉnh sửa số tiền còn nợ" value={manualRemainingStr !== null ? manualRemainingStr : formatMoneyInput(remainingAmount)} onChange={(e) => handleManualRemainingChange(e.target.value)} onBlur={handleManualRemainingBlur} className="app-input min-h-[44px] min-w-0 flex-1 px-3 text-base font-mono font-extrabold tabular-nums" />
                  <button type="button" disabled={remainingAmount <= 0} onClick={() => { setEditingPaymentTransactionId(null); setActivePaymentSheet('remaining'); }} className="btn-glass-3d min-h-[44px] rounded-xl px-3 text-xs font-extrabold disabled:opacity-40">+ Thu tiền</button>
                </div>
                <details className="pt-1"><summary className="cursor-pointer list-none text-xs font-extrabold app-text-muted">Lịch sử thu ({paymentTransactions.length}) ▾</summary>
                  <div className="mt-2 space-y-2"><div className="text-xs app-text-muted">Đã thu {formatVND(remainingCollected)}</div>
                    {paymentTransactions.length === 0 ? <p className="py-2 text-center text-xs app-text-muted">Chưa có lần thu tiền nào.</p> : paymentTransactions.map((transaction) => (
                      <div key={transaction.id} className="app-card flex items-center justify-between gap-2 rounded-xl p-2.5">
                        <div className="min-w-0"><p className="text-sm font-extrabold tabular-nums">{formatVND(transaction.amount)}</p><p className="truncate text-[10px] app-text-muted">{transaction.method === 'cash' ? 'Tiền mặt' : [transaction.bankName, transaction.accountNumber, transaction.accountName].filter(Boolean).join(' · ')} · {new Date(transaction.paidAt).toLocaleString('vi-VN')}</p></div>
                        <div className="flex shrink-0 items-center gap-1"><button type="button" onClick={() => { setEditingPaymentTransactionId(transaction.id); setActivePaymentSheet('remaining'); }} className="btn-glass-secondary min-h-[32px] rounded-lg px-2 text-[10px] font-bold">Sửa</button><button type="button" onClick={() => setPaymentTransactions((items) => items.filter((item) => item.id !== transaction.id))} className="btn-glass-danger min-h-[32px] rounded-lg px-2 text-[10px] font-bold">Xóa</button></div>
                      </div>
                    ))}
                    {renderFieldErrorBubble('paymentSplit')}
                  </div>
                </details>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold">Ngày giao máy</label>
              <input
                ref={(el) => { fieldRefs.current.deliveryDate = el; }}
                type="date"
                value={deliveryDate}
                onChange={(e) => { setDeliveryDate(e.target.value); setDeliveryDateManuallySet(true); setBypassedValidation(false); }}
                className={`w-full min-h-[44px] px-3 text-xs font-mono font-bold app-input ${fieldIssues.deliveryDate ? 'input-error-shake' : ''}`}
              />
              {renderFieldErrorBubble('deliveryDate')}
            </div>
          </div>

          <div className="app-card-muted p-4 flex items-center justify-between gap-3">
            <label htmlFor="order-remaining-amount" className="min-w-0 text-sm font-bold">Số tiền khách còn phải thanh toán:</label>
            <input id="order-remaining-amount" type="text" inputMode="numeric" aria-label="Sửa số tiền khách còn phải thanh toán" value={manualRemainingStr !== null ? manualRemainingStr : formatMoneyInput(remainingAmount)} onChange={(e) => handleManualRemainingChange(e.target.value)} onBlur={handleManualRemainingBlur} className="app-input min-h-[48px] w-[52%] min-w-0 px-2 text-right text-xl font-extrabold font-mono tabular-nums text-purple-700 dark:text-purple-300" />
          </div>

          <details className="app-card-muted rounded-2xl p-3">
            <summary className="cursor-pointer list-none text-sm font-extrabold text-indigo-700 dark:text-indigo-200">Thêm chi tiết · Bảo hành &amp; Ghi chú ▾</summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold">
                Bảo hành (tự lưu &amp; đồng bộ Google Lịch)
              </label>
              <input
                type="text"
                value={warranty}
                onChange={(e) => setWarranty(e.target.value)}
                placeholder="VD: 12 tháng, 6 tháng, hoặc 08/12/2027"
                className="w-full min-h-[42px] px-3.5 text-sm app-input"
              />
              <p className="text-[11px] app-text-muted leading-snug">
                Khi lưu đơn có điền bảo hành, ứng dụng tự tạo nhắc cả ngày giao máy &amp; ngày bảo hành lên Google Lịch.
              </p>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold">Ghi chú thêm</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tình trạng máy, phụ kiện kèm theo..."
                className="w-full min-h-[42px] px-3.5 text-sm app-input"
              />
            </div>
            </div>
          </details>

          <button
            type="submit"
            className="btn-glass-3d w-full min-h-[50px] px-5 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Icon3D name="save" size={28} />
            <span>{editingOrderId ? 'Cập nhật đơn hàng' : 'Lưu đơn & Đọc lại đơn'}</span>
          </button>
          </div>
        </form>
        </>
      )}
      {/* Order History */}
      <div ref={orderHistoryRef} className="app-card scroll-mt-4 p-3 md:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Icon3D name="orders" size={36} />
              <div className="min-w-0">
                <h3 className="text-base font-extrabold">Đơn đã lưu ({orders.length})</h3>
                {orders.length > 0 && (
                  <p className="text-[11px] app-text-muted font-medium">
                    Bấm giữ vào đơn để hiện nút sửa hoặc xóa
                  </p>
                )}
              </div>
            </div>

          </div>

          {orders.length === 0 ? (
            <p className="text-xs app-text-muted py-6 text-center">
              Chưa có đơn hàng nào được lưu.
            </p>
          ) : (
            <div
              className={`saved-orders-grid saved-orders-grid-${savedOrderColumns} grid max-h-[min(700px,calc(100dvh-360px))] overflow-y-auto overflow-x-hidden pr-1 pb-safe`}
              style={{ gridTemplateColumns: `repeat(${savedOrderColumns}, minmax(0, 1fr))` }}
            >
              {orders.filter((order) => {
                const q = orderSearch.trim().toLocaleLowerCase('vi-VN');
                return !q || [order.orderCode, order.customerName, order.phone, order.productName, order.address].some((value) => String(value || '').toLocaleLowerCase('vi-VN').includes(q));
              }).map((order) => {
                const isPressing = pressingOrderId === order.id;
                const isBubbleOpen = bubbleAnchor?.order.id === order.id;
                const fullPrice = `${Math.round(Number.isFinite(order.totalPrice) ? order.totalPrice : 0).toLocaleString('vi-VN')}đ`;
                const actionButtonClass = "flex min-h-[42px] min-w-0 flex-1 basis-[calc(33.333%-8px)] flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1 text-[10px] font-bold shadow-sm transition active:scale-95";
                const openMaps = () => openSavedOrderMap(order);
                const printOrder = () => onPreviewOrder(order);
                const editOrder = () => startEditingOrder(order);
                const requestDelete = (event: React.MouseEvent<HTMLElement>) => {
                  const card = event.currentTarget.closest("[data-order-card]") as HTMLElement | null;
                  if (card) openBubbleForOrder(order, card);
                };
                const callOrder = () => void nativeCallPhone(order.phone, order.customerName);
                const zaloOrder = async () => {
                  const opened = await nativeOpenZalo(order.phone);
                  if (!opened) {
                    showCapsuleNotice({
                      severity: 'warning',
                      title: 'Không mở được Zalo',
                      message: `Không thể mở hồ sơ Zalo theo số ${order.phone}. Kiểm tra số điện thoại và ứng dụng Zalo trên máy.`,
                    });
                  }
                };
                return (
                  <article
                    key={order.id}
                    data-order-card="true"
                    data-order-id={order.id}
                    {...getCardHandlers(order)}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest("button, a, input, textarea, select, summary")) return;
                      setSelectedOrderId(order.id);
                    }}
                    className={`saved-order-card app-card-muted touch-callout-none select-none relative flex min-w-0 flex-col overflow-hidden border transition-all duration-200 ${savedOrderColumns === 1 ? 'p-3' : savedOrderColumns === 2 ? 'p-2' : 'p-1.5'} cursor-pointer ${
                      order.remainingAmount > 0 ? 'border-red-500/90 ring-1 ring-red-400/35' : 'border-white/50'
                    } ${
                      isPressing
                        ? 'scale-[0.98] ring-2 ring-purple-400/70'
                        : isBubbleOpen
                          ? 'ring-2 ring-purple-500/85 shadow-lg'
                          : ''
                    }`}
                  >
                    {savedOrderColumns === 1 ? (
                      <>
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="saved-order-image saved-order-image-one shrink-0 overflow-hidden rounded-2xl border border-white/70 bg-gradient-to-br from-blue-500 to-violet-500">
                            {order.productImage ? <img src={order.productImage} alt={order.productName} className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center"><Icon3D name="inventory" size={48} /></div>}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="saved-order-customer saved-order-customer-one font-extrabold text-sm leading-snug">{order.customerName}</p>
                            {order.address && <p className="saved-order-area text-[11px] app-text-muted leading-snug">{order.address}</p>}
                            <p className="saved-order-phone text-xs app-text-muted font-mono tabular-nums">{order.phone}</p>
                            <p className="saved-order-product saved-order-product-one text-xs font-semibold leading-snug">{order.productName}</p>
                            <p className="saved-order-price saved-order-price-full font-extrabold font-mono tabular-nums text-base text-blue-700 dark:text-blue-300">{fullPrice}</p>
                          </div>
                        </div>
                        <div className="saved-order-actions saved-order-actions-full saved-order-actions-slim mt-2 flex items-center gap-2" aria-label="Thao tác đơn hàng">
                          <button type="button" title="Gọi" aria-label="Gọi" onClick={(event) => { event.stopPropagation(); callOrder(); }}><Icon3D name="phone" size={28}/><span>Gọi</span></button>
                          <button type="button" title="Zalo" aria-label="Zalo" onClick={(event) => { event.stopPropagation(); zaloOrder(); }}><Icon3D name="zalo" size={28}/><span>Zalo</span></button>
                          <button type="button" title="Maps" aria-label="Maps" onClick={(event) => { event.stopPropagation(); openMaps(); }}><Icon3D name="map" size={28}/><span>Maps</span></button>
                          <button type="button" title="In phiếu" aria-label="In phiếu" onClick={(event) => { event.stopPropagation(); printOrder(); }}><Icon3D name="print" size={28}/><span>In</span></button>
                          <details className="saved-order-more relative shrink-0">
                            <summary aria-label="Sửa hoặc xóa đơn" title="Thêm thao tác">···</summary>
                            <div className="saved-order-menu absolute bottom-full right-0 z-30 mb-2 grid min-w-[132px] gap-1 rounded-2xl border border-white/80 bg-white/95 p-2 text-slate-800 shadow-xl backdrop-blur-xl">
                              <button type="button" onClick={(event) => { event.stopPropagation(); editOrder(); }}>Sửa đơn</button>
                              <button type="button" onClick={(event) => { event.stopPropagation(); requestDelete(event); }}>Xóa đơn</button>
                            </div>
                          </details>
                        </div>
                      </>
                    ) : savedOrderColumns === 2 ? (
                      <>
                        <div className="saved-order-image saved-order-image-two overflow-hidden rounded-xl border border-white/70 bg-gradient-to-br from-blue-500 to-violet-500">
                          {order.productImage ? <img src={order.productImage} alt={order.productName} className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center"><Icon3D name="inventory" size={34} /></div>}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-2">
                          <p className="saved-order-customer saved-order-customer-two font-extrabold text-xs leading-snug">{order.customerName}{order.address ? <span className="font-semibold text-[10px] app-text-muted"> · {order.address}</span> : null}</p>
                          <p className="saved-order-phone text-[10px] app-text-muted font-mono tabular-nums">{order.phone}</p>
                          <p className="saved-order-product saved-order-product-two text-[11px] font-semibold leading-snug">{order.productName}</p>
                          <p className="saved-order-price saved-order-price-compact mt-auto font-extrabold font-mono tabular-nums text-sm text-blue-700 dark:text-blue-300">{formatShortVND(order.totalPrice)}</p>
                        </div>
                        <div className="saved-order-actions saved-order-actions-compact mt-2 flex items-center gap-2">
                          <button type="button" title="Gọi" aria-label="Gọi" onClick={(event) => { event.stopPropagation(); callOrder(); }} className="flex min-h-[38px] min-w-0 flex-1 items-center justify-center gap-1 rounded-xl border border-emerald-300/50 bg-emerald-500/15 px-2 text-emerald-700"><Icon3D name="phone" size={28}/><span className="text-[10px] font-bold">Gọi</span></button>
                          <button type="button" title="Zalo" aria-label="Zalo" onClick={(event) => { event.stopPropagation(); zaloOrder(); }} className="flex min-h-[38px] min-w-0 flex-1 items-center justify-center gap-1 rounded-xl border border-blue-300/50 bg-blue-500/15 px-2 text-blue-700"><Icon3D name="zalo" size={28}/><span className="text-[10px] font-bold">Zalo</span></button>
                          <details className="saved-order-more relative h-[38px] w-[42px] shrink-0">
                            <summary aria-label="Thêm thao tác đơn hàng" title="Thêm thao tác" className="flex h-[38px] w-[42px] cursor-pointer list-none items-center justify-center rounded-xl border border-violet-300/60 bg-violet-500/15 p-0 text-violet-700"><span className="text-xl font-black leading-none" aria-hidden="true">···</span></summary>
                            <div className="saved-order-menu absolute bottom-full right-0 z-30 mb-2 grid min-w-[132px] gap-1 rounded-2xl border border-white/80 bg-white/95 p-2 text-slate-800 shadow-xl backdrop-blur-xl">
                              <button type="button" onClick={(event) => { event.stopPropagation(); openMaps(); }} className="flex items-center gap-2"><Icon3D name="map" size={28}/>Maps</button>
                              <button type="button" onClick={(event) => { event.stopPropagation(); printOrder(); }}>In phiếu</button>
                              <button type="button" onClick={(event) => { event.stopPropagation(); editOrder(); }}>Sửa đơn</button>
                              <button type="button" onClick={(event) => { event.stopPropagation(); requestDelete(event); }}>Xóa đơn</button>
                            </div>
                          </details>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="saved-order-image saved-order-image-three overflow-hidden rounded-xl border border-white/70 bg-gradient-to-br from-blue-500 to-violet-500">
                          {order.productImage ? <img src={order.productImage} alt={order.productName} className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center"><Icon3D name="inventory" size={32} /></div>}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-1 pt-2">
                          <p className="saved-order-customer saved-order-customer-three font-extrabold text-[11px] leading-snug">{order.customerName}</p>
                          <p className="saved-order-price saved-order-price-compact mt-auto font-extrabold font-mono tabular-nums text-xs text-blue-700 dark:text-blue-300">{formatShortVND(order.totalPrice)}</p>
                        </div>
                        <button type="button" aria-label="Thao tác đơn hàng" title="Thêm thao tác" onClick={(event) => { event.stopPropagation(); setSelectedOrderId(order.id); }} className="absolute bottom-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full border border-white/80 bg-white/70 text-violet-700 shadow-md backdrop-blur-xl"><span className="text-base font-extrabold leading-none">···</span></button>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

      {selectedOrderId && createPortal(
        <div
          className="vl-order-detail-overlay fixed inset-0 z-[2147482500] flex items-center justify-center bg-slate-950/60 backdrop-blur-md"
          style={{
            paddingTop: 'max(10px, env(safe-area-inset-top))',
            paddingRight: '10px',
            paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
            paddingLeft: '10px',
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Chi tiết đơn hàng"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedOrderId(null);
          }}
          onTouchStart={(event) => event.stopPropagation()}
          onTouchMove={(event) => event.stopPropagation()}
          onTouchEnd={(event) => event.stopPropagation()}
          onTouchCancel={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          onPointerMove={(event) => event.stopPropagation()}
          onPointerUp={(event) => event.stopPropagation()}
          onWheel={(event) => event.stopPropagation()}
        >
          {orders.filter((order) => order.id === selectedOrderId).map((order) => (
            <div
              key={order.id}
              className="vl-order-detail-panel mx-auto flex w-full max-w-[680px] min-h-0 flex-col overflow-hidden rounded-[24px] border border-white/90 bg-gradient-to-br from-white via-blue-50 to-violet-100 text-slate-900 shadow-2xl"
              style={{ maxHeight: 'calc(100dvh - max(20px, env(safe-area-inset-top)) - max(20px, env(safe-area-inset-bottom)))' }}
            >
              <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/80 bg-white/65 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold tracking-wider text-slate-500">CHI TIẾT ĐƠN HÀNG</p>
                  <h2 className="truncate text-lg font-extrabold">#{order.orderCode}</h2>
                </div>
                <button
                  type="button"
                  aria-label="Đóng chi tiết đơn"
                  onClick={() => setSelectedOrderId(null)}
                  className="btn-glass-secondary flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                >
                  <X size={18} />
                </button>
              </header>

              <div className="vl-order-detail-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2.5"
                style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}>
                {order.productImage ? (
                  <img
                    src={order.productImage}
                    alt={order.productName}
                    className="mx-auto block w-full rounded-2xl border border-white/90 bg-white/60 object-contain"
                    style={{ height: 'clamp(112px, 19dvh, 220px)' }}
                  />
                ) : (
                  <div className="flex h-28 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-violet-500">
                    <Icon3D name="inventory" size={36}/>
                  </div>
                )}
                <section className="mt-2.5 rounded-2xl border border-white bg-white/85 p-3 shadow-md">
                  <h3 className="text-lg font-extrabold leading-tight">{order.customerName}</h3>
                  <p className="text-sm text-slate-600">{order.phone}</p>
                  <p className="mt-1.5 text-sm font-bold leading-snug">{order.productName}</p>
                  <p className="mt-1.5 text-2xl font-extrabold text-blue-700">{formatVND(order.totalPrice)}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-blue-50 p-2.5">
                      <small className="text-xs text-slate-600">Tiền cọc</small>
                      <p className="font-bold">{formatVND(order.depositAmount)}</p>
                    </div>
                    <div className="rounded-xl bg-blue-50 p-2.5">
                      <small className="text-xs text-slate-600">Còn phải thu</small>
                      <p className="font-bold">{formatVND(order.remainingAmount)}</p>
                    </div>
                  </div>
                  {order.remainingAmount > 0 && (
                    <p className="mt-2 rounded-xl border border-red-300 bg-red-50 p-2.5 text-sm font-extrabold text-red-700">
                      CHƯA THANH TOÁN · NỢ {formatVND(order.remainingAmount)}
                    </p>
                  )}
                  {order.address && <p className="mt-2 break-words text-sm"><b>Địa chỉ:</b> {order.address}</p>}
                  {order.deliveryDate && <p className="mt-1 text-sm"><b>Ngày giao:</b> {order.deliveryDate}</p>}
                  {order.warranty && <p className="mt-1 text-sm"><b>Bảo hành:</b> {order.warranty}</p>}
                  {order.notes && <p className="mt-1 break-words text-sm"><b>Ghi chú:</b> {order.notes}</p>}
                </section>
              </div>

              <footer className="grid shrink-0 grid-cols-3 gap-2 border-t border-white/80 bg-white/75 p-2.5">
                <button type="button" onClick={() => void nativeCallPhone(order.phone, order.customerName)} className="btn-glass-secondary min-h-[42px] rounded-xl">Gọi</button>
                <button type="button" onClick={() => void nativeOpenZalo(order.phone)} className="btn-glass-secondary min-h-[42px] rounded-xl">Zalo</button>
                <button type="button" onClick={() => openSavedOrderMap(order)} className="btn-glass-secondary min-h-[42px] rounded-xl flex items-center justify-center gap-1.5"><Icon3D name="map" size={28}/>Maps</button>
                <button type="button" onClick={() => onPreviewOrder(order)} className="btn-glass-secondary min-h-[42px] rounded-xl">In</button>
                <button type="button" onClick={() => { setSelectedOrderId(null); startEditingOrder(order); }} className="btn-glass-secondary min-h-[42px] rounded-xl">Sửa</button>
                <button type="button" onClick={(event) => { setSelectedOrderId(null); const el=document.querySelector(`[data-order-card="true"][data-order-id="${order.id}"]`) as HTMLElement | null; if(el) openBubbleForOrder(order,el); }} className="btn-glass-danger min-h-[42px] rounded-xl">Xóa</button>
              </footer>
            </div>
          ))}
        </div>,
        document.body
      )}
      {/* Floating Long-Press Action Bubble (Sửa / Xóa đơn) */}
      <OrderActionBubble
        anchor={bubbleAnchor}
        theme={settings.theme}
        onClose={closeBubble}
        onEdit={startEditingOrder}
        onDelete={(ord) => {
          const deleted = onDeleteOrder?.(ord.id);
          if (deleted === false) return false;
          if (editingOrderId === ord.id) {
            setEditingOrderId(null);
            setEditingOrderCode(null);
            setPrefillNotice('');
          }
          return true;
        }}
      />

      {/* Liquid Glass Bottom Sheet cho 2 ô Hình thức thanh toán */}
      <PaymentMethodBottomSheet
        isOpen={activePaymentSheet !== null}
        fieldType={activePaymentSheet || 'deposit'}
        initialValue={activePaymentSheet === 'deposit' ? paymentDeposit : activePaymentSheet === 'shipping' ? shippingPayment : paymentTransactions.find((item) => item.id === editingPaymentTransactionId)}
        suggestedAmount={activePaymentSheet === 'deposit' ? depositAmount : activePaymentSheet === 'shipping' ? shippingFee : remainingAmount}
        savedBank={savedBank}
        onClose={() => { setActivePaymentSheet(null); setEditingPaymentTransactionId(null); }}
        onSave={(detail) => {
          setBypassedValidation(false);
          if (activePaymentSheet === 'deposit') {
            setPaymentDeposit(detail);
            setDepositMethod(detail.method);
            setDepositStr(formatMoneyInput(detail.amount));
          } else if (activePaymentSheet === 'shipping') {
            setShippingPayment(detail);
            setShippingStr(formatMoneyInput(detail.amount));
          } else {
            const previousAmount = editingPaymentTransactionId ? paymentTransactions.find((item) => item.id === editingPaymentTransactionId)?.amount || 0 : 0;
            const maximumReceivable = remainingAmount + previousAmount;
            if (detail.amount > maximumReceivable) {
              showCapsuleNotice({ severity: 'warning', title: 'Số tiền thu vượt công nợ', message: `Đơn chỉ còn nợ ${formatVND(maximumReceivable)}. Không thể ghi nhận khoản thu ${formatVND(detail.amount)}.` });
              return;
            }
            const transaction: PaymentTransaction = {
              ...detail,
              id: editingPaymentTransactionId || `payment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              paidAt: detail.paidAt || (editingPaymentTransactionId ? paymentTransactions.find((item) => item.id === editingPaymentTransactionId)?.paidAt : undefined) || new Date().toISOString(),
            };
            setPaymentTransactions((items) => editingPaymentTransactionId ? items.map((item) => item.id === editingPaymentTransactionId ? transaction : item) : [...items, transaction]);
            setRemainingMethod(detail.method);
            setEditingPaymentTransactionId(null);
          }

          if (detail.method === 'transfer' && detail.accountNumber) {
            setSelectedBankId((detail.bankCode || 'vcb').toLowerCase());
            setBankAccountNumber(detail.accountNumber);
            setBankAccountOwner(detail.accountName || OWNER_IDENTITY.accountOwner);
            onSaveBankAccount({
              bankId: (detail.bankCode || 'vcb').toLowerCase(),
              bankName: detail.bankName || '',
              accountNumber: detail.accountNumber,
              accountOwner: detail.accountName || OWNER_IDENTITY.accountOwner,
            });
          }

          onSpeakAction(
            detail.method === 'cash'
              ? `Đã chọn tiền mặt ${formatVND(detail.amount)}`
              : `Đã chọn chuyển khoản ${detail.bankName} ${formatVND(detail.amount)}`
          );
        }}
      />

      {/* Interactive OpenStreetMap + Leaflet Directions Modal */}
      <OsmMapModal
        isOpen={showOrderMapModal}
        destinationAddress={mapOrderOverride?.address || address || settings.shopAddress || OWNER_IDENTITY.shopAddress}
        destinationLabel={mapOrderOverride?.name || customerName.trim() || 'Điểm giao máy'}
        customerPhone={mapOrderOverride?.phone || phone.trim() || undefined}
        shopAddress={settings.shopAddress || OWNER_IDENTITY.shopAddress}
        shopLat={settings.shopLat}
        shopLon={settings.shopLon}
        shopAddressConfigured={Boolean(settings.shopAddressConfigured)}
        onOpenShopSettings={onOpenShopSettings}
        onClose={() => {
          setShowOrderMapModal(false);
          setMapOrderOverride(null);
        }}
        onSelectAddress={(pickedAddress) => {
          if (!mapOrderOverride) setAddress(pickedAddress);
        }}
        onSpeakAction={onSpeakAction}
      />

      {/* Contact Picker Modal (fallback or multi-select when Contacts.getContacts is used) */}
      {contactPickerOpen && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-md pointer-events-auto"
          role="presentation"
          onClick={closeContactPicker}
        >
          <div
            className="app-card max-w-md w-full p-5 space-y-3 max-h-[82vh] flex flex-col pointer-events-auto"
            role="dialog"
            aria-modal="true"
            aria-label="Chọn khách từ Danh bạ"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold">📒 Chọn khách từ Danh bạ</h3>
              <button
                type="button"
                onClick={closeContactPicker}
                className="btn-glass-secondary px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <input
              type="text"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Tìm tên hoặc số điện thoại..."
              className="app-input w-full min-h-[40px] px-3 text-xs"
            />
            {contactError && (
              <p className="text-xs font-bold text-rose-600">{contactError}</p>
            )}
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
              {loadingContacts ? (
                <p className="text-xs app-text-muted text-center py-4">Đang đọc danh bạ...</p>
              ) : (
                (Array.isArray(deviceContacts) ? deviceContacts : [])
                  .filter((c) => Boolean(c && typeof c === 'object'))
                  .filter((c) => {
                    const q = stripAccentsLower(contactSearch);
                    if (!q) return true;
                    return (
                      stripAccentsLower(c.name).includes(q) ||
                      c.phone.toLowerCase().includes(q)
                    );
                  })
                  .slice(0, 60)
                  .map((c, idx) => (
                    <button
                      key={`${c.phone}-${idx}`}
                      type="button"
                      onClick={() => applyPickedContact(c.name, c.phone)}
                      className="w-full app-card-muted p-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/60 cursor-pointer"
                    >
                      <span className="text-xs font-extrabold truncate">{c.name}</span>
                      <span className="text-xs font-mono app-text-muted shrink-0">
                        {normalizeVNPhoneInput(c.phone)}
                      </span>
                    </button>
                  ))
              )}
              {!loadingContacts && deviceContacts.length === 0 && (
                <p className="text-xs app-text-muted text-center py-4">
                  Chưa tìm thấy liên hệ có số điện thoại.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
