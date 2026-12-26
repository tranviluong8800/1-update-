package com.viluong.ai.business;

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

public final class NativePayloadCipher {
    private static final String KEY_ALIAS = "viluong_room_payload_v1";

    private NativePayloadCipher() {}

    /** Default encryption is existing-key-only; it must never regenerate a lost alias. */
    public static synchronized String[] encrypt(String plainText) throws Exception {
        return encryptForStore(plainText, false);
    }

    /** Key creation is permitted only after proving no Room ciphertext depends on the alias. */
    public static synchronized String[] encryptForStore(String plainText, boolean allowKeyInitialization) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        SecretKey key = allowKeyInitialization ? getOrCreateKey() : getExistingKey();
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] encrypted = cipher.doFinal(plainText.getBytes(StandardCharsets.UTF_8));
        return new String[] {
            Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP),
            Base64.encodeToString(encrypted, Base64.NO_WRAP)
        };
    }

    /**
     * Encrypt legacy plaintext using only the existing Room key. This migration path must
     * not create a replacement alias when encrypted rows may still depend on the original.
     */
    public static synchronized String[] encryptWithExistingKey(String plainText) throws Exception {
        return encryptForStore(plainText, false);
    }

    public static String decrypt(String iv, String payload) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(
            Cipher.DECRYPT_MODE,
            getExistingKey(),
            new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP))
        );
        return new String(cipher.doFinal(Base64.decode(payload, Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    /**
     * Decryption must never create a replacement key. If the original AndroidKeyStore
     * alias is missing or invalid, fail closed so restored Room ciphertext is not
     * mistaken for data that can be safely rewritten with a new key.
     */
    private static SecretKey getExistingKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(KEY_ALIAS)) {
            throw new KeyStoreException("Room payload encryption key is missing: " + KEY_ALIAS);
        }
        Key existing = store.getKey(KEY_ALIAS, null);
        if (!(existing instanceof SecretKey)) {
            throw new KeyStoreException("Room payload encryption key is unavailable: " + KEY_ALIAS);
        }
        return (SecretKey) existing;
    }

    private static SecretKey getOrCreateKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        Key existing = store.getKey(KEY_ALIAS, null);
        if (existing instanceof SecretKey) return (SecretKey) existing;

        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
         .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
         .setRandomizedEncryptionRequired(true)
         .build());
        return generator.generateKey();
    }
}
