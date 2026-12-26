package com.viluong.ai.business

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.security.KeyStoreException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Storage used by the standalone Compose shell.
 *
 * Non-secret preferences stay in a dedicated SharedPreferences file. API keys,
 * Firebase Web config and other credentials are encrypted with a distinct
 * AndroidKeyStore AES-GCM key; the Room payload key is never reused.
 */
internal object NativeSettingsStore {
    private const val PREFS = "vl_native_settings_v1"
    private const val SECRET_PREFS = "vl_native_secure_settings_v1"
    private const val SECRET_KEY_ALIAS = "viluong_native_settings_aes_gcm_v1"
    private const val MAX_SETTING_BYTES = 4 * 1024 * 1024
    private const val MAX_SECRET_BYTES = 512 * 1024

    private val secretKeys = setOf(
        "vl_api_key_manager_v1",
        "vl_service_api_keys_v1",
        "vl_firebase_web_config_v1"
    )

    fun get(context: Context, key: String): String {
        if (key in secretKeys) return getSecret(context, key)
        return context.applicationContext
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(key, "") ?: ""
    }

    fun put(context: Context, key: String, value: String) {
        val bytes = value.toByteArray(StandardCharsets.UTF_8)
        val limit = if (key in secretKeys) MAX_SECRET_BYTES else MAX_SETTING_BYTES
        require(bytes.size <= limit) { "Native setting '$key' exceeds the allowed size." }
        if (key in secretKeys) {
            putSecret(context, key, value)
            return
        }
        check(
            context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putString(key, value).commit()
        ) { "Could not persist native setting '$key'." }
    }

    fun remove(context: Context, key: String) {
        val preferences = context.applicationContext.getSharedPreferences(
            if (key in secretKeys) SECRET_PREFS else PREFS,
            Context.MODE_PRIVATE
        )
        check(preferences.edit().remove(key).commit()) { "Could not remove native setting '$key'." }
    }

    fun getJson(context: Context, key: String): JSONObject {
        val raw = get(context, key)
        return try {
            JSONObject(raw.ifBlank { "{}" })
        } catch (_: Throwable) {
            JSONObject()
        }
    }

    fun putJson(context: Context, key: String, value: JSONObject) {
        put(context, key, value.toString())
    }

    fun mergeJson(context: Context, key: String, patch: JSONObject) {
        val next = getJson(context, key)
        val keys = patch.keys()
        while (keys.hasNext()) {
            val field = keys.next()
            if (patch.isNull(field)) next.put(field, JSONObject.NULL)
            else next.put(field, patch.get(field))
        }
        putJson(context, key, next)
    }

    private fun getSecret(context: Context, key: String): String {
        val preferences = context.applicationContext.getSharedPreferences(SECRET_PREFS, Context.MODE_PRIVATE)
        val stored = preferences.getString(key, null) ?: return ""
        val separator = stored.indexOf('.')
        if (separator <= 0 || separator == stored.lastIndex) {
            throw IllegalStateException("Encrypted native setting '$key' is malformed.")
        }
        val iv = Base64.decode(stored.substring(0, separator), Base64.NO_WRAP)
        val ciphertext = Base64.decode(stored.substring(separator + 1), Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getExistingKey(), GCMParameterSpec(128, iv))
        return String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8)
    }

    private fun putSecret(context: Context, key: String, value: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey(context))
        val ciphertext = cipher.doFinal(value.toByteArray(StandardCharsets.UTF_8))
        val stored = Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + "." +
            Base64.encodeToString(ciphertext, Base64.NO_WRAP)
        check(
            context.applicationContext.getSharedPreferences(SECRET_PREFS, Context.MODE_PRIVATE)
                .edit().putString(key, stored).commit()
        ) { "Could not persist encrypted native setting '$key'." }
    }

    private fun getOrCreateKey(context: Context): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(SECRET_KEY_ALIAS, null)
        if (existing is SecretKey) return existing

        val secretPreferences = context.applicationContext.getSharedPreferences(SECRET_PREFS, Context.MODE_PRIVATE)
        if (secretPreferences.all.isNotEmpty()) {
            throw KeyStoreException(
                "Native settings encryption key is missing while encrypted settings still exist; refusing to replace it."
            )
        }

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                SECRET_KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    private fun getExistingKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (!store.containsAlias(SECRET_KEY_ALIAS)) {
            throw KeyStoreException(
                "Native settings encryption key is missing: $SECRET_KEY_ALIAS. Encrypted settings were not modified."
            )
        }
        val key = store.getKey(SECRET_KEY_ALIAS, null)
        return key as? SecretKey
            ?: throw KeyStoreException("Native settings encryption key is unavailable: $SECRET_KEY_ALIAS.")
    }
}
