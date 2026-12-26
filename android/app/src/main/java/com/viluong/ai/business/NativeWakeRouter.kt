package com.viluong.ai.business

import android.content.Context
import android.content.Intent
import android.util.Log
import com.google.firebase.auth.FirebaseAuth
import org.json.JSONObject

/** Delivers lock-screen and system voice-assistant requests to the standalone Compose shell. */
internal object NativeWakeRouter {
    private const val TAG = "ViluongNativeWake"
    private const val PREFS = "vl_native_wake_queue_v1"
    private const val KEY_PENDING = "pending"
    private const val MAX_COMMAND_CHARS = 4000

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
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        check(prefs.edit().putString(KEY_PENDING, event.toString()).commit()) {
            "Không lưu được câu lệnh trợ lý đang chờ mở Native Shell."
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
        if (createdAt <= 0L || System.currentTimeMillis() - createdAt > 2 * 60 * 1000L) {
            prefs.edit().remove(KEY_PENDING).commit()
            return null
        }
        if (!prefs.edit().remove(KEY_PENDING).commit()) {
            throw IllegalStateException("Không xóa được câu lệnh trợ lý đã lấy khỏi hàng đợi.")
        }
        return item
    }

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
