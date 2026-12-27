package com.viluong.ai.business

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.WindowManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.util.concurrent.Executors

/**
 * One-time, invisible local Android WebView used only to copy the old app's
 * https://localhost localStorage into encrypted native stores and Room.
 * It loads a tiny blank document at the old origin; it does not load React,
 * Capacitor, the app bundle, network resources or any legacy UI.
 */
class NativeDataMigrationActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private val migrationExecutor = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "vl-legacy-data-migration")
    }
    private var attempts = 0
    @Volatile private var finishedMigration = false
    @Volatile private var migrationInProgress = false
    private var firebaseUid = ""
    private var legacyStorageWebView: WebView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        firebaseUid = intent.getStringExtra(NativeShellActivity.EXTRA_FIREBASE_UID).orEmpty().trim()

        window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
        window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
        window.decorView.alpha = 0f

        if (firebaseUid.isBlank() || firebaseUid != NativeRoomRecordStore.currentUid()) {
            Toast.makeText(this, "Phiên Firebase không hợp lệ. Vui lòng đăng nhập lại.", Toast.LENGTH_LONG).show()
            startActivity(Intent(this, NativeLoginActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK))
            finish()
            return
        }

        // The original database snapshot can require multi-megabyte copies and
        // SHA-256 passes. Keep that work off the UI thread, but finish it before
        // either the legacy import or the Native Shell is allowed to open Room.
        migrationExecutor.execute {
            try {
                NativeDatabaseBackupPlugin.captureBeforeRoomOpen(applicationContext)
            } catch (error: Throwable) {
                Log.e(TAG, "Pre-Room database capture failed; source database was not modified.", error)
            }
            handler.post {
                if (finishedMigration || isFinishing || isDestroyed) return@post
                val state = getSharedPreferences(PREFS, MODE_PRIVATE)
                if (state.getBoolean(KEY_COMPLETE, false)) {
                    finishToShell("Dữ liệu cũ đã được chuyển trước đó.")
                } else {
                    startLegacyStorageWebView()
                }
            }
        }
    }

    private fun startLegacyStorageWebView() {
        if (finishedMigration || isFinishing || isDestroyed) return
        try {
            val webView = WebView(this)
            legacyStorageWebView = webView
            webView.alpha = 0f
            webView.setBackgroundColor(Color.TRANSPARENT)
            webView.settings.javaScriptEnabled = true
            webView.settings.domStorageEnabled = true
            webView.settings.cacheMode = android.webkit.WebSettings.LOAD_NO_CACHE
            webView.webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String?) {
                    if (!finishedMigration && !isFinishing && !isDestroyed) {
                        handler.postDelayed({ attemptReadLegacyStorage() }, 80L)
                    }
                }
            }
            setContentView(webView)
            // This base URL gives the minimal document the exact legacy origin.
            // The old WebView DOM storage is shared by origin across WebView instances.
            webView.loadDataWithBaseURL(
                "$LEGACY_ORIGIN/",
                "<!doctype html><html><head><meta charset=\"utf-8\"></head><body></body></html>",
                "text/html",
                "UTF-8",
                null
            )
        } catch (error: Throwable) {
            Log.e(TAG, "Could not open a minimal same-origin storage reader.", error)
            retryOrFinish(error.message ?: "Không mở được kho dữ liệu cũ.")
        }
    }

    private fun attemptReadLegacyStorage() {
        if (finishedMigration || isFinishing || isDestroyed) return
        attempts++
        val webView = legacyStorageWebView
        if (webView == null) {
            retryOrFinish("WebView đọc dữ liệu cũ chưa sẵn sàng.")
            return
        }
        try {
            webView.evaluateJavascript(LEGACY_STORAGE_EXPORT_SCRIPT) { encoded ->
                if (finishedMigration || isFinishing || isDestroyed) return@evaluateJavascript
                val payload = try {
                    val decoded = JSONTokener(encoded ?: "\"null\"").nextValue() as? String
                    if (decoded.isNullOrBlank()) null else JSONObject(decoded)
                } catch (_: Throwable) { null }

                if (payload == null ||
                    payload.optString("origin") != LEGACY_ORIGIN ||
                    !payload.optBoolean("ready", false) ||
                    !payload.has("values")
                ) {
                    retryOrFinish("Chưa đọc được kho dữ liệu cũ; sẽ thử lại ở lần mở tiếp theo.")
                    return@evaluateJavascript
                }

                if (migrationInProgress) return@evaluateJavascript
                migrationInProgress = true
                try {
                    migrationExecutor.execute {
                        try {
                            // Room DAO reads/writes and the complete import must never run
                            // from WebView's main-thread JavaScript callback.
                            val result = importLegacyPayload(payload)
                            val committed = getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                                .putBoolean(KEY_COMPLETE, true)
                                .putString(KEY_COMPLETED_AT, java.time.Instant.now().toString())
                                .putString(KEY_RESULT, result.toString())
                                .remove(KEY_LAST_ERROR)
                                .commit()
                            check(committed) { "Không ghi được trạng thái hoàn tất chuyển dữ liệu." }
                            handler.post {
                                migrationInProgress = false
                                if (!finishedMigration && !isFinishing && !isDestroyed) {
                                    finishToShell(
                                        "Đã chuyển dữ liệu cũ: ${result.optInt("orders")} đơn, " +
                                            "${result.optInt("customers")} khách, ${result.optInt("inventory")} mặt hàng."
                                    )
                                }
                            }
                        } catch (error: Throwable) {
                            Log.e(TAG, "Legacy WebView data migration failed; source storage remains intact.", error)
                            handler.post {
                                migrationInProgress = false
                                if (!finishedMigration && !isFinishing && !isDestroyed) {
                                    retryOrFinish(error.message ?: "Không chuyển được dữ liệu cũ.")
                                }
                            }
                        }
                    }
                } catch (error: Throwable) {
                    migrationInProgress = false
                    Log.e(TAG, "Could not schedule legacy data migration.", error)
                    retryOrFinish(error.message ?: "Không thể khởi chạy chuyển dữ liệu cũ.")
                }
            }
        } catch (error: Throwable) {
            Log.w(TAG, "Could not read legacy localStorage.", error)
            retryOrFinish(error.message ?: "Không mở được kho dữ liệu cũ.")
        }
    }

    private fun retryOrFinish(message: String) {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
            .putString(KEY_LAST_ERROR, message.take(500))
            .putLong(KEY_LAST_ATTEMPT_AT, System.currentTimeMillis())
            .commit()
        if (attempts < MAX_ATTEMPTS && legacyStorageWebView != null) {
            handler.postDelayed({ attemptReadLegacyStorage() }, RETRY_DELAY_MS)
        } else {
            // Keep the existing Room data and original WebView storage untouched.
            // A failed migration remains pending and is retried on a later launch.
            finishToShell("Không đọc được kho dữ liệu cũ. Dữ liệu gốc vẫn được giữ nguyên.")
        }
    }

    private fun importLegacyPayload(payload: JSONObject): JSONObject {
        check(firebaseUid == NativeRoomRecordStore.currentUid()) {
            "Tài khoản Firebase đã thay đổi trong lúc chuyển dữ liệu."
        }
        val values = payload.optJSONObject("values") ?: JSONObject()
        val result = JSONObject()
        val repository = NativeSalesRepository(NativeBusinessDatabase.getInstance(this))

        fun arrayValue(key: String): JSONArray? = values.opt(key) as? JSONArray

        val oldOrders = arrayValue("vl_orders")
        val oldCustomers = arrayValue("vl_customers")
        val oldInventory = arrayValue("vl_inventory")
        val currentOrders = repository.orders(firebaseUid)
        val currentCustomers = repository.customers(firebaseUid)
        val currentInventory = repository.inventory(firebaseUid)

        repository.restoreSnapshot(
            firebaseUid,
            if (currentOrders.isEmpty()) oldOrders else null,
            if (currentCustomers.isEmpty()) oldCustomers else null,
            if (currentInventory.isEmpty()) oldInventory else null
        )
        result.put("orders", if (currentOrders.isEmpty()) oldOrders?.length() ?: 0 else currentOrders.size)
        result.put("customers", if (currentCustomers.isEmpty()) oldCustomers?.length() ?: 0 else currentCustomers.size)
        result.put("inventory", if (currentInventory.isEmpty()) oldInventory?.length() ?: 0 else currentInventory.size)

        val nativeSettings = NativeSettingsStore.getJson(this, "vl_settings")
        val legacySettings = values.optJSONObject("vl_settings") ?: JSONObject()
        mergeOnlyMissing(nativeSettings, sanitizeObject(legacySettings))
        NativeSettingsStore.putJson(this, "vl_settings", nativeSettings)

        val nativeSettingKeys = arrayOf(
            "vl_notifications",
            "vl_chat_messages",
            "vl_learned_habits",
            "vl_cleared_habit_keys",
            "vl_calendar_reminders",
            "vl_classification_config",
            "vl_saved_bank",
            "vl_monitored_apps",
            "vl_notification_logs",
            "vl_saved_wifi_printer_v1",
            "vl_invoice_fields_v1",
            "vl_invoice_template_v1",
            "vl_invoice_media_options_v1",
            "vl_native_settings_contact_sync_result",
            "vl_native_settings_google_auth_result",
            "vl_native_settings_shop_gps_result"
        )
        nativeSettingKeys.forEach { key ->
            if (!values.has(key) || values.isNull(key)) return@forEach
            val current = try { NativeSettingsStore.get(this, key) } catch (_: Throwable) { "" }
            if (current.isNotBlank()) return@forEach
            val legacyValue = values.opt(key)
            if (legacyValue != null && legacyValue !== JSONObject.NULL) {
                NativeSettingsStore.put(this, key, legacyValue.toString())
            }
        }

        NativeShellOverlayHost.migrateLegacyBrowserData(
            this,
            JSONObject()
                .put("history", values.optJSONArray("vl_mini_browser_history_v1") ?: JSONArray())
                .put("bookmarks", values.optJSONArray("vl_web_saved_pages_v1") ?: JSONArray())
                .put("customSources", values.optJSONArray("vl_mini_browser_custom_sources_v1") ?: JSONArray())
                .put("desktopMode", values.optString("vl_web_desktop_mode_v1", ""))
                .put("adBlockEnabled", values.optString("vl_web_ad_block_enabled_v1", ""))
                .put("autoTranslate", values.optString("web_auto_translate_vi", ""))
        )

        val oldSuggestions = arrayValue("vl_proactive_notifs_v1")
        if (oldSuggestions != null) {
            val current = try { NativeRoomRecordStore.readArray(this, firebaseUid, "vl_proactive_notifs_v1") }
                catch (_: Throwable) { JSONArray() }
            if (current.length() == 0 && oldSuggestions.length() > 0) {
                NativeRoomRecordStore.writeArray(this, firebaseUid, "vl_proactive_notifs_v1", oldSuggestions)
                NativeSettingsStore.put(this, "vl_proactive_notifs_v1", oldSuggestions.toString())
            }
            result.put("suggestions", oldSuggestions.length())
        }

        val oldLogs = arrayValue("vl_notification_logs")
        if (oldLogs != null) {
            val current = try { NativeRoomRecordStore.readArray(this, firebaseUid, "vl_notification_logs") }
                catch (_: Throwable) { JSONArray() }
            if (current.length() == 0 && oldLogs.length() > 0) {
                NativeRoomRecordStore.writeArray(this, firebaseUid, "vl_notification_logs", oldLogs)
            }
            result.put("notificationLogs", oldLogs.length())
        }

        result.put("sourceOrigin", payload.optString("origin"))
        result.put("migratedAt", java.time.Instant.now().toString())
        result.put("nativeStorePreserved", true)
        return result
    }

    private fun mergeOnlyMissing(target: JSONObject, incoming: JSONObject) {
        val keys = incoming.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            if (!target.has(key) || target.isNull(key)) target.put(key, incoming.get(key))
        }
    }

    private fun sanitizeObject(source: JSONObject): JSONObject {
        val target = JSONObject()
        val keys = source.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val sensitive = NativeCredentialFieldGuard.isSensitiveKey(key)
            if (!sensitive) target.put(key, sanitizeValue(source.get(key)))
        }
        return target
    }

    private fun sanitizeValue(value: Any?): Any? = when (value) {
        is JSONObject -> sanitizeObject(value)
        is JSONArray -> JSONArray().also { output ->
            for (index in 0 until value.length()) output.put(sanitizeValue(value.get(index)))
        }
        else -> value
    }

    private fun finishToShell(message: String) {
        if (finishedMigration) return
        finishedMigration = true
        handler.removeCallbacksAndMessages(null)
        try { legacyStorageWebView?.stopLoading() } catch (_: Throwable) { }
        val intent = Intent(this, NativeShellActivity::class.java)
            .putExtra(NativeShellActivity.EXTRA_FIREBASE_UID, firebaseUid)
            .putExtra(EXTRA_MIGRATION_MESSAGE, message)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        startActivity(intent)
        finish()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        try {
            legacyStorageWebView?.stopLoading()
            legacyStorageWebView?.destroy()
        } catch (_: Throwable) { }
        legacyStorageWebView = null
        // shutdown() lets an already-running durable import finish without interrupting Room.
        migrationExecutor.shutdown()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_MIGRATION_MESSAGE = "com.viluong.ai.business.EXTRA_MIGRATION_MESSAGE"
        private const val TAG = "ViluongDataMigration"
        private const val PREFS = "vl_legacy_data_migration_v1"
        private const val KEY_COMPLETE = "complete"
        private const val KEY_COMPLETED_AT = "completed_at"
        private const val KEY_LAST_ERROR = "last_error"
        private const val KEY_LAST_ATTEMPT_AT = "last_attempt_at"
        private const val KEY_RESULT = "result_json"
        private const val LEGACY_ORIGIN = "https://localhost"
        private const val RETRY_DELAY_MS = 750L
        private const val MAX_ATTEMPTS = 24

        private val LEGACY_STORAGE_EXPORT_SCRIPT = """
            (function(){
              try {
                var origin = window.location && window.location.origin || '';
                if (origin !== 'https://localhost') {
                  return JSON.stringify({origin:origin,ready:false,values:{}});
                }
                var keys = [
                  'vl_orders','vl_customers','vl_inventory','vl_settings','vl_notifications',
                  'vl_chat_messages','vl_proactive_notifs_v1','vl_learned_habits',
                  'vl_cleared_habit_keys','vl_calendar_reminders','vl_classification_config',
                  'vl_saved_bank','vl_monitored_apps','vl_notification_logs',
                  'vl_saved_wifi_printer_v1','vl_invoice_fields_v1','vl_invoice_template_v1',
                  'vl_invoice_media_options_v1','vl_mini_browser_history_v1',
                  'vl_web_saved_pages_v1','vl_mini_browser_custom_sources_v1',
                  'vl_web_desktop_mode_v1','vl_web_ad_block_enabled_v1','web_auto_translate_vi'
                ];
                var values = {};
                keys.forEach(function(key) {
                  try {
                    var raw = localStorage.getItem(key);
                    if (raw === null) return;
                    try { values[key] = JSON.parse(raw); }
                    catch (_) { values[key] = raw; }
                  } catch (_) {}
                });
                return JSON.stringify({
                  origin:origin,
                  ready:document.readyState === 'interactive' || document.readyState === 'complete',
                  values:values
                });
              } catch (error) {
                return JSON.stringify({origin:'',ready:false,values:{},error:String(error)});
              }
            })()
        """.trimIndent()
    }
}
