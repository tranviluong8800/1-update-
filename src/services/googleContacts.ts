import { getGoogleAccessToken } from './googleAuth';
import { isNativeAndroid, nativeGooglePeopleRequest } from '../utils/capacitorBridge';

const PEOPLE_API = 'https://people.googleapis.com/v1';

export interface GoogleContactSyncResult {
  ok: boolean;
  created: boolean;
  alreadyExists?: boolean;
  resourceName?: string;
  message: string;
}

interface PeopleSearchResponse {
  results?: Array<{
    person?: {
      resourceName?: string;
      names?: Array<{ displayName?: string }>;
      phoneNumbers?: Array<{ value?: string; canonicalForm?: string }>;
    };
  }>;
}

function normalizePhone(value: string): string {
  let digits = String(value || '').replace(/\\D/g, '');
  if (digits.startsWith('0084')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('84') && digits.length >= 10) digits = '0' + digits.slice(2);
  return digits;
}

function samePhone(a: string, b: string): boolean {
  const left = normalizePhone(a);
  const right = normalizePhone(b);
  if (!left || !right) return false;
  return left === right || (left.length >= 9 && right.length >= 9
    && left.slice(-9) === right.slice(-9));
}

async function peopleRequest(url: string, method: 'GET' | 'POST', token: string, body?: unknown) {
  const options = {
    url,
    method,
    contentType: 'application/json',
    body: body === undefined ? undefined : JSON.stringify(body),
  };

  if (isNativeAndroid()) {
    const response = await nativeGooglePeopleRequest(options);
    if (!response) throw new Error('Không kết nối được cầu nối Google Contacts Native.');
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error('Google Contacts chưa được cấp quyền hoặc People API chưa bật trong Google Cloud.');
      }
      throw new Error(response.error || response.body || `Google People API lỗi HTTP ${response.status}.`);
    }
    return response.body ? JSON.parse(response.body) : {};
  }

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const responseText = await response.text();
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error('Google Contacts chưa được cấp quyền hoặc People API chưa bật trong Google Cloud.');
    }
    throw new Error(responseText || `Google People API lỗi HTTP ${response.status}.`);
  }
  return responseText ? JSON.parse(responseText) : {};
}

/**
 * Add a customer to Google Contacts only when that phone number is not already
 * present. Existing contacts are intentionally left untouched to avoid overwriting
 * personal contact details or creating duplicates.
 */
export async function syncCustomerToGoogleContacts(
  name: string,
  phone: string
): Promise<GoogleContactSyncResult> {
  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').trim();
  const normalized = normalizePhone(cleanPhone);
  if (!cleanName || normalized.length < 8) {
    return { ok: false, created: false, message: 'Thiếu tên hoặc số điện thoại hợp lệ.' };
  }

  const token = getGoogleAccessToken();
  if (!token) {
    return { ok: false, created: false, message: 'Phiên Google chưa có quyền truy cập Contacts. Hãy đăng nhập lại và chấp thuận quyền Danh bạ.' };
  }

  try {
    const searchUrl = `${PEOPLE_API}/people:searchContacts?query=${encodeURIComponent(cleanPhone)}&readMask=names,phoneNumbers&pageSize=30`;
    const search = await peopleRequest(searchUrl, 'GET', token) as PeopleSearchResponse;
    const match = (search.results || []).find((item) =>
      (item.person?.phoneNumbers || []).some((entry) =>
        samePhone(entry.canonicalForm || entry.value || '', cleanPhone)
      )
    );

    if (match?.person?.resourceName) {
      return {
        ok: true,
        created: false,
        alreadyExists: true,
        resourceName: match.person.resourceName,
        message: `Danh bạ Google đã có số ${cleanPhone}; giữ nguyên liên hệ hiện có, không tạo trùng.`,
      };
    }

    const created = await peopleRequest(`${PEOPLE_API}/people:createContact`, 'POST', token, {
      names: [{ givenName: cleanName, displayName: cleanName }],
      phoneNumbers: [{ value: cleanPhone, type: 'mobile' }],
    }) as { resourceName?: string };

    if (!created.resourceName) {
      throw new Error('Google không trả về mã liên hệ sau khi tạo.');
    }

    return {
      ok: true,
      created: true,
      resourceName: created.resourceName,
      message: `Đã thêm ${cleanName} vào Google Contacts.`,
    };
  } catch (error) {
    return {
      ok: false,
      created: false,
      message: error instanceof Error ? error.message : 'Không thể đồng bộ Google Contacts.',
    };
  }
}
