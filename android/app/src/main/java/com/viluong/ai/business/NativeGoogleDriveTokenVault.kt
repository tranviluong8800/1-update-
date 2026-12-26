package com.viluong.ai.business

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.google.firebase.auth.FirebaseAuth
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.security.KeyStoreException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Keystore-backed OAuth access-token vault shared with NativeGoogleDrivePlugin.
 * Uses the exact existing preferences, key alias and encrypted value format.
 */
internal object NativeGoogleDriveTokenVault {
    private const val PREFS = "viluong_google_drive_auth_v1"
    private const val KEY_ALIAS = "viluong_google_drive_token_v1"
    private const val KEY_IV = "token_iv"
    private const val KEY_CIPHER = "token_cipher"
    private const val KEY_EXPIRY = "token_expiry_ms"
    private const val KEY_UID = "account_uid"

    fun save(context: Context, token: String, uid: String, expiresInSeconds: Int = 3500): JSONObject {
        val cleanToken = token.trim()
        val cleanUid = uid.trim()
        require(cleanToken.isNotBlank()) { "Google không trả về access token." }
        require(cleanUid.isNotBlank() && cleanUid == currentUid()) {
            "Google access token không khớp phiên Firebase hiện tại."
        }
        val encrypted = encrypt(cleanToken)
        val safeExpires = expiresInSeconds.coerceIn(60, 3600)
        val expiry = System.currentTimeMillis() + safeExpires * 1000L
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        check(prefs.edit()
            .putString(KEY_IV + "_staging", encrypted.first)
            .putString(KEY_CIPHER + "_staging", encrypted.second)
            .putLong(KEY_EXPIRY + "_staging", expiry)
            .putString(KEY_UID + "_staging", cleanUid)
            .commit()) { "Không lưu được token Google tạm thời." }

        val stagedIv = prefs.getString(KEY_IV + "_staging", "").orEmpty()
        val stagedCipher = prefs.getString(KEY_CIPHER + "_staging", "").orEmpty()
        check(decrypt(stagedIv, stagedCipher) == cleanToken) {
            "Token Google ghi xuống bộ nhớ không vượt qua kiểm tra giải mã."
        }
        require(cleanUid == currentUid()) { "Tài khoản Firebase thay đổi trong lúc lưu Google token." }

        check(prefs.edit()
            .putString(KEY_IV, stagedIv)
            .putString(KEY_CIPHER, stagedCipher)
            .putLong(KEY_EXPIRY, expiry)
            .putString(KEY_UID, cleanUid)
            .remove(KEY_IV + "_staging")
            .remove(KEY_CIPHER + "_staging")
            .remove(KEY_EXPIRY + "_staging")
            .remove(KEY_UID + "_staging")
            .commit()) { "Không thể kích hoạt token Google đã xác minh." }

        return JSONObject().put("saved", true).put("valid", true)
            .put("accountUid", cleanUid).put("expiresAt", expiry)
    }

    fun get(context: Context): JSONObject {
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val uid = prefs.getString(KEY_UID, "").orEmpty()
        val expectedUid = currentUid()
        val expiry = prefs.getLong(KEY_EXPIRY, 0L)
        if (uid.isBlank() || uid != expectedUid || expiry <= System.currentTimeMillis() + 15000L) {
            return JSONObject().put("token", "").put("valid", false).put("accountUid", uid).put("expiresAt", expiry)
        }
        val iv = prefs.getString(KEY_IV, "").orEmpty()
        val cipherText = prefs.getString(KEY_CIPHER, "").orEmpty()
        if (iv.isBlank() || cipherText.isBlank()) {
            return JSONObject().put("token", "").put("valid", false).put("accountUid", uid).put("expiresAt", expiry)
        }
        val token = decrypt(iv, cipherText)
        if (uid != currentUid()) {
            return JSONObject().put("token", "").put("valid", false).put("accountUid", uid).put("expiresAt", expiry)
        }
        return JSONObject().put("token", token).put("valid", token.isNotBlank())
            .put("accountUid", uid).put("expiresAt", expiry)
    }

    fun clear(context: Context) {
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        check(prefs.edit()
            .remove(KEY_IV).remove(KEY_CIPHER).remove(KEY_EXPIRY).remove(KEY_UID)
            .remove(KEY_IV + "_staging").remove(KEY_CIPHER + "_staging")
            .remove(KEY_EXPIRY + "_staging").remove(KEY_UID + "_staging")
            .commit()) { "Không xóa được phiên Google Drive cũ." }
    }

    private fun currentUid(): String = FirebaseAuth.getInstance().currentUser?.uid.orEmpty().trim()

    private fun encrypt(value: String): Pair<String, String> {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val bytes = cipher.doFinal(value.toByteArray(StandardCharsets.UTF_8))
        return Base64.encodeToString(cipher.iv, Base64.NO_WRAP) to
            Base64.encodeToString(bytes, Base64.NO_WRAP)
    }

    private fun decrypt(iv: String, encrypted: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getExistingKey(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        return String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)), StandardCharsets.UTF_8)
    }

    private fun getExistingKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (!store.containsAlias(KEY_ALIAS)) throw KeyStoreException("Google Drive token Keystore key is missing.")
        val key = store.getKey(KEY_ALIAS, null)
        return key as? SecretKey ?: throw KeyStoreException("Google Drive token Keystore key is unavailable.")
    }

    private fun getOrCreateKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(KEY_ALIAS, null)
        if (existing is SecretKey) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build())
        return generator.generateKey()
    }
}
