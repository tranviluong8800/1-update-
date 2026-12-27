package com.viluong.ai.business

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.util.Log
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import com.google.firebase.auth.FirebaseAuth
import org.json.JSONObject

/** Queues authenticated lock-screen and system voice-assistant requests for the React/Capacitor host. */
internal object NativeWakeRouter {
    private const val TAG = "ViluongNativeWake"
    private const val PREFS = "vl_native_wake_queue_v1"
    private const val KEY_PENDING = "pending"
    private const val MAX_COMMAND_CHARS = 4000
    private const val HMAC_ALIAS = "ViLuongNativeWakeHmacV1"
    private const val HMAC_TTL_MS = 24L * 60L * 60L * 1000L

    @JvmStatic
    fun launch(
        context: Context,
        remainder: String?,
        locked: Boolean,
        trigger: String,
        sessionId: Long,
        shouldListen: Boolean
    ): Boolean {
        val command = remainder.orEmpty().trim().take(MAX_COMMAND_CHARS)
        val event = JSONObject()
            .put("command", command)
            .put("locked", locked)
            .put("trigger", trigger.ifBlank { "system_assist" })
            .put("sessionId", sessionId)
            .put("shouldListen", shouldListen && command.isBlank())
            .put("createdAt", System.currentTimeMillis())
        try {
            event.put("signature", sign(event))
        } catch (error: Throwable) {
            Log.e(TAG, "Could not sign native assistant wake payload.", error)
            return false
        }
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (!prefs.edit().putString(KEY_PENDING, event.toString()).commit()) {
            Log.e(TAG, "Could not persist native assistant wake payload.")
            return false
        }

        val intent = appIntent(context).apply {
            putExtra(NativeShellActivity.EXTRA_WAKE_FROM_ASSISTANT, true)
            putExtra(NativeShellActivity.EXTRA_WAKE_LOCKED, locked)
        }
        return try {
            context.startActivity(intent)
            true
        } catch (error: Throwable) {
            Log.w(TAG, "Could not open Native Shell for assistant wake.", error)
            false
        }
    }

    @JvmStatic
    fun wakeEntryIntent(
        context: Context,
        remainder: String?,
        locked: Boolean,
        trigger: String,
        sessionId: Long,
        shouldListen: Boolean
    ): Intent = Intent(context, NativeWakeEntryActivity::class.java)
        .putExtra(NativeWakeEntryActivity.EXTRA_COMMAND, remainder.orEmpty())
        .putExtra(NativeWakeEntryActivity.EXTRA_LOCKED, locked)
        .putExtra(NativeWakeEntryActivity.EXTRA_TRIGGER, trigger)
        .putExtra(NativeWakeEntryActivity.EXTRA_SESSION_ID, sessionId)
        .putExtra(NativeWakeEntryActivity.EXTRA_SHOULD_LISTEN, shouldListen)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    @JvmStatic
    fun appIntent(context: Context): Intent {
        val uid = try { FirebaseAuth.getInstance().currentUser?.uid.orEmpty().trim() }
            catch (error: Throwable) {
                Log.w(TAG, "Firebase auth is not initialized for native app routing.", error)
                ""
            }
        val destination = if (uid.isBlank()) {
            NativeLoginActivity::class.java
        } else {
            val migrationComplete = context.getSharedPreferences(
                "vl_legacy_data_migration_v1", Context.MODE_PRIVATE
            ).getBoolean("complete", false)
            if (migrationComplete) NativeShellActivity::class.java else NativeDataMigrationActivity::class.java
        }
        return Intent(context, destination).apply {
            if (uid.isNotBlank()) putExtra(NativeShellActivity.EXTRA_FIREBASE_UID, uid)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
    }

    @JvmStatic
    fun consume(context: Context): JSONObject? {
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_PENDING, null) ?: return null
        if (raw.isBlank()) {
            prefs.edit().remove(KEY_PENDING).commit()
            return null
        }
        val item = try { JSONObject(raw) } catch (_: Throwable) {
            prefs.edit().remove(KEY_PENDING).commit()
            return null
        }
        val createdAt = item.optLong("createdAt", 0L)
        val age = System.currentTimeMillis() - createdAt
        val signature = item.optString("signature")
        if (createdAt <= 0L || age < 0L || age > HMAC_TTL_MS ||
            signature.isBlank() || !verify(item, signature)
        ) {
            Log.w(TAG, "Rejected expired or unauthenticated native assistant wake payload.")
            prefs.edit().remove(KEY_PENDING).commit()
            return null
        }
        if (!prefs.edit().remove(KEY_PENDING).commit()) {
            throw IllegalStateException("Không xóa được câu lệnh trợ lý đã lấy khỏi hàng đợi.")
        }
        return item
    }

    private fun sign(event: JSONObject): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(getOrCreateHmacKey())
        return Base64.encodeToString(mac.doFinal(canonicalMaterial(event)), Base64.NO_WRAP)
    }

    private fun verify(event: JSONObject, signature: String): Boolean {
        return try {
            val supplied = Base64.decode(signature, Base64.NO_WRAP)
            val mac = Mac.getInstance("HmacSHA256")
            mac.init(getExistingHmacKey())
            val expected = mac.doFinal(canonicalMaterial(event))
            MessageDigest.isEqual(expected, supplied)
        } catch (error: Throwable) {
            Log.w(TAG, "Native wake HMAC verification failed.", error)
            false
        }
    }

    private fun canonicalMaterial(event: JSONObject): ByteArray {
        val fields = arrayOf(
            event.optString("command"),
            event.optBoolean("locked").toString(),
            event.optString("trigger"),
            event.optLong("sessionId").toString(),
            event.optBoolean("shouldListen").toString(),
            event.optLong("createdAt").toString()
        )
        return fields.joinToString("\n").toByteArray(Charsets.UTF_8)
    }

    private fun getExistingHmacKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (!store.containsAlias(HMAC_ALIAS)) {
            throw IllegalStateException("Native wake HMAC key is missing.")
        }
        return store.getKey(HMAC_ALIAS, null) as? SecretKey
            ?: throw IllegalStateException("Native wake HMAC key is unavailable.")
    }

    private fun getOrCreateHmacKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(HMAC_ALIAS, null)
        if (existing is SecretKey) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(HMAC_ALIAS, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
                .setDigests(KeyProperties.DIGEST_SHA256)
                .build()
        )
        return generator.generateKey()
    }

    @JvmStatic
    fun hasPending(context: Context): Boolean =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_PENDING, null)?.isNotBlank() == true
}


/** Small one-consumer handoff from Android wake intents to the Compose assistant screen. */
internal object NativeAssistantWakeBus {
    @Volatile private var handler: ((JSONObject) -> Unit)? = null
    @Volatile private var pending: JSONObject? = null

    @Synchronized
    fun register(next: (JSONObject) -> Unit): () -> Unit {
        handler = next
        val queued = pending
        if (queued != null) {
            pending = null
            next(JSONObject(queued.toString()))
        }
        return {
            synchronized(this) {
                if (handler === next) handler = null
            }
        }
    }

    @Synchronized
    fun deliver(payload: JSONObject) {
        val current = handler
        if (current == null) pending = JSONObject(payload.toString())
        else current(JSONObject(payload.toString()))
    }
}


/** Trampoline for notification taps: queue the voice command only when the user taps. */
class NativeWakeEntryActivity : Activity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
        window.decorView.alpha = 0f
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
        NativeWakeRouter.launch(
            this,
            intent.getStringExtra(EXTRA_COMMAND),
            intent.getBooleanExtra(EXTRA_LOCKED, false),
            intent.getStringExtra(EXTRA_TRIGGER).orEmpty(),
            intent.getLongExtra(EXTRA_SESSION_ID, 0L),
            intent.getBooleanExtra(EXTRA_SHOULD_LISTEN, false)
        )
        finish()
    }

    companion object {
        const val EXTRA_COMMAND = "com.viluong.ai.business.EXTRA_WAKE_COMMAND"
        const val EXTRA_LOCKED = "com.viluong.ai.business.EXTRA_WAKE_LOCKED"
        const val EXTRA_TRIGGER = "com.viluong.ai.business.EXTRA_WAKE_TRIGGER"
        const val EXTRA_SESSION_ID = "com.viluong.ai.business.EXTRA_WAKE_SESSION_ID"
        const val EXTRA_SHOULD_LISTEN = "com.viluong.ai.business.EXTRA_WAKE_SHOULD_LISTEN"
    }
}
