package com.viluong.ai.business;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Read-only access to the existing NativeGoogleDrivePlugin token vault. */
final class NativeGoogleDriveTokenReader {
    private static final String PREFS = "viluong_google_drive_auth_v1";
    private static final String KEY_ALIAS = "viluong_google_drive_token_v1";

    private NativeGoogleDriveTokenReader() {}

    static String currentFirebaseUid() {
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

    static String readValidToken(Context context, String expectedUid) throws Exception {
        if (context == null || expectedUid == null || expectedUid.trim().isEmpty()) return "";
        String activeUid = currentFirebaseUid();
        if (!expectedUid.equals(activeUid)) return "";

        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(
            PREFS, Context.MODE_PRIVATE
        );
        String uid = prefs.getString("account_uid", "");
        long expiry = prefs.getLong("token_expiry_ms", 0L);
        String iv = prefs.getString("token_iv", "");
        String ciphertext = prefs.getString("token_cipher", "");
        if (!expectedUid.equals(uid) || expiry <= System.currentTimeMillis() + 15000L
            || iv.isEmpty() || ciphertext.isEmpty()) return "";

        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(KEY_ALIAS)) {
            throw new java.security.KeyStoreException("Google Drive token Keystore key is missing.");
        }
        Key key = store.getKey(KEY_ALIAS, null);
        if (!(key instanceof SecretKey)) {
            throw new java.security.KeyStoreException("Google Drive token Keystore key is unavailable.");
        }

        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, (SecretKey) key,
            new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
        String token = new String(
            cipher.doFinal(Base64.decode(ciphertext, Base64.NO_WRAP)),
            StandardCharsets.UTF_8
        );
        return expectedUid.equals(currentFirebaseUid()) ? token : "";
    }
}
