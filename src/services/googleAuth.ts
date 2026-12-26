import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import {
  FirebaseAuthentication,
  type User as NativeFirebaseUser,
} from '@capacitor-firebase/authentication';
import { GoogleUserProfile } from '../types/app';
import { activateUserDataScope, clearUserDataScope } from './userDataScope';
import { snapshotLegacyStorageToNative } from './nativeDataMigration';
import {
  nativeClearGoogleDriveAccessToken,
  nativeGetFirebaseAuthDiagnostics,
  nativeGetGoogleDriveAccessToken,
  nativeSaveGoogleDriveAccessToken,
} from '../utils/capacitorBridge';
import {
  getFirebaseAppSafe,
  getFirebaseConfigDiagnostics,
  initFirebaseConfig,
  isFirebaseWebConfigured,
} from './firebaseConfig';

const PROFILE_STORAGE_KEY = 'vl_google_profile_v1';
const TOKEN_STORAGE_KEY = 'vl_google_access_token_v1';
const TOKEN_EXPIRY_KEY = 'vl_google_token_expiry_v1';

const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

let cachedCurrentProfile: GoogleUserProfile | null = null;
let cachedGoogleAccessToken: string | null = null;
let cachedGoogleAccessTokenExpiry = 0;

function notifyNativeCredentialVaultError(message: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('vl-native-api-vault-error', {
    detail: { area: 'google-auth', message },
  }));
}

function readLegacyGoogleAccessToken(): { token: string; expiry: number } | null {
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    const expiry = Number(localStorage.getItem(TOKEN_EXPIRY_KEY) || '0');
    if (!token || (expiry > 0 && Date.now() >= expiry)) return null;
    return { token, expiry: expiry || Date.now() + 3500 * 1000 };
  } catch {
    return null;
  }
}

function clearLegacyGoogleAccessToken(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_EXPIRY_KEY);
  } catch {
    // Ignore legacy WebView storage failures.
  }
}

async function restoreNativeGoogleAccessToken(uid: string): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return getGoogleAccessToken();

  // Clear the previous account's in-memory token while the new UID is checked.
  cachedGoogleAccessToken = null;
  cachedGoogleAccessTokenExpiry = 0;
  const nativeStored = await nativeGetGoogleDriveAccessToken();
  if (nativeStored?.valid && nativeStored.token && nativeStored.accountUid === uid) {
    cachedGoogleAccessToken = nativeStored.token;
    cachedGoogleAccessTokenExpiry = nativeStored.expiresAt;
    clearLegacyGoogleAccessToken();
    return nativeStored.token;
  }

  // One-time migration is allowed only when the saved Google profile belongs to
  // the same Firebase UID. Never move a previous account's token into this account.
  const legacyProfile = getStoredGoogleProfile();
  const legacyToken = readLegacyGoogleAccessToken();
  if (legacyProfile?.uid === uid && legacyToken) {
    const remainingSeconds = Math.max(60, Math.floor((legacyToken.expiry - Date.now()) / 1000));
    const saved = await nativeSaveGoogleDriveAccessToken(legacyToken.token, remainingSeconds, uid);
    if (saved) {
      cachedGoogleAccessToken = legacyToken.token;
      cachedGoogleAccessTokenExpiry = legacyToken.expiry;
      clearLegacyGoogleAccessToken();
      return legacyToken.token;
    }

    // If the Keystore bridge is unavailable, keep the same-account legacy token
    // in memory for this session and retain its existing copy for a later migration.
    // Never create or refresh a new plaintext token copy on Android.
    notifyNativeCredentialVaultError('Chưa chuyển được Google token cũ vào Android Keystore. Bản cũ được giữ nguyên để thử lại; token chỉ dùng trong phiên hiện tại.');
    if (nativeStored?.accountUid && nativeStored.accountUid !== uid) {
      await nativeClearGoogleDriveAccessToken();
    }
    cachedGoogleAccessToken = legacyToken.token;
    cachedGoogleAccessTokenExpiry = legacyToken.expiry;
    return legacyToken.token;
  }

  if (nativeStored?.accountUid && nativeStored.accountUid !== uid) {
    await nativeClearGoogleDriveAccessToken();
  }
  clearLegacyGoogleAccessToken();
  cachedGoogleAccessToken = null;
  cachedGoogleAccessTokenExpiry = 0;
  return null;
}

async function activateAccountScope(uid: string): Promise<void> {
  const changed = activateUserDataScope(uid);
  // On first account switch, wait for the snapshot before reloading the WebView;
  // otherwise the page reload can interrupt the multi-batch Room import.
  const snapshot = snapshotLegacyStorageToNative(uid).catch((error) => {
    console.error('[NativeDataMigration] Snapshot/verification failed:', error);
  });

  if (changed) {
    await snapshot;
    if (typeof window !== 'undefined') {
      window.setTimeout(() => window.location.reload(), 0);
    }
  } else {
    // Existing accounts keep the UI startup path unblocked while refreshing
    // the Room mirror in the background.
    void snapshot;
  }
}

export function isFirebaseAuthConfigured(): boolean {
  return isFirebaseWebConfigured();
}

export function saveGoogleProfile(profile: GoogleUserProfile | null) {
  cachedCurrentProfile = profile;
  try {
    if (!profile) {
      localStorage.removeItem(PROFILE_STORAGE_KEY);
      return;
    }
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage restriction on fresh WebView
  }
}

export function getStoredGoogleProfile(): GoogleUserProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as GoogleUserProfile) : null;
  } catch {
    return null;
  }
}

export function getSavedGoogleProfile(): GoogleUserProfile | null {
  return cachedCurrentProfile || getStoredGoogleProfile();
}

export function getCurrentGoogleUser(): GoogleUserProfile | null {
  return cachedCurrentProfile || getStoredGoogleProfile();
}

function toProfile(user: NativeFirebaseUser): GoogleUserProfile {
  return {
    uid: user.uid || user.email || `google-${Date.now()}`,
    displayName: user.displayName || 'Trần Vĩ Lương',
    email: user.email || '',
    photoURL: user.photoUrl || undefined,
    signedInAt: new Date().toISOString(),
  };
}

export function profileFromFirebaseUser(user: NativeFirebaseUser | GoogleUserProfile): GoogleUserProfile {
  if ('signedInAt' in user && typeof user.signedInAt === 'string') {
    return user;
  }
  return toProfile(user as NativeFirebaseUser);
}

/**
 * Single unified Google Auth state initializer using @capacitor-firebase/authentication:
 * - On Android APK: uses native Android FirebaseAuth via Capacitor plugin ONLY (never runs a competing Web SDK auth instance).
 * - On Web: initializes Firebase Web App from build-time VITE_FIREBASE_* or saved Settings config first, then delegates to Capacitor's FirebaseAuthentication web bridge.
 */
export function initGoogleAuth(
  onUser: (profile: GoogleUserProfile, token: string | null) => void,
  onTokenCheck?: () => void
): () => void {
  let cancelled = false;
  let listenerHandle: PluginListenerHandle | null = null;
  let pendingSignOutTimer: number | null = null;

  const cancelPendingSignOut = () => {
    if (pendingSignOutTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(pendingSignOutTimer);
      pendingSignOutTimer = null;
    }
  };

  const restoreConfirmedNativeUser = async (user: NativeFirebaseUser) => {
    const profile = toProfile(user);
    const token = Capacitor.isNativePlatform()
      ? await restoreNativeGoogleAccessToken(profile.uid)
      : getGoogleAccessToken();
    await activateAccountScope(profile.uid);
    if (cancelled) return;
    saveGoogleProfile(profile);
    onUser(profile, token);
    onTokenCheck?.();
  };

  const confirmSignedOutAfterRestoreWindow = () => {
    cancelPendingSignOut();
    if (typeof window === 'undefined') return;
    // Firebase's native auth state can emit its initial null while the WebView
    // and Capacitor bridge are still coming up. Never erase the saved profile,
    // account scope, or Drive token until a second native read confirms sign-out.
    pendingSignOutTimer = window.setTimeout(() => {
      pendingSignOutTimer = null;
      void FirebaseAuthentication.getCurrentUser()
        .then(async (current) => {
          if (cancelled) return;
          if (current?.user) {
            await restoreConfirmedNativeUser(current.user);
            return;
          }
          const scopeChanged = clearUserDataScope();
          if (scopeChanged) window.setTimeout(() => window.location.reload(), 0);
          saveGoogleProfile(null);
          await saveGoogleAccessToken(null);
          onTokenCheck?.();
        })
        .catch(() => {
          // A failed read is not proof of sign-out. Preserve every stored credential.
          onTokenCheck?.();
        });
    }, 4000);
  };

  const bootstrap = async () => {
    try {
      if (!Capacitor.isNativePlatform()) {
        await initFirebaseConfig();
        const app = getFirebaseAppSafe();
        if (!app) {
          onTokenCheck?.();
          return;
        }
      } else if (!Capacitor.isPluginAvailable('FirebaseAuthentication')) {
        onTokenCheck?.();
        return;
      }

      const current = await FirebaseAuthentication.getCurrentUser().catch(() => null);
      if (cancelled) return;
      if (current?.user) {
        const profile = toProfile(current.user);
        const token = Capacitor.isNativePlatform()
          ? await restoreNativeGoogleAccessToken(profile.uid)
          : getGoogleAccessToken();
        await activateAccountScope(profile.uid);
        saveGoogleProfile(profile);
        onUser(profile, token);
      }
      onTokenCheck?.();

      listenerHandle = await FirebaseAuthentication.addListener('authStateChange', (change) => {
        if (cancelled) return;
        if (change?.user) {
          cancelPendingSignOut();
          void restoreConfirmedNativeUser(change.user).catch(() => {
            // A transient token-vault error must not sign out Firebase or erase its profile.
            onTokenCheck?.();
          });
          return;
        }

        // Re-check after native Firebase has had time to restore its persisted user.
        // Only a confirmed null from getCurrentUser is treated as a real sign-out.
        confirmSignedOutAfterRestoreWindow();
      });
    } catch {
      if (!cancelled) {
        onTokenCheck?.();
      }
    }
  };

  void bootstrap();

  return () => {
    cancelled = true;
    cancelPendingSignOut();
    if (listenerHandle) {
      void listenerHandle.remove().catch(() => {});
      listenerHandle = null;
    }
  };
}

export function getGoogleAccessToken(): string | null {
  if (Capacitor.isNativePlatform()) {
    if (!cachedGoogleAccessToken || Date.now() >= cachedGoogleAccessTokenExpiry) return null;
    return cachedGoogleAccessToken;
  }
  return readLegacyGoogleAccessToken()?.token || null;
}

export async function saveGoogleAccessToken(
  token: string | null,
  expiresInSeconds = 3500,
  accountUid = getCurrentGoogleUser()?.uid || ''
): Promise<void> {
  if (!token) {
    cachedGoogleAccessToken = null;
    cachedGoogleAccessTokenExpiry = 0;
    clearLegacyGoogleAccessToken();
    if (Capacitor.isNativePlatform()) {
      await nativeClearGoogleDriveAccessToken();
    }
    return;
  }

  const expiry = Date.now() + Math.max(60, expiresInSeconds) * 1000;
  if (Capacitor.isNativePlatform()) {
    cachedGoogleAccessToken = token;
    cachedGoogleAccessTokenExpiry = expiry;
    const saved = await nativeSaveGoogleDriveAccessToken(token, expiresInSeconds, accountUid);
    if (saved) {
      clearLegacyGoogleAccessToken();
    } else {
      // Keep the credential in memory for the current session only. Do not create
      // a new plaintext localStorage copy on Android when Keystore persistence fails.
      notifyNativeCredentialVaultError('Không lưu được Google token vào Android Keystore. Token chỉ còn trong bộ nhớ phiên hiện tại; tính năng Drive có thể cần đăng nhập lại sau khi mở app.');
      console.error('[NativeGoogleDrive] Android Keystore could not persist the Google token; token retained in memory only.');
    }
    return;
  }

  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    localStorage.setItem(TOKEN_EXPIRY_KEY, String(expiry));
  } catch {
    // Ignore storage failure on Web.
  }
}

function isUserCancelledGoogleSignIn(code: string, message: string): boolean {
  const normalizedCode = String(code || '').trim().toLowerCase();
  const normalizedMessage = String(message || '').trim().toLowerCase();

  // Google Play Services status 12501 is the documented user-cancel result.
  if (normalizedCode === '12501' || /(?:^|[\\s:])12501(?:$|[\\s:])/.test(normalizedMessage)) {
    return true;
  }

  // Other adapters may expose a stable cancellation code rather than 12501.
  if ([
    'sign_in_cancelled',
    'sign-in-cancelled',
    'auth/popup-closed-by-user',
    'popup_closed_by_user',
    'user_cancelled',
    'user_canceled',
  ].includes(normalizedCode)) {
    return true;
  }

  // Do not classify generic "cancel/cancelled" wording as a user action.
  return /\\b(?:the )?user (?:has )?(?:cancelled|canceled|aborted) (?:the )?(?:google )?(?:sign[ -]?in|account chooser|account selection)(?: flow)?\\b/.test(normalizedMessage)
    || /\\b(?:popup|account chooser|account selection) (?:was )?(?:closed|cancelled|canceled) by (?:the )?user\\b/.test(normalizedMessage);
}

function formatGoogleSignInError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err || '');
  const code = (err as { code?: string })?.code || '';
  const lower = `${code} ${raw}`.toLowerCase();

  if (lower.includes('not implemented')) {
    return new Error(
      'Plugin FirebaseAuthentication chưa được nạp trong APK. Kiểm tra plugin 9.x tương thích Capacitor 9, chạy npm install rồi npx cap sync android và build lại APK.'
    );
  }
  if (lower.includes('credential_not_available') || lower.includes('no credentials available')) {
    return new Error(
      'Android không tìm thấy thông tin đăng nhập Google khả dụng. Hãy kiểm tra tài khoản Google đã được thêm vào máy, Google Play services/Google Play system đã cập nhật và thử lại.'
    );
  }
  if (
    lower.includes('default firebaseapp is not initialized') ||
    lower.includes('default_web_client_id') ||
    lower.includes('resources$notfoundexception')
  ) {
    return new Error(
      'Thiếu tệp android/app/google-services.json hoặc thiếu Web Client ID (default_web_client_id) cho package com.viluong.ai.business.'
    );
  }
  if (isUserCancelledGoogleSignIn(code, raw)) {
    return new Error('Anh đã đóng hoặc hủy màn hình chọn tài khoản Google. Bấm lại nút Google để đăng nhập.');
  }
  if (lower.includes('api_not_connected') || lower.includes('api not connected')) {
    return new Error('Google Sign-In không kết nối được Google API (API_NOT_CONNECTED). Hãy kiểm tra Google Play services, mạng và tài khoản Google trên thiết bị.');
  }
  if (/(^|\\b)16(\\b|:)/i.test(lower) || lower.includes('account reauth failed')) {
    return new Error('Google Sign-In trả mã 16 / Account reauth failed. Đây không phải mã API_NOT_CONNECTED. Cần đối chiếu SHA-1/SHA-256 của chứng thư ký APK với Firebase Android OAuth, đồng thời kiểm tra tài khoản Google và Google Play services.');
  }
  if (lower.includes('10:') || lower.includes('code: 10') || lower.includes('developer_error')) {
    return new Error(
      'Lỗi cấu hình SHA-1 / SHA-256 trên Firebase Console (Mã 10). Anh vui lòng kiểm tra lại SHA-1, SHA-256, package com.viluong.ai.business và file google-services.json.'
    );
  }
  if (lower.includes('access_denied') || lower.includes('403') || lower.includes('test user')) {
    return new Error(
      'Tài khoản Google này chưa được cấp quyền trên OAuth Consent Screen (403 access_denied). Nếu OAuth Consent Screen đang ở chế độ Testing, hãy thêm email này vào danh sách Test Users hoặc Publish Consent Screen.'
    );
  }
  if (lower.includes('12500')) {
    return new Error(
      'Lỗi cấu hình Google Sign-In (Mã 12500). Hãy kiểm tra Support email, OAuth consent screen (thêm Test Users nếu đang ở chế độ Testing) và SHA-1/SHA-256 trên Firebase Console.'
    );
  }
  if (lower.includes('network')) {
    return new Error('Không có kết nối mạng khi đăng nhập Google. Vui lòng kiểm tra Wi-Fi / 4G.');
  }
  if (lower.includes('requested action is invalid') || lower.includes('unauthorized-domain') || lower.includes('operation-not-allowed')) {
    return new Error(
      'Domain chưa được cấp phép hoặc chưa bật Google Sign-In trong Firebase Console > Authentication > Sign-in method.'
    );
  }
  return new Error(raw || 'Đăng nhập Google chưa thành công. Anh vui lòng thử lại.');
}

async function buildNativeFirebaseDiagHint(): Promise<string> {
  try {
    const d = await nativeGetFirebaseAuthDiagnostics();
    if (!d) return '';
    const issues: string[] = [];
    if (!d.pluginClassPresent) issues.push('thiếu class FirebaseAuthenticationPlugin');
    if (d.pluginRegisteredInBridge === false) issues.push('plugin chưa nạp vào Capacitor Bridge');
    if (!d.googleServicesConfigured) issues.push('thiếu android/app/google-services.json (google_app_id)');
    if (!d.defaultWebClientIdPresent) issues.push('thiếu default_web_client_id trong google-services.json');
    if (!d.firebaseAppInitialized) issues.push('FirebaseApp chưa khởi tạo');
    const webDiag = getFirebaseConfigDiagnostics();
    if (d.androidProjectId && webDiag.config.projectId && d.androidProjectId !== webDiag.config.projectId) {
      issues.push(
        `lệch Project ID (Android=${d.androidProjectId}, Web=${webDiag.config.projectId})`
      );
    }
    if (typeof d.googlePlayServicesStatus === 'number' && d.googlePlayServicesStatus !== 0) {
      const statusText = d.googlePlayServicesStatusText || 'không xác định';
      issues.push(`Google Play services status=${d.googlePlayServicesStatus} (${statusText})`);
    }
    if (d.googlePlayServicesStatus === 0) {
      issues.push('Google Play services đang khả dụng tại thời điểm kiểm tra');
    }
    if (issues.length === 0) {
      return d.androidProjectId
        ? ` (Gói ${d.applicationId} · Project ${d.androidProjectId})`
        : ` (Gói ${d.applicationId})`;
    }
    return ` [Chẩn đoán APK ${d.applicationId}: ${issues.join('; ')}]`;
  } catch {
    return '';
  }
}

async function signInNativeAndroid(): Promise<{
  user: GoogleUserProfile;
  profile: GoogleUserProfile;
  accessToken: string | null;
}> {
  if (!Capacitor.isPluginAvailable('FirebaseAuthentication')) {
    const diagHint = await buildNativeFirebaseDiagHint();
    throw new Error(
      `FirebaseAuthentication plugin is not implemented on android.${diagHint}`
    );
  }

  const nativeDiag = await nativeGetFirebaseAuthDiagnostics().catch(() => null);
  if (nativeDiag && (!nativeDiag.googleServicesConfigured || !nativeDiag.defaultWebClientIdPresent)) {
    const diagHint = await buildNativeFirebaseDiagHint();
    throw new Error(
      `APK Android chưa có file google-services.json hợp lệ cho com.viluong.ai.business.${diagHint}`
    );
  }

  // Request only the scopes required for file-scoped Drive backup, Calendar events,
  // People API contact lookup/creation, and basic Google account identity.
  // Do not silently retry without scopes: that can authenticate Firebase while leaving
  // Google Drive without an OAuth access token, which looks like a successful login but
  // cannot upload or restore business data.
  const signInOptions = { scopes: SCOPES };

  let nativeResult: Awaited<ReturnType<typeof FirebaseAuthentication.signInWithGoogle>>;
  try {
    nativeResult = await FirebaseAuthentication.signInWithGoogle(signInOptions);
  } catch (nativeError: unknown) {
    const rawMsg = nativeError instanceof Error ? nativeError.message : String(nativeError || '');
    const lower = rawMsg.toLowerCase();
    if (
      lower.includes('10:') ||
      lower.includes('code: 10') ||
      lower.includes('developer_error') ||
      lower.includes('default_web_client_id') ||
      lower.includes('not implemented') ||
      lower.includes('api_not_connected') ||
      lower.includes('api not connected') ||
      /(^|\\b)16(\\b|:)/.test(lower)
    ) {
      const diagHint = await buildNativeFirebaseDiagHint();
      throw new Error(`${rawMsg}${diagHint}`);
    }
    throw nativeError;
  }

  const accessToken = nativeResult.credential?.accessToken || null;
  const nativeUser = nativeResult.user;
  if (!nativeUser?.uid && !nativeUser?.email) {
    throw new Error(
      'Không nhận được thông tin tài khoản Google từ máy Android. Vui lòng kiểm tra Google Play Services và google-services.json.'
    );
  }

  const profile = toProfile(nativeUser);
  if (accessToken) {
    await saveGoogleAccessToken(accessToken, 3500, profile.uid);
  } else {
    // Keep the Firebase identity, but do not pretend that Drive is connected.
    await saveGoogleAccessToken(null);
  }
  await activateAccountScope(profile.uid);
  saveGoogleProfile(profile);
  return { user: profile, profile, accessToken };
}

export async function googleSignIn(): Promise<{
  user: GoogleUserProfile;
  profile: GoogleUserProfile;
  accessToken: string | null;
}> {
  // Unified auth layer:
  // 1) On Android APK -> native FirebaseAuthentication plugin ONLY (no Web SDK popup / no duplicate FirebaseAuth).
  if (Capacitor.isNativePlatform()) {
    try {
      return await signInNativeAndroid();
    } catch (err: unknown) {
      throw formatGoogleSignInError(err);
    }
  }

  // 2) On Web -> ensure Firebase Web App is initialized from VITE_FIREBASE_* or saved Settings config,
  //    then call the same unified FirebaseAuthentication plugin.
  await initFirebaseConfig();
  const app = getFirebaseAppSafe();
  if (!app) {
    const diag = getFirebaseConfigDiagnostics();
    const missing = diag.missingRequiredKeys.join(', ');
    throw new Error(
      `Chưa cấu hình khóa Firebase Web (${missing || 'VITE_FIREBASE_*'}). Anh vào Cài đặt -> Cấu hình Firebase Web để dán cấu hình thật hoặc thiết lập biến môi trường VITE_FIREBASE_* khi build.`
    );
  }

  try {
    const result = await FirebaseAuthentication.signInWithGoogle({
      scopes: SCOPES,
      customParameters: [{ key: 'prompt', value: 'select_account' }],
    });
    const accessToken = result.credential?.accessToken || null;
    if (!result.user) {
      throw new Error('Không nhận được thông tin người dùng sau khi đăng nhập Google.');
    }
    const profile = toProfile(result.user);
    if (accessToken) {
      await saveGoogleAccessToken(accessToken, 3500, profile.uid);
    }
    await activateAccountScope(profile.uid);
    saveGoogleProfile(profile);
    return { user: profile, profile, accessToken };
  } catch (err: unknown) {
    throw formatGoogleSignInError(err);
  }
}

export async function googleSignOut(): Promise<void> {
  try {
    if (Capacitor.isNativePlatform() || getFirebaseAppSafe()) {
      await FirebaseAuthentication.signOut();
    }
  } catch {
    // Ignore FirebaseAuthentication sign out error
  }
  await saveGoogleAccessToken(null);
  saveGoogleProfile(null);
  const scopeChanged = clearUserDataScope();
  if (scopeChanged && typeof window !== 'undefined') {
    window.setTimeout(() => window.location.reload(), 0);
  }
}
