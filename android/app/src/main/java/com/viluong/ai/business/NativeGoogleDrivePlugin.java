package com.viluong.ai.business;

import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyStore;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "NativeGoogleDrive")
public class NativeGoogleDrivePlugin extends Plugin {
    private static final String PREFS = "viluong_google_drive_auth_v1";
    private static final String KEY_ALIAS = "viluong_google_drive_token_v1";
    private static final String KEY_IV = "token_iv";
    private static final String KEY_CIPHER = "token_cipher";
    private static final String KEY_EXPIRY = "token_expiry_ms";
    private static final String KEY_UID = "account_uid";
    private static final int MAX_BODY_BYTES = 24 * 1024 * 1024;
    private static final int MAX_RESPONSE_BYTES = 24 * 1024 * 1024;

    // Keep large Drive backup/restore requests from blocking interactive Calendar or Contacts sync.
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final ExecutorService calendarIo = Executors.newSingleThreadExecutor(
        runnable -> new Thread(runnable, "vl-google-calendar-io")
    );
    private final ExecutorService peopleIo = Executors.newSingleThreadExecutor(
        runnable -> new Thread(runnable, "vl-google-people-io")
    );

    private ExecutorService executorForRequest(String requestUrl) {
        Uri uri = Uri.parse(requestUrl);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(java.util.Locale.US);
        String path = uri.getPath() == null ? "" : uri.getPath();

        if ("people.googleapis.com".equals(host)) return peopleIo;
        if ("www.googleapis.com".equals(host) &&
            (path.equals("/calendar/v3/calendars") || path.startsWith("/calendar/v3/calendars/"))) {
            return calendarIo;
        }
        return io;
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE);
    }

    @PluginMethod
    public synchronized void saveAccessToken(PluginCall call) {
        String token = call.getString("token");
        String uid = call.getString("accountUid");
        if (uid == null) uid = "";
        Integer requestedExpiry = call.getInt("expiresInSeconds");
        int expiresInSeconds = requestedExpiry == null ? 3500 : requestedExpiry;
        if (token == null || token.trim().isEmpty()) {
            call.reject("Thiếu Google access token.");
            return;
        }
        final String cleanUid = uid == null ? "" : uid.trim();
        final String authenticatedUid = currentFirebaseUid();
        if (cleanUid.isEmpty() || !cleanUid.equals(authenticatedUid)) {
            call.reject("Google token không khớp tài khoản Firebase đang đăng nhập.");
            return;
        }
        try {
            String[] encrypted = encryptToken(token);
            // Google OAuth access tokens are short-lived; clamp caller input to one hour.
            final int safeExpiresInSeconds = Math.min(3600, Math.max(60, expiresInSeconds));
            long expiry = System.currentTimeMillis() + safeExpiresInSeconds * 1000L;
            SharedPreferences preferences = prefs();
            // Stage the new ciphertext first. Do not replace a working token until
            // the values read back from disk decrypt to the exact original token.
            boolean staged = preferences.edit()
                .putString(KEY_IV + "_staging", encrypted[0])
                .putString(KEY_CIPHER + "_staging", encrypted[1])
                .putLong(KEY_EXPIRY + "_staging", expiry)
                .putString(KEY_UID + "_staging", cleanUid)
                .commit();
            if (!staged) throw new IllegalStateException("Could not stage encrypted Google token.");

            String storedIv = preferences.getString(KEY_IV + "_staging", "");
            String storedCipher = preferences.getString(KEY_CIPHER + "_staging", "");
            String verified = decryptToken(storedIv, storedCipher);
            if (!token.equals(verified)) {
                throw new IllegalStateException("Staged Google token encrypted storage did not verify.");
            }

            if (!cleanUid.equals(currentFirebaseUid())) {
                throw new IllegalStateException("Tài khoản Google đã thay đổi trong lúc lưu token.");
            }

            boolean saved = preferences.edit()
                .putString(KEY_IV, storedIv)
                .putString(KEY_CIPHER, storedCipher)
                .putLong(KEY_EXPIRY, expiry)
                .putString(KEY_UID, cleanUid)
                .remove(KEY_IV + "_staging")
                .remove(KEY_CIPHER + "_staging")
                .remove(KEY_EXPIRY + "_staging")
                .remove(KEY_UID + "_staging")
                .commit();
            if (!saved) throw new IllegalStateException("Could not publish verified Google token.");
            JSObject result = new JSObject();
            result.put("saved", true);
            result.put("expiresAt", expiry);
            result.put("accountUid", cleanUid);
            call.resolve(result);
            NativeDriveSyncScheduler.schedulePeriodic(getContext());
            NativeDriveSyncScheduler.requestSync(getContext());
        } catch (Exception error) {
            call.reject("Không thể lưu Google token trong Android Keystore: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public synchronized void getAccessToken(PluginCall call) {
        try {
            SharedPreferences p = prefs();
            String iv = p.getString(KEY_IV, "");
            String cipherText = p.getString(KEY_CIPHER, "");
            long expiry = p.getLong(KEY_EXPIRY, 0L);
            String uid = p.getString(KEY_UID, "");
            String expectedUid = currentFirebaseUid();
            String token = "";
            boolean accountMatches = !expectedUid.isEmpty() && !uid.isEmpty() && uid.equals(expectedUid);
            if (accountMatches && !iv.isEmpty() && !cipherText.isEmpty()
                && expiry > System.currentTimeMillis() + 15000L) {
                token = decryptToken(iv, cipherText);
            }
            if (!expectedUid.equals(currentFirebaseUid())) token = "";
            JSObject result = new JSObject();
            result.put("token", token);
            result.put("valid", !token.isEmpty());
            result.put("expiresAt", expiry);
            result.put("accountUid", uid);
            call.resolve(result);
            if (!token.isEmpty()) {
                // Existing users upgrading with a valid Keystore token get immediate and periodic sync.
                NativeDriveSyncScheduler.schedulePeriodic(getContext());
                NativeDriveSyncScheduler.requestSync(getContext());
            }
        } catch (Exception error) {
            call.reject("Không thể đọc Google token từ Android Keystore: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public synchronized void clearAccessToken(PluginCall call) {
        boolean cleared = prefs().edit()
            .remove(KEY_IV)
            .remove(KEY_CIPHER)
            .remove(KEY_EXPIRY)
            .remove(KEY_UID)
            .remove(KEY_IV + "_staging")
            .remove(KEY_CIPHER + "_staging")
            .remove(KEY_EXPIRY + "_staging")
            .remove(KEY_UID + "_staging")
            .commit();
        JSObject result = new JSObject();
        result.put("cleared", cleared);
        call.resolve(result);
    }

    @PluginMethod
    public void request(PluginCall call) {
        // Bind the queued request to the Firebase account active when JS invoked it.
        // A queued Drive backup must never pick up a later account's token after a switch.
        final String requestUid = currentFirebaseUid();
        if (requestUid.isEmpty()) {
            resolveResponse(call, 401, "AUTH_REQUIRED", "text/plain");
            return;
        }
        final String requestUrl = call.getString("url");
        String methodValue = call.getString("method");
        if (methodValue == null || methodValue.trim().isEmpty()) methodValue = "GET";
        final String requestMethod = methodValue.toUpperCase(java.util.Locale.US);
        String contentTypeValue = call.getString("contentType");
        final String requestContentType = contentTypeValue == null ? "" : contentTypeValue;
        String bodyValue = call.getString("body");
        final String requestBody = bodyValue == null ? "" : bodyValue;

        if (!isAllowedDriveUrl(requestUrl)) {
            call.reject("Native Google API chỉ cho phép HTTPS Google Drive và Calendar API đã allowlist.");
            return;
        }
        if (!(requestMethod.equals("GET") || requestMethod.equals("POST")
            || requestMethod.equals("PATCH") || requestMethod.equals("DELETE")
            || requestMethod.equals("PUT"))) {
            call.reject("Phương thức Google API không được hỗ trợ.");
            return;
        }
        if (requestBody.getBytes(StandardCharsets.UTF_8).length > MAX_BODY_BYTES) {
            call.reject("Dữ liệu sao lưu vượt giới hạn cầu nối Native 24 MB; chưa gửi dữ liệu lên Drive.");
            return;
        }

        executorForRequest(requestUrl).execute(() -> {
            HttpURLConnection connection = null;
            try {
                String token = readValidToken(requestUid);
                if (token.isEmpty() || !requestUid.equals(currentFirebaseUid())) {
                    resolveResponse(call, 401, "AUTH_REQUIRED", "text/plain");
                    return;
                }

                URL url = new URL(requestUrl);
                connection = (HttpURLConnection) url.openConnection();
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(120000);
                connection.setInstanceFollowRedirects(false);
                if (!requestUid.equals(currentFirebaseUid())) {
                    resolveResponse(call, 401, "AUTH_REQUIRED", "text/plain");
                    return;
                }
                connection.setRequestProperty("Authorization", "Bearer " + token);
                connection.setRequestProperty("Accept", "application/json");

                String actualMethod = requestMethod;
                if ("PATCH".equals(requestMethod)) {
                    // Android HttpURLConnection does not support PATCH on all API levels.
                    // Google Drive documents X-HTTP-Method-Override as the supported fallback.
                    actualMethod = "POST";
                    connection.setRequestProperty("X-HTTP-Method-Override", "PATCH");
                }
                connection.setRequestMethod(actualMethod);

                if (!requestBody.isEmpty()) {
                    connection.setDoOutput(true);
                    if (!requestContentType.isEmpty()) {
                        connection.setRequestProperty("Content-Type", requestContentType);
                    }
                    byte[] bytes = requestBody.getBytes(StandardCharsets.UTF_8);
                    connection.setFixedLengthStreamingMode(bytes.length);
                    if (!requestUid.equals(currentFirebaseUid())) {
                        resolveResponse(call, 401, "AUTH_REQUIRED", "text/plain");
                        return;
                    }
                    try (OutputStream output = connection.getOutputStream()) {
                        if (!requestUid.equals(currentFirebaseUid())) {
                            resolveResponse(call, 401, "AUTH_REQUIRED", "text/plain");
                            return;
                        }
                        output.write(bytes);
                        output.flush();
                    }
                }

                if (!requestUid.equals(currentFirebaseUid())) {
                    resolveResponse(call, 401, "AUTH_REQUIRED", "text/plain");
                    return;
                }
                int status = connection.getResponseCode();
                InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                String responseBody = stream == null ? "" : readUtf8(stream, MAX_RESPONSE_BYTES);
                String responseType = connection.getContentType() == null ? "" : connection.getContentType();
                if (!requestUid.equals(currentFirebaseUid())) {
                    resolveResponse(call, 401, "AUTH_REQUIRED", "text/plain");
                    return;
                }
                resolveResponse(call, status, responseBody, responseType);
            } catch (Exception error) {
                JSObject result = new JSObject();
                result.put("status", 0);
                result.put("ok", false);
                result.put("body", "");
                result.put("error", error.getMessage() == null ? "Lỗi kết nối Google Drive." : error.getMessage());
                call.resolve(result);
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private void resolveResponse(PluginCall call, int status, String body, String contentType) {
        JSObject result = new JSObject();
        result.put("status", status);
        result.put("ok", status >= 200 && status < 300);
        result.put("body", body == null ? "" : body);
        result.put("contentType", contentType == null ? "" : contentType);
        call.resolve(result);
    }

    private boolean isAllowedDriveUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            Uri uri = Uri.parse(rawUrl);
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            // Never send the bearer token to a non-standard port or a URL containing
            // user-info/fragment components, even when the hostname looks allowlisted.
            if ((uri.getPort() != -1 && uri.getPort() != 443)
                || uri.getUserInfo() != null
                || uri.getFragment() != null) return false;
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(java.util.Locale.US);
            String path = uri.getPath() == null ? "" : uri.getPath();
            if ("people.googleapis.com".equals(host)) {
                return path.equals("/v1/people:searchContacts")
                    || path.equals("/v1/people:createContact");
            }
            if (!"www.googleapis.com".equals(host)) return false;
            return path.equals("/drive/v3/files")
                || path.startsWith("/drive/v3/files/")
                || path.equals("/upload/drive/v3/files")
                || path.startsWith("/upload/drive/v3/files/")
                || path.equals("/calendar/v3/calendars")
                || path.startsWith("/calendar/v3/calendars/");
        } catch (Exception ignored) {
            return false;
        }
    }

    private String readValidToken(String expectedUid) throws Exception {
        if (expectedUid == null || expectedUid.trim().isEmpty()) return "";
        String activeUid = currentFirebaseUid();
        if (!expectedUid.equals(activeUid)) return "";
        SharedPreferences p = prefs();
        String tokenUid = p.getString(KEY_UID, "");
        if (tokenUid.isEmpty() || !tokenUid.equals(expectedUid) || !tokenUid.equals(activeUid)) return "";
        if (p.getLong(KEY_EXPIRY, 0L) <= System.currentTimeMillis() + 15000L) return "";
        String iv = p.getString(KEY_IV, "");
        String cipherText = p.getString(KEY_CIPHER, "");
        if (iv.isEmpty() || cipherText.isEmpty()) return "";
        String token = decryptToken(iv, cipherText);
        return expectedUid.equals(currentFirebaseUid()) ? token : "";
    }

    private String readUtf8(InputStream input, int maxBytes) throws Exception {
        try (InputStream in = input; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int total = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                total += read;
                if (total > maxBytes) throw new IllegalStateException("Phản hồi Google Drive vượt giới hạn 24 MB.");
                out.write(buffer, 0, read);
            }
            return out.toString("UTF-8");
        }
    }

    /** Never use a Keystore token after the Firebase account has changed or signed out. */
    private String currentFirebaseUid() {
        try {
            Class<?> authClass = Class.forName("com.google.firebase.auth.FirebaseAuth");
            Object auth = authClass.getMethod("getInstance").invoke(null);
            Object user = authClass.getMethod("getCurrentUser").invoke(auth);
            Object value = user == null ? null : user.getClass().getMethod("getUid").invoke(user);
            return value instanceof String ? ((String) value).trim() : "";
        } catch (Throwable ignored) {
            return "";
        }
    }

    private String[] encryptToken(String plainText) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
        byte[] encrypted = cipher.doFinal(plainText.getBytes(StandardCharsets.UTF_8));
        return new String[] {
            Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP),
            Base64.encodeToString(encrypted, Base64.NO_WRAP)
        };
    }

    private String decryptToken(String iv, String payload) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getExistingKey(),
            new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(payload, Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    private SecretKey getExistingKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(KEY_ALIAS)) {
            throw new java.security.KeyStoreException("Google Drive token Keystore key is missing.");
        }
        Key existing = store.getKey(KEY_ALIAS, null);
        if (!(existing instanceof SecretKey)) {
            throw new java.security.KeyStoreException("Google Drive token Keystore key is unavailable.");
        }
        return (SecretKey) existing;
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        Key existing = store.getKey(KEY_ALIAS, null);
        if (existing instanceof SecretKey) return (SecretKey) existing;

        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build());
        return generator.generateKey();
    }
}
