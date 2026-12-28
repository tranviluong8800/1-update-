package com.viluong.ai.business;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyStore;
import java.security.KeyStoreException;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** App-private AES/GCM storage for the widget's weather API key. */
final class WidgetSecretStore {
    private static final String ALIAS = "vl_widget_weather_key_v1";
    // Keep widget appearance/weather cache backup independent from the device-bound secret.
    private static final String PREF = "vl_weather_widget_secret_v1";
    private static final String FIELD = "weather_api_key_enc";
    private static final String LEGACY_PREF = "vl_weather_calendar_widget";
    private static final String CLEARED_FIELD = "weather_api_key_cleared";

    private WidgetSecretStore() {}

    private static SecretKey existingKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(ALIAS)) {
            throw new KeyStoreException("Widget weather key alias is missing.");
        }
        Key stored = ks.getKey(ALIAS, null);
        if (!(stored instanceof SecretKey)) {
            throw new KeyStoreException("Widget weather key is unavailable.");
        }
        return (SecretKey) stored;
    }

    private static SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            Key stored = ks.getKey(ALIAS, null);
            if (stored instanceof SecretKey) return (SecretKey) stored;
            throw new KeyStoreException("Widget weather key alias exists but is invalid.");
        }

        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(
            ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .setKeySize(256)
            .build());
        return gen.generateKey();
    }

    private static String encrypt(String clean) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
        byte[] encrypted = cipher.doFinal(clean.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        byte[] combined = new byte[iv.length + encrypted.length];
        System.arraycopy(iv, 0, combined, 0, iv.length);
        System.arraycopy(encrypted, 0, combined, iv.length, encrypted.length);
        return Base64.encodeToString(combined, Base64.NO_WRAP);
    }

    private static String decrypt(String raw) throws Exception {
        if (raw == null || raw.isEmpty()) return "";
        byte[] all = Base64.decode(raw, Base64.NO_WRAP);
        if (all.length < 28) throw new IllegalArgumentException("Widget weather key ciphertext is truncated.");
        byte[] iv = new byte[12];
        byte[] data = new byte[all.length - iv.length];
        System.arraycopy(all, 0, iv, 0, iv.length);
        System.arraycopy(all, iv.length, data, 0, data.length);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, existingKey(), new GCMParameterSpec(128, iv));
        return new String(cipher.doFinal(data), StandardCharsets.UTF_8);
    }

    private static void removeLegacySecret(Context context) throws Exception {
        SharedPreferences legacy = context.getSharedPreferences(LEGACY_PREF, Context.MODE_PRIVATE);
        if (legacy.contains(FIELD) && !legacy.edit().remove(FIELD).commit()) {
            throw new IllegalStateException("Could not remove the migrated widget weather credential.");
        }
    }

    private static void removeLegacySecretBestEffort(Context context) {
        try {
            removeLegacySecret(context);
        } catch (Exception ignored) {
            // The dedicated encrypted value or clear tombstone remains authoritative.
        }
    }

    private static String migrateLegacyCiphertext(Context context, String raw) throws Exception {
        String expected = decrypt(raw);
        if (expected.isEmpty()) return "";
        SharedPreferences target = context.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        if (!target.edit()
            .putString(FIELD, raw)
            .putBoolean(CLEARED_FIELD, false)
            .commit()) {
            // Keep serving the decryptable legacy value while a later read retries migration.
            return expected;
        }

        String verified;
        try {
            verified = decrypt(target.getString(FIELD, ""));
        } catch (Exception verificationError) {
            return expected;
        }
        if (!expected.equals(verified)) return expected;
        removeLegacySecretBestEffort(context);
        return verified;
    }

    static void save(Context context, String value) throws Exception {
        SharedPreferences target = context.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        String clean = value == null ? "" : value.trim();
        if (clean.isEmpty()) {
            // A durable tombstone prevents an uncleared legacy copy from reappearing.
            if (!target.edit()
                .remove(FIELD)
                .putBoolean(CLEARED_FIELD, true)
                .commit()) {
                throw new IllegalStateException("Could not clear the widget weather key.");
            }
            removeLegacySecretBestEffort(context);
            return;
        }

        String encoded = encrypt(clean);
        if (!target.edit()
            .putString(FIELD, encoded)
            .putBoolean(CLEARED_FIELD, false)
            .commit()) {
            throw new IllegalStateException("Could not commit the encrypted widget weather key.");
        }
        String verified = decrypt(target.getString(FIELD, ""));
        if (!clean.equals(verified)) {
            throw new IllegalStateException("Encrypted widget weather key did not verify.");
        }
        removeLegacySecretBestEffort(context);
    }

    static String read(Context context) {
        try {
            SharedPreferences target = context.getSharedPreferences(PREF, Context.MODE_PRIVATE);
            if (target.getBoolean(CLEARED_FIELD, false)) {
                removeLegacySecretBestEffort(context);
                return "";
            }

            String current = target.getString(FIELD, "");
            if (current != null && !current.isEmpty()) {
                try {
                    String value = decrypt(current);
                    removeLegacySecretBestEffort(context);
                    return value;
                } catch (Exception ignored) {
                    // Try the legacy ciphertext if it can still be decrypted with the original key.
                }
            }

            // Migration reads require the original Keystore key; they never create a replacement.
            SharedPreferences legacy = context.getSharedPreferences(LEGACY_PREF, Context.MODE_PRIVATE);
            String legacyCiphertext = legacy.getString(FIELD, "");
            if (legacyCiphertext == null || legacyCiphertext.isEmpty()) return "";
            return migrateLegacyCiphertext(context, legacyCiphertext);
        } catch (Exception ignored) {
            // Corrupt preferences or an unavailable Keystore must not crash the widget provider.
            return "";
        }
    }
}
