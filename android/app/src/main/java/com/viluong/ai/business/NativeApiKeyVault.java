package com.viluong.ai.business;

import android.content.Context;
import android.content.SharedPreferences;
import java.security.KeyStoreException;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Read-only access to the API vault already owned by ViLuongBridgePlugin. */
public final class NativeApiKeyVault {
    private static final String PREFS = "vl_secure_api_vault";
    private static final String VALUE_KEY = "api_slots_enc";
    private static final String ENCRYPTED_FLAG = "is_enc";
    private static final String KEY_ALIAS = "ViLuongApiVaultAesKey";
    private static final int MAX_PAYLOAD_BYTES = 512 * 1024;

    private NativeApiKeyVault() {}


    /**
     * Read-only reader for the existing service-key vault owned by ViLuongBridgePlugin.
     * Uses the same AES-GCM envelope; it never writes, migrates or deletes credentials.
     */
    public static JSONObject readServiceConfig(Context context) throws Exception {
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences("vl_secure_service_api_vault", Context.MODE_PRIVATE);
        String raw = prefs.getString("service_keys_enc", "");
        if (raw == null || raw.trim().isEmpty()) return new JSONObject();

        final String payload;
        if (!prefs.getBoolean("is_enc", false)) {
            payload = raw;
        } else {
            byte[] combined = Base64.decode(raw, Base64.NO_WRAP);
            if (combined.length < 14) {
                throw new IllegalStateException("Service API vault đã mã hóa bị thiếu dữ liệu.");
            }
            int ivLength = combined[0] & 0xFF;
            if (ivLength < 12 || combined.length <= 1 + ivLength) {
                throw new IllegalStateException("Service API vault có IV hoặc ciphertext không hợp lệ.");
            }
            byte[] iv = new byte[ivLength];
            byte[] ciphertext = new byte[combined.length - 1 - ivLength];
            System.arraycopy(combined, 1, iv, 0, ivLength);
            System.arraycopy(combined, 1 + ivLength, ciphertext, 0, ciphertext.length);

            KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
            keyStore.load(null);
            final String serviceAlias = "ViLuongServiceApiVaultAesKey";
            if (!keyStore.containsAlias(serviceAlias)) {
                throw new KeyStoreException("Không tìm thấy khóa Android Keystore của service API vault; dữ liệu được giữ nguyên.");
            }
            KeyStore.Entry entry = keyStore.getEntry(serviceAlias, null);
            if (!(entry instanceof KeyStore.SecretKeyEntry)) {
                throw new KeyStoreException("Khóa giải mã service API vault không khả dụng.");
            }
            SecretKey secretKey = ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, secretKey, new GCMParameterSpec(128, iv));
            payload = new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
        }

        if (payload.getBytes(StandardCharsets.UTF_8).length > MAX_PAYLOAD_BYTES) {
            throw new IllegalStateException("Cấu hình service API Key vượt giới hạn an toàn 512 KB.");
        }
        JSONObject config = new JSONObject(payload);
        if (config.length() == 0) return config;
        if (!config.has("gemini") && !config.has("openWeather")
            && !config.has("youtube") && !config.has("googleMaps")) {
            throw new IllegalStateException("Cấu hình service API Key không đúng định dạng.");
        }
        return config;
    }

    public static JSONObject readConfig(Context context) throws Exception {
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String raw = prefs.getString(VALUE_KEY, "");
        if (raw == null || raw.trim().isEmpty()) {
            return new JSONObject().put("slots", new JSONArray());
        }

        final String payload;
        if (!prefs.getBoolean(ENCRYPTED_FLAG, false)) {
            // Read-only compatibility with legacy storage; never write plaintext here.
            payload = raw;
        } else {
            byte[] combined = Base64.decode(raw, Base64.NO_WRAP);
            if (combined.length < 14) throw new IllegalStateException("API vault đã mã hóa bị thiếu dữ liệu.");
            int ivLength = combined[0] & 0xFF;
            if (ivLength < 12 || combined.length <= 1 + ivLength) {
                throw new IllegalStateException("API vault có IV hoặc ciphertext không hợp lệ.");
            }
            byte[] iv = new byte[ivLength];
            byte[] ciphertext = new byte[combined.length - 1 - ivLength];
            System.arraycopy(combined, 1, iv, 0, ivLength);
            System.arraycopy(combined, 1 + ivLength, ciphertext, 0, ciphertext.length);

            KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
            keyStore.load(null);
            if (!keyStore.containsAlias(KEY_ALIAS)) {
                throw new KeyStoreException("Không tìm thấy khóa Android Keystore của API vault; dữ liệu được giữ nguyên.");
            }
            KeyStore.Entry entry = keyStore.getEntry(KEY_ALIAS, null);
            if (!(entry instanceof KeyStore.SecretKeyEntry)) {
                throw new KeyStoreException("Khóa giải mã API vault không khả dụng.");
            }
            SecretKey secretKey = ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, secretKey, new GCMParameterSpec(128, iv));
            payload = new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
        }

        if (payload.getBytes(StandardCharsets.UTF_8).length > MAX_PAYLOAD_BYTES) {
            throw new IllegalStateException("Cấu hình API Key vượt giới hạn an toàn 512 KB.");
        }
        JSONObject config = new JSONObject(payload);
        if (config.optJSONArray("slots") == null) {
            throw new IllegalStateException("Cấu hình API Key trong vault không đúng định dạng.");
        }
        return config;
    }
}
