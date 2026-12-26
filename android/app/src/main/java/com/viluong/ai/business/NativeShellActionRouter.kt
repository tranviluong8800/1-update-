package com.viluong.ai.business

import android.content.Context
import android.media.AudioManager
import android.util.Log
import org.json.JSONObject

/**
 * Handles Compose shell actions when the app is running without MainActivity/WebView.
 * Unsupported integrations return an explicit failure result instead of leaving
 * Native Settings in a permanent loading state.
 */
internal object NativeShellActionRouter {
    private const val TAG = "ViluongNativeActions"

    fun dispatch(context: Context, eventName: String, detail: JSONObject) {
        val appContext = context.applicationContext
        try {
            when (eventName) {
                "vl-native-settings-updated" -> {
                    NativeSettingsStore.mergeJson(appContext, "vl_settings", detail)
                    applyNativeSettings(appContext, detail)
                }
                "vl-native-api-key-config-updated" -> {
                    NativeSettingsStore.put(appContext, "vl_api_key_manager_v1", detail.toString())
                }
                "vl-native-monitored-apps-updated" -> {
                    val apps = detail.optJSONArray("apps") ?: org.json.JSONArray()
                    val monitored = LinkedHashSet<String>()
                    val disabled = LinkedHashSet<String>()
                    for (index in 0 until apps.length()) {
                        val item = apps.optJSONObject(index) ?: continue
                        val packageName = item.optString("packageName").trim()
                        if (packageName.isBlank()) continue
                        if (item.optBoolean("installed", false) && item.optBoolean("selected", false)) {
                            monitored.add(packageName)
                        } else {
                            disabled.add(packageName)
                        }
                    }
                    NativeSettingsStore.put(appContext, "vl_monitored_apps", apps.toString())
                    NotificationReaderService.saveMonitoredPackages(appContext, monitored, disabled)
                }
                "vl-native-settings-media-volume" -> {
                    val volume = detail.optInt("volume", -1)
                    val audio = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                    if (audio != null && volume >= 0) {
                        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
                        audio.setStreamVolume(
                            AudioManager.STREAM_MUSIC,
                            (max * volume.coerceIn(0, 100) / 100.0).toInt().coerceIn(0, max),
                            0
                        )
                    }
                }
                "vl-native-shell-action" -> {
                    val action = detail.optString("action", "").trim()
                    val payload = detail.optJSONObject("payload") ?: JSONObject()
                    handleAction(appContext, action, payload)
                }
                else -> Log.w(TAG, "No native action handler for event: $eventName")
            }
        } catch (error: Throwable) {
            Log.e(TAG, "Native action failed: $eventName", error)
            val action = detail.optString("action", eventName)
            publishActionResult(appContext, action, JSONObject()
                .put("ok", false)
                .put("message", error.message ?: "Không thực hiện được thao tác Native.")
                .put("requestId", detail.optJSONObject("payload")?.optString("requestId", "")))
        }
    }

    private fun handleAction(context: Context, action: String, payload: JSONObject) {
        when (action) {
            "settings:saveServiceKeys" -> {
                NativeSettingsStore.put(context, "vl_service_api_keys_v1", payload.toString())
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã lưu khóa dịch vụ trong Android Keystore."))
            }
            "settings:saveFirebaseConfig" -> {
                NativeSettingsStore.put(context, "vl_firebase_web_config_v1", payload.toString())
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã lưu cấu hình tương thích trong Android Keystore."))
            }
            "settings:clearFirebaseConfig" -> {
                NativeSettingsStore.remove(context, "vl_firebase_web_config_v1")
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã xóa cấu hình Firebase Web lưu tay."))
            }
            "settings:getFirebaseDiagnostics" -> {
                publishActionResult(context, action, firebaseDiagnostics(context))
            }
            "settings:saveWifiPrinter" -> {
                NativeSettingsStore.putJson(context, "vl_saved_wifi_printer_v1", payload)
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã lưu máy in trên Android."))
            }
            "settings:saveInvoiceTemplate" -> {
                val template = payload.optString("templateId", "standard").ifBlank { "standard" }
                NativeSettingsStore.put(context, "vl_invoice_template_v1", template)
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã lưu mẫu hóa đơn."))
            }
            "settings:savePrintFields", "invoice:savePrintFields" -> {
                NativeSettingsStore.putJson(context, "vl_native_print_fields_v1", payload)
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã lưu trường in trên Android."))
            }
            "customers:syncGoogleContacts" -> {
                publishActionResult(context, action, JSONObject()
                    .put("ok", false)
                    .put("requestId", payload.optString("requestId", ""))
                    .put("message", "Chưa có phiên ủy quyền Google Contacts trong Native Shell. Dữ liệu khách hàng trong Room chưa bị thay đổi."))
            }
            "customers:syncGoogleCalendar" -> {
                publishActionResult(context, action, JSONObject()
                    .put("ok", false)
                    .put("requestId", payload.optString("requestId", ""))
                    .put("message", "Chưa có phiên ủy quyền Google Calendar trong Native Shell. Không tạo sự kiện trùng hoặc ghi lịch khi chưa xác thực."))
            }
            else -> {
                publishActionResult(context, action, JSONObject()
                    .put("ok", false)
                    .put("requestId", payload.optString("requestId", ""))
                    .put("message", "Thao tác '$action' chưa được chuyển xong sang Android Native."))
            }
        }
    }

    private fun applyNativeSettings(context: Context, patch: JSONObject) {
        if (patch.has("assistantEnabled")) {
            val enabled = patch.optBoolean("assistantEnabled", true)
            AiForegroundService.setBackgroundAssistantEnabled(context, enabled, "native_settings")
        }
        if (patch.has("backgroundAssistantEverywhere") || patch.has("wakeWordEnabled")) {
            val enabled = patch.optBoolean(
                "backgroundAssistantEverywhere",
                patch.optBoolean("wakeWordEnabled", AiForegroundService.isBackgroundAssistantToggleActive())
            )
            AiForegroundService.setBackgroundAssistantEnabled(context, enabled, "native_settings")
        }
        if (patch.has("notificationReaderEnabled")) {
            NotificationReaderService.setReaderEnabled(context, patch.optBoolean("notificationReaderEnabled"), "native_settings")
        }
        if (patch.has("assistantReadAloud")) {
            context.getSharedPreferences("vl_native_voice_settings", Context.MODE_PRIVATE)
                .edit().putBoolean("assistant_read_aloud", patch.optBoolean("assistantReadAloud")).apply()
        }
        if (patch.has("assistantVolume")) {
            context.getSharedPreferences("vl_native_voice_settings", Context.MODE_PRIVATE)
                .edit().putFloat("assistant_volume", patch.optDouble("assistantVolume", 0.9).toFloat().coerceIn(0f, 1f)).apply()
        }
        if (patch.has("speechRate")) {
            context.getSharedPreferences("vl_native_voice_settings", Context.MODE_PRIVATE)
                .edit().putFloat("speech_rate", patch.optDouble("speechRate", 1.0).toFloat().coerceIn(0.6f, 1.6f)).apply()
        }
        if (patch.has("voicePersona")) {
            context.getSharedPreferences("vl_native_voice_settings", Context.MODE_PRIVATE)
                .edit().putString("voice_persona", patch.optString("voicePersona", "gentle_girl")).apply()
        }
    }

    private fun firebaseDiagnostics(context: Context): JSONObject {
        val config = try { NativeSettingsStore.getJson(context, "vl_firebase_web_config_v1") } catch (_: Throwable) { JSONObject() }
        val required = arrayOf("apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId")
        val missing = required.filter { config.optString(it).isBlank() }
        val defaultWebClientId = context.resources.getIdentifier(
            "default_web_client_id", "string", context.packageName
        )
        val firebaseAuthReady = try {
            val authClass = Class.forName("com.google.firebase.auth.FirebaseAuth")
            val auth = authClass.getMethod("getInstance").invoke(null)
            val user = authClass.getMethod("getCurrentUser").invoke(auth)
            user != null
        } catch (_: Throwable) { false }
        return JSONObject()
            .put("message", if (missing.isEmpty()) "Đã có cấu hình Web tương thích." else "Cấu hình Web tương thích còn thiếu: " + missing.joinToString(", "))
            .put("web", JSONObject()
                .put("configured", missing.isEmpty())
                .put("projectId", config.optString("projectId", ""))
                .put("missing", org.json.JSONArray(missing)))
            .put("native", JSONObject()
                .put("firebaseAppInitialized", firebaseAuthReady)
                .put("googleServicesConfigured", defaultWebClientId != 0)
                .put("defaultWebClientIdPresent", defaultWebClientId != 0)
                .put("androidProjectId", "viluongbusiness-40c7f"))
    }

    private fun publishActionResult(context: Context, action: String, payload: JSONObject) {
        val result = JSONObject()
            .put("action", action)
            .put("payload", payload)
            .put("updatedAt", System.currentTimeMillis().toString())
        NativeSettingsStore.put(context, "vl_native_settings_action_result", result.toString())
        when (action) {
            "customers:syncGoogleContacts" -> NativeSettingsStore.put(
                context,
                "vl_native_settings_contact_sync_result",
                JSONObject().put("updatedAt", result.optString("updatedAt"))
                    .put("enabled", false).put("message", payload.optString("message")).toString()
            )
        }
    }
}
