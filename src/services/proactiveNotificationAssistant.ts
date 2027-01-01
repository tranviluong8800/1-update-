import { AppSettings, Customer, NotificationItem } from '../types/app';

export type ProactiveNotifGroup =
  | 'bank_transfer'
  | 'deposit_debt'
  | 'customer_inquiry'
  | 'delivery_warranty'
  | 'missed_call'
  | 'unanswered_message';

export type ProactiveNotifStatus =
  | 'pending'
  | 'deferred'
  | 'ordered'
  | 'reminded'
  | 'dismissed'
  | 'replied';

export interface ProactiveNotifExtracted {
  customerName?: string;
  phone?: string;
  amount?: number;
  bankName?: string;
  productName?: string;
  deliveryDate?: string;
  notes: string;
  /** Sum of distinct incoming payments linked to this customer case. */
  totalReceivedAmount?: number;
}

export interface ProactiveEvidence {
  notificationId: string;
  appName: string;
  packageName: string;
  profileId?: string;
  sender: string;
  message: string;
  timestamp: string;
  amount?: number;
  fingerprint: string;
  kind: ProactiveNotifGroup;
}

export interface ProactiveNotifSuggestion {
  id: string;
  notificationId: string;
  fingerprint: string;
  group: ProactiveNotifGroup;
  appName: string;
  packageName: string;
  profileId?: string;
  sender: string;
  rawMessage: string;
  receivedAt: string;
  timestampMs: number;
  speechPrompt: string;
  shortSummary: string;
  status: ProactiveNotifStatus;
  deferReason?: string;
  spokenAt?: string;
  extracted: ProactiveNotifExtracted;
  relatedEvidence?: ProactiveEvidence[];
  matchedBy?: 'phone' | 'customer_name' | 'chat_sender';
  possibleDuplicate?: { previousSuggestionId: string; previousSummary: string; previousTimestampMs: number };
}

export const PROACTIVE_NOTIF_STORAGE_KEY = 'vl_proactive_notifs_v1';
const MAX_PROACTIVE_ITEMS = 120;

export const PROACTIVE_GROUP_LABELS: Record<ProactiveNotifGroup, string> = {
  bank_transfer: 'Ngân hàng & Chuyển khoản',
  deposit_debt: 'Đặt cọc & Công nợ',
  customer_inquiry: 'Khách hỏi mua & Báo giá',
  delivery_warranty: 'Giao máy & Sửa chữa / Bảo hành',
  missed_call: 'Cuộc gọi nhỡ',
  unanswered_message: 'Tin nhắn cần phản hồi',
};

function normalizeAsciiLower(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildNotificationFingerprint(item: {
  id?: string;
  timestamp?: string;
  packageName?: string;
  appName?: string;
  sender?: string;
  message?: string;
}): string {
  const pkg = normalizeAsciiLower(item.packageName || item.appName || '');
  const sender = normalizeAsciiLower(item.sender || '');
  const msg = normalizeAsciiLower(item.message || '');
  // Stable notification identity distinguishes separate messages with identical
  // text while deduplicating repeated Android callbacks for the same event ID.
  const eventIdentity = normalizeAsciiLower(item.id || item.timestamp || '');
  return `${pkg}|${sender}|${msg}|${eventIdentity}`.slice(0, 320);
}

export function formatProactiveMoneySpeech(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '';
  if (amount >= 1_000_000) {
    const tr = Math.floor(amount / 1_000_000);
    const rem = Math.round((amount % 1_000_000) / 100_000);
    if (rem > 0) {
      return `${tr} triệu ${rem} trăm nghìn đồng`;
    }
    return `${tr} triệu đồng`;
  }
  if (amount >= 1_000) {
    return `${Math.round(amount / 1_000)} nghìn đồng`;
  }
  return `${Math.round(amount)} đồng`;
}

export function isWithinProactiveQuietHours(
  settings: Pick<
    AppSettings,
    'proactiveQuietHoursEnabled' | 'proactiveQuietStartHour' | 'proactiveQuietEndHour'
  >,
  nowDate: Date = new Date()
): boolean {
  if (!settings.proactiveQuietHoursEnabled) return false;
  const start =
    typeof settings.proactiveQuietStartHour === 'number'
      ? ((settings.proactiveQuietStartHour % 24) + 24) % 24
      : 22;
  const end =
    typeof settings.proactiveQuietEndHour === 'number'
      ? ((settings.proactiveQuietEndHour % 24) + 24) % 24
      : 7;
  if (start === end) return false;
  const hour = nowDate.getHours();
  if (start < end) {
    return hour >= start && hour < end;
  }
  return hour >= start || hour < end;
}

const KNOWN_PRODUCT_HINTS: Array<{ regex: RegExp; label: string }> = [
  { regex: /may may tru|may tru|cao boi/i, label: 'máy may trụ' },
  { regex: /may may/i, label: 'máy may' },
  { regex: /may vat so/i, label: 'máy vắt sổ' },
  { regex: /may chat da|may chat/i, label: 'máy chặt' },
  { regex: /may go mui|may go giay|may go/i, label: 'máy gò' },
  { regex: /may ep logo|may ep nhiet|may ep/i, label: 'máy ép' },
  { regex: /may lang da|may lang/i, label: 'máy lạng da' },
  { regex: /tui xach/i, label: 'máy làm túi xách' },
  { regex: /ba lo|balo/i, label: 'máy may ba lô' },
];

function extractProductHint(normText: string): string | undefined {
  for (const hint of KNOWN_PRODUCT_HINTS) {
    if (hint.regex.test(normText)) {
      return hint.label;
    }
  }
  return undefined;
}
function hasMachinePaymentIntent(normText: string): boolean {
  const hasMachineContext =
    /(may may|may 1 kim|may 2 kim|may tru|may lang|may chat|may vat so|may ep|may go|may cat|may moc|may ba lo|mua may|tien may|coc may)/.test(normText);
  const hasMoneyAction =
    /(chuyen khoan|chuyen tien|\bck\b|gui tien|gui coc|nhan tien|tien coc|dat coc|coc may|thanh toan|tra no|tra not|cong no)/.test(normText);
  return hasMachineContext && hasMoneyAction;
}


function extractMoneyAmount(rawMessage: string): number | undefined {
  const cleaned = rawMessage || '';
  const mFull = cleaned.match(
    /(?:\+\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(?:vnd|vnđ|đ|đồng|dong|trieu|triệu|tr|củ|cu|k|nghin|nghìn|ngan|ngàn)(?![a-z0-9_])/i
  );
  if (!mFull) return undefined;
  const numToken = mFull[1];
  const fullLower = normalizeAsciiLower(mFull[0]);

  if (/(trieu|tr\b|cu\b)/.test(fullLower)) {
    const val = Number.parseFloat(numToken.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(val) && val > 0 ? Math.round(val * 1_000_000) : undefined;
  }
  if (/(nghin|ngan|\bk\b)/.test(fullLower)) {
    const val = Number.parseFloat(numToken.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(val) && val > 0 ? Math.round(val * 1_000) : undefined;
  }
  const digits = numToken.replace(/[.,]/g, '');
  const parsed = Number.parseInt(digits, 10);
  if (Number.isFinite(parsed) && parsed >= 10_000) {
    return parsed;
  }
  return undefined;
}

function isSmsNotificationSource(appName: string, packageName: string): boolean {
  const source = normalizeAsciiLower(`${appName} ${packageName}`);
  return /(com\.google\.android\.apps\.messaging|com\.android\.messaging|com\.samsung\.android\.messaging|com\.miui\.sms|com\.coloros\.sms|com\.oppo\.messaging|com\.oneplus\.messaging|sms|tin nhan|messages)/.test(source);
}

function detectBankLabel(appName: string, packageName: string, normAll: string): string | undefined {
  const combined = `${normalizeAsciiLower(appName)} ${normalizeAsciiLower(packageName)} ${normAll}`;
  if (/\bacb\b|mobile\.acb/.test(combined)) return 'ACB';
  if (/\bvcb\b|vietcombank/.test(combined)) return 'Vietcombank';
  if (/\bmb\b|mbbank|mbmobile/.test(combined)) return 'MB Bank';
  if (/techcombank|\btcb\b/.test(combined)) return 'Techcombank';
  if (/\bbidv\b/.test(combined)) return 'BIDV';
  if (/vietinbank|\bctg\b/.test(combined)) return 'VietinBank';
  if (/\btpbank\b/.test(combined)) return 'TPBank';
  if (/\bvpbank\b/.test(combined)) return 'VPBank';
  if (/sacombank/.test(combined)) return 'Sacombank';
  if (/agribank/.test(combined)) return 'Agribank';
  if (/\bmomo\b/.test(combined)) return 'MoMo';
  if (/zalopay/.test(combined)) return 'ZaloPay';
  return undefined;
}

function extractBankPayerName(rawMessage: string): string | undefined {
  const text = String(rawMessage || '').replace(/\s+/g, ' ').trim();
  const match = text.match(/(?:nguoi chuyen|ten nguoi chuyen|khach hang|chu tai khoan chuyen|from|sender)\s*[:：-]\s*([A-ZÀ-ỸĐ][A-ZÀ-ỸĐa-zà-ỹđ .'-]{2,48})/i);
  if (!match?.[1]) return undefined;
  const name = match[1].split(/[.,;]|\b(?:ND|noi dung|stk|tai khoan|so tien|so du|chuyen khoan|ghi co)\b/i)[0].trim().replace(/[.,;:-]+$/, '');
  return name.length >= 3 ? name : undefined;
}

function normalizeIdentityPhone(value: string | undefined): string {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 10) return `0${digits.slice(2)}`;
  return digits;
}

function normalizeIdentityName(value: string | undefined): string {
  return normalizeAsciiLower(String(value || ''))
    .replace(/^(anh|chi|co|chu|bac|em)\s+/, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getSuggestionIdentityName(suggestion: ProactiveNotifSuggestion): string {
  const extracted = normalizeIdentityName(suggestion.extracted.customerName);
  if (extracted.length >= 3) return extracted;
  if (suggestion.group !== 'bank_transfer') {
    const sender = normalizeIdentityName(suggestion.sender);
    if (sender.length >= 3 && !isGenericSystemSender(sender)) return sender;
  }
  return '';
}

export function mergeProactiveSuggestion(
  candidate: ProactiveNotifSuggestion,
  existingSuggestions: ProactiveNotifSuggestion[],
  nowMs: number = Date.now()
): { items: ProactiveNotifSuggestion[]; suggestion: ProactiveNotifSuggestion; merged: boolean } {
  const activeStatuses: ProactiveNotifStatus[] = ['pending', 'deferred', 'reminded'];
  const candidatePhone = normalizeIdentityPhone(candidate.extracted.phone);
  const candidateName = getSuggestionIdentityName(candidate);
  let best: { item: ProactiveNotifSuggestion; score: number; matchedBy: 'phone' | 'customer_name' | 'chat_sender' } | null = null;

  for (const previous of existingSuggestions) {
    if (!activeStatuses.includes(previous.status)) continue;
    if (nowMs - previous.timestampMs > 7 * 24 * 60 * 60 * 1000) continue;

    // Unanswered-message reminders are conversation batches, not customer records.
    // Match only the same chat app, Android profile and sender; never merge with
    // payment/inquiry groups or with a batch the user has already marked replied.
    if (candidate.group === 'unanswered_message' || previous.group === 'unanswered_message') {
      const sameConversation = candidate.group === 'unanswered_message' &&
        previous.group === 'unanswered_message' &&
        candidate.packageName === previous.packageName &&
        String(candidate.profileId || '0') === String(previous.profileId || '0') &&
        normalizeIdentityName(candidate.sender) === normalizeIdentityName(previous.sender) &&
        normalizeIdentityName(candidate.sender).length >= 2;
      if (sameConversation && (!best || best.score < 110)) {
        best = { item: previous, score: 110, matchedBy: 'chat_sender' };
      }
      continue;
    }

    const previousPhone = normalizeIdentityPhone(previous.extracted.phone);
    const previousName = getSuggestionIdentityName(previous);
    let score = 0;
    let matchedBy: 'phone' | 'customer_name' | 'chat_sender' = 'customer_name';

    if (candidatePhone && previousPhone && candidatePhone === previousPhone) {
      score = 100;
      matchedBy = 'phone';
    } else if (candidateName && previousName && candidateName === previousName) {
      const samePackageDifferentClone = candidate.packageName === previous.packageName &&
        String(candidate.profileId || '0') !== String(previous.profileId || '0') &&
        candidate.group !== 'bank_transfer' && previous.group !== 'bank_transfer';
      if (!samePackageDifferentClone) {
        score = 90;
        matchedBy = 'customer_name';
      }
    } else {
      const candidateChat = candidate.group !== 'bank_transfer' && candidate.group !== 'deposit_debt';
      const previousChat = previous.group !== 'bank_transfer' && previous.group !== 'deposit_debt';
      const sameChatSource = candidateChat && previousChat &&
        candidate.packageName === previous.packageName &&
        String(candidate.profileId || '0') === String(previous.profileId || '0') &&
        normalizeIdentityName(candidate.sender) === normalizeIdentityName(previous.sender) &&
        normalizeIdentityName(candidate.sender).length >= 3;
      if (sameChatSource) {
        score = 75;
        matchedBy = 'chat_sender';
      }
    }

    if (score >= 75 && (!best || score > best.score)) best = { item: previous, score, matchedBy };
  }

  if (!best) {
    const evidence: ProactiveEvidence = {
      notificationId: candidate.notificationId,
      appName: candidate.appName,
      packageName: candidate.packageName,
      profileId: candidate.profileId,
      sender: candidate.sender,
      message: candidate.rawMessage,
      timestamp: candidate.receivedAt,
      amount: candidate.extracted.amount,
      fingerprint: candidate.fingerprint,
      kind: candidate.group,
    };
    const fresh = { ...candidate, relatedEvidence: candidate.relatedEvidence || [evidence] };
    return { items: [fresh, ...existingSuggestions].slice(0, MAX_PROACTIVE_ITEMS), suggestion: fresh, merged: false };
  }

  const previous = best.item;
  const evidence = previous.relatedEvidence || [{
    notificationId: previous.notificationId,
    appName: previous.appName,
    packageName: previous.packageName,
    profileId: previous.profileId,
    sender: previous.sender,
    message: previous.rawMessage,
    timestamp: previous.receivedAt,
    amount: previous.extracted.amount,
    fingerprint: previous.fingerprint,
    kind: previous.group,
  }];
  const alreadyIncluded = evidence.some((entry) => entry.fingerprint === candidate.fingerprint);
  const nextEvidence = (alreadyIncluded ? evidence : [...evidence, {
    notificationId: candidate.notificationId,
    appName: candidate.appName,
    packageName: candidate.packageName,
    profileId: candidate.profileId,
    sender: candidate.sender,
    message: candidate.rawMessage,
    timestamp: candidate.receivedAt,
    amount: candidate.extracted.amount,
    fingerprint: candidate.fingerprint,
    kind: candidate.group,
  }]).slice(-200);
  const isPayment = candidate.group === 'bank_transfer' || candidate.group === 'deposit_debt' ||
    previous.group === 'bank_transfer' || previous.group === 'deposit_debt';
  const samePaymentMayBeDuplicate = Boolean(candidate.possibleDuplicate);
  const previousVerifiedTotal = previous.extracted.totalReceivedAmount ||
    (previous.group === 'bank_transfer' ? previous.extracted.amount || 0 : 0);
  const candidateVerifiedAmount = candidate.group === 'bank_transfer' && !alreadyIncluded
    ? candidate.extracted.amount || 0
    : 0;
  const totalReceivedAmount = samePaymentMayBeDuplicate
    ? Math.max(previousVerifiedTotal, candidate.extracted.amount || 0)
    : (previousVerifiedTotal + candidateVerifiedAmount) || previous.extracted.totalReceivedAmount || candidate.extracted.totalReceivedAmount;
  const customerName = candidate.extracted.customerName || previous.extracted.customerName ||
    (candidate.group === 'bank_transfer' ? previous.sender : candidate.sender);
  const phone = candidate.extracted.phone || previous.extracted.phone;
  const productName = candidate.extracted.productName || previous.extracted.productName;
  const notes = [...new Set([previous.extracted.notes, candidate.extracted.notes].filter(Boolean))].join('\n');
  const hasBankEvidence = candidate.group === 'bank_transfer' || previous.group === 'bank_transfer';
  const group: ProactiveNotifGroup = hasBankEvidence ? 'bank_transfer' :
    (candidate.group === 'deposit_debt' || previous.group === 'deposit_debt'
      ? 'deposit_debt'
      : (candidate.group === 'customer_inquiry' || previous.group === 'customer_inquiry' ? 'customer_inquiry' : candidate.group));
  const amount = candidate.extracted.amount || previous.extracted.amount;
  const paymentLabel = (totalReceivedAmount || 0) > 0 ? `${(totalReceivedAmount || 0).toLocaleString('vi-VN')}đ đã nhận` : '';
  const merged: ProactiveNotifSuggestion = {
    ...previous,
    group,
    appName: candidate.group === 'bank_transfer' ? candidate.appName : previous.appName,
    packageName: candidate.group === 'bank_transfer' ? candidate.packageName : previous.packageName,
    profileId: candidate.profileId || previous.profileId,
    sender: customerName || previous.sender || candidate.sender,
    rawMessage: [...new Set([previous.rawMessage, candidate.rawMessage].filter(Boolean))].join('\n---\n'),
    receivedAt: candidate.receivedAt,
    timestampMs: Math.max(previous.timestampMs, candidate.timestampMs),
    shortSummary: isPayment
      ? `${customerName || 'Khách hàng'} · ${productName || 'Thanh toán máy'} · ${paymentLabel || (amount ? amount.toLocaleString('vi-VN') + 'đ' : 'Có giao dịch')}`
      : `${customerName || candidate.sender} · ${productName || 'Nội dung trao đổi'} · ${nextEvidence.length} thông báo đã gom`,
    speechPrompt: candidate.group === 'unanswered_message' && previous.group === 'unanswered_message'
      ? `Trợ lý AI Vĩ Lương Business phát hiện ${nextEvidence.length} tin nhắn từ ${candidate.sender} trên ${candidate.appName}. Em đã gom chung một lượt nhắc. Anh kiểm tra giúp em nhé.`
      : isPayment
        ? hasBankEvidence
          ? `Anh Lương ơi, em đã gom thông tin của ${customerName || 'khách hàng'} từ hội thoại và thông báo ngân hàng. ${paymentLabel ? `Tổng tiền vào đã đối chiếu: ${paymentLabel}.` : ''} Anh kiểm tra hồ sơ trước khi tạo đơn nhé.`
          : `Anh Lương ơi, em đã gom các tin nhắn liên quan đặt cọc hoặc mua máy của ${customerName || 'khách hàng'}. Đây chưa phải xác nhận tiền đã vào ngân hàng. Anh kiểm tra hồ sơ trước khi tạo đơn nhé.`
        : candidate.speechPrompt,
    status: previous.status === 'ordered' ? 'ordered' : candidate.status,
    possibleDuplicate: candidate.possibleDuplicate || previous.possibleDuplicate,
    matchedBy: best.matchedBy,
    relatedEvidence: nextEvidence,
    extracted: {
      ...previous.extracted,
      ...candidate.extracted,
      customerName,
      phone,
      productName,
      amount,
      totalReceivedAmount,
      bankName: candidate.extracted.bankName || previous.extracted.bankName,
      notes,
    },
  };
  const items = existingSuggestions.map((item) => item.id === previous.id ? merged : item);
  return { items, suggestion: merged, merged: true };
}

function isGenericSystemSender(sender: string): boolean {
  const s = normalizeAsciiLower(sender);
  if (!s) return true;
  return (
    /^(bien dong so du|thong bao giao dich|thong bao|ngan hang|acb|vcb|vietcombank|mb bank|mbbank|techcombank|bidv|vietinbank|tpbank|vpbank|momo|tin nhan|sms|he thong|system)$/.test(
      s
    ) || s.length < 2
  );
}

function extractCustomerNameCandidate(
  item: NotificationItem,
  customers: Customer[],
  normAll: string
): { name?: string; phone?: string } {
  // Bank account numbers can resemble mobile numbers. Only extract a phone
  // from bank alerts when the notification explicitly labels it as a phone.
  const likelyBankSource = Boolean(detectBankLabel(item.appName, item.packageName, normAll)) ||
    /(ngan hang|bien dong so du|bao co|ghi co)/.test(normAll);
  const hasPhoneLabel = /(sdt|so dien thoai|dien thoai|phone|tel|lien he)/.test(normAll);
  const rawPhoneMatch = `${item.sender || ''} ${item.message || ''}`.match(/(?:\+?84|0)(?:3|5|7|8|9)\d{8}\b/);
  const phoneMatch = rawPhoneMatch && (!likelyBankSource || hasPhoneLabel) ? rawPhoneMatch : null;
  const matchedCustomer = customers.find((c) => {
    const cNorm = normalizeAsciiLower(c.name);
    if (cNorm.length >= 3 && normAll.includes(cNorm)) return true;
    if (phoneMatch && c.phone && c.phone.replace(/\D/g, '').endsWith(phoneMatch[0].slice(-8))) {
      return true;
    }
    return false;
  });
  if (matchedCustomer) {
    return {
      name: matchedCustomer.name,
      phone: matchedCustomer.phone || phoneMatch?.[0],
    };
  }

  // 2. Parse honorific pattern inside message (e.g. "Anh A chuyển khoản", "Chị Lan hẹn...")
  const bankPayerName = extractBankPayerName(item.message);
  if (bankPayerName) return { name: bankPayerName, phone: phoneMatch?.[0] };

  const inlineHonorific = item.message.match(
    /\b((?:Anh|Chị|Chi|Cô|Co|Chú|Chu|Bác|Bac|Em)\s+[A-ZÀ-ỸĐ][a-zà-ỹđA-ZÀ-ỸĐ]{0,18}(?:\s+[A-ZÀ-ỸĐ][a-zà-ỹđ]{0,18})?)\b/
  );
  if (inlineHonorific?.[1]) {
    const candidate = inlineHonorific[1].trim();
    const candNorm = normalizeAsciiLower(candidate);
    if (
      candNorm !== 'anh luong' &&
      candNorm !== 'tran vi luong' &&
      !/(chuyen khoan|chuyen tien|dat coc|gui coc|lay may|nhan tin)/.test(candNorm)
    ) {
      return { name: candidate, phone: phoneMatch?.[0] };
    }
  }

  // 3. Fallback to non-generic notification sender
  const cleanSender = (item.sender || '').trim();
  if (!isGenericSystemSender(cleanSender)) {
    return { name: cleanSender, phone: phoneMatch?.[0] };
  }

  return { name: undefined, phone: phoneMatch?.[0] };
}

function isIgnoredNonBusinessNotification(
  item: NotificationItem,
  normAll: string,
  normMsg: string
): boolean {
  // Ignore empty or very short noise
  if (normMsg.length < 4) return true;

  // Ignore OTP / security verification / ads / vouchers / system telemetry / battery alerts
  const noiseRegex =
    /\b(ma otp|otp\b|ma xac thuc|xac minh tai khoan|quang cao|khuyen mai|sieu sale|flash sale|san sale|voucher|ma giam gia|uu dai mo the|tin qc|quang cao|pin yeu|cap nhat phan mem|cap nhat he thong|bo nho day|sao luu hoan tat|thoi tiet hom nay)\b/;
  if (noiseRegex.test(normAll)) {
    return true;
  }

  // Ignore promotional tags in sender or message like [QC], (QC), Shopee Xu, Lazada Mall voucher
  if (/\[(qc|ad|promo)\]|\((qc|ad)\)/i.test(`${item.sender} ${item.message}`)) {
    return true;
  }

  // Ignore outgoing utility bills or card promo offers
  if (/(nap tien dien thoai|thanh toan hoa don dien|cuoc vien thong|gia han goi cuoc)/.test(normMsg)) {
    return true;
  }

  // Ignore trivial personal chat messages unless business signal exists
  if (/(ve an com|ngu ngon|chuc mung sinh nhat|happy birthday)/.test(normMsg)) {
    return true;
  }

  return false;
}

export function analyzeNotificationForProactivePrompt(
  item: NotificationItem,
  customers: Customer[],
  settings: Pick<
    AppSettings,
    | 'proactiveNotifAssistantEnabled'
    | 'proactiveNotifGroups'
  >,
  existingSuggestions: ProactiveNotifSuggestion[] = []
): ProactiveNotifSuggestion | null {
  if (settings.proactiveNotifAssistantEnabled === false) {
    return null;
  }

  const fingerprint = buildNotificationFingerprint(item);
  if (
    existingSuggestions.some(
      (s) => s.notificationId === item.id || (fingerprint.length > 8 && s.fingerprint === fingerprint)
    )
  ) {
    return null;
  }

  const normMsg = normalizeAsciiLower(item.message || '');
  const normSender = normalizeAsciiLower(item.sender || '');
  const normApp = normalizeAsciiLower(item.appName || '');
  const normPkg = normalizeAsciiLower(item.packageName || '');
  const normAll = `${normApp} ${normPkg} ${normSender} ${normMsg}`;
  const appDisplay = (item.appName || '').trim() || detectBankLabel(item.appName, item.packageName, normAll) || 'ứng dụng';
  const cleanNotes = `[${appDisplay}${item.sender ? ` - ${item.sender}` : ''} lúc ${new Date(
    item.timestamp || Date.now()
  ).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}] ${item.message}`.trim();

  const isMissedCall =
    /(cuoc goi nho|cuoc goi bi nho|bo lo (?:mot )?cuoc goi|ban da bo lo cuoc goi|missed call|missed audio call|missed video call|missed voice call)/.test(normAll) &&
    /(zalo|messenger|facebook\\.orca|com\\.zing\\.zalo|telegram|whatsapp|viber|dialer|incallui|phone|dien thoai)/.test(normAll);
  if (isMissedCall) {
    const group: ProactiveNotifGroup = 'missed_call';
    if (settings.proactiveNotifGroups && settings.proactiveNotifGroups.missed_call === false) return null;
    const caller = (item.sender || '').trim();
    const isPhoneCall = /(dialer|incallui|phone|dien thoai|com\.android\.phone|google\.android\.dialer)/.test(normAll);
    const numberFromText = String(item.message || '').match(/(?:\+?84|0)\d[\d .-]{7,12}\d/)?.[0]?.replace(/[ .-]/g, '') || '';
    const callerKnown = caller && normalizeAsciiLower(caller) !== 'thong bao' && caller !== appDisplay;
    const callerText = callerKnown
      ? `từ ${caller}`
      : isPhoneCall && numberFromText
        ? `từ số điện thoại ${numberFromText}`
        : isPhoneCall
          ? 'từ một số điện thoại chưa xác định'
          : `trên ${appDisplay}`;
    const speechPrompt = isPhoneCall
      ? `Trợ lý AI Vĩ Lương Business phát hiện anh có cuộc gọi nhỡ ${callerText}. Anh kiểm tra lại giúp em nhé.`
      : `Trợ lý AI Vĩ Lương Business phát hiện anh có cuộc gọi nhỡ ${appDisplay} ${callerText}. Anh chưa nghe máy, anh kiểm tra lại giúp em nhé.`;
    return {
      id: `pro-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      notificationId: item.id,
      fingerprint,
      group,
      appName: appDisplay,
      packageName: item.packageName || '',
      profileId: item.profileId,
      sender: callerKnown ? caller : (numberFromText || appDisplay),
      rawMessage: item.message,
      receivedAt: item.timestamp || new Date().toISOString(),
      timestampMs: Date.now(),
      speechPrompt,
      shortSummary: `Cuộc gọi nhỡ · ${callerText}`,
      status: 'pending',
      extracted: { customerName: callerKnown ? caller : undefined, phone: numberFromText || undefined, notes: cleanNotes },
    };
  }


  if (isIgnoredNonBusinessNotification(item, normAll, normMsg)) {
    return null;
  }

  const smsSource = isSmsNotificationSource(item.appName || '', item.packageName || '');
  const bankLabel = detectBankLabel(item.appName, item.packageName, `${normApp} ${normPkg} ${normSender} ${normMsg}`);
  const amount = extractMoneyAmount(item.message);
  const productHint = extractProductHint(normAll);
  const customerMatch = extractCustomerNameCandidate(item, customers, normAll);
  const possibleDuplicate = typeof amount === 'number'
    ? existingSuggestions.find((previous) => {
        if (previous.group !== 'bank_transfer' || previous.status === 'dismissed') return false;
        if (Date.now() - previous.timestampMs > 24 * 60 * 60 * 1000) return false;
        if (typeof previous.extracted.amount !== 'number') return false;
        const sameAmount = Math.abs(previous.extracted.amount - amount) <= Math.max(1000, amount * 0.01);
        const sameBank = Boolean(bankLabel && previous.extracted.bankName && normalizeAsciiLower(previous.extracted.bankName) === normalizeAsciiLower(bankLabel));
        const sameCustomer = Boolean(customerMatch.name && previous.extracted.customerName && normalizeAsciiLower(previous.extracted.customerName) === normalizeAsciiLower(customerMatch.name));
        const sameSender = Boolean(item.sender && previous.sender && normalizeAsciiLower(previous.sender) === normalizeAsciiLower(item.sender));
        const sameBankAndNearTime = sameBank && Date.now() - previous.timestampMs <= 60 * 60 * 1000;
        return sameAmount && (sameCustomer || sameSender || sameBankAndNearTime);
      })
    : undefined;
  // 1. Strict incoming bank transfer for an explicitly identified machine payment.
  const hasMachineContext =
    /(may may|may 1 kim|may 2 kim|may tru|may lang|may chat|may vat so|may ep|may go|may cat|may moc|may ba lo|mua may|tien may|coc may)/.test(normMsg) ||
    Boolean(productHint);
  // Vietnamese bank memos are commonly unaccented and abbreviated. A credit
  // containing "coc", "mua" or "tien may" is a strong machine-payment signal.
  const hasStrongPaymentMemo = /\bcoc\b|\bmua\b|tien may/.test(normMsg);
  const hasIncomingMoneySignal =
    /\+\s*\d/.test(item.message || '') ||
    /(ghi co|bao co|nhan duoc|nhan tien|tien vao|tien den|chuyen den|cong tien|credit)/.test(normMsg);
  const hasExplicitMachinePayment =
    hasMachinePaymentIntent(normMsg) ||
    (hasMachineContext && hasIncomingMoneySignal);
  // Bank apps and bank-origin SMS are the primary payment evidence. For SMS,
  // accept an incoming credit with a real amount and a bank/payment marker even
  // when the transfer memo does not mention the machine model.
  const smsBankTransaction =
    smsSource &&
    hasIncomingMoneySignal &&
    (Boolean(bankLabel) || /(ngan hang|bien dong so du|bao co|ghi co|so du|vcb|vietcombank|mbbank|techcombank|bidv|vietinbank|tpbank|vpbank|acb)/.test(normMsg)) &&
    typeof amount === 'number' &&
    amount >= 50_000;
  const looksLikeBankTransfer =
    (Boolean(bankLabel) || smsBankTransaction) &&
    hasIncomingMoneySignal &&
    (hasMachineContext || hasExplicitMachinePayment || hasStrongPaymentMemo || smsBankTransaction) &&
    typeof amount === 'number' &&
    amount >= 50_000 &&
    !/(-\\s*\\d|tru tien|rut tien atm|phi thuong nien|phi dich vu)/.test(normMsg);

  if (looksLikeBankTransfer) {
    const group: ProactiveNotifGroup = 'bank_transfer';
    if (settings.proactiveNotifGroups && settings.proactiveNotifGroups[group] === false) {
      return null;
    }

    const bankDisplay = bankLabel || appDisplay;
    const amountSpeech = formatProactiveMoneySpeech(amount);
    const hasDepositKeyword = /(dat coc|tien coc|\bcoc\b)/.test(normMsg);
    const hasPaymentKeyword = /(thanh toan|tra not|tra no|chuyen tien mua|\bmua\b|tien may)/.test(normMsg);

    const whoPart = customerMatch.name
      ? `${customerMatch.name} vừa chuyển`
      : 'Có giao dịch chuyển khoản';
    const contentHint = hasDepositKeyword
      ? `, nội dung có vẻ là tiền cọc${productHint ? ` ${productHint}` : ''}`
      : hasPaymentKeyword
        ? `, nội dung liên quan thanh toán${productHint ? ` ${productHint}` : ''}`
        : productHint
          ? `, có nhắc tới ${productHint}`
          : '';

    const speechPrompt = possibleDuplicate
      ? `Anh Lương ơi, thông báo ${amountSpeech} từ ${bankDisplay} có thể trùng với giao dịch trước: ${possibleDuplicate.shortSummary}. Anh hãy nói “giao dịch mới” nếu cần tạo đơn, hoặc “trùng” để lưu lịch sử, chưa tạo đơn.`
      : `Anh Lương ơi, em nhận được thông báo chuyển khoản từ ứng dụng ${bankDisplay}. ${whoPart} ${amountSpeech}${contentHint}. Anh có muốn tạo đơn hàng ngay không ạ?`;

    return {
      id: `pro-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      notificationId: item.id,
      fingerprint,
      group,
      appName: appDisplay,
      packageName: item.packageName || '',
      profileId: item.profileId,
      sender: item.sender || bankDisplay,
      rawMessage: item.message,
      receivedAt: item.timestamp || new Date().toISOString(),
      timestampMs: Date.now(),
      speechPrompt,
      shortSummary: `${possibleDuplicate ? 'Có thể trùng · ' : ''}${bankDisplay}: ${customerMatch.name || 'Khách'} chuyển ${amount.toLocaleString('vi-VN')}đ${productHint ? ` (${productHint})` : ''}`,
      status: 'pending',
      possibleDuplicate: possibleDuplicate ? { previousSuggestionId: possibleDuplicate.id, previousSummary: possibleDuplicate.shortSummary, previousTimestampMs: possibleDuplicate.timestampMs } : undefined,
      extracted: {
        customerName: customerMatch.name,
        phone: customerMatch.phone,
        amount,
        bankName: bankDisplay,
        productName: productHint ? productHint.charAt(0).toUpperCase() + productHint.slice(1) : undefined,
        notes: cleanNotes,
      },
    };
  }

  // 2. Customer chat confirming an actual machine deposit/payment.
  // Buying/asking about a machine or generic chat alone is not a payment event.
  const isDepositOrMachinePayment =
    hasMachineContext &&
    hasExplicitMachinePayment &&
    !bankLabel;
  if (isDepositOrMachinePayment) {
    const group: ProactiveNotifGroup = 'deposit_debt';
    if (settings.proactiveNotifGroups && settings.proactiveNotifGroups[group] === false) {
      return null;
    }

    const isDebt = /(tra not|tra no|thanh toan not|cong no)/.test(normMsg);
    const customerLabel = customerMatch.name ? ` ${customerMatch.name}` : '';
    const productPhrase = productHint || 'máy';
    const amountPhrase = typeof amount === 'number'
      ? formatProactiveMoneySpeech(amount)
      : 'một khoản tiền';

    const speechPrompt = isDebt
      ? `Anh Lương ơi, có tin nhắn xác nhận thanh toán công nợ tiền ${productPhrase} từ${customerLabel || ` khách trên ${appDisplay}`}, số tiền ${amountPhrase}. Anh có muốn tạo hoặc cập nhật đơn máy không ạ?`
      : `Anh Lương ơi, có tin nhắn xác nhận chuyển khoản hoặc đặt cọc ${productPhrase} từ${customerLabel || ` khách trên ${appDisplay}`}, số tiền ${amountPhrase}. Anh có muốn tạo đơn máy không ạ?`;

    return {
      id: `pro-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      notificationId: item.id,
      fingerprint,
      group,
      appName: appDisplay,
      packageName: item.packageName || '',
      profileId: item.profileId,
      sender: item.sender || 'Khách hàng',
      rawMessage: item.message,
      receivedAt: item.timestamp || new Date().toISOString(),
      timestampMs: Date.now(),
      speechPrompt,
      shortSummary: `${appDisplay}: ${customerMatch.name || item.sender || 'Khách'} ${isDebt ? 'thanh toán công nợ' : 'chuyển khoản / đặt cọc'} ${productPhrase}${typeof amount === 'number' ? ` · ${amount.toLocaleString('vi-VN')}đ` : ''}`,
      status: 'pending',
      extracted: {
        customerName: customerMatch.name,
        phone: customerMatch.phone,
        amount,
        productName: productHint ? productHint.charAt(0).toUpperCase() + productHint.slice(1) : undefined,
        notes: cleanNotes,
      },
    };
  }

  // Payment/deposit classification above must run before generic chat handling.
  // Otherwise Zalo/Messenger payment messages are consumed by the unanswered
  // message branch and never reach the payment prompt.
  // Unanswered-message reminder is a separate Assistant Work category.
  // It only classifies incoming message notifications from supported chat apps;
  // it does not invoke Notification Reader, native TTS, media playback or mic APIs.
  const messageAppPackages = new Set([
    'com.zing.zalo',
    'com.facebook.orca',
    'com.facebook.mlite',
    'com.google.android.apps.messaging',
    'org.telegram.messenger',
    'com.whatsapp',
    'com.viber.voip',
  ]);
  const isMessageApp = messageAppPackages.has(item.packageName || '');
  const isCallEvent = /(cuoc goi|missed call|incoming call|cuoc goi den)/.test(normAll);
  const isCustomerInquiryMessage =
    /(gia bao nhieu|bao nhieu tien|bao gia|hoi gia|hoi mua|muon mua|mua may|can mua|dat mua|tu van|con hang|co ban|loai nao|ban may|may bao nhieu)/.test(normMsg) &&
    (Boolean(productHint) || /(may|hang|san pham|gia|mua|ban)/.test(normMsg));
  if (isMessageApp && !isCallEvent && !isCustomerInquiryMessage && !isIgnoredNonBusinessNotification(item, normAll, normMsg)) {
    const senderName = (item.sender || '').trim();
    const senderText = senderName && normalizeAsciiLower(senderName) !== 'thong bao'
      ? ` từ ${senderName}`
      : '';
    const group: ProactiveNotifGroup = 'unanswered_message';
    if (settings.proactiveNotifGroups && settings.proactiveNotifGroups.unanswered_message === false) return null;
    return {
      id: `pro-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      notificationId: item.id,
      fingerprint,
      group,
      appName: appDisplay,
      packageName: item.packageName || '',
      profileId: item.profileId,
      sender: senderName || appDisplay,
      rawMessage: item.message,
      receivedAt: item.timestamp || new Date().toISOString(),
      timestampMs: Date.now(),
      speechPrompt: `Trợ lý AI Vĩ Lương Business phát hiện anh có tin nhắn ${appDisplay}${senderText} chưa đọc. Anh kiểm tra giúp em nhé.`,
      shortSummary: `Tin nhắn mới${senderText} · ${appDisplay}`,
      status: 'pending',
      extracted: { customerName: senderName || undefined, notes: cleanNotes },
    };
  }

  // 3. Delivery schedule / Repair & Warranty
  const isWarrantyOrRepair =
    /(bao hanh|sua chua|sua may|hu may|may hu|khong chay|keu to|bi loi|loi ky thuat|thay kim|canh may)/.test(
      normMsg
    );
  const isDeliverySchedule =
    /(giao may|lich giao|khi nao giao|bao gio giao|hen giao|nhan may|ship may|gui hang)/.test(
      normMsg
    );

  if (isWarrantyOrRepair || isDeliverySchedule) {
    const group: ProactiveNotifGroup = 'delivery_warranty';
    if (settings.proactiveNotifGroups && settings.proactiveNotifGroups[group] === false) {
      return null;
    }

    const whoLabel = customerMatch.name ? `${customerMatch.name} trên ${appDisplay}` : appDisplay;
    const topicLabel = isWarrantyOrRepair ? 'yêu cầu sửa chữa, bảo hành' : 'lịch giao máy';
    const speechPrompt = `Anh Lương ơi, có tin nhắn từ ${whoLabel} liên quan ${topicLabel}${productHint ? ` (${productHint})` : ''}. Anh có muốn lưu nhắc nhở theo dõi không ạ?`;

    return {
      id: `pro-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      notificationId: item.id,
      fingerprint,
      group,
      appName: appDisplay,
      packageName: item.packageName || '',
      profileId: item.profileId,
      sender: item.sender || 'Khách hàng',
      rawMessage: item.message,
      receivedAt: item.timestamp || new Date().toISOString(),
      timestampMs: Date.now(),
      speechPrompt,
      shortSummary: `${appDisplay}: ${customerMatch.name || item.sender || 'Khách'} — ${isWarrantyOrRepair ? 'Sửa chữa / Bảo hành' : 'Lịch giao máy'}`,
      status: 'pending',
      extracted: {
        customerName: customerMatch.name,
        phone: customerMatch.phone,
        productName: productHint ? productHint.charAt(0).toUpperCase() + productHint.slice(1) : undefined,
        notes: cleanNotes,
      },
    };
  }

  // 4. Customer product / price inquiry
  const isInquiry =
    /(gia bao nhieu|bao nhieu tien|bao gia|hoi gia|hoi mua|muon mua|mua may|can mua|dat mua|tu van|con hang|co ban|loai nao|ban may|may bao nhieu)/.test(
      normMsg
    ) && (Boolean(productHint) || /(may|hang|san pham|gia|mua|ban)/.test(normMsg));

  if (isInquiry) {
    const group: ProactiveNotifGroup = 'customer_inquiry';
    if (settings.proactiveNotifGroups && settings.proactiveNotifGroups[group] === false) {
      return null;
    }

    const customerPart = customerMatch.name ? ` (${customerMatch.name})` : '';
    const productPart = productHint || 'sản phẩm';
    const speechPrompt = `Anh Lương ơi, có khách${customerPart} nhắn trên ${appDisplay} hỏi giá ${productPart}. Anh có muốn mở thông báo gốc để báo giá hoặc tạo nhắc nhở chăm sóc khách không ạ?`;

    return {
      id: `pro-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      notificationId: item.id,
      fingerprint,
      group,
      appName: appDisplay,
      packageName: item.packageName || '',
      profileId: item.profileId,
      sender: item.sender || 'Khách hỏi mua',
      rawMessage: item.message,
      receivedAt: item.timestamp || new Date().toISOString(),
      timestampMs: Date.now(),
      speechPrompt,
      shortSummary: `${appDisplay}: ${customerMatch.name || item.sender || 'Khách'} hỏi mua ${productPart}`,
      status: 'pending',
      extracted: {
        customerName: customerMatch.name,
        phone: customerMatch.phone,
        productName: productHint ? productHint.charAt(0).toUpperCase() + productHint.slice(1) : undefined,
        notes: cleanNotes,
      },
    };
  }

  return null;
}

export function loadProactiveSuggestions(): ProactiveNotifSuggestion[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(PROACTIVE_NOTIF_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_PROACTIVE_ITEMS);
  } catch {
    return [];
  }
}

export function saveProactiveSuggestions(items: ProactiveNotifSuggestion[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      PROACTIVE_NOTIF_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_PROACTIVE_ITEMS))
    );
  } catch {
    // Ignore storage quota failure
  }
}
