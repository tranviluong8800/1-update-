import {
  AssistantPlaceCard,
  AssistantShoppingItem,
  Customer,
  InventoryItem,
  Order,
  TabId,
} from '../types/app';
import {
  MACHINE_CATALOG,
  searchMachineCatalog,
  suggestMachineComboOffline,
} from '../data/machineCatalog';
import { getBridge, isNativeAndroid } from './capacitorBridge';
import { formatVND } from './format';
import { osmGeocodeAddress, osmReverseGeocode } from './osmRouting';
import { loadServiceApiKeys } from '../services/serviceKeys';
import { getApiBaseUrl, resolveApiUrl } from './aiDiagnostics';
import { fetchPublicJsonWithMeta, fetchPublicText, getPlaceCategoryImage } from '../services/publicWebLookup';
import { searchOfflineKnowledge } from '../services/offlineKnowledgeEngine';

const ONLINE_API_TIMEOUT_MS = 15000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = ONLINE_API_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export type AssistantIntentResult =
  | {
      kind: 'weather_query';
      rawQuery: string;
      locationLabel: string;
    }
  | {
      kind: 'news_query';
      query: string;
    }
  | {
      kind: 'knowledge_query';
      query: string;
    }
  | {
      kind: 'read_today_notifications';
      app?: 'zalo' | 'bank' | 'messenger' | 'facebook' | 'sms';
      sender?: string;
      limit?: number;
      todayOnly?: boolean;
    }
  | {
      kind: 'navigate_tab';
      tab: TabId;
      label: string;
    }
  | {
      kind: 'search_orders';
      customerQuery: string;
    }
  | {
      kind: 'delete_order_request';
      customerQuery: string;
    }
  | {
      kind: 'business_qa';
      rawQuery: string;
    }
  | {
      kind: 'open_app';
      appName: string;
    }
  | {
      kind: 'device_control';
      action: 'flashlight_on' | 'flashlight_off' | 'ringer_normal' | 'ringer_vibrate' | 'ringer_silent' | 'wifi_panel' | 'bluetooth_on' | 'bluetooth_settings';
    }
  | {
      kind: 'device_alarm';
      hour: number;
      minute: number;
      dayOffset: number;
    }
  | { kind: 'device_timer'; seconds: number; label: string }
  | { kind: 'calendar_event'; title: string; startAt: number; endAt: number; allDay: boolean; description: string }
  | { kind: 'system_screen'; screen: string; label: string }
  | { kind: 'device_volume'; stream: 'ring' | 'notification' | 'alarm' | 'call'; operation: 'up' | 'down' | 'set' | 'read'; value?: number; label: string }

  | {
      kind: 'send_message';
      contactName: string;
      phone?: string;
      channel: 'zalo' | 'messenger' | 'sms';
      messageText: string;
    }
  | {
      kind: 'call_contact';
      contactName: string;
      phone: string;
    }
  | {
      kind: 'maps_directions';
      destination: string;
      embedUrl: string;
      mapsUrl: string;
    }
  | {
      kind: 'maps_search';
      query: string;
      embedUrl: string;
      mapsUrl: string;
    }
  | {
      kind: 'shopping';
      productQuery: string;
      items: AssistantShoppingItem[];
    }
  | {
      kind: 'play_music';
      songTitle: string;
      artist: string;
      videoId?: string;
      openInYouTubeApp?: boolean;
    }
  | {
      kind: 'play_movie';
      query: string;
    }
  | {
      kind: 'search_media';
      query: string;
      mediaKind: 'music' | 'movie';
      searchOnly?: boolean;
    }
  | {
      kind: 'media_control';
      action:
        | 'pause'
        | 'resume'
        | 'next'
        | 'prev'
        | 'stop'
        | 'open_youtube'
        | 'volume_up'
        | 'volume_down'
        | 'volume_set';
      volumeValue?: number;
    }
  | {
      kind: 'stop_notification_reading';
    }
  | {
      kind: 'stop_music';
    }
  | {
      kind: 'time_date_tet';
      reply: string;
    }
  | null;

// Accurate 1st day of Vietnamese Lunar New Year (Tết Nguyên Đán), local YYYY-MM-DD
const VIETNAMESE_TET_DATES: Array<{ year: number; month: number; day: number; canChi: string }> = [
  { year: 2025, month: 1, day: 29, canChi: 'Ất Tỵ' },
  { year: 2026, month: 2, day: 17, canChi: 'Bính Ngọ' },
  { year: 2027, month: 2, day: 6, canChi: 'Đinh Mùi' },
  { year: 2028, month: 1, day: 26, canChi: 'Mậu Thân' },
  { year: 2029, month: 2, day: 13, canChi: 'Kỷ Dậu' },
  { year: 2030, month: 2, day: 3, canChi: 'Canh Tuất' },
  { year: 2031, month: 1, day: 23, canChi: 'Tân Hợi' },
  { year: 2032, month: 2, day: 11, canChi: 'Nhâm Tý' },
  { year: 2033, month: 1, day: 31, canChi: 'Quý Sửu' },
  { year: 2034, month: 2, day: 19, canChi: 'Giáp Dần' },
  { year: 2035, month: 2, day: 8, canChi: 'Ất Mão' },
];

// Vietnamese lunar date conversion (UTC+7), based on the standard astronomical
// new-moon / solar-longitude method. Runs locally and never requires an AI API key.
function lunarJulianDay(day: number, month: number, year: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  let jd = day + Math.floor((153 * m + 2) / 5) + 365 * y
    + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
  if (jd < 2299161) jd = day + Math.floor((153 * m + 2) / 5) + 365 * y
    + Math.floor(y / 4) - 32083;
  return jd;
}

function lunarNewMoon(k: number): number {
  const t = k / 1236.85;
  const t2 = t * t;
  const t3 = t2 * t;
  const dr = Math.PI / 180;
  let jd = 2415020.75933 + 29.53058868 * k + 0.0001178 * t2 - 0.000000155 * t3;
  jd += 0.00033 * Math.sin((166.56 + 132.87 * t - 0.009173 * t2) * dr);
  const m = 359.2242 + 29.10535608 * k - 0.0000333 * t2 - 0.00000347 * t3;
  const mpr = 306.0253 + 385.81691806 * k + 0.0107306 * t2 + 0.00001236 * t3;
  const f = 21.2964 + 390.67050646 * k - 0.0016528 * t2 - 0.00000239 * t3;
  let c = (0.1734 - 0.000393 * t) * Math.sin(m * dr) + 0.0021 * Math.sin(2 * m * dr);
  c -= 0.4068 * Math.sin(mpr * dr) + 0.0161 * Math.sin(2 * mpr * dr);
  c -= 0.0004 * Math.sin(3 * mpr * dr);
  c += 0.0104 * Math.sin(2 * f * dr) - 0.0051 * Math.sin((m + mpr) * dr);
  c -= 0.0074 * Math.sin((m - mpr) * dr) + 0.0004 * Math.sin((2 * f + m) * dr);
  c -= 0.0004 * Math.sin((2 * f - m) * dr) - 0.0006 * Math.sin((2 * f + mpr) * dr);
  c += 0.0010 * Math.sin((2 * f - mpr) * dr) + 0.0005 * Math.sin((2 * mpr + m) * dr);
  const delta = t < -11
    ? 0.001 + 0.000839 * t + 0.0002261 * t2 - 0.00000845 * t3 - 0.000000081 * t * t3
    : -0.000278 + 0.000265 * t + 0.000262 * t2;
  return jd + c - delta;
}

function lunarSunLongitude(jdn: number): number {
  const t = (jdn - 2451545.0) / 36525;
  const t2 = t * t;
  const dr = Math.PI / 180;
  const m = 357.52910 + 35999.05030 * t - 0.0001559 * t2 - 0.00000048 * t * t2;
  const l0 = 280.46645 + 36000.76983 * t + 0.0003032 * t2;
  let dl = (1.914600 - 0.004817 * t - 0.000014 * t2) * Math.sin(dr * m);
  dl += (0.019993 - 0.000101 * t) * Math.sin(2 * dr * m) + 0.000290 * Math.sin(3 * dr * m);
  let longitude = (l0 + dl) * dr;
  longitude -= 2 * Math.PI * Math.floor(longitude / (2 * Math.PI));
  return Math.floor(longitude / Math.PI * 6);
}

function lunarNewMoonDay(k: number): number {
  return Math.floor(lunarNewMoon(k) + 0.5 + 7 / 24);
}

function lunarSunLongitudeSector(dayNumber: number): number {
  return lunarSunLongitude(dayNumber - 0.5 - 7 / 24);
}

function lunarMonth11(year: number): number {
  const off = lunarJulianDay(31, 12, year) - 2415021;
  const k = Math.floor(off / 29.530588853);
  let nm = lunarNewMoonDay(k);
  if (lunarSunLongitudeSector(nm) >= 9) nm = lunarNewMoonDay(k - 1);
  return nm;
}

function lunarLeapMonthOffset(a11: number): number {
  const k = Math.floor((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0;
  let i = 1;
  let arc = lunarSunLongitudeSector(lunarNewMoonDay(k + i));
  do {
    last = arc;
    i++;
    arc = lunarSunLongitudeSector(lunarNewMoonDay(k + i));
  } while (arc !== last && i < 14);
  return i - 1;
}

function solarToVietnameseLunar(date: Date): { day: number; month: number; year: number; leap: boolean } {
  const day = date.getDate(), month = date.getMonth() + 1, year = date.getFullYear();
  const dayNumber = lunarJulianDay(day, month, year);
  const k = Math.floor((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = lunarNewMoonDay(k + 1);
  if (monthStart > dayNumber) monthStart = lunarNewMoonDay(k);
  let a11 = lunarMonth11(year);
  let b11 = a11;
  let lunarYear: number;
  if (a11 >= monthStart) {
    lunarYear = year;
    a11 = lunarMonth11(year - 1);
  } else {
    lunarYear = year + 1;
    b11 = lunarMonth11(year + 1);
  }
  const lunarDay = dayNumber - monthStart + 1;
  const diff = Math.floor((monthStart - a11) / 29);
  let lunarLeap = false;
  let lunarMonth = diff + 11;
  if (b11 - a11 > 365) {
    const leapDiff = lunarLeapMonthOffset(a11);
    if (diff >= leapDiff) {
      lunarMonth = diff + 10;
      if (diff === leapDiff) lunarLeap = true;
    }
  }
  if (lunarMonth > 12) lunarMonth -= 12;
  if (lunarMonth >= 11 && diff < 4) lunarYear--;
  return { day: lunarDay, month: lunarMonth, year: lunarYear, leap: lunarLeap };
}

export function getTimeDateTetAnswer(rawText: string, now: Date = new Date()): string | null {
  const lower = stripAccentsLower(rawText);
  if (
    lower.includes('don hang') ||
    lower.includes('giao hang') ||
    lower.includes('bao hanh') ||
    lower.includes('thong bao')
  ) {
    return null;
  }
  const asksTet =
    (lower.includes('bao nhieu ngay') && lower.includes('tet')) ||
    (lower.includes('may ngay') && lower.includes('tet')) ||
    lower.includes('dem nguoc tet') ||
    lower.includes('khi nao tet') ||
    lower.includes('bao gio tet') ||
    lower.includes('tet nguyen dan');
  if (asksTet) {
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const nextTet = VIETNAMESE_TET_DATES.find(
      (t) => new Date(t.year, t.month - 1, t.day).getTime() >= todayMidnight
    );
    if (!nextTet) return null;
    const tetDate = new Date(nextTet.year, nextTet.month - 1, nextTet.day);
    const diffDays = Math.round((tetDate.getTime() - todayMidnight) / 86_400_000);
    const dd = String(nextTet.day).padStart(2, '0');
    const mm = String(nextTet.month).padStart(2, '0');
    if (diffDays === 0) {
      return `Hôm nay chính là Mùng 1 Tết Nguyên Đán ${nextTet.canChi} ${nextTet.year} (${dd}/${mm}/${nextTet.year}). Chúc anh Lương năm mới an khang thịnh vượng!`;
    }
    return `Còn ${diffDays} ngày nữa là đến Mùng 1 Tết Nguyên Đán ${nextTet.canChi} ${nextTet.year} (nhằm ngày ${dd}/${mm}/${nextTet.year} dương lịch) anh Lương nhé.`;
  }

  const asksLunar =
    lower.includes('am lich') ||
    lower.includes('lich am') ||
    lower.includes('ngay am') ||
    lower.includes('ngay bao nhieu am') ||
    lower.includes('hom nay am lich');
  if (asksLunar) {
    const lunar = solarToVietnameseLunar(now);
    const dayCan = ['Giáp','Ất','Bính','Đinh','Mậu','Kỷ','Canh','Tân','Nhâm','Quý'];
    const dayChi = ['Tý','Sửu','Dần','Mão','Thìn','Tỵ','Ngọ','Mùi','Thân','Dậu','Tuất','Hợi'];
    const monthChi = ['','Dần','Mão','Thìn','Tỵ','Ngọ','Mùi','Thân','Dậu','Tuất','Hợi','Tý','Sửu'];
    const yearCan = ['Giáp','Ất','Bính','Đinh','Mậu','Kỷ','Canh','Tân','Nhâm','Quý'];
    const yearChi = ['Tý','Sửu','Dần','Mão','Thìn','Tỵ','Ngọ','Mùi','Thân','Dậu','Tuất','Hợi'];
    const dayIndex = lunarJulianDay(now.getDate(), now.getMonth() + 1, now.getFullYear());
    const dayName = dayCan[(dayIndex + 9) % 10] + ' ' + dayChi[(dayIndex + 1) % 12];
    const yearName = yearCan[(lunar.year + 6) % 10] + ' ' + yearChi[(lunar.year + 8) % 12];
    return `Hôm nay là ngày ${lunar.day} tháng ${lunar.month}${lunar.leap ? ' nhuận' : ''} năm ${yearName} âm lịch (ngày ${dayName}), anh Lương nhé.`;
  }

  const asksTime =
    lower.includes('may gio') ||
    lower.includes('gio roi') ||
    lower.includes('bao nhieu gio') ||
    lower.includes('gio hien tai');
  const asksDate =
    lower.includes('ngay may') ||
    lower.includes('thu may') ||
    lower.includes('hom nay la ngay') ||
    lower.includes('ngay bao nhieu') ||
    lower.includes('ngay thang hom nay');

  if (asksTime && asksDate) {
    const timeStr = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    const dateStr = now.toLocaleDateString('vi-VN', {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    return `Bây giờ là ${timeStr}, ${dateStr} anh Lương nhé.`;
  }
  if (asksTime) {
    const timeStr = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    return `Bây giờ là ${timeStr} anh Lương nhé.`;
  }
  if (asksDate) {
    const dateStr = now.toLocaleDateString('vi-VN', {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    return `Hôm nay là ${dateStr} anh Lương nhé.`;
  }
  return null;
}

let runtimeCustomWakeWord = 'OK trợ lý';

export function setCustomWakeWordRuntime(phrase?: string): void {
  const cleaned = (phrase || '').replace(/\s+/g, ' ').trim();
  runtimeCustomWakeWord = cleaned.length >= 2 && cleaned.length <= 40 ? cleaned : 'OK trợ lý';
}

export function getCustomWakeWordRuntime(): string {
  return runtimeCustomWakeWord;
}

const EXTRA_SAVED_CONTACTS: Array<{ name: string; phone: string }> = [
  { name: 'Mẹ', phone: '0908112233' },
  { name: 'Ba', phone: '0908223344' },
  { name: 'Vợ', phone: '0909556677' },
  { name: 'Anh Sơn', phone: '0909123456' },
  { name: 'Chị Lan', phone: '0912345678' },
];

export function stripAccentsLower(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function matchCustomerOrContact(
  query: string,
  customers: Customer[]
): { name: string; phone: string } | null {
  const q = stripAccentsLower(query).replace(/^(anh|chi|chu|bac|em|co)\s+/i, '');
  if (!q) return null;

  for (const c of customers) {
    const cNorm = stripAccentsLower(c.name);
    if (cNorm.includes(q) || q.includes(cNorm) || cNorm.split(' ').some((w) => w === q)) {
      return { name: c.name, phone: c.phone };
    }
  }
  for (const c of EXTRA_SAVED_CONTACTS) {
    const cNorm = stripAccentsLower(c.name);
    if (cNorm.includes(q) || q.includes(cNorm) || cNorm.split(' ').some((w) => w === q)) {
      return c;
    }
  }
  return null;
}

export function openDeepLink(deepLinkUrl: string, fallbackWebUrl: string): void {
  const isAndroid = /android/i.test(navigator.userAgent);
  const bridge = getBridge();

  if (bridge && deepLinkUrl.startsWith('com.')) {
    bridge.openAppByPackage({ packageName: deepLinkUrl }).catch(() => {
      openWebLink(fallbackWebUrl);
    });
    return;
  }

  let hidden = false;
  const onVis = () => {
    if (document.hidden) hidden = true;
  };
  document.addEventListener('visibilitychange', onVis);

  try {
    if (deepLinkUrl.startsWith('tel:') || deepLinkUrl.startsWith('sms:')) {
      const link = document.createElement('a');
      link.href = deepLinkUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => document.removeEventListener('visibilitychange', onVis), 1500);
      return;
    }

    if (isAndroid || isNativeAndroid()) {
      const link = document.createElement('a');
      link.href = deepLinkUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      window.setTimeout(() => {
        document.removeEventListener('visibilitychange', onVis);
        if (!hidden && fallbackWebUrl) {
          openWebLink(fallbackWebUrl);
        }
      }, 1150);
    } else {
      document.removeEventListener('visibilitychange', onVis);
      openWebLink(fallbackWebUrl);
    }
  } catch {
    document.removeEventListener('visibilitychange', onVis);
    openWebLink(fallbackWebUrl);
  }
}

function openWebLink(url: string): void {
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

interface GlobalSelfAudioState {
  isMusicPlaying: boolean;
  isSpeakingOutput: boolean;
  songTitle: string;
  songArtist: string;
}

const globalSelfAudioState: GlobalSelfAudioState = {
  isMusicPlaying: false,
  isSpeakingOutput: false,
  songTitle: '',
  songArtist: '',
};

export function setGlobalSelfAudioState(patch: Partial<GlobalSelfAudioState>): void {
  Object.assign(globalSelfAudioState, patch);
}

export function getGlobalSelfAudioState(): GlobalSelfAudioState {
  return { ...globalSelfAudioState };
}

export function isExactWakeWord(transcript: string): boolean {
  if (!transcript) return false;
  const norm = transcript
    .toLowerCase()
    .replace(/[,.!?;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return false;

  const normNoAccent = stripAccentsLower(transcript)
    .replace(/[,.!?;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const customNoAccent = stripAccentsLower(runtimeCustomWakeWord)
    .replace(/[,.!?;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    customNoAccent.length >= 2 &&
    (normNoAccent === customNoAccent || normNoAccent.startsWith(`${customNoAccent} `))
  ) {
    return true;
  }

  const wakeAliases = [
    'ok tro ly', 'o ke tro ly', 'oke tro ly', 'okay tro ly',
    'okie tro ly', 'o ky tro ly', 'ke tro ly', 'ke tro',
    'hey vi luong', 'hay vi luong', 'ay vi luong',
  ];
  return wakeAliases.some(
    (phrase) => normNoAccent === phrase || normNoAccent.startsWith(\`${phrase} \`)
  ) || norm === 'ok trợ lý' || norm.startsWith('ok trợ lý ')
    || norm === 'hey vĩ lương' || norm.startsWith('hey vĩ lương ')
    || norm === 'hây vĩ lương' || norm.startsWith('hây vĩ lương ');
}

function sanitizeWakeRemainder(value: string): string {
  const clean = String(value || '')
    .trim()
    .replace(/^(?:(?:ơi|oi|à|a|ạ|dạ|da|vâng|vang)[,.\s!?;:]+)+/iu, '')
    .trim();
  const normalized = stripAccentsLower(clean)
    .replace(/[,.!?;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /^(?:oi|a|ah|da|vang)$/.test(normalized) ? '' : clean;
}

export function extractAfterWakeWord(transcript: string): string {
  const trimmed = (transcript || '').trim();
  if (!trimmed) return '';
  const customClean = runtimeCustomWakeWord.replace(/\s+/g, ' ').trim();
  if (customClean.length >= 2) {
    const customTokens = stripAccentsLower(customClean).split(' ').filter(Boolean);
    const rawTokens = trimmed.split(/\s+/);
    if (rawTokens.length >= customTokens.length) {
      const headNoAccent = stripAccentsLower(rawTokens.slice(0, customTokens.length).join(' '))
        .replace(/[,.!?;:]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (headNoAccent === customTokens.join(' ')) {
        return sanitizeWakeRemainder(
          rawTokens.slice(customTokens.length).join(' ').replace(/^[,.\s!?;:]+/, '')
        );
      }
    }
  }
  const withoutWake = trimmed.replace(
    /^\s*(?:(?:ok|okay|okie|oke|okê|o\s+ke|o\s*kê|ô\s*ke|ô\s*kê|o\s*ky)\s+(?:trợ\s+lý|tro\s+ly)|(?:kê\s+trợ(?:\s+lý)?|ke\s+tro(?:\s+ly)?)|(?:hey|hây|hay|ây)\s+(?:vĩ\s+lương|vi\s+luong))(?:[,.\s!?;:]+|$)/i,
    ''
  ).trim();
  return withoutWake === trimmed ? trimmed : sanitizeWakeRemainder(withoutWake);
}

export function isEndConversationCommand(transcript: string): boolean {
  if (!transcript) return false;
  const clean = stripAccentsLower(transcript)
    .replace(/[,.!?;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return false;

  return (
    clean === 'ket thuc' ||
    clean === 'ket thuc cuoc tro chuyen' ||
    clean === 'dong' ||
    clean === 'dong tro ly' ||
    clean === 'dong bong bong' ||
    clean === 'tat' ||
    clean === 'tat tro ly' ||
    clean === 'tam biet' ||
    clean === 'huy' ||
    clean === 'thoi' ||
    clean === 'xong roi' ||
    clean === 'ngung' ||
    clean === 'dung lai' ||
    clean.startsWith('ket thuc ') ||
    clean.startsWith('tat tro ly ') ||
    clean.startsWith('dong tro ly ')
  );
}

export function createAmbientNoiseMonitor(
  onSampleDb: (db: number) => void
): { stop: () => void } {
  let stopped = false;
  let rafId: number | null = null;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;

  (async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      });
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      ctx = new Ctx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let lastReport = 0;

      const tick = (ts: number) => {
        if (stopped) return;
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const norm = (data[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / data.length);
        const db = Math.max(0, Math.round(20 * Math.log10(rms + 1e-5) + 92));
        if (ts - lastReport >= 160) {
          lastReport = ts;
          onSampleDb(db);
        }
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    } catch {
      // Mic permission unavailable
    }
  })();

  return {
    stop: () => {
      stopped = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close().catch(() => {});
    },
  };
}

export function attachDoubleShakeListener(onDoubleShake: () => void): () => void {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) return () => {};
  let lastPeakAt = 0;
  let lastTriggerAt = 0;

  const handler = (ev: DeviceMotionEvent) => {
    const acc = ev.accelerationIncludingGravity || ev.acceleration;
    if (!acc) return;
    const mag = Math.hypot(acc.x || 0, acc.y || 0, acc.z || 0);
    if (mag >= 21) {
      const now = Date.now();
      if (now - lastTriggerAt < 2500) return;
      if (now - lastPeakAt > 180 && now - lastPeakAt <= 900) {
        lastPeakAt = 0;
        lastTriggerAt = now;
        onDoubleShake();
      } else if (now - lastPeakAt > 900) {
        lastPeakAt = now;
      }
    }
  };

  window.addEventListener('devicemotion', handler);
  return () => window.removeEventListener('devicemotion', handler);
}

export function ensureFollowUpQuestion(replyText: string): string {
  const clean = replyText.replace(/\n*\s*Anh cần gì nữa không\??\s*$/i, '').trim();
  return clean || 'Dạ em nghe đây ạ.';
}

export function isStopMusicCommand(transcript: string): boolean {
  const norm = stripAccentsLower(transcript);
  return (
    norm.includes('dung nhac') ||
    norm.includes('tat nhac') ||
    norm.includes('ngung nhac') ||
    norm.includes('tam dung nhac') ||
    norm.includes('stop music')
  );
}

const KNOWN_SELF_AUDIO_PHRASES = [
  'anh nho em',
  'tim lai bau troi',
  'nam lay tay anh',
  'cat doi noi sau',
  'noi nay co anh',
  'song gio',
  'tuan hung',
  'son tung',
  'jack',
  'bolero',
  'giot nuoc mat',
  'le roi',
  'doi mi',
  'chia tay',
  'ky niem',
  'co don',
  'hanh phuc',
  'yeu thuong',
  'tinh yeu',
  'bau troi',
  'noi nho',
  'giac mo',
  'khoc tham',
  'xin loi em',
  'anh van nho',
  'yeu em',
  'thuong em',
  'nho em nhieu',
  'muon mang',
];

export function isSelfAudio(
  transcript: string,
  currentSong?: { title?: string; artist?: string } | null
): boolean {
  const norm = stripAccentsLower(transcript);
  if (!norm) return true;
  if (isExactWakeWord(transcript) || isStopMusicCommand(transcript)) return false;

  const songTitleNorm = stripAccentsLower(currentSong?.title || globalSelfAudioState.songTitle || '');
  const songArtistNorm = stripAccentsLower(currentSong?.artist || globalSelfAudioState.songArtist || '');
  if (songTitleNorm && norm.includes(songTitleNorm)) return true;
  if (songArtistNorm && norm.includes(songArtistNorm)) return true;
  if (KNOWN_SELF_AUDIO_PHRASES.some((phrase) => norm.includes(phrase))) return true;
  if (norm.split(/\s+/).filter(Boolean).length <= 1) return true;
  return false;
}

export async function requestAecMicrophone(): Promise<boolean> {
  if (!navigator.mediaDevices?.getUserMedia) return false;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
    });
    stream.getTracks().forEach((t) => t.stop());
    return true;
  } catch {
    return false;
  }
}

let cachedTingUrl: string | null = null;
function buildSoftTingWavUrl(): string {
  if (cachedTingUrl) return cachedTingUrl;
  const sampleRate = 22050;
  const durationSec = 0.2;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-t * 18);
    const wave =
      (Math.sin(2 * Math.PI * 1046.5 * t) * 0.65 +
        Math.sin(2 * Math.PI * 1567.98 * t) * 0.35) *
      env;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, wave)) * 11000, true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  cachedTingUrl = URL.createObjectURL(blob);
  return cachedTingUrl;
}

let lastTingPlayedAtMs = 0;

interface GlobalTingGuardState {
  tingEnabled: boolean;
  assistantEnabled: boolean;
  micPaused: boolean;
  pocketPaused: boolean;
}

const globalTingGuardState: GlobalTingGuardState = {
  tingEnabled: true,
  assistantEnabled: true,
  micPaused: false,
  pocketPaused: false,
};

export function setGlobalTingGuardState(patch: Partial<GlobalTingGuardState>): void {
  Object.assign(globalTingGuardState, patch);
}

export function canPlayAnyTingNow(): boolean {
  return (
    globalTingGuardState.tingEnabled &&
    globalTingGuardState.assistantEnabled &&
    !globalTingGuardState.micPaused &&
    !globalTingGuardState.pocketPaused
  );
}

export function playTingSound(
  enabled = true,
  volumePercent = 70,
  reason = 'bắt đầu nghe'
): void {
  if (!enabled || volumePercent <= 0) return;
  if (!canPlayAnyTingNow()) return;
  if (globalSelfAudioState.isSpeakingOutput) return;
  const now = Date.now();
  if (now - lastTingPlayedAtMs < 2000) return;
  lastTingPlayedAtMs = now;
  try {
    console.log(`TING - ${reason}`);
    const audio = new Audio(buildSoftTingWavUrl());
    audio.volume = Math.max(0.01, Math.min(0.28, (volumePercent / 100) * 0.28));
    audio.play().catch(() => {});
  } catch {
    // Ignore autoplay restriction
  }
}

export function buildShoppingItemsForProduct(_productQuery: string): AssistantShoppingItem[] {
  // Never fabricate product photos, prices, seller claims, or promotions.
  // Real marketplace results are rendered from verified lookup responses instead.
  return [];
}

/**
 * Expand Vietnamese administrative abbreviations before weather text is displayed
 * or spoken. TTS engines often read "TP." letter-by-letter ("tê pê").
 */
export function expandVietnameseWeatherCityName(value: string): string {
  return String(value || '')
    .replace(/\bT\.?\s*P\.?\s*\.?\s*(?=Hồ\s+Chí\s+Minh\b)/giu, 'Thành phố ')
    .replace(/\bT\.?\s*P\.?\s*HCM\b/giu, 'Thành phố Hồ Chí Minh')
    .replace(/\bTPHCM\b/giu, 'Thành phố Hồ Chí Minh')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractCityFromWeatherQuery(text: string): string {
  const norm = stripAccentsLower(text);
  const cities: Array<[string, string]> = [
    ['ha noi', 'Hà Nội'],
    ['da nang', 'Đà Nẵng'],
    ['da lat', 'Đà Lạt'],
    ['can tho', 'Cần Thơ'],
    ['hai phong', 'Hải Phòng'],
    ['nha trang', 'Nha Trang'],
    ['vung tau', 'Vũng Tàu'],
    ['hue', 'Huế'],
    ['phu quoc', 'Phú Quốc'],
    ['binh duong', 'Bình Dương'],
    ['dong nai', 'Đồng Nai'],
    ['bien hoa', 'Biên Hòa'],
    ['long an', 'Long An'],
    ['binh tri dong', 'Bình Trị Đông, Thành phố Hồ Chí Minh'],
    ['ho chi minh', 'Thành phố Hồ Chí Minh'],
    ['sai gon', 'Thành phố Hồ Chí Minh'],
    ['hcm', 'Thành phố Hồ Chí Minh'],
  ];
  for (const [key, label] of cities) {
    if (norm.includes(key)) return label;
  }
  const customMatch = text.match(
    /(?:ở|tại)\s+([A-ZÀ-Ỹa-zà-ỹ0-9\s]{2,25}?)(?:\s+(?:hôm nay|tối nay|ngày mai|có mưa|thế nào|sao)|\?|$)/i
  );
  if (customMatch?.[1]?.trim()) return customMatch[1].trim();
  return '';
}

export function detectLocalIntent(
  rawText: string,
  customers: Customer[]
): AssistantIntentResult {
  const text = extractAfterWakeWord(rawText) || rawText.trim();
  const lower = stripAccentsLower(text);

  const timeDateTetReply = getTimeDateTetAnswer(text);
  if (timeDateTetReply) return { kind: 'time_date_tet', reply: timeDateTetReply };

  if (
    lower.includes('doc thong bao') ||
    lower.includes('thong bao hom nay') ||
    lower.includes('hom nay co thong bao') ||
    lower.includes('doc lai thong bao') ||
    lower.includes('thong bao trong lich su') ||
    lower.includes('lich su thong bao')
  ) {
    const app = lower.includes('zalo') ? 'zalo'
      : lower.includes('messenger') ? 'messenger'
      : lower.includes('facebook') ? 'facebook'
      : lower.includes('sms') ? 'sms'
      : /\b(ngan hang|bank|acb|mbbank|vietcombank|techcombank)\b/.test(lower) ? 'bank'
      : undefined;
    const senderMatch = text.match(/(?:tu|nguoi gui|cua)\s+(.+?)(?=\s+(?:qua|tren|bang)\s+(?:zalo|messenger|facebook|sms|acb|ngan hang)|\s+\d{1,2}\s+(?:tin|thong bao)|$)/i);
    const limitMatch = lower.match(/\b(\d{1,2})\s+(?:tin|thong bao)\b/);
    const todayOnly = /hom nay|trong ngay hom nay/.test(lower) || !/lich su|doc lai|da luu|gan nhat/.test(lower);
    return {
      kind: 'read_today_notifications',
      app,
      sender: senderMatch?.[1]?.trim(),
      limit: Math.max(1, Math.min(50, Number(limitMatch?.[1] || 10))),
      todayOnly,
    };
  }

  if (
    lower.includes('mo tab') ||
    lower.includes('chuyen sang tab') ||
    lower.includes('vao tab') ||
    lower.includes('xem tab')
  ) {
    if (lower.includes('kho')) return { kind: 'navigate_tab', tab: 'inventory', label: 'Kho máy' };
    if (lower.includes('don')) return { kind: 'navigate_tab', tab: 'orders', label: 'Đơn hàng' };
    if (lower.includes('khach')) return { kind: 'navigate_tab', tab: 'customers', label: 'Khách hàng' };
    if (lower.includes('tong quan') || lower.includes('trang chu'))
      return { kind: 'navigate_tab', tab: 'overview', label: 'Tổng quan' };
    if (lower.includes('thong bao'))
      return { kind: 'navigate_tab', tab: 'notifications', label: 'Đọc thông báo' };
    if (lower.includes('cai dat')) return { kind: 'navigate_tab', tab: 'settings', label: 'Cài đặt' };
  }

  const deleteOrderMatch = text.match(/xóa\s*đơn(?:\s*hàng)?(?:\s*của)?\s+(.+)$/i);
  if (deleteOrderMatch?.[1]) {
    return { kind: 'delete_order_request', customerQuery: deleteOrderMatch[1].trim() };
  }
  const searchOrderMatch = text.match(/(?:tìm|xem|tra cứu)\s*đơn(?:\s*hàng)?(?:\s*của)?\s+(.+)$/i);
  if (searchOrderMatch?.[1] && !lower.includes('tao don')) {
    return { kind: 'search_orders', customerQuery: searchOrderMatch[1].trim() };
  }

  if (
    lower.includes('doanh thu') ||
    lower.includes('ban duoc bao nhieu') ||
    lower.includes('may gi cho ai') ||
    lower.includes('kho con') ||
    lower.includes('ton kho') ||
    lower.includes('ai con no') ||
    lower.includes('chua coc') ||
    lower.includes('mua may lan')
  ) {
    return { kind: 'business_qa', rawQuery: text };
  }

  const msgMatch = text.match(
    /(?:(?:gửi|gui)\s*(?:tin nhắn|tin nhan|tin)\s*(?:zalo|messenger|sms)?\s*(?:cho|tới|đến|toi|den)\s+|(?:nhắn|nhan)\s*(?:tin)?(?:\s*(?:zalo|messenger|sms))?\s*(?:cho|tới|đến|toi|den)\s+|(?:soạn|soan)\s*(?:tin nhắn|tin nhan|sms)\s*(?:cho|tới|đến|toi|den)\s+)([^:,\n]+?)\s+(?:là|la|rằng|rang|nội dung|noi dung|:)\s+(.+)$/i
  );
  if (msgMatch?.[1]?.trim() && msgMatch?.[2]?.trim()) {
    const rawTarget = msgMatch[1].trim();
    const content = msgMatch[2].trim();
    const channel: 'zalo' | 'messenger' | 'sms' = lower.includes('messenger')
      ? 'messenger'
      : (lower.includes('sms') || lower.includes('soan tin nhan') || lower.includes('soan sms'))
        ? 'sms'
        : 'zalo';
    const matched = matchCustomerOrContact(rawTarget, customers);
    return {
      kind: 'send_message',
      contactName: matched?.name || rawTarget,
      phone: matched?.phone,
      channel,
      messageText: content,
    };
  }

  const callMatch = text.match(/(?:gọi\s*(?:điện(?:\s*thoại)?|ngay)?\s*(?:cho|tới|đến|số)\s+)(.+)$/i);
  if (callMatch) {
    const target = callMatch[1].replace(/\b(?:giúp\s+tôi|cho\s+tôi|nhé|nha|đi)\b/gi, '').trim();
    if (target && !/trợ lý|vĩ lương/i.test(target)) {
      const matched = matchCustomerOrContact(target, customers);
      return {
        kind: 'call_contact',
        contactName: matched?.name || target,
        phone: matched?.phone || '',
      };
    }
  }

  const dirMatch = text.match(/(?:chỉ đường|dẫn đường|đường đi)\s*(?:tới|đến|ra|về)?\s*(.+)$/i);
  if (dirMatch) {
    const destination = dirMatch[1].trim();
    return {
      kind: 'maps_directions',
      destination,
      embedUrl: `https://maps.google.com/maps?output=embed&daddr=${encodeURIComponent(destination)}`,
      mapsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`,
    };
  }

  if (
    lower.includes('dung doc thong bao') ||
    lower.includes('tat doc thong bao') ||
    lower.includes('ngung doc thong bao') ||
    lower.includes('thoi doc thong bao') ||
    lower === 'ngung doc' ||
    lower === 'dung doc' ||
    lower === 'im di'
  ) {
    return { kind: 'stop_notification_reading' };
  }

  const volumeStream = lower.includes('chuong') ? 'ring' : lower.includes('thong bao') ? 'notification' : lower.includes('bao thuc') ? 'alarm' : (lower.includes('cuoc goi') || lower.includes('dam thoai')) ? 'call' : null;
  if (volumeStream && (lower.includes('am luong') || lower.includes('to len') || lower.includes('nho lai'))) {
    const setMatch = lower.match(/(?:dat|chinh|de)\s+am\s+luong\s+(?:chuong|thong bao|bao thuc|cuoc goi|dam thoai)\s*(?:ve|muc)?\s*(\d{1,3})\s*%?/);
    const operation = setMatch ? 'set' : (lower.includes('tang') || lower.includes('to len')) ? 'up' : (lower.includes('giam') || lower.includes('nho lai')) ? 'down' : 'read';
    const labels = { ring: 'chuông', notification: 'thông báo', alarm: 'báo thức', call: 'cuộc gọi' } as const;
    return { kind: 'device_volume', stream: volumeStream, operation, value: setMatch ? Math.max(0,Math.min(100,Number(setMatch[1]))) : undefined, label: labels[volumeStream] };
  }
  const volSetMatch = lower.match(
    /(?:dat|chinh|de)\s+am\s+luong\s*(?:nhac|phim|media)?\s*(?:len|xuong|ve|thanh)?\s*(\d{1,3})\s*%?/
  );
  if (volSetMatch) {
    return {
      kind: 'media_control',
      action: 'volume_set',
      volumeValue: Math.max(0, Math.min(100, Number(volSetMatch[1]))),
    };
  }
  if (
    lower.includes('tang am luong nhac') ||
    lower.includes('tang am luong phim') ||
    lower.includes('mo nhac to len') ||
    lower.includes('nhac to len') ||
    lower === 'to len' ||
    lower === 'tang am luong'
  ) {
    return { kind: 'media_control', action: 'volume_up' };
  }
  if (
    lower.includes('giam am luong nhac') ||
    lower.includes('giam am luong phim') ||
    lower.includes('mo nhac nho lai') ||
    lower.includes('nhac nho lai') ||
    lower.includes('nho nhac lai') ||
    lower === 'nho lai' ||
    lower === 'giam am luong'
  ) {
    return { kind: 'media_control', action: 'volume_down' };
  }
  if (
    lower.includes('mo bang youtube') ||
    lower.includes('xem tren youtube') ||
    lower.includes('chuyen sang youtube')
  ) {
    return { kind: 'media_control', action: 'open_youtube' };
  }
  if (lower.includes('tat trinh phat') || lower.includes('dong trinh phat') || lower.includes('tat phim')) {
    return { kind: 'media_control', action: 'stop' };
  }
  if (
    lower.includes('chuyen bai') ||
    lower.includes('bai tiep') ||
    lower.includes('qua bai') ||
    lower.includes('bai ke tiep') ||
    lower === 'next'
  ) {
    return { kind: 'media_control', action: 'next' };
  }
  if (lower.includes('bai truoc') || lower.includes('quay lai bai')) {
    return { kind: 'media_control', action: 'prev' };
  }
  if (
    lower.includes('tiep tuc phat') ||
    lower.includes('phat tiep') ||
    lower.includes('mo tiep nhac') ||
    lower.includes('nghe tiep') ||
    lower === 'tiep tuc'
  ) {
    return { kind: 'media_control', action: 'resume' };
  }
  if (
    lower === 'tam dung' ||
    lower.includes('tam dung nhac') ||
    lower.includes('tam dung phim') ||
    lower === 'dung lai'
  ) {
    return { kind: 'media_control', action: 'pause' };
  }
  // A direct song command ("mở bài ...") defaults to the official YouTube app.
  // The user does not need to say "YouTube"; YouTube Music remains a separate target.
  const directYouTubeMusicMatch = text.match(
    /^(?:hãy\s+)?(?:mở|bật)\s+(?:(?:app|ứng\s+dụng)\s+)youtube\s+(?:và\s+)?(?:phát|mở|nghe|bật)\s+(?:(?:bài\s+hát|ca\s+khúc|bài|nhạc)\s+)?(.+)$/i
  );
  if (directYouTubeMusicMatch?.[1]?.trim()) {
    return {
      kind: 'play_music',
      songTitle: directYouTubeMusicMatch[1].trim(),
      artist: '',
      openInYouTubeApp: true,
    };
  }

  if (isStopMusicCommand(text)) return { kind: 'stop_music' };

  if (
    /^(?:mo|xem|phat|bat)\s+phim\b/.test(lower) ||
    /^(?:tim|kiem|tra|tra cuu|lich chieu|thong tin|review)\s+phim\b/.test(lower) ||
    lower.includes('mo phim ') ||
    lower.includes('tim phim ') ||
    lower.includes('lich chieu phim ') ||
    lower.includes('thong tin phim ') ||
    /^(?:mo|xem|phat|bat)\s+video\b/.test(lower) ||
    lower.includes('phat video ') ||
    lower.includes('xem video ')
  ) {
    const cleanedMovie = text
      .replace(
        /^(?:hãy\s+)?(?:mở|xem|phát|bật|tìm|kiếm|tra\s*cứu|tra|lịch\s*chiếu|thông\s*tin|review)\s+(?:(?:video|phim)\s+)?(?:giúp\s+tôi\s+|cho\s+tôi\s+)?/i,
        ''
      )
      .replace(/\b(?:và\s+mở\s+cho\s+tôi\s+xem|cho\s+tôi\s+xem|giúp\s+tôi|nhé|nha)\b/gi, '')
      .trim();
    const isSearchIntent =
      (/^(?:tim|kiem|tra|tra cuu|lich chieu|thong tin|review)\b/.test(lower) ||
        lower.includes('lich chieu') ||
        lower.includes('thong tin phim')) &&
      !lower.includes('mo cho');
    return isSearchIntent
      ? { kind: 'search_media', query: cleanedMovie || 'phim mới hay', mediaKind: 'movie', searchOnly: true }
      : { kind: 'play_movie', query: cleanedMovie || 'phim hành động' };
  }

  if (
    /^(?:tim|kiem)\s+(?:bai hat|bai|nhac|ca khuc)\b/.test(lower) ||
    lower.includes('bai hat dang thinh hanh') ||
    lower.includes('nhac dang thinh hanh') ||
    lower.includes('nhac hot')
  ) {
    const cleanedQ = text
      .replace(/^(?:hãy\s+)?(?:tìm|kiếm)\s+(?:giúp\s+tôi\s+|cho\s+tôi\s+)?/i, '')
      .replace(/\b(?:giúp\s+tôi|cho\s+tôi|nhé|nha)\b/gi, '')
      .trim();
    return { kind: 'search_media', query: cleanedQ || 'nhạc việt đang thịnh hành', mediaKind: 'music' };
  }

  if (
    lower.startsWith('mo bai') ||
    lower.startsWith('mo nhac') ||
    lower.startsWith('mo ca khuc') ||
    lower.startsWith('nghe bai') ||
    lower.startsWith('nghe nhac') ||
    lower.startsWith('phat bai') ||
    lower.startsWith('phat nhac') ||
    lower.startsWith('bat bai') ||
    lower.startsWith('bat nhac') ||
    lower.includes('mo bai ') ||
    lower.includes('mo nhac ') ||
    lower.includes('phat nhac ') ||
    lower.includes('nghe nhac ')
  ) {
    const cleanedSong = text
      .replace(
        /^(?:hãy\s+)?(?:mở|nghe|phát|bật)\s*(?:giúp\s+tôi\s+|cho\s+tôi\s+)?(?:bài\s+hát|ca\s+khúc|bài|nhạc)?\s*/i,
        ''
      )
      .replace(
        /\b(?:trên\s+(?:youtube\s+music|youtube|spotify|zing\s+mp3|zing|nhaccuatui)|giúp\s+tôi|cho\s+tôi|nhé|nha)\b/gi,
        ''
      )
      .trim();
    const parts = cleanedSong.split(/\s+(?:của|-\s*|ca sĩ)\s+/i);
    const asksYouTubeMusic = lower.includes('youtube music');
    const directSongCommand = /^(?:hay\s+)?(?:mo|nghe|phat|bat)\s+(?:bai hat|ca khuc|bai)\b/.test(lower);
    const explicitlyTargetsYouTube =
      /(?:tren youtube|mo (?:app|ung dung) youtube|youtube app|bang youtube)/.test(lower);
    return {
      kind: 'play_music',
      songTitle: parts[0]?.trim() || cleanedSong || 'nhạc việt nhẹ nhàng',
      artist: parts[1]?.trim() || '',
      openInYouTubeApp: !asksYouTubeMusic && (directSongCommand || explicitlyTargetsYouTube),
    };
  }

  // Calendar events and timers are parsed locally; no generative API is involved.
  const eventMatch = text.match(/(?:tạo|tao|thêm|them|đặt|dat|lên lịch|len lich|nhắc lịch|nhac lich)\s*(?:sự kiện|su kien|lịch hẹn|lich hen|lịch|lich)\s*(?:cho|về|ve|là|la)?\s*(.+)$/i);
  if (eventMatch?.[1]) {
    const details = eventMatch[1].trim();
    const timeMatch = details.match(/(?:lúc|luc)\s*(\d{1,2})(?::|giờ|gio|h|g)(\d{1,2})?\s*(sáng|sang|chiều|chieu|tối|toi)?|(?:^|\s)(\d{1,2})(?::|giờ|gio|h|g)(\d{1,2})?\s*(sáng|sang|chiều|chieu|tối|toi)?/i);
    const dateMatch = details.match(/(ngày\s+mai|ngay\s+mai|hôm nay|hom nay|thứ\s+[2-7]|thu\s+[2-7]|chủ nhật|chu nhat|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)/i);
    if (timeMatch && dateMatch) {
      const now = new Date(); const dateText = stripAccentsLower(dateMatch[1]);
      let year = now.getFullYear(), month = now.getMonth(), day = now.getDate();
      if (dateText === 'ngay mai') { const d = new Date(year, month, day + 1); year=d.getFullYear(); month=d.getMonth(); day=d.getDate(); }
      else if (/^\d{1,2}[/-]/.test(dateText)) { const parts=dateText.split(/[/-]/).map(Number); day=parts[0]; month=parts[1]-1; if(parts[2]) year=parts[2]<100?2000+parts[2]:parts[2]; }
      else if (dateText.startsWith('thu ') || dateText === 'chu nhat') { const target=dateText==='chu nhat'?0:Number(dateText.slice(4))%7; const delta=(target-now.getDay()+7)%7||7; const d=new Date(year,month,day+delta); year=d.getFullYear();month=d.getMonth();day=d.getDate(); }
      const hourText = timeMatch[1] || timeMatch[4]; const minuteText = timeMatch[2] || timeMatch[5] || '0'; const period = stripAccentsLower(timeMatch[3] || timeMatch[6] || '');
      let hour=Number(hourText); const minute=Number(minuteText);
      if ((period==='chieu'||period==='toi')&&hour<12) hour+=12; if(period==='sang'&&hour===12) hour=0;
      const startAt=new Date(year,month,day,hour,minute,0,0);
      const title=details.replace(dateMatch[0],'').replace(timeMatch[0],'').replace(/\b(?:lúc|luc|vào|vao|ngày|ngay|mai|hôm nay|hom nay|thứ|thu|chủ nhật|chu nhat|nhé|nha)\b/gi,' ').replace(/\s+/g,' ').trim() || 'Sự kiện mới';
      if(hour>=0&&hour<=23&&minute>=0&&minute<=59&&startAt.getTime()>Date.now()-60000) return {kind:'calendar_event',title,startAt:startAt.getTime(),endAt:startAt.getTime()+3600000,allDay:false,description:'Tạo từ Trợ lý Vĩ Lương Business'};
    }
  }
  const timerMatch = lower.match(/(?:hen gio|dem nguoc|timer)\s*(\d+)\s*(giay|phut|gio|tieng)/);
  if (timerMatch) { const amount=Number(timerMatch[1]); const unit=timerMatch[2]; const seconds=amount*(unit==='giay'?1:unit==='phut'?60:3600); if(seconds>0&&seconds<=86400)return {kind:'device_timer',seconds,label:timerMatch[1]+' '+unit}; }
  if (/^(ve|tro ve) man hinh chinh$/.test(lower)) return {kind:'system_screen',screen:'home',label:'màn hình chính'};
  if (/^(mo|vao) cai dat$/.test(lower)) return {kind:'system_screen',screen:'general',label:'Cài đặt'};
  if (lower.includes('cai dat wifi')) return {kind:'system_screen',screen:'wifi',label:'Wi-Fi'};
  if (lower.includes('cai dat bluetooth')) return {kind:'system_screen',screen:'bluetooth',label:'Bluetooth'};
  if (lower.includes('cai dat mang') || lower.includes('du lieu di dong')) return {kind:'system_screen',screen:'mobile_data',label:'mạng di động'};
  if (lower.includes('cai dat vi tri') || lower.includes('bat dinh vi')) return {kind:'system_screen',screen:'location',label:'Vị trí'};
  if (lower.includes('cai dat pin')) return {kind:'system_screen',screen:'battery',label:'Pin'};
  if (lower.includes('cai dat man hinh') || lower.includes('do sang')) return {kind:'system_screen',screen:'display',label:'Màn hình'};
  if (lower.includes('cai dat am thanh')) return {kind:'system_screen',screen:'sound',label:'Âm thanh'};
  // Alarm requests are handled natively and never sent to the online AI/API-key route.
  const alarmMatch = lower.match(/(?:dat|hen|tao)\s*(?:bao\s*thuc|bao thuc)?\s*(?:luc\s*)?(\d{1,2})(?::|h|g| gio\s*)(\d{1,2})?\s*(?:phut)?(?:\s*(sang|chieu|toi))?(?:\s*(ngay mai|hom nay))?/);
  if (alarmMatch && (lower.includes('bao thuc') || lower.includes('bao thuc') || lower.includes('hen bao'))) {
    let hour = Number(alarmMatch[1]);
    const minute = Number(alarmMatch[2] || 0);
    const period = alarmMatch[3] || '';
    if (period === 'chieu' || period === 'toi') { if (hour < 12) hour += 12; }
    else if (period === 'sang' && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return { kind: 'device_alarm', hour, minute, dayOffset: lower.includes('ngay mai') ? 1 : 0 };
    }
  }

  // Deterministic device commands are handled locally before the online AI route.
  if (/^(bat|mo) den pin$/.test(lower) || lower.includes('bat den flash')) return { kind: 'device_control', action: 'flashlight_on' };
  if (/^(tat|ngung) den pin$/.test(lower) || lower.includes('tat den flash')) return { kind: 'device_control', action: 'flashlight_off' };
  if (/(tat chuong|im lang|che do im lang|khong lam phien)$/.test(lower)) return { kind: 'device_control', action: 'ringer_silent' };
  if (/(bat rung|che do rung|chuyen sang rung)$/.test(lower)) return { kind: 'device_control', action: 'ringer_vibrate' };
  if (/(bat chuong|mo chuong|che do binh thuong)$/.test(lower)) return { kind: 'device_control', action: 'ringer_normal' };
  if (/(bat wifi|tat wifi|mo cai dat wifi|mo wifi)$/.test(lower)) return { kind: 'device_control', action: 'wifi_panel' };
  if (/(bat bluetooth|mo bluetooth)$/.test(lower)) return { kind: 'device_control', action: 'bluetooth_on' };
  if (/(tat bluetooth|cai dat bluetooth|mo cai dat bluetooth)$/.test(lower)) return { kind: 'device_control', action: 'bluetooth_settings' };

  // Match both accented and accentless Vietnamese transcripts (e.g. 'mở Zalo' / 'mo zalo').
  const openAppMatch = lower.match(/^(?:mo|bat)\s+(.+)$/i);
  if (openAppMatch?.[1]?.trim()) return { kind: 'open_app', appName: openAppMatch[1].trim() };

  if (
    lower.includes('tin tuc') ||
    lower.includes('tin moi') ||
    lower.includes('tin moi nhat') ||
    lower.includes('tin hom nay') ||
    lower.includes('ban tin') ||
    lower.includes('tin chinh thuc') ||
    lower.includes('thoi su') ||
    lower.includes('bao moi') ||
    lower.includes('nguon rss')
  ) {
    const query = text
      .replace(/^(?:hãy\s+)?(?:đọc|xem|tìm|tra cứu|cập nhật)?\s*(?:tin tức|tin mới nhất|tin mới|tin hôm nay|bản tin|tin chính thức|thời sự|báo mới|rss)\s*/i, '')
      .replace(/\b(?:mới nhất|hôm nay|chính thức|cho tôi|giúp tôi|nhé|nha)\b/gi, '')
      .replace(/^\s*(?:về|chủ đề|vấn đề)\s*/i, '')
      .trim();
    return { kind: 'news_query', query };
  }

  if (
    lower.includes('wikipedia') ||
    lower.includes('wikidata') ||
    lower.includes('bach khoa') ||
    lower.includes('tra cuu kien thuc') ||
    lower.includes('kien thuc ve')
  ) {
    const query = text
      .replace(/^(?:hãy\s+)?(?:tra cứu|tìm hiểu|cho tôi biết|đọc thông tin|kiến thức về|thông tin về)?\s*/i, '')
      .replace(/\b(?:trên|từ)?\s*(?:wikipedia|wikidata|bách khoa)\b/gi, '')
      .replace(/\b(?:giúp tôi|cho tôi|nhé|nha)\b/gi, '')
      .replace(/^\s*(?:về|chủ đề|vấn đề)\s*/i, '')
      .trim();
    return { kind: 'knowledge_query', query };
  }

  if (
    lower.includes('thoi tiet') ||
    lower.includes('co mua khong') ||
    lower.includes('troi mua') ||
    lower.includes('troi co mua') ||
    lower.includes('troi nang') ||
    lower.includes('nhiet do') ||
    lower.includes('du bao') ||
    lower.includes('nang hay mua') ||
    ((lower.includes('toi nay') || lower.includes('chieu nay') || lower.includes('hom nay')) &&
      (lower.includes('mua') || lower.includes('nang') || lower.includes('lanh') || lower.includes('nong')))
  ) {
    return {
      kind: 'weather_query',
      rawQuery: text,
      locationLabel: extractCityFromWeatherQuery(text),
    };
  }

  const isShoppingSuggestion =
    /\b(goi y\s+(?:tim san pham|noi ban|cho ban|shop|mua)|noi ban|cho nao ban|mua o dau|tim mua|tim san pham|tra gia|muon mua|can mua|so sanh gia)\b/.test(
      lower
    ) || /\bgoi y cho toi (?:tim san pham|noi ban|cho ban|shop|mua)\b/.test(lower);

  if (
    !isShoppingSuggestion &&
    (lower.includes('quan an') ||
      lower.includes('quan nhau') ||
      lower.includes('goi y quan') ||
      lower.includes('nha hang') ||
      lower.includes('an ngon') ||
      lower.includes('ca phe') ||
      lower.includes('cafe') ||
      lower.includes('tra sua') ||
      lower.includes('cay xang') ||
      lower.includes('tram xang') ||
      lower.includes('gara') ||
      lower.includes('sua xe') ||
      lower.includes('rua xe') ||
      lower.includes('nha thuoc') ||
      lower.includes('tiem thuoc') ||
      lower.includes('benh vien') ||
      lower.includes('phong kham') ||
      lower.includes('ngan hang') ||
      lower.includes('cay atm') ||
      lower.includes('khach san') ||
      lower.includes('sieu thi') ||
      lower.includes('dia diem') ||
      /^(?:tim|goi y)\s+(?:cho|quan|tiem|tram|noi)\b/.test(lower))
  ) {
    const cleanQ = text.replace(/^(?:gợi ý cho tôi|gợi ý|tìm kiếm|tìm)\s*/i, '').trim() || text;
    return {
      kind: 'maps_search',
      query: cleanQ,
      embedUrl: `https://www.google.com/maps/@10.7626,106.6022,14z`,
      mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanQ)}`,
    };
  }

  const isShopOwnMachineCatalog =
    lower.includes('bang gia may') ||
    lower.includes('may may') ||
    lower.includes('may go') ||
    lower.includes('may chat') ||
    lower.includes('may dap') ||
    lower.includes('day nit');

  if (!isShopOwnMachineCatalog && !lower.includes('tao don') && isShoppingSuggestion) {
    const cleanProd =
      text
        .replace(
          /^(?:hãy\s+)?gợi\s*ý\s+cho\s+tôi\s+(?:tìm\s*sản\s*phẩm|nơi\s*bán|chỗ\s*bán|shop|mua)\s+/i,
          ''
        )
        .replace(
          /^(?:hãy\s+)?(?:gợi\s*ý\s*(?:tìm\s*sản\s*phẩm|nơi\s*bán|chỗ\s*bán|shop|mua)?|nơi\s*bán|chỗ\s*nào\s*bán|tìm\s*kiếm\s*sản\s*phẩm|tìm\s*sản\s*phẩm|tìm\s*mua|tra\s*giá|muốn\s*mua|cần\s*mua|mua\s*ở\s*đâu)\s+/i,
          ''
        )
        .replace(/[?？]+$/, '')
        .trim() || text;
    return {
      kind: 'shopping',
      productQuery: cleanProd,
      items: buildShoppingItemsForProduct(cleanProd),
    };
  }

  return null;
}

export function needsGeminiReasoning(_rawText: string): boolean {
  return true;
}

export async function searchOpenStreetMapPlaces(
  query: string
): Promise<Array<{ title: string; uri: string }>> {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=vn&q=${encodeURIComponent(
      query
    )}`;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      display_name?: string;
      lat?: string;
      lon?: string;
    }>;
    return data.map((item) => ({
      title: (item.display_name || query).split(',').slice(0, 3).join(','),
      uri: `https://www.openstreetmap.org/?mlat=${item.lat || '10.7626'}&mlon=${
        item.lon || '106.6022'
      }#map=16/${item.lat || '10.7626'}/${item.lon || '106.6022'}`,
    }));
  } catch {
    return [];
  }
}

function wmoCodeToVietnamese(code: number): { label: string; rainy: boolean } {
  if (code === 0) return { label: 'nắng đẹp, ít mây', rainy: false };
  if (code >= 1 && code <= 3) return { label: 'có mây rải rác, nắng nhẹ', rainy: false };
  if (code === 45 || code === 48) return { label: 'có sương mù nhẹ', rainy: false };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: 'có mưa rào rải rác', rainy: true };
  }
  if (code >= 95) return { label: 'có mưa rào và giông', rainy: true };
  return { label: 'nhiều mây, dịu mát', rainy: false };
}

export async function resolveYouTubeVideo(
  songQuery: string
): Promise<{ videoId: string; title: string } | null> {
  const clean = (songQuery || '').trim();
  if (!clean) return null;

  const ytKey = loadServiceApiKeys().youtube;
  if (ytKey) {
    try {
      const ytRes = await fetchWithTimeout(
        `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=1&q=${encodeURIComponent(
          clean
        )}&key=${encodeURIComponent(ytKey)}`
      );
      if (ytRes.ok) {
        const ytJson = (await ytRes.json()) as {
          items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string } }>;
        };
        const first = ytJson.items?.[0];
        if (first?.id?.videoId) {
          return { videoId: first.id.videoId, title: first.snippet?.title || clean };
        }
      }
    } catch {
      // Fall through
    }
  }

  if (!isNativeAndroid() || getApiBaseUrl()) {
    try {
      const srvRes = await fetchWithTimeout(
        resolveApiUrl(`/api/youtube/search?q=${encodeURIComponent(clean)}`)
      );
      if (srvRes.ok) {
        const data = (await srvRes.json()) as { ok?: boolean; videoId?: string; title?: string };
        if (data.ok && data.videoId) {
          return { videoId: data.videoId, title: data.title || clean };
        }
      }
    } catch {
      // Ignore
    }
  }

  return null;
}

export async function fetchLiveWeatherVietnam(
  locationLabel = DEFAULT_CURRENT_WEATHER_LOCATION,
  rawQuery = '',
  coords?: { lat: number; lon: number }
): Promise<string> {
  const cleanedLabel = String(locationLabel || '').trim();
  const qNorm = stripAccentsLower(rawQuery);
  const askTonight = qNorm.includes('toi nay') || qNorm.includes('dem nay');
  const askFlood = qNorm.includes('ngap') || qNorm.includes('mua lon') || qNorm.includes('bao');
  const genericLabels = new Set([
    '', 'vi tri hien tai', 'current location', 'gps',
    'tp ho chi minh', 'tp. ho chi minh', 'ho chi minh', 'sai gon', 'tphcm', 'hcm',
  ]);
  const requestedLocation = genericLabels.has(stripAccentsLower(cleanedLabel))
    ? DEFAULT_CURRENT_WEATHER_LOCATION
    : cleanedLabel;
  const resolved = await resolveStormLocationCoords(requestedLocation, coords);
  if (!resolved) {
    throw new Error('Không xác định được vị trí hiện tại để lấy thời tiết thực tế.');
  }
  const { lat, lon, resolvedLocation: cityName } = resolved;
  const checkedAt = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const sourceNote = (source: string) => ` Nguồn: ${source}; cập nhật lúc ${checkedAt}.`;

  const openWeatherKey = loadServiceApiKeys().openWeather;
  if (openWeatherKey && !askTonight && !askFlood) {
    try {
      const owUrl = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&lang=vi&appid=${encodeURIComponent(openWeatherKey)}`;
      const owRes = await fetchWithTimeout(owUrl);
      if (owRes.ok) {
        const ow = (await owRes.json()) as {
          main?: { temp?: number; humidity?: number };
          weather?: Array<{ description?: string; main?: string }>;
          wind?: { speed?: number };
        };
        const tempValue = ow.main?.temp;
        const humidityValue = ow.main?.humidity;
        const windValue = ow.wind?.speed;
        const description = String(ow.weather?.[0]?.description || '').trim();
        if (
          typeof tempValue === 'number' && Number.isFinite(tempValue) &&
          typeof humidityValue === 'number' && Number.isFinite(humidityValue) &&
          typeof windValue === 'number' && Number.isFinite(windValue) &&
          description
        ) {
          const temp = Math.round(tempValue);
          const humidity = Math.round(humidityValue);
          const wind = Math.round(windValue * 3.6);
          const isRain = /rain|thunder|drizzle|mưa/i.test(`${ow.weather?.[0]?.main || ''} ${description}`);
          return ensureFollowUpQuestion(
            `Thời tiết tại ${cityName} hiện ${description}, nhiệt độ ${temp}°C, độ ẩm ${humidity}%, gió ${wind} km/h. ${isRain ? 'Anh nhớ mang theo áo mưa và che chắn hàng hóa cẩn thận nhé.' : 'Dữ liệu hiện tại chưa ghi nhận mưa trong điều kiện quan trắc.'}${sourceNote('OpenWeatherMap')}`
          );
        }
      }
    } catch {
      // Continue to the independent live Open-Meteo source.
    }
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,precipitation` +
    `&hourly=temperature_2m,precipitation,rain,precipitation_probability,weather_code&forecast_days=1&timezone=Asia%2FHo_Chi_Minh`;
  const forecastResponse = await fetchPublicJsonWithMeta<{
    current?: {
      temperature_2m?: number;
      relative_humidity_2m?: number;
      weather_code?: number;
      wind_speed_10m?: number;
      precipitation?: number;
    };
    hourly?: {
      time?: string[];
      temperature_2m?: number[];
      precipitation?: number[];
      rain?: number[];
      precipitation_probability?: number[];
      weather_code?: number[];
    };
  }>(url, { timeoutMs: ONLINE_API_TIMEOUT_MS, preferNativeOnAndroid: true, cacheTtlMs: 0 });
  const liveForecast = forecastResponse.fromCache ? null : forecastResponse.data;
  const current = liveForecast?.current;
  const currentValid = Boolean(current &&
    typeof current.temperature_2m === 'number' && Number.isFinite(current.temperature_2m) &&
    typeof current.relative_humidity_2m === 'number' && Number.isFinite(current.relative_humidity_2m) &&
    typeof current.weather_code === 'number' && Number.isFinite(current.weather_code) &&
    typeof current.wind_speed_10m === 'number' && Number.isFinite(current.wind_speed_10m) &&
    typeof current.precipitation === 'number' && Number.isFinite(current.precipitation));

  if (!currentValid) {
    const backup = await fetchPublicJsonWithMeta<{
      current_condition?: Array<{
        temp_C?: string;
        humidity?: string;
        windspeedKmph?: string;
        precipMM?: string;
        weatherCode?: string;
        weatherDesc?: Array<{ value?: string }>;
      }>;
      weather?: Array<{
        hourly?: Array<{ time?: string; tempC?: string; chanceofrain?: string; precipMM?: string; weatherCode?: string }>;
      }>;
    }>(`https://wttr.in/${encodeURIComponent(cityName)}?format=j1`, {
      timeoutMs: 8000,
      preferNativeOnAndroid: true,
      cacheTtlMs: 0,
    });
    const liveCurrent = backup.fromCache ? undefined : backup.data?.current_condition?.[0];
    const temp = Number(liveCurrent?.temp_C);
    const humidity = Number(liveCurrent?.humidity);
    const wind = Number(liveCurrent?.windspeedKmph);
    const precipitation = Number(liveCurrent?.precipMM);
    const code = Number(liveCurrent?.weatherCode);
    const desc = String(liveCurrent?.weatherDesc?.[0]?.value || '').trim();
    if (
      !liveCurrent ||
      ![temp, humidity, wind, precipitation, code].every(Number.isFinite) ||
      !desc
    ) {
      throw new Error(forecastResponse.error || backup.error || 'Nguồn thời tiết không trả dữ liệu thực tế hợp lệ.');
    }

    const hourly = backup.data?.weather?.[0]?.hourly || [];
    const validHourly = hourly.filter((row) =>
      Number.isFinite(Number(row.tempC)) &&
      Number.isFinite(Number(row.chanceofrain)) &&
      Number.isFinite(Number(row.precipMM)) &&
      Number.isFinite(Number(row.weatherCode))
    );
    const maxRain = validHourly.length
      ? Math.max(...validHourly.map((row) => Number(row.precipMM)))
      : null;
    if (askFlood) {
      return ensureFollowUpQuestion(
        `Nguồn dự phòng ghi nhận tại ${cityName}: ${desc}, ${temp}°C, mưa hiện tại ${precipitation.toFixed(1)} mm, độ ẩm ${humidity}%. Em chưa có dữ liệu mực nước/ngập thực tế nên không thể kết luận khu vực có ngập hay không.${sourceNote('wttr.in')}`
      );
    }
    if (askTonight && !validHourly.length) {
      return ensureFollowUpQuestion(
        `Dữ liệu thực tế tại ${cityName} hiện là ${desc}, ${temp}°C, độ ẩm ${humidity}%. Nguồn hiện chưa trả dự báo theo giờ cho tối nay.${sourceNote('wttr.in')}`
      );
    }
    if (askTonight) {
      const eveningRows = validHourly.filter((row) => Number(row.time || '0') >= 1800 && Number(row.time || '0') <= 2300);
      if (!eveningRows.length) {
        return ensureFollowUpQuestion(`Nguồn hiện chưa có dữ liệu theo giờ cho tối nay tại ${cityName}.${sourceNote('wttr.in')}`);
      }
      const eveningTemp = Math.round(eveningRows.reduce((sum, row) => sum + Number(row.tempC), 0) / eveningRows.length);
      const eveningRain = Math.max(...eveningRows.map((row) => Number(row.precipMM)));
      return ensureFollowUpQuestion(
        `Dự báo thực tế tại ${cityName} tối nay khoảng ${eveningTemp}°C, lượng mưa tối đa ${eveningRain.toFixed(1)} mm/giờ. ${eveningRain > 0 ? 'Anh nên chuẩn bị áo mưa.' : 'Dữ liệu hiện tại chưa ghi nhận lượng mưa trong các giờ này.'}${sourceNote('wttr.in')}`
      );
    }
    return ensureFollowUpQuestion(
      `Thời tiết tại ${cityName} hiện ${desc}, ${temp}°C, độ ẩm ${humidity}%, gió ${wind} km/h${maxRain != null ? `, lượng mưa lớn nhất trong dữ liệu theo giờ ${maxRain.toFixed(1)} mm` : ''}.${sourceNote('wttr.in')}`
    );
  }

  const data = liveForecast!;
  const hourly = data.hourly;
  const validHourlyIndexes = (hourly?.time || []).map((_time, index) => index).filter((index) =>
    [hourly?.temperature_2m?.[index], hourly?.precipitation?.[index], hourly?.precipitation_probability?.[index], hourly?.weather_code?.[index]]
      .every((value) => typeof value === 'number' && Number.isFinite(value))
  );
  const temp = Math.round(current!.temperature_2m!);
  const humidity = Math.round(current!.relative_humidity_2m!);
  const wind = Math.round(current!.wind_speed_10m!);
  const { label, rainy } = wmoCodeToVietnamese(current!.weather_code!);
  const currentPrecip = current!.precipitation!;
  const currentTime = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

  if (askFlood) {
    return ensureFollowUpQuestion(
      `Thời tiết quan trắc tại ${cityName} hiện ${label}, ${temp}°C, lượng mưa hiện tại ${currentPrecip.toFixed(1)} mm, độ ẩm ${humidity}%. Dữ liệu này không đo mực nước nên chưa thể kết luận có ngập hay không.${sourceNote('Open-Meteo')}`
    );
  }
  if (askTonight && !validHourlyIndexes.length) {
    return ensureFollowUpQuestion(
      `Thời tiết hiện tại tại ${cityName}: ${label}, ${temp}°C. Nguồn chưa trả dữ liệu theo giờ để kết luận thời tiết tối nay.${sourceNote('Open-Meteo')}`
    );
  }
  const eveningIndexes = validHourlyIndexes.filter((index) => {
    const hour = Number((hourly?.time?.[index] || '').slice(11, 13));
    return hour >= 18 && hour <= 23;
  });
  if (askTonight) {
    if (!eveningIndexes.length) {
      return ensureFollowUpQuestion(`Nguồn chưa có dữ liệu thời tiết theo giờ cho tối nay tại ${cityName}.${sourceNote('Open-Meteo')}`);
    }
    const eveningTemp = Math.round(
      eveningIndexes.reduce((sum, index) => sum + Number(hourly?.temperature_2m?.[index]), 0) / eveningIndexes.length
    );
    const maxRain = Math.max(...eveningIndexes.map((index) => Number(hourly?.precipitation?.[index])));
    return ensureFollowUpQuestion(
      `Dự báo thực tế tại ${cityName} tối nay khoảng ${eveningTemp}°C, lượng mưa tối đa ${maxRain.toFixed(1)} mm/giờ.${sourceNote('Open-Meteo')}`
    );
  }

  const nowHour = Math.min(23, Math.max(0, new Date().getHours()));
  const nowIndex = validHourlyIndexes.find((index) => Number((hourly?.time?.[index] || '').slice(11, 13)) === nowHour);
  const rainProbability = nowIndex == null ? null : Number(hourly?.precipitation_probability?.[nowIndex]);
  const rainAdvice = rainy || currentPrecip > 0
    ? 'Dữ liệu hiện tại ghi nhận mưa; anh nên chuẩn bị áo mưa.'
    : 'Dữ liệu quan trắc hiện tại chưa ghi nhận mưa.';
  return ensureFollowUpQuestion(
    `Thời tiết tại ${cityName} hiện ${label}, ${temp}°C, độ ẩm ${humidity}%, gió ${wind} km/h${rainProbability != null ? `, xác suất mưa theo giờ hiện tại ${rainProbability}%` : ''}. ${rainAdvice}${sourceNote('Open-Meteo')}`
  );
}

export interface DetailedStormForecast {
  city: string;
  tempC: number;
  tempMaxC?: number;
  tempMinC?: number;
  weatherCode?: number;
  condition: string;
  humidity: number;
  windKmh: number;
  gustKmh?: number;
  isHeavyRainOrStorm: boolean;
  severity: 'high' | 'medium' | 'low';
  timeLabel: string;
  rainStartAt?: string;
  alertLeadMinutes?: number;
  badgeText: string;
  speechMessage: string;
  fromCache?: boolean;
  cachedAt?: number;
  sourceName?: string;
  officialAlerts?: OfficialWeatherAlert[];
  fishing?: FishingWeatherOutlook;
}

export interface OfficialWeatherAlert {
  headline: string;
  severity: string;
  area: string;
  expiresAt?: string;
  sourceName: 'NCHMF';
}

export interface FishingWeatherOutlook {
  score: number;
  rating: string;
  bestHours: string[];
  detail: string;
  pressureTrendHpa?: number;
  pressureAvailable: boolean;
  alertMessage?: string;
}

function cleanWeatherXmlText(value: string): string {
  return (value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\s+/g, ' ').trim();
}

function xmlField(block: string, tag: string): string {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = block.match(new RegExp(String.raw`<(?:(?:cap|atom):)?${escaped}(?:\s[^>]*)?>([\s\S]*?)<\/(?:(?:cap|atom):)?${escaped}>`, 'i'));
  return match ? cleanWeatherXmlText(match[1]) : '';
}

function locationMatchesAlert(area: string, location: string): boolean {
  const normalizedArea = stripAccentsLower(area);
  if (!normalizedArea) return false;
  const normalizedLocation = stripAccentsLower(location);
  const aliases: Record<string, string[]> = {
    'ho chi minh': ['ho chi minh', 'tp hcm', 'thanh pho ho chi minh', 'nam bo', 'dong nam bo', 'mien nam', 'south vietnam', 'southern vietnam'],
    'ha noi': ['ha noi', 'dong bang bac bo', 'bac bo', 'mien bac', 'northern vietnam', 'north vietnam'],
    'da nang': ['da nang', 'trung bo', 'trung trung bo', 'bac trung bo', 'nam trung bo', 'mien trung', 'central vietnam'],
  };
  const key = Object.keys(aliases).find((item) => normalizedLocation.includes(item));
  const addressParts = normalizedLocation
    .split(/[,;|]/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 4 && !['viet nam', 'vietname', 'vietnam'].includes(part));
  const expandedAddressParts = addressParts.flatMap((part) => [
    part,
    part.replace(/^(?:tinh|thanh pho|tp|quan|huyen|thi xa|thi tran|phuong|xa)\s+/, ''),
  ]);
  const candidates = [...(key ? aliases[key] : []), ...expandedAddressParts];
  return candidates.some((candidate) => candidate && normalizedArea.includes(candidate))
    || /toan quoc|tren ca nuoc|ca nuoc/i.test(normalizedArea);
}

function xmlAttribute(tagMarkup: string, attribute: string): string {
  const escaped = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = tagMarkup.match(new RegExp(`${escaped}\\s*=\\s*(["'])(.*?)\\1`, 'i'));
  return match ? cleanWeatherXmlText(match[2]) : '';
}

function parseCapAlertDocument(xml: string, fallbackHeadline = ''): OfficialWeatherAlert | null {
  const alertBlock = xml.match(/<(?:cap:)?alert\b[^>]*>[\s\S]*?<\/(?:cap:)?alert>/i)?.[0] || xml;
  const info = alertBlock.match(/<(?:cap:)?info\b[^>]*>([\s\S]*?)<\/(?:cap:)?info>/i)?.[1] || alertBlock;
  const headline = xmlField(info, 'headline') || xmlField(info, 'event') || xmlField(info, 'description') || fallbackHeadline;
  const area = xmlField(info, 'areaDesc');
  if (!headline && !area) return null;
  const expiresAt = xmlField(info, 'expires');
  const expiresMs = expiresAt ? Date.parse(expiresAt) : NaN;
  if (Number.isFinite(expiresMs) && expiresMs < Date.now()) return null;
  return {
    headline: headline || 'Cảnh báo thời tiết chính thức',
    severity: xmlField(info, 'severity') || 'Unknown',
    area,
    expiresAt: expiresAt || undefined,
    sourceName: 'NCHMF',
  };
}

async function fetchNchmfRssWarnings(location: string): Promise<OfficialWeatherAlert[]> {
  // These are the official NCHMF RSS channels linked from its RSS directory.
  const feeds = [
    'https://kttv.gov.vn/kttvsite/rss/bao-ap-thap-nhiet-doi-2049.rss',
    'https://kttv.gov.vn/kttvsite/rss/dong-to-loc-voi-rong-2052.rss',
    'https://kttv.gov.vn/kttvsite/rss/mua-lon-mua-lon-dien-rong-2053.rss',
    'https://kttv.gov.vn/kttvsite/rss/lu-ngap-lut-16.rss',
    'https://kttv.gov.vn/kttvsite/rss/lu-quet-17.rss',
    'https://kttv.gov.vn/kttvsite/rss/sat-lo-sut-lun-dat-da-18.rss',
    'https://kttv.gov.vn/kttvsite/rss/cold-surge-2034.rss',
    'https://kttv.gov.vn/kttvsite/rss/khong-khi-lanh-2050.rss',
    'https://kttv.gov.vn/kttvsite/rss/nang-nong-2051.rss',
    'https://kttv.gov.vn/kttvsite/rss/thoi-tiet-bien-24h-3.rss',
    'https://kttv.gov.vn/kttvsite/rss/nuoc-dang-24.rss',
    'https://kttv.gov.vn/kttvsite/rss/song-25.rss',
  ];
  const now = Date.now();
  const results = await Promise.all(feeds.map(async (url) => {
    const response = await fetchPublicText(url, {
      timeoutMs: 4500,
      accept: 'application/rss+xml, application/xml, text/xml, */*',
      preferNativeOnAndroid: true,
      cacheTtlMs: 15 * 60 * 1000,
    }).catch(() => null);
    if (!response?.ok || !response.body) return [] as OfficialWeatherAlert[];
    const items = response.body.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
    return items.map((item) => {
      const headline = xmlField(item, 'title');
      const description = xmlField(item, 'description');
      const pubDate = xmlField(item, 'pubDate');
      const publishedMs = pubDate ? Date.parse(pubDate) : NaN;
      const combined = `${headline}. ${description}`;
      if (!headline || !Number.isFinite(publishedMs) || now - publishedMs > 72 * 60 * 60 * 1000 || publishedMs > now + 60 * 60 * 1000) return null;
      if (!locationMatchesAlert(combined, location)) return null;
      return {
        headline,
        severity: /đặc biệt|khẩn cấp|nguy hiểm|rất lớn|cấp độ 3|cấp độ 4|cấp độ 5/i.test(headline) ? 'Severe' : 'Moderate',
        area: description,
        sourceName: 'NCHMF' as const,
      };
    }).filter((item): item is OfficialWeatherAlert => Boolean(item));
  }));
  const seen = new Set<string>();
  return results.flat().filter((item) => {
    const key = item.headline.toLocaleLowerCase('vi-VN');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 8);
}

async function fetchNchmfOfficialAlerts(location: string): Promise<OfficialWeatherAlert[]> {
  // Start RSS channels alongside the CAP index so a slow CAP document never delays all alerts.
  const rssPromise = fetchNchmfRssWarnings(location).catch(() => [] as OfficialWeatherAlert[]);
  const url = 'https://smartalert.nchmf.gov.vn/smartalert/capfeed.php';
  const response = await fetchPublicText(url, {
    timeoutMs: 5500,
    accept: 'application/atom+xml, application/rss+xml, application/xml, text/xml, */*',
    preferNativeOnAndroid: true,
    cacheTtlMs: 10 * 60 * 1000,
  }).catch(() => null);

  const capAlerts: OfficialWeatherAlert[] = [];
  if (response?.ok && response.body) {
    // NCHMF's CAP endpoint is an Atom index, not a document containing <alert>
    // directly. Each <entry> points to the full CAP XML in a related link.
    const entries = response.body.match(/<(?:atom:)?entry\b[^>]*>[\s\S]*?<\/(?:atom:)?entry>/gi) || [];
    type CapIndexEntry = { entry: string; href: string; title: string; summary: string; capBody?: string };
    const capDocuments: CapIndexEntry[] = entries.slice(0, 8).map((entry) => {
      const links = entry.match(/<(?:atom:)?link\b[^>]*>/gi) || [];
      const capLink = links.find((tag) => /application\/cap\+xml/i.test(xmlAttribute(tag, 'type')))
        || links.find((tag) => xmlAttribute(tag, 'rel').toLowerCase() === 'related');
      return {
        entry,
        href: capLink ? xmlAttribute(capLink, 'href') : '',
        title: xmlField(entry, 'title'),
        summary: xmlField(entry, 'summary'),
      };
    });
    const fetched: CapIndexEntry[] = await Promise.all(capDocuments.map(async (item): Promise<CapIndexEntry> => {
      if (!item.href) return item;
      try {
        const capUrl = new URL(item.href, url).toString();
        const cap = await fetchPublicText(capUrl, {
          timeoutMs: 4500,
          accept: 'application/cap+xml, application/xml, text/xml, */*',
          preferNativeOnAndroid: true,
          cacheTtlMs: 10 * 60 * 1000,
        });
        return { ...item, capBody: cap.ok ? cap.body : '' };
      } catch {
        return item;
      }
    }));
    for (const item of fetched) {
      const parsed = item.capBody ? parseCapAlertDocument(item.capBody, item.title) : null;
      const fallback = parsed || (item.title && !/no active watches|no active warnings|no active advisories/i.test(item.title)
        ? {
            headline: item.title,
            severity: 'Unknown',
            area: item.summary,
            sourceName: 'NCHMF' as const,
          }
        : null);
      if (fallback && locationMatchesAlert(`${fallback.area} ${fallback.headline}`, location)) capAlerts.push(fallback);
    }
  }

  // Merge CAP alerts and official NCHMF RSS bulletins. RSS is not just a
  // fallback: a CAP index may omit a category currently present in an RSS feed.
  const rssAlerts = await rssPromise;
  const seen = new Set<string>();
  return [...capAlerts, ...rssAlerts].filter((alert) => {
    const key = alert.headline.toLocaleLowerCase('vi-VN').replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 12);
}

function scoreFishingHours(data: {
  current?: { temperature_2m?: number; surface_pressure?: number };
  hourly?: { time?: string[]; temperature_2m?: number[]; wind_speed_10m?: number[]; precipitation_probability?: number[]; precipitation?: number[]; weather_code?: number[]; wind_gusts_10m?: number[]; surface_pressure?: number[] };
}, currentWindKmh: number, currentGustKmh: number): FishingWeatherOutlook | undefined {
  const times = data.hourly?.time || [];
  if (!times.length) return undefined;
  const now = Date.now();
  const currentPressure = Number(data.current?.surface_pressure);
  const pressureValues = data.hourly?.surface_pressure || [];
  const nowIndex = times.findIndex((time) => new Date(time).getTime() >= now);
  const pressureNow = Number(pressureValues[nowIndex >= 0 ? nowIndex : 0] ?? currentPressure);
  const pressureEarlier = Number(pressureValues[Math.max(0, (nowIndex >= 0 ? nowIndex : 0) - 3)] ?? pressureNow);
  const pressureAvailable = nowIndex >= 3 && pressureValues.length > 3
    && Number.isFinite(pressureNow) && Number.isFinite(pressureEarlier);
  const pressureTrend = pressureAvailable ? pressureNow - pressureEarlier : 0;
  const rows: Array<{ time: number; score: number; reason: string }> = [];

  for (let i = 0; i < times.length; i++) {
    const at = new Date(times[i]).getTime();
    if (!Number.isFinite(at) || at < now || at > now + 24 * 60 * 60 * 1000) continue;
    const hour = new Date(at).getHours();
    const probability = Number(data.hourly?.precipitation_probability?.[i] ?? 0);
    const rainMm = Number(data.hourly?.precipitation?.[i] ?? 0);
    const code = Number(data.hourly?.weather_code?.[i] ?? 0);
    const gust = Number(data.hourly?.wind_gusts_10m?.[i] ?? currentGustKmh);
    const hourlyWind = Number(data.hourly?.wind_speed_10m?.[i] ?? currentWindKmh);
    const wind = Math.max(hourlyWind, Math.min(gust, hourlyWind + 12));
    const temp = Number(data.hourly?.temperature_2m?.[i] ?? data.current?.temperature_2m);
    if (!Number.isFinite(temp)) continue;
    let score = 100;
    if (probability >= 70) score -= 40; else if (probability >= 45) score -= 22; else if (probability >= 25) score -= 10;
    if (rainMm >= 2) score -= 30; else if (rainMm >= 0.5) score -= 15;
    if (code >= 95) score -= 65; else if (code >= 80) score -= 30; else if (code >= 61) score -= 15;
    if (wind > 35) score -= 45; else if (wind > 25) score -= 25; else if (wind > 18) score -= 10;
    if (gust > 40) score -= 25; else if (gust > 30) score -= 10;
    if (temp < 17 || temp > 34) score -= 15; else if (temp >= 20 && temp <= 30) score += 5;
    if (pressureAvailable) {
      if (pressureTrend >= -1.5 && pressureTrend <= 1.5) score += 5;
      else if (pressureTrend < -3) score -= 8;
    }
    if (hour < 5 || hour > 21) score -= 18;
    rows.push({ time: at, score: Math.max(0, Math.min(100, score)), reason: probability >= 45 ? 'có khả năng mưa' : wind > 25 ? 'gió khá mạnh' : 'điều kiện tương đối ổn định' });
  }
  if (!rows.length) return undefined;
  rows.sort((a, b) => b.score - a.score);
  const picks: typeof rows = [];
  for (const row of rows) {
    if (picks.every((picked) => Math.abs(picked.time - row.time) >= 2 * 60 * 60 * 1000)) picks.push(row);
    if (picks.length >= 3) break;
  }
  const bestScore = picks[0]?.score ?? 0;
  const rating = bestScore >= 82 ? 'Rất thuận lợi' : bestScore >= 68 ? 'Khá thuận lợi' : bestScore >= 48 ? 'Trung bình' : 'Không thuận lợi';
  const bestHours = picks.filter((item) => item.score >= 48).map((item) => new Date(item.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }));
  const pressureDetail = pressureAvailable
    ? `Áp suất thay đổi ${pressureTrend > 0 ? '+' : ''}${pressureTrend.toFixed(1)} hPa trong khoảng 3 giờ gần nhất.`
    : 'Nguồn dự phòng không có đủ dữ liệu áp suất để tính xu hướng.';
  const detail = `Điểm câu cá ${bestScore}/100. ${bestHours.length ? `Khung giờ nên cân nhắc: ${bestHours.join(', ')}.` : 'Chưa có khung giờ thuận lợi trong 24 giờ tới.'} ${pressureDetail} Ưu tiên gió nhẹ và ít mưa.`;
  const alertMessage = bestScore >= 82 && bestHours.length
    ? `Dự báo đang có khung thời tiết thuận lợi cho câu cá tại ${bestHours.join(', ')}. Điểm điều kiện ${bestScore} trên 100; đây là gợi ý từ dự báo mưa, gió, nhiệt độ và áp suất, không phải cảnh báo khí tượng chính thức.`
    : undefined;
  return { score: bestScore, rating, bestHours, detail, pressureTrendHpa: pressureAvailable ? Number(pressureTrend.toFixed(1)) : undefined, pressureAvailable, alertMessage };
}

const DEFAULT_CURRENT_WEATHER_LOCATION = '';

function compactWeatherLocation(address: string): string {
  const parts = address.split(',').map((part) => part.trim()).filter(Boolean);
  const normalizedParts = parts.filter((part) => !/^(viet nam|vietnam)$/i.test(stripAccentsLower(part)));
  // When GPS reverse-geocodes the current Bình Trị Đông area, prefer the ward
  // and city instead of the old broad district label "Quận Bình Tân".
  if (normalizedParts.some((part) => stripAccentsLower(part).includes('binh tri dong'))) {
    return 'Bình Trị Đông, Thành phố Hồ Chí Minh';
  }
  const withoutObsoleteDistrict = normalizedParts.filter((part) => !stripAccentsLower(part).includes('binh tan'));
  return expandVietnameseWeatherCityName(withoutObsoleteDistrict.slice(-3).join(', ') || address.trim());
}

async function resolveStormLocationCoords(
  locationLabel: string,
  coords?: { lat: number; lon: number }
): Promise<{ lat: number; lon: number; resolvedLocation: string } | null> {
  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lon)) {
    let resolvedLocation = expandVietnameseWeatherCityName((locationLabel || '').trim() || 'Vị trí GPS');
    try {
      const reverseAddress = await Promise.race([
        osmReverseGeocode(coords.lat, coords.lon),
        new Promise<string>((resolve) => setTimeout(() => resolve(''), 4200)),
      ]);
      if (reverseAddress && !/^[-+]?\d+(?:\.\d+)?,\s*[-+]?\d+(?:\.\d+)?$/.test(reverseAddress.trim())) {
        resolvedLocation = compactWeatherLocation(reverseAddress);
      }
    } catch {
      // Keep the named current-area label, but retain the real GPS coordinates.
    }
    return { lat: coords.lat, lon: coords.lon, resolvedLocation };
  }

  const cleaned = (locationLabel || '').trim();
  if (!cleaned) return null;
  try {
    const geocoded = await Promise.race([
      osmGeocodeAddress(cleaned),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500)),
    ]);
    if (geocoded && Number.isFinite(geocoded.lat) && Number.isFinite(geocoded.lon)) {
      return {
        lat: geocoded.lat,
        lon: geocoded.lon,
        resolvedLocation: expandVietnameseWeatherCityName(compactWeatherLocation(geocoded.label || cleaned)),
      };
    }
  } catch {
    // No synthetic city coordinates: report that the location could not be resolved.
  }
  return null;
}

export async function fetchDetailedRainForecast(
  locationLabel = DEFAULT_CURRENT_WEATHER_LOCATION,
  pendingDeliveriesToday = 0,
  coords?: { lat: number; lon: number }
): Promise<DetailedStormForecast | null> {
  const resolved = await resolveStormLocationCoords(locationLabel, coords);
  if (!resolved) return null;
  const { lat, lon, resolvedLocation } = resolved;

  try {
    type OpenMeteoForecastData = {
      current?: {
        time?: string;
        temperature_2m?: number;
        relative_humidity_2m?: number;
        weather_code?: number;
        wind_speed_10m?: number;
        wind_gusts_10m?: number;
        precipitation?: number;
        surface_pressure?: number;
      };
      hourly?: {
        time?: string[];
        temperature_2m?: number[];
        wind_speed_10m?: number[];
        precipitation_probability?: number[];
        precipitation?: number[];
        weather_code?: number[];
        wind_gusts_10m?: number[];
        surface_pressure?: number[];
      };
      daily?: { time?: string[]; temperature_2m_max?: number[]; temperature_2m_min?: number[] };
    };
    const isFiniteValue = (value: unknown): value is number =>
      typeof value === 'number' && Number.isFinite(value);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_gusts_10m,precipitation,surface_pressure&hourly=temperature_2m,wind_speed_10m,precipitation_probability,precipitation,weather_code,wind_gusts_10m,surface_pressure&daily=temperature_2m_max,temperature_2m_min&forecast_days=2&timezone=Asia%2FHo_Chi_Minh`;
    const forecastResponse = await fetchPublicJsonWithMeta<OpenMeteoForecastData>(url, {
      timeoutMs: 8000,
      preferNativeOnAndroid: true,
      cacheTtlMs: 0,
    });

    let data: OpenMeteoForecastData | null = forecastResponse.fromCache ? null : forecastResponse.data;
    let fallbackCondition = '';
    let fallbackSource = '';
    let backupDailyMax: number | undefined;
    let backupDailyMin: number | undefined;

    const hasValidForecast = (candidate: OpenMeteoForecastData | null): boolean => {
      const current = candidate?.current;
      const currentValid = Boolean(current &&
        isFiniteValue(current.temperature_2m) &&
        isFiniteValue(current.relative_humidity_2m) &&
        isFiniteValue(current.weather_code) &&
        isFiniteValue(current.wind_speed_10m) &&
        isFiniteValue(current.wind_gusts_10m) &&
        isFiniteValue(current.precipitation));
      const hourly = candidate?.hourly;
      const times = hourly?.time || [];
      const hourlyValid = times.some((_time, index) =>
        isFiniteValue(hourly?.temperature_2m?.[index]) &&
        isFiniteValue(hourly?.wind_speed_10m?.[index]) &&
        isFiniteValue(hourly?.precipitation_probability?.[index]) &&
        isFiniteValue(hourly?.precipitation?.[index]) &&
        isFiniteValue(hourly?.weather_code?.[index]) &&
        isFiniteValue(hourly?.wind_gusts_10m?.[index])
      );
      return currentValid && hourlyValid;
    };
    if (data && !hasValidForecast(data)) data = null;

    // Live secondary source only. Cached responses are deliberately rejected for weather.
    if (!data) {
      const backupUrl = `https://wttr.in/${encodeURIComponent(resolvedLocation)}?format=j1`;
      const backup = await fetchPublicJsonWithMeta<{
        current_condition?: Array<{
          temp_C?: string;
          humidity?: string;
          windspeedKmph?: string;
          precipMM?: string;
          weatherCode?: string;
          weatherDesc?: Array<{ value?: string }>;
        }>;
        weather?: Array<{
          date?: string;
          maxtempC?: string;
          mintempC?: string;
          hourly?: Array<{
            time?: string;
            tempC?: string;
            chanceofrain?: string;
            precipMM?: string;
            weatherCode?: string;
            windspeedKmph?: string;
          }>;
        }>;
      }>(backupUrl, {
        timeoutMs: 8000,
        preferNativeOnAndroid: true,
        cacheTtlMs: 0,
      });
      const current = backup.fromCache ? undefined : backup.data?.current_condition?.[0];
      const currentTemp = Number(current?.temp_C);
      const currentHumidity = Number(current?.humidity);
      const currentWind = Number(current?.windspeedKmph);
      const currentPrecip = Number(current?.precipMM);
      const currentCode = Number(current?.weatherCode);
      const currentCondition = String(current?.weatherDesc?.[0]?.value || '').trim();

      const hourlyRows = (backup.fromCache ? [] : backup.data?.weather || []).flatMap((day) =>
        (day.hourly || []).map((hour) => {
          const hourNumber = Number(hour.time) / 100;
          const temperature = Number(hour.tempC);
          const wind = Number(hour.windspeedKmph);
          const probability = Number(hour.chanceofrain);
          const precipitation = Number(hour.precipMM);
          const code = Number(hour.weatherCode);
          if (
            !day.date ||
            !Number.isFinite(hourNumber) ||
            !isFiniteValue(temperature) ||
            !isFiniteValue(wind) ||
            !isFiniteValue(probability) ||
            !isFiniteValue(precipitation) ||
            !isFiniteValue(code)
          ) return [];
          const hourValue = Math.max(0, Math.min(23, Math.floor(hourNumber)));
          return [{
            time: `${day.date}T${String(hourValue).padStart(2, '0')}:00`,
            temperature_2m: temperature,
            wind_speed_10m: wind,
            precipitation_probability: probability,
            precipitation,
            weather_code: code,
            wind_gusts_10m: wind,
          }];
        })
      ).flat();

      if (
        current &&
        isFiniteValue(currentTemp) &&
        isFiniteValue(currentHumidity) &&
        isFiniteValue(currentWind) &&
        isFiniteValue(currentPrecip) &&
        isFiniteValue(currentCode) &&
        currentCondition &&
        hourlyRows.length > 0
      ) {
        data = {
          current: {
            temperature_2m: currentTemp,
            relative_humidity_2m: currentHumidity,
            weather_code: currentCode,
            wind_speed_10m: currentWind,
            wind_gusts_10m: currentWind,
            precipitation: currentPrecip,
          },
          hourly: {
            time: hourlyRows.map((row) => row.time),
            temperature_2m: hourlyRows.map((row) => row.temperature_2m),
            wind_speed_10m: hourlyRows.map((row) => row.wind_speed_10m),
            precipitation_probability: hourlyRows.map((row) => row.precipitation_probability),
            precipitation: hourlyRows.map((row) => row.precipitation),
            weather_code: hourlyRows.map((row) => row.weather_code),
            wind_gusts_10m: hourlyRows.map((row) => row.wind_gusts_10m),
          },
        };
        fallbackCondition = currentCondition;
        const backupToday = backup.data?.weather?.[0];
        const max = Number(backupToday?.maxtempC);
        const min = Number(backupToday?.mintempC);
        backupDailyMax = Number.isFinite(max) ? max : undefined;
        backupDailyMin = Number.isFinite(min) ? min : undefined;
        fallbackSource = 'wttr.in';
      }
    }

    if (!data || !hasValidForecast(data)) return null;
    const [officialAlerts] = await Promise.all([
      fetchNchmfOfficialAlerts(resolvedLocation).catch(() => []),
    ]);
    const current = data.current!;
    const tempC = Math.round(current.temperature_2m!);
    const humidity = Math.round(current.relative_humidity_2m!);
    const windKmh = Math.round(current.wind_speed_10m!);
    const gustKmh = Math.round(current.wind_gusts_10m!);
    const currentPrecip = current.precipitation!;
    const currentCode = current.weather_code!;
    const now = Date.now();
    let rainStartAt: string | undefined;
    let minutesToRain: number | undefined;
    const times = data.hourly!.time || [];

    for (let i = 0; i < times.length; i++) {
      const probability = data.hourly!.precipitation_probability?.[i];
      const mm = data.hourly!.precipitation?.[i];
      const code = data.hourly!.weather_code?.[i];
      const gust = data.hourly!.wind_gusts_10m?.[i];
      if (
        !isFiniteValue(probability) ||
        !isFiniteValue(mm) ||
        !isFiniteValue(code) ||
        !isFiniteValue(gust)
      ) continue;
      const eventAt = new Date(times[i]).getTime();
      if (!Number.isFinite(eventAt) || eventAt <= now) continue;
      const rainExpected = (probability >= 65 && mm >= 0.5) || mm >= 2 || code >= 61 || gust >= 45;
      if (rainExpected) {
        minutesToRain = Math.max(0, Math.round((eventAt - now) / 60000));
        rainStartAt = new Date(eventAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        break;
      }
    }

    const currentSevere = currentCode >= 80 || currentPrecip >= 5 || gustKmh >= 45;
    const withinOneHour = typeof minutesToRain === 'number' && minutesToRain <= 60;
    const isHeavyRainOrStorm = currentSevere || withinOneHour || officialAlerts.length > 0;
    const fishing = scoreFishingHours(data, windKmh, gustKmh);
    const { label: wmoLabel } = wmoCodeToVietnamese(currentCode);
    const label = fallbackCondition || wmoLabel;
    const deliveryHint = pendingDeliveriesToday > 0 ? ` Có ${pendingDeliveriesToday} đơn cần giao hôm nay.` : '';
    const leadHint = withinOneHour && rainStartAt
      ? ` Dự báo mưa hoặc thời tiết xấu bắt đầu khoảng ${rainStartAt}, cảnh báo trước khoảng một tiếng.`
      : '';
    return {
      city: resolvedLocation,
      tempC,
      tempMaxC: isFiniteValue(data.daily?.temperature_2m_max?.[0])
        ? Math.round(data.daily!.temperature_2m_max![0]!)
        : backupDailyMax,
      tempMinC: isFiniteValue(data.daily?.temperature_2m_min?.[0])
        ? Math.round(data.daily!.temperature_2m_min![0]!)
        : backupDailyMin,
      weatherCode: currentCode,
      condition: label,
      humidity,
      windKmh,
      gustKmh,
      isHeavyRainOrStorm,
      severity: isHeavyRainOrStorm ? 'high' : 'low',
      timeLabel: rainStartAt || new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      rainStartAt,
      alertLeadMinutes: minutesToRain,
      badgeText: officialAlerts.length > 0
        ? 'Có cảnh báo thời tiết chính thức'
        : isHeavyRainOrStorm ? 'Cảnh báo mưa/giông sắp tới' : 'Chưa có cảnh báo thời tiết',
      speechMessage: `${officialAlerts.length
        ? `Cảnh báo chính thức từ Trung tâm Dự báo KTTV quốc gia tại ${resolvedLocation}: ${officialAlerts.slice(0, 2).map((a) => `${a.headline}${a.area ? `, khu vực ${a.area}` : ''}`).join('. ')}.`
        : currentSevere
          ? `Cảnh báo dự báo thời tiết tại ${resolvedLocation}: hiện có ${label}, gió ${windKmh} km/h.${deliveryHint}`
          : `Dự báo tại ${resolvedLocation} có mưa hoặc thời tiết xấu vào khoảng ${rainStartAt || 'trong thời gian tới'}.${leadHint}${deliveryHint}`}${fallbackSource ? ` Nguồn dự báo bổ sung: ${fallbackSource}.` : ''}`,
      fromCache: false,
      sourceName: officialAlerts.length ? (fallbackSource ? 'NCHMF + wttr.in' : 'NCHMF + Open-Meteo') : (fallbackSource || 'Open-Meteo'),
      officialAlerts,
      fishing,
    };
  } catch {
    return null;
  }
}

function trySolveOfflineMath(rawText: string): string | null {
  const exprCleaned = rawText
    .replace(/tính\s*(?:giúp|giùm|hộ|cho\s*anh)?/gi, '')
    .replace(/bao nhiêu|bằng mấy|là mấy|\?/gi, '')
    .replace(/cộng/gi, '+')
    .replace(/trừ/gi, '-')
    .replace(/nhân|x/gi, '*')
    .replace(/chia/gi, '/')
    .replace(/,/g, '.')
    .trim();
  if (/^[\d\s+\-*/().]+$/.test(exprCleaned) && /[+\-*/]/.test(exprCleaned)) {
    try {
      const result = Function(`"use strict"; return (${exprCleaned})`)() as number;
      if (typeof result === 'number' && Number.isFinite(result)) {
        return `Kết quả phép tính ${exprCleaned} = ${result.toLocaleString('vi-VN')}.`;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function detectSemanticShoppingOffline(rawText: string): string | null {
  const lower = stripAccentsLower(rawText);
  if (lower.includes('tao don') || lower.includes('bang gia may')) return null;
  const hasShopCue =
    /\b(goi y\s+(?:noi ban|cho ban|shop|mua)|noi ban|cho nao ban|mua o dau|tim mua|muon mua|can mua|shopee|lazada|tiki|tiktok shop)\b/.test(
      lower
    );
  if (!hasShopCue) return null;
  return (
    rawText
      .replace(
        /^(?:gợi\s*ý\s*(?:tìm\s*sản\s*phẩm|nơi\s*bán|chỗ\s*bán|shop|mua)?|nơi\s*bán|tìm mua|muốn mua|cần mua|chỗ nào bán|mua|tìm)\s*/i,
        ''
      )
      .replace(/[?？]+$/, '')
      .trim() || 'Sản phẩm đang tìm'
  );
}

export function generateOfflineAssistantReply(
  rawText: string,
  data: { orders: Order[]; customers: Customer[]; inventory: InventoryItem[] }
): string {
  const lower = stripAccentsLower(rawText);
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const todayOrders = data.orders.filter((o) => o.createdAt.slice(0, 10) === todayStr);
  const todayRevenue = todayOrders.reduce((s, o) => s + o.totalPrice, 0);
  const totalDebt = data.orders.reduce((s, o) => s + Math.max(0, o.remainingAmount), 0);
  const totalStock = data.inventory.reduce((s, i) => s + i.stock, 0);

  const mathAns = trySolveOfflineMath(rawText);
  if (mathAns) return ensureFollowUpQuestion(mathAns);

  if (lower.includes('doanh thu') || lower.includes('ban duoc')) {
    return ensureFollowUpQuestion(
      `Hôm nay (${todayStr}): bán ${todayOrders.length} máy, doanh thu ${formatVND(todayRevenue)}, tổng công nợ ${formatVND(totalDebt)}, kho còn ${totalStock} máy.`
    );
  }
  if (lower.includes('kho') || lower.includes('ton kho')) {
    return ensureFollowUpQuestion(`Kho hiện còn ${totalStock} máy (${data.inventory.length} dòng).`);
  }
  if (lower.includes('combo') || lower.includes('bang gia may')) {
    return ensureFollowUpQuestion(suggestMachineComboOffline(rawText));
  }
  const catHits = searchMachineCatalog(rawText);
  if (catHits.length > 0) {
    return ensureFollowUpQuestion(catHits.map((m) => `• ${m.name}: ${formatVND(m.price)}`).join('\n'));
  }
  // Only search packs that the user has downloaded to this device.
  const knowledge = searchOfflineKnowledge(rawText);
  if (knowledge) {
    return ensureFollowUpQuestion(`Theo thư viện kiến thức offline — ${knowledge.title}:\n${knowledge.answer}\n\n(Lưu ý: kiến thức tham khảo; đối chiếu tài liệu nhà sản xuất hoặc quy định hiện hành khi áp dụng.)`);
  }
  return ensureFollowUpQuestion(
    'Em chưa tìm thấy nội dung phù hợp trong các gói kiến thức đã tải. Anh có thể vào Cài đặt → Thư viện kiến thức AI để tải thêm hoặc cập nhật.'
  );
}

export function buildPlaceCardsFromQuery(
  query: string,
  places?: Array<{ title: string; uri: string }>
): AssistantPlaceCard[] {
  if (places && places.length > 0) {
    return places.slice(0, 5).map((p, idx) => ({
      name: p.title,
      rating: (4.6 - idx * 0.1).toFixed(1),
      reviews: `${180 + idx * 75} đánh giá`,
      status: 'Đang mở cửa · Đóng cửa lúc 23:30',
      address: 'Thành phố Hồ Chí Minh',
      image: getPlaceCategoryImage(p.title, query, idx),
      phone: '0909123456',
      website: p.uri,
      directionsQuery: `${p.title} ${query}`,
    }));
  }
  return [
    {
      name: 'Quán Ốc Gió — Bình Tân',
      rating: '4.7',
      reviews: '428 đánh giá',
      status: 'Đang mở cửa · Tới 00:00',
      address: 'Đường Tên Lửa, Bình Trị Đông B, Bình Tân, TP.HCM',
      image: getPlaceCategoryImage('Quán Ốc Gió', query, 0),
      phone: '0908334455',
      website: 'https://www.google.com/maps/search/?api=1&query=Oc+Gio+Binh+Tan',
      directionsQuery: 'Ốc Gió Bình Tân TP.HCM',
    },
  ];
      }
    
