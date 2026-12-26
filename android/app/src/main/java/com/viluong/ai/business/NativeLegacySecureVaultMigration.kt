package com.viluong.ai.business

import android.content.Context
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * One-way, non-destructive migration from the existing Capacitor native
 * encrypted API vaults to the standalone NativeSettingsStore.
 *
 * It only reads existing AndroidKeyStore aliases. It never regenerates a
 * missing legacy key and never clears the original encrypted preferences.
 */
internal object NativeLegacySecureVaultMigration {
    private const val TAG = "ViluongVaultMigration"

    private data class LegacyVault(
        val preferences: String,
        val entry: String,
        val encryptedFlag: String,
        val keyAlias: String,
        val targetKey: String,
        val validate: (String) -> Boolean
    )

    private val vaults = listOf(
        LegacyVault(
            preferences = "vl_secure_api_vault",
            entry = "api_slots_enc",
            encryptedFlag = "is_enc",
            keyAlias = "ViLuongApiVaultAesKey",
            targetKey = "vl_api_key_manager_v1",
            validate = { raw ->
                val json = JSONObject(raw)
                val slots = json.optJSONArray("slots") ?: JSONArray()
                slots.length() <= 7 && json.optString("routingMode").let {
                    it.isBlank() || it == "priority" || it == "round_robin"
                }
            }
        ),
        LegacyVault(
            preferences = "vl_secure_service_api_vault",
            entry = "service_keys_enc",
            encryptedFlag = "is_enc",
            keyAlias = "ViLuongServiceApiVaultAesKey",
            targetKey = "vl_service_api_keys_v1",
            validate = { raw -> JSONObject(raw).length() <= 100 }
        )
    )

    fun migrate(context: Context): JSONObject {
        val results = JSONArray()
        var migrated = 0
        var preserved = 0
        for (vault in vaults) {
            try {
                val source = context.applicationContext.getSharedPreferences(
                    vault.preferences, Context.MODE_PRIVATE
                )
                val raw = source.getString(vault.entry, null)
                if (raw.isNullOrBlank()) {
                    results.put(JSONObject().put("vault", vault.preferences).put("status", "empty"))
                    continue
                }

                // If the new vault is already populated, never overwrite it with an
                // older copy. This makes the migration safe to rerun after app updates.
                val destination = try { NativeSettingsStore.get(context, vault.targetKey) }
                    catch (error: Throwable) {
                        preserved++
                        results.put(JSONObject().put("vault", vault.preferences)
                            .put("status", "destination_unavailable"))
                        Log.w(TAG, "Native vault destination could not be read; legacy source preserved.", error)
                        continue
                    }
                if (destination.isNotBlank()) {
                    results.put(JSONObject().put("vault", vault.preferences).put("status", "already_migrated"))
                    continue
                }

                val plaintext = if (source.getBoolean(vault.encryptedFlag, false)) {
                    decryptLegacy(raw, vault.keyAlias)
                } else {
                    raw
                }
                if (!vault.validate(plaintext)) {
                    preserved++
                    results.put(JSONObject().put("vault", vault.preferences).put("status", "invalid_payload"))
                    continue
                }

                // NativeSettingsStore writes secrets under its own AES-GCM Keystore
                // alias and verifies its durable encrypted SharedPreferences write.
                NativeSettingsStore.put(context, vault.targetKey, plaintext)
                val readBack = NativeSettingsStore.get(context, vault.targetKey)
                check(readBack == plaintext) { "Encrypted native vault read-back mismatch." }
                migrated++
                results.put(JSONObject().put("vault", vault.preferences).put("status", "migrated"))
            } catch (error: Throwable) {
                preserved++
                results.put(JSONObject().put("vault", vault.preferences).put("status", "preserved_after_error"))
                Log.w(TAG, "Could not migrate legacy secure vault; original entry was not modified.", error)
            }
        }
        return JSONObject()
            .put("migratedCount", migrated)
            .put("preservedCount", preserved)
            .put("vaults", results)
    }

    private fun decryptLegacy(encoded: String, alias: String): String {
        val combined = Base64.decode(encoded, Base64.NO_WRAP)
        require(combined.size >= 14) { "Legacy encrypted vault payload is truncated." }
        val ivLength = combined[0].toInt() and 0xff
        require(ivLength >= 12 && combined.size > 1 + ivLength) {
            "Legacy encrypted vault has an invalid IV or ciphertext."
        }
        val iv = combined.copyOfRange(1, 1 + ivLength)
        val ciphertext = combined.copyOfRange(1 + ivLength, combined.size)
        val key = getExistingKey(alias)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
        return String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8)
    }

    private fun getExistingKey(alias: String): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        require(store.containsAlias(alias)) {
            "Legacy Keystore alias '$alias' is missing. Refusing to generate a replacement key."
        }
        val key = store.getKey(alias, null)
        return key as? SecretKey
            ?: throw IllegalStateException("Legacy Keystore alias '$alias' is not a usable secret key.")
    }
}
