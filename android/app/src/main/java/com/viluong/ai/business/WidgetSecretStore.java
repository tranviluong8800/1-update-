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
    private static final String PREF = "vl_weather_calendar_widget";
    private static final String FIELD = "weather_api_key_enc";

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

    static void save(Context context, String value) throws Exception {
        SharedPreferences prefs = context.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        String clean = value == null ? "" : value.trim();
        if (clean.isEmpty()) {
            if (!prefs.edit().remove(FIELD).commit()) {
                throw new IllegalStateException("Could not clear the widget weather key.");
            }
            return;
        }

        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
        byte[] encrypted = cipher.doFinal(clean.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        byte[] combined = new byte[iv.length + encrypted.length];
        System.arraycopy(iv, 0, combined, 0, iv.length);
        System.arraycopy(encrypted, 0, combined, iv.length, encrypted.length);
        String encoded = Base64.encodeToString(combined, Base64.NO_WRAP);
        if (!prefs.edit().putString(FIELD, encoded).commit()) {
            throw new IllegalStateException("Could not commit the encrypted widget weather key.");
        }
    }

    static String read(Context context) {
        try {
            String raw = context.getSharedPreferences(PREF, Context.MODE_PRIVATE).getString(FIELD, "");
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
        } catch (Exception ignored) {
            // A failed read must not create a replacement key or overwrite ciphertext.
            return "";
        }
    }
}
