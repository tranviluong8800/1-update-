package com.viluong.ai.business

import android.Manifest
import android.content.Context
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.BatteryChargingFull
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Store
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayOutputStream
import java.util.UUID

private val NativeAssistantViolet = Color(0xFF8B55E8)

private fun compressNativeOrderImage(context: Context, uri: Uri): String {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    val boundsRead = context.contentResolver.openInputStream(uri)?.use {
        BitmapFactory.decodeStream(it, null, bounds)
        true
    } ?: false
    if (!boundsRead) throw IllegalArgumentException("Không đọc được ảnh đơn hàng.")
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
        throw IllegalArgumentException("Tệp đã chọn không phải ảnh hợp lệ.")
    }
    var sample = 1
    while (bounds.outWidth / sample > 1600 || bounds.outHeight / sample > 1600) sample *= 2
    val decoded = context.contentResolver.openInputStream(uri)?.use {
        BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
    } ?: throw IllegalArgumentException("Không giải mã được ảnh đơn hàng.")
    val longest = maxOf(decoded.width, decoded.height).coerceAtLeast(1)
    val scale = minOf(1f, 1280f / longest.toFloat())
    val resized = if (scale < 1f) Bitmap.createScaledBitmap(
        decoded,
        (decoded.width * scale).toInt().coerceAtLeast(1),
        (decoded.height * scale).toInt().coerceAtLeast(1),
        true
    ) else decoded
    try {
        var encoded: ByteArray
        var quality = 82
        do {
            val output = ByteArrayOutputStream()
            resized.compress(Bitmap.CompressFormat.JPEG, quality, output)
            encoded = output.toByteArray()
            quality -= 10
        } while (encoded.size > 700 * 1024 && quality >= 52)
        require(encoded.size <= 700 * 1024) { "Ảnh đơn hàng quá lớn sau khi nén." }
        return Base64.encodeToString(encoded, Base64.NO_WRAP)
    } finally {
        if (resized !== decoded) resized.recycle()
        decoded.recycle()
    }
}

internal fun dispatchNativeAssistantAction(action: JSONObject): String? {
    return when (action.optString("type").trim().lowercase()) {
        "open_app" -> {
            val appName = action.optString("appName").trim()
            val route = if (appName.isBlank()) null
                else NativeAssistantNavigationCommands.match("mở $appName")
            if (route != null && NativeShellNavigation.navigate(route.destination)) route.spokenReply else null
        }
        "search_web" -> if (NativeShellNavigation.navigate("web")) {
            "Đã mở trình duyệt. Anh có thể xem và thực hiện tìm kiếm tại đây."
        } else null
        "read_notifications" -> if (NativeShellNavigation.navigate("notifications")) {
            "Đã mở mục Đọc tin."
        } else null
        "create_order" -> if (NativeShellNavigation.navigate("sales_create")) {
            "Đã mở màn hình Tạo đơn. Anh kiểm tra và nhập thông tin trước khi lưu."
        } else null
        else -> null
    }
}

private data class NativeAssistantMessage(val id: String, val role: String, val text: String)
private data class NativeApiKeySlotUi(
    val id: String,
    val provider: String,
    val label: String,
    val apiKey: String,
    val model: String,
    val baseUrl: String,
    val enabled: Boolean,
    val raw: JSONObject
)

private val nativeApiProviders = linkedMapOf(
    "gemini" to ("Google Gemini" to "gemini-2.5-flash"),
    "openai" to ("OpenAI" to "gpt-4o-mini"),
    "openrouter" to ("OpenRouter" to "meta-llama/llama-3.3-70b-instruct:free"),
    "groq" to ("Groq" to "llama-3.3-70b-versatile"),
    "deepseek" to ("DeepSeek" to "deepseek-chat"),
    "anthropic" to ("Anthropic" to "claude-3-5-haiku-latest"),
    "custom" to ("Tùy chỉnh" to "gpt-4o-mini")
)

internal fun readNativeWebStorage(activity: Activity?, key: String, callback: (String) -> Unit) {
    if (activity == null || activity.isFinishing || activity.isDestroyed) { callback(""); return }

    // Standalone NativeShellActivity reads the migrated Android store directly.
    if (activity !is MainActivity) {
        val value = try { NativeSettingsStore.get(activity, key) } catch (error: Throwable) {
            android.util.Log.w("ViluongNativeSettings", "Could not read native setting '$key'.", error)
            ""
        }
        callback(value)
        return
    }

    val webView = activity.getBridge()?.getWebView()
    if (webView == null) {
        callback(try { NativeSettingsStore.get(activity, key) } catch (_: Throwable) { "" })
        return
    }
    val script = "(function(){try{return localStorage.getItem(" + JSONObject.quote(key) + ")||'';}catch(e){return '';}})()"
    activity.runOnUiThread {
        try {
            webView.evaluateJavascript(script) { encoded ->
                val value = try { JSONTokener(encoded ?: "\"\"").nextValue() as? String ?: "" }
                catch (_: Throwable) { "" }
                if (value.isNotEmpty()) {
                    try { NativeSettingsStore.put(activity, key, value) }
                    catch (error: Throwable) {
                        android.util.Log.w("ViluongNativeSettings", "Could not cache migrated setting '$key'.", error)
                    }
                }
                callback(value)
            }
        } catch (_: Throwable) {
            callback(try { NativeSettingsStore.get(activity, key) } catch (_: Throwable) { "" })
        }
    }
}
internal fun dispatchNativeWebEvent(activity: Activity?, eventName: String, detail: JSONObject) {
    if (activity == null || activity.isFinishing || activity.isDestroyed) return
    if (activity !is MainActivity) {
        NativeShellActionRouter.dispatch(activity, eventName, detail)
        return
    }
    val webView = activity.getBridge()?.getWebView()
    if (webView == null) {
        NativeShellActionRouter.dispatch(activity, eventName, detail)
        return
    }
    val script = "window.dispatchEvent(new CustomEvent(" + JSONObject.quote(eventName) +
        ",{detail:" + detail.toString() + "}));"
    activity.runOnUiThread {
        try { webView.evaluateJavascript(script, null) }
        catch (error: Throwable) {
            android.util.Log.w("ViluongNativeSettings", "Could not dispatch legacy compatibility event '$eventName'.", error)
            NativeShellActionRouter.dispatch(activity, eventName, detail)
        }
    }
}

internal fun requestNativeBackupSnapshot(activity: Activity?, callback: (String) -> Unit) {
    if (activity == null || activity.isFinishing || activity.isDestroyed) {
        callback("")
        return
    }
    if (activity !is MainActivity) {
        try {
            fun readJson(key: String, fallback: Any): Any {
                val raw = NativeSettingsStore.get(activity, key)
                if (raw.isBlank()) return fallback
                return try { JSONTokener(raw).nextValue() ?: fallback } catch (_: Throwable) { fallback }
            }
            val snapshot = JSONObject()
                .put("app", "VĨ LƯƠNG BUSINESS")
                .put("version", "1.0.0")
                .put("exportedAt", java.time.Instant.now().toString())
                .put("settings", readJson("vl_settings", JSONObject()))
                .put("savedBank", readJson("vl_saved_bank", JSONObject()))
                .put("monitoredApps", readJson("vl_monitored_apps", JSONArray()))
                .put("notifications", readJson("vl_notifications", JSONArray()))
                .put("notificationLogs", readJson("vl_notification_logs", JSONArray()))
                .put("proactiveSuggestions", readJson("vl_proactive_notifs_v1", JSONArray()))
                .put("chatMessages", readJson("vl_chat_messages", JSONArray()))
                .put("learnedHabits", readJson("vl_learned_habits", JSONObject()))
                .put("clearedHabitKeys", readJson("vl_cleared_habit_keys", JSONArray()))
                .put("calendarReminders", readJson("vl_calendar_reminders", JSONArray()))
                .put("classification", readJson("vl_classification_config", JSONObject()))
            callback(snapshot.toString())
        } catch (error: Throwable) {
            android.util.Log.e("ViluongNativeSettings", "Could not prepare native backup snapshot.", error)
            callback("")
        }
        return
    }
    val webView = activity.getBridge()?.getWebView()
    if (webView == null) {
        callback("")
        return
    }
    val script = """
        (function(){
          try {
            const read = (key, fallback) => {
              try {
                const raw = localStorage.getItem(key);
                return raw == null ? fallback : JSON.parse(raw);
              } catch (_) { return fallback; }
            };
            const credentialNames = new Set([
              'firebaseconfig', 'credential', 'credentials', 'secret',
              'privatekey', 'password', 'passwordmasked', 'maskedpassword'
            ]);
            const stripBackupCredentials = (value) => {
              if (Array.isArray(value)) return value.map(stripBackupCredentials);
              if (!value || typeof value !== 'object') return value;
              const clean = {};
              Object.entries(value).forEach(([key, nested]) => {
                const normalized = key.replace(/[^a-z0-9]/gi, '').toLowerCase();
                const isMaskedPassword = normalized === 'googlepasswordmasked'
                  || normalized === 'passwordmasked' || normalized === 'maskedpassword';
                const isCredential = !isMaskedPassword && (
                  normalized.includes('apikey') || normalized.endsWith('token')
                  || credentialNames.has(normalized) || normalized.endsWith('secret')
                  || normalized.endsWith('password')
                );
                if (!isCredential) clean[key] = stripBackupCredentials(nested);
              });
              return clean;
            };
            return JSON.stringify({
              app: 'VĨ LƯƠNG BUSINESS',
              version: '1.0.0',
              exportedAt: new Date().toISOString(),
              orders: read('vl_orders', []),
              customers: read('vl_customers', []),
              inventory: read('vl_inventory', []),
              settings: stripBackupCredentials(read('vl_settings', null)),
              savedBank: read('vl_saved_bank', null),
              monitoredApps: read('vl_monitored_apps', null),
              notifications: read('vl_notifications', null),
              notificationLogs: read('vl_notification_logs', []),
              proactiveSuggestions: read('vl_proactive_notifs_v1', []),
              chatMessages: read('vl_chat_messages', null),
              learnedHabits: read('vl_learned_habits', null),
              clearedHabitKeys: read('vl_cleared_habit_keys', []),
              calendarReminders: read('vl_calendar_reminders', null),
              classification: read('vl_classification_config', null)
            });
          } catch (_) { return ''; }
        })()
    """.trimIndent()
    activity.runOnUiThread {
        try {
            webView.evaluateJavascript(script) { encoded ->
                val value = try {
                    JSONTokener(encoded ?: "\"\"").nextValue() as? String ?: ""
                } catch (_: Throwable) { "" }
                callback(value)
            }
        } catch (_: Throwable) {
            callback("")
        }
    }
}

private fun parseNativeChatMessages(raw: String): List<NativeAssistantMessage> = try {
    val array = JSONArray(raw)
    val result = ArrayList<NativeAssistantMessage>()
    for (i in 0 until array.length()) {
        val item = array.optJSONObject(i) ?: continue
        val role = item.optString("role", "")
        val text = item.optString("text", "")
        if ((role == "assistant" || role == "user") && text.isNotBlank()) {
            result.add(NativeAssistantMessage(item.optString("id", "msg-$i"), role, text))
        }
    }
    result.takeLast(60)
} catch (_: Throwable) { emptyList() }

@Composable
internal fun NativeAssistantScreen(
    uid: String,
    onCreateOrderPrefill: (NativeCustomerPrefill) -> Unit
) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val activity = context as? Activity
    val handler = remember { Handler(Looper.getMainLooper()) }
    val coordinator = remember(context) { AudioCoordinator.getInstance(context) }
    val chatScope = rememberCoroutineScope()
    var messages by remember { mutableStateOf(emptyList<NativeAssistantMessage>()) }
    var pendingOrderPrefill by remember { mutableStateOf<NativeCustomerPrefill?>(null) }
    var orderImageBase64 by remember { mutableStateOf("") }
    var orderImageLabel by remember { mutableStateOf("") }
    var input by rememberSaveable { mutableStateOf("") }
    var listening by remember { mutableStateOf(false) }
    var partialText by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("Trợ lý AI Vĩ Lương Business xin nghe") }
    var pendingBaseline by remember { mutableStateOf(-1) }
    val listState = rememberLazyListState()

    LaunchedEffect(uid) {
        // Keep the required greeting identical across voice wake and manual open.
        coordinator.enqueueAssistantSpeech("Trợ lý AI Vĩ Lương Business xin nghe", true)
    }

    LaunchedEffect(activity, uid) {
        // Native chat is the source of truth once the Compose screen is opened.
        // Import the old React localStorage history only when no native copy exists.
        val nativeHistory = try {
            NativeSettingsStore.get(context, "vl_chat_messages")
        } catch (_: Throwable) { "" }
        if (nativeHistory.isNotBlank()) {
            messages = parseNativeChatMessages(nativeHistory)
        } else {
            readNativeWebStorage(activity, "vl_chat_messages") { raw ->
                val imported = parseNativeChatMessages(raw)
                messages = imported
                if (imported.isNotEmpty()) {
                    try {
                        val json = JSONArray()
                        imported.takeLast(60).forEach { row ->
                            json.put(JSONObject()
                                .put("id", row.id)
                                .put("role", row.role)
                                .put("text", row.text))
                        }
                        NativeSettingsStore.put(context, "vl_chat_messages", json.toString())
                    } catch (error: Throwable) {
                        android.util.Log.w("ViluongNativeAssistant", "Could not import legacy chat history.", error)
                    }
                }
            }
        }
    }
    LaunchedEffect(messages, busy, pendingBaseline) {
        if (busy && pendingBaseline >= 0 && messages.size >= pendingBaseline + 2 &&
            messages.lastOrNull()?.role == "assistant"
        ) {
            busy = false
            pendingBaseline = -1
            status = "Đã trả lời"
        }
    }
    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex)
    }

    fun saveNativeChat(rows: List<NativeAssistantMessage>) {
        try {
            val json = JSONArray()
            rows.takeLast(60).forEach { row ->
                json.put(JSONObject()
                    .put("id", row.id)
                    .put("role", row.role)
                    .put("text", row.text)
                    .put("timestamp", System.currentTimeMillis()))
            }
            NativeSettingsStore.put(context, "vl_chat_messages", json.toString())
        } catch (error: Throwable) {
            status = "Không lưu được lịch sử chat Native: ${error.message}"
        }
    }

    fun sendCommand(raw: String) {
        val command = raw.trim().ifBlank {
            if (orderImageBase64.isNotBlank()) "Phân tích đơn hàng từ ảnh đính kèm" else ""
        }
        if (command.isEmpty() || busy) return
        val attachedOrderImage = orderImageBase64

        // Deterministic native navigation is handled locally and never sent to a
        // remote model or to the old React/WebView application.
        val route = NativeAssistantNavigationCommands.match(command)
        if (route != null) {
            NativeShellNavigation.navigate(route.destination)
            val userMessage = NativeAssistantMessage(UUID.randomUUID().toString(), "user", command)
            val assistantMessage = NativeAssistantMessage(UUID.randomUUID().toString(), "assistant", route.spokenReply)
            val updatedMessages = (messages + userMessage + assistantMessage).takeLast(60)
            messages = updatedMessages
            saveNativeChat(updatedMessages)
            status = route.spokenReply
            coordinator.enqueueAssistantSpeech(route.spokenReply, true)
            input = ""
            return
        }
        pendingBaseline = messages.size
        busy = true
        status = "Đang xử lý câu hỏi..."
        input = ""

        // The Compose assistant must execute independently of React/WebView in both
        // hosting modes. Provider credentials and network requests remain in Android.
        val userMessage = NativeAssistantMessage(
            "native-user-${System.currentTimeMillis()}",
            "user",
            command
        )
        val historyWithUser = (messages + userMessage).takeLast(60)
        messages = historyWithUser
        saveNativeChat(historyWithUser)
        chatScope.launch {
            try {
                val result = if (attachedOrderImage.isBlank()) {
                    withContext(Dispatchers.IO) {
                        NativeAssistantEngine.replyWithAction(
                            context,
                            uid,
                            historyWithUser.map { NativeAssistantEngine.ChatMessage(it.role, it.text) }
                        )
                    }
                } else null
                val action = result?.action ?: JSONObject().put("type", "create_order")
                // Order extraction supports both text and a compressed image. It only
                // prepares a preview; the user must confirm before the sales form is filled.
                val answer = if (attachedOrderImage.isNotBlank() || action.optString("type") == "create_order") {
                    val extractionContext = historyWithUser.takeLast(12).joinToString("\n") { row ->
                        val speaker = if (row.role == "assistant") "Trợ lý" else "Khách"
                        "$speaker: ${row.text.take(2_000)}"
                    }.take(24_000)
                    val extracted = withContext(Dispatchers.IO) {
                        NativeAssistantEngine.extractOrder(
                            context, extractionContext, attachedOrderImage, "image/jpeg"
                        )
                    }
                    orderImageBase64 = ""
                    orderImageLabel = ""
                    pendingOrderPrefill = NativeCustomerPrefill(
                        name = extracted.optString("customerName"),
                        phone = extracted.optString("phone"),
                        address = extracted.optString("address"),
                        productName = extracted.optString("productName"),
                        depositAmount = extracted.optDouble("depositAmount", 0.0)
                            .takeIf { it > 0.0 && it.isFinite() },
                        depositMethod = if (extracted.optString("paymentType") == "transfer") "transfer" else "cash",
                        bankName = extracted.optString("bankName"),
                        notes = extracted.optString("notes"),
                        totalPrice = extracted.optDouble("totalPrice", 0.0)
                            .takeIf { it > 0.0 && it.isFinite() },
                        shippingFee = extracted.optDouble("shippingFee", 0.0)
                            .takeIf { it > 0.0 && it.isFinite() },
                        warranty = extracted.optString("warranty"),
                        quantity = extracted.optInt("quantity", 1).coerceIn(1, 9999)
                    )
                    "Đã phân tích đơn hàng. Anh kiểm tra thông tin trong hộp xác nhận trước khi chuyển sang biểu mẫu."
                } else {
                    // Calling, messaging, deleting and other writes remain behind explicit UI flows.
                    dispatchNativeAssistantAction(action) ?: result?.text.orEmpty()
                }
                val assistantMessage = NativeAssistantMessage(
                    "native-assistant-${System.currentTimeMillis()}",
                    "assistant",
                    answer
                )
                val completed = (historyWithUser + assistantMessage).takeLast(60)
                messages = completed
                saveNativeChat(completed)
                pendingBaseline = -1
                busy = false
                status = "Đã trả lời bằng AI Native"
                val settings = NativeSettingsStore.getJson(context, "vl_settings")
                if (settings.optBoolean("assistantReadAloud", true)) {
                    coordinator.enqueueAssistantSpeech(answer, false)
                }
            } catch (error: Throwable) {
                busy = false
                pendingBaseline = -1
                status = error.message ?: "Không kết nối được nhà cung cấp AI."
            }
        }
    }

    fun beginRecognition() {
        if (coordinator.isCommandMicBusy()) { status = "Micro đang được phiên khác sử dụng"; return }
        partialText = ""
        listening = true
        status = "Đang mở Micro..."
        AiForegroundService.setWakeListenerPaused(true)
        coordinator.startCommandRecognition(object : AudioCoordinator.CommandSpeechCallback {
            override fun onReady() { handler.post { status = "Đang nghe anh nói..." } }
            override fun onPartial(text: String) {
                handler.post { partialText = text; if (text.isNotBlank()) status = "Đang nhận giọng nói..." }
            }
            override fun onResult(text: String) {
                handler.post {
                    listening = false
                    val finalText = text.trim().ifBlank { partialText.trim() }
                    partialText = ""
                    AiForegroundService.syncWakePauseFromSavedState()
                    if (finalText.isNotBlank()) sendCommand(finalText)
                    else status = "Chưa nhận được câu nói. Anh thử lại nhé."
                }
            }
            override fun onError(errorCode: Int) {
                handler.post {
                    listening = false
                    partialText = ""
                    status = "Micro kết thúc với mã lỗi $errorCode"
                    AiForegroundService.syncWakePauseFromSavedState()
                }
            }
            override fun onEnded() {
                handler.post {
                    if (listening) {
                        listening = false
                        AiForegroundService.syncWakePauseFromSavedState()
                        if (status.startsWith("Đang")) status = "Phiên nhận diện đã kết thúc"
                    }
                }
            }
        })
    }

    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) beginRecognition() else status = "Chưa được cấp quyền Micro"
    }
    val orderImagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            chatScope.launch {
                try {
                    val encoded = withContext(Dispatchers.IO) { compressNativeOrderImage(context, uri) }
                    orderImageBase64 = encoded
                    orderImageLabel = "Đã chọn ảnh đơn hàng · ${(encoded.length * 3 / 4 / 1024).coerceAtLeast(1)} KB"
                    status = "Ảnh đã sẵn sàng để phân tích."
                } catch (error: Throwable) {
                    status = error.message ?: "Không xử lý được ảnh đơn hàng."
                }
            }
        }
    }

    DisposableEffect(uid, coordinator) {
        val unregisterWake = NativeAssistantWakeBus.register { wake ->
            val command = wake.optString("command").trim()
            if (command.isNotBlank()) {
                sendCommand(command)
            } else if (wake.optBoolean("shouldListen", false)) {
                if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    beginRecognition()
                } else {
                    status = "Đang xin quyền Micro để nghe câu lệnh tiếp theo..."
                    permissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                }
            } else {
                status = "Trợ lý AI đã sẵn sàng."
            }
        }
        onDispose { unregisterWake() }
    }

    fun toggleMic() {
        if (listening) {
            coordinator.stopCommandRecognition()
            listening = false
            partialText = ""
            AiForegroundService.syncWakePauseFromSavedState()
            status = "Đã dừng Micro"
        } else if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            beginRecognition()
        } else permissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
    }

    DisposableEffect(coordinator) {
        onDispose {
            if (listening || coordinator.isCommandMicBusy()) {
                coordinator.stopCommandRecognition()
                AiForegroundService.syncWakePauseFromSavedState()
            }
        }
    }

    Column(Modifier.fillMaxSize().padding(horizontal = 15.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Trợ lý AI Vĩ Lương", color = TextPrimary, fontSize = 21.sp, fontWeight = FontWeight.Bold)
                    Text(status, color = if (busy || listening) GlassCyan else TextMuted, fontSize = 11.sp)
                }
                Icon(if (listening) Icons.Rounded.Mic else Icons.Rounded.Key, null, tint = NativeAssistantViolet, modifier = Modifier.size(28.dp))
            }
            if (listening && partialText.isNotBlank()) Text(partialText, color = TextPrimary, fontSize = 13.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = listening,
                    onClick = { toggleMic() },
                    label = { Text(if (listening) "Dừng nghe" else "Nói với trợ lý") },
                    leadingIcon = { Icon(if (listening) Icons.Rounded.Stop else Icons.Rounded.Mic, null) }
                )
                FilterChip(
                    selected = false,
                    onClick = {
                        AiForegroundService.loadConfig(context)
                        status = if (AiForegroundService.isBackgroundAssistantToggleActive()) "Đang bật nghe câu gọi nền" else "Nghe câu gọi nền đang tắt"
                    },
                    label = { Text("Kiểm tra nghe nền") }
                )
            }
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = listState, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (messages.isEmpty()) item {
                GlassPanel {
                    Text("Trợ lý AI sẵn sàng", color = TextPrimary, fontWeight = FontWeight.Bold)
                    Text("Anh có thể hỏi đáp, tra cứu, tạo đơn bằng giọng nói hoặc nhập nội dung bên dưới.", color = TextMuted, fontSize = 12.sp)
                }
            }
            itemsIndexed(messages, key = { index, item -> item.id + "-" + index }) { _, item ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = if (item.role == "user") Arrangement.End else Arrangement.Start) {
                    Card(
                        modifier = Modifier.fillMaxWidth(0.91f),
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = if (item.role == "user") Color(0xFFD9E9FF) else Color(0xFFE9F5FA))
                    ) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(if (item.role == "user") "Anh" else "Trợ lý AI", color = if (item.role == "user") Color(0xFF345B99) else NativeAssistantViolet, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                            Text(item.text, color = TextPrimary, fontSize = 13.sp)
                        }
                    }
                }
            }
            if (busy) item { Text("Trợ lý đang xử lý...", color = TextMuted, fontSize = 11.sp) }
        }
        if (orderImageLabel.isNotBlank()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(orderImageLabel, color = GlassCyan, fontSize = 11.sp, modifier = Modifier.weight(1f))
                TextButton(onClick = {
                    orderImageBase64 = ""
                    orderImageLabel = ""
                }) { Text("Bỏ ảnh") }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            OutlinedTextField(
                value = input, onValueChange = { input = it }, modifier = Modifier.weight(1f),
                placeholder = { Text("Nhập câu hỏi hoặc lệnh...") }, maxLines = 3
            )
            OutlinedButton(
                onClick = { orderImagePicker.launch("image/*") },
                enabled = !busy,
                modifier = Modifier.size(52.dp),
                contentPadding = PaddingValues(0.dp)
            ) { Icon(Icons.Rounded.Add, contentDescription = "Chọn ảnh đơn hàng") }
            Button(
                onClick = { sendCommand(input) }, enabled = (input.isNotBlank() || orderImageBase64.isNotBlank()) && !busy,
                modifier = Modifier.size(52.dp), contentPadding = PaddingValues(0.dp)
            ) { Icon(Icons.Rounded.Send, contentDescription = "Gửi") }
        }
    }
    pendingOrderPrefill?.let { order ->
        AlertDialog(
            onDismissRequest = { pendingOrderPrefill = null },
            title = { Text("Xác nhận thông tin đơn hàng") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text("Khách hàng: ${order.name.ifBlank { "Chưa rõ" }}", color = TextPrimary)
                    Text("Điện thoại: ${order.phone.ifBlank { "Chưa có" }}", color = TextPrimary)
                    Text("Sản phẩm: ${order.productName.ifBlank { "Chưa rõ" }}", color = TextPrimary)
                    Text("Số lượng: ${order.quantity ?: 1}", color = TextPrimary)
                    Text("Đơn giá: ${order.totalPrice?.toLong()?.toString() ?: "Chưa rõ"} đ", color = TextPrimary)
                    Text("Đặt cọc: ${order.depositAmount?.toLong()?.toString() ?: "0"} đ", color = TextPrimary)
                    if (order.shippingFee != null) Text("Phí giao: ${order.shippingFee.toLong()} đ", color = TextPrimary)
                    Text("Dữ liệu chỉ được điền vào biểu mẫu. Đơn chưa được lưu.", color = TextMuted, fontSize = 11.sp)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    pendingOrderPrefill = null
                    onCreateOrderPrefill(order)
                }) { Text("Mở biểu mẫu bán hàng") }
            },
            dismissButton = {
                TextButton(onClick = { pendingOrderPrefill = null }) { Text("Hủy") }
            }
        )
    }
}

@Composable
internal fun NativeSettingsScreen(uid: String) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val activity = context as? Activity
    val backupRepository = remember(context) { NativeSalesRepository(NativeBusinessDatabase.getInstance(context)) }
    val backupExecutor = remember { NativeSalesRepository.sharedExecutor() }
    val backupMainHandler = remember { Handler(Looper.getMainLooper()) }
    val settingsScope = rememberCoroutineScope()
    var pendingRestoreJson by remember { mutableStateOf<JSONObject?>(null) }
    var businessName by remember { mutableStateOf("") }
    var ownerName by remember { mutableStateOf("") }
    var ownerPhone by remember { mutableStateOf("") }
    var shopAddress by remember { mutableStateOf("") }
    var businessLogoUrl by remember { mutableStateOf("") }
    var signatureImageUrl by remember { mutableStateOf("") }
    var invoiceAssetStatus by remember { mutableStateOf("") }
    var invoiceAssetBusy by remember { mutableStateOf(false) }
    var shopLat by remember { mutableStateOf<Double?>(null) }
    var shopLon by remember { mutableStateOf<Double?>(null) }
    var shopGpsStatus by remember { mutableStateOf("") }
    var shopGpsBusy by remember { mutableStateOf(false) }
    var lastShopGpsResultToken by remember { mutableStateOf("") }
    var assistantEnabled by remember { mutableStateOf(true) }
    var wakeEnabled by remember { mutableStateOf(true) }
    var lockScreenEnabled by remember { mutableStateOf(true) }
    var pocketEnabled by remember { mutableStateOf(false) }
    var readerEnabled by remember { mutableStateOf(true) }
    var readAloud by remember { mutableStateOf(true) }
    var antiSelfAudio by remember { mutableStateOf(true) }
    var assistantVolume by remember { mutableStateOf(0.9f) }
    var mediaVolume by remember { mutableStateOf(75f) }
    var speechRate by remember { mutableStateOf(1f) }
    var voicePersona by remember { mutableStateOf("gentle_girl") }
    var voicePitch by remember { mutableStateOf(1.12f) }
    var voicePersonaMenuExpanded by remember { mutableStateOf(false) }
    var wakeWord by remember { mutableStateOf("OK trợ lý") }
    var minNoiseDb by remember { mutableStateOf(40f) }
    var sensitivityBoost by remember { mutableStateOf(0f) }
    var apiSlots by remember { mutableStateOf(emptyList<NativeApiKeySlotUi>()) }
    var apiRoutingMode by remember { mutableStateOf("priority") }
    var notificationAccess by remember { mutableStateOf(false) }
    var micGranted by remember { mutableStateOf(false) }
    var voiceStatus by remember { mutableStateOf("Chưa tải trạng thái") }
    var saveMessage by remember { mutableStateOf("") }
    var apiSaveMessage by remember { mutableStateOf("") }
    var openWeatherKey by remember { mutableStateOf("") }
    var youtubeKey by remember { mutableStateOf("") }
    var googleMapsKey by remember { mutableStateOf("") }
    var firebaseApiKey by remember { mutableStateOf("") }
    var firebaseAuthDomain by remember { mutableStateOf("") }
    var firebaseProjectId by remember { mutableStateOf("") }
    var firebaseStorageBucket by remember { mutableStateOf("") }
    var firebaseMessagingSenderId by remember { mutableStateOf("") }
    var firebaseAppId by remember { mutableStateOf("") }
    var firebaseWebStatus by remember { mutableStateOf("Chưa kiểm tra cấu hình Firebase.") }
    var firebaseNativeStatus by remember { mutableStateOf("Chưa kiểm tra Firebase Android.") }
    var firebaseConfigBusy by remember { mutableStateOf(false) }
    var firebaseSyncStatus by remember { mutableStateOf("Chưa chạy đồng bộ Firebase Native.") }
    var firebaseSyncBusy by remember { mutableStateOf(false) }
    var lastFirebaseSyncStatusToken by remember { mutableStateOf("") }
    var invoiceTemplateId by remember { mutableStateOf("standard") }
    var wifiPrinterName by remember { mutableStateOf("") }
    var wifiPrinterIp by remember { mutableStateOf("") }
    var wifiPrinterPort by remember { mutableStateOf("9100") }
    var wifiPrinterScanResults by remember { mutableStateOf(emptyList<JSONObject>()) }
    var serviceKeyStatus by remember { mutableStateOf("") }
    var printerStatus by remember { mutableStateOf("") }
    var backupStatus by remember { mutableStateOf("") }
    var autoBackupEnabled by remember { mutableStateOf(true) }
    var autoSyncCustomersToContacts by remember { mutableStateOf(false) }
    var contactSyncBusy by remember { mutableStateOf(false) }
    var contactSyncStatus by remember { mutableStateOf("") }
    var lastContactSyncResultToken by remember { mutableStateOf("") }
    var buttonVoicePromptsEnabled by remember { mutableStateOf(true) }
    var readOrderBackAfterSave by remember { mutableStateOf(true) }
    var autoOrderFromBankEnabled by remember { mutableStateOf(true) }
    var stormAlertsEnabled by remember { mutableStateOf(true) }
    var calendarWarrantySync by remember { mutableStateOf(true) }
    var tingSoundEnabled by remember { mutableStateOf(true) }
    var preferOnlineAi by remember { mutableStateOf(true) }
    var shareSpeechRateWithNotifications by remember { mutableStateOf(true) }
    var nativeTtsEngine by remember { mutableStateOf("") }
    var nativeTtsVoiceName by remember { mutableStateOf("") }
    var ttsEngines by remember { mutableStateOf(listOf<JSONObject>()) }
    var ttsVoices by remember { mutableStateOf(listOf<JSONObject>()) }
    var ttsCatalogStatus by remember { mutableStateOf("") }
    var ttsCatalogBusy by remember { mutableStateOf(false) }
    var ttsEngineMenuExpanded by remember { mutableStateOf(false) }
    var ttsVoiceMenuExpanded by remember { mutableStateOf(false) }
    var lastTtsCatalogToken by remember { mutableStateOf("") }
    var googleEmail by remember { mutableStateOf("") }
    var googleAuthStatus by remember { mutableStateOf("") }
    var googleAuthBusy by remember { mutableStateOf(false) }
    var lastGoogleAuthResultToken by remember { mutableStateOf("") }
    var driveFiles by remember { mutableStateOf(listOf<JSONObject>()) }
    var driveStatus by remember { mutableStateOf("") }
    var driveBusy by remember { mutableStateOf(false) }
    var lastDriveResultToken by remember { mutableStateOf("") }
    var pendingDriveFile by remember { mutableStateOf<JSONObject?>(null) }
    var pendingDriveAction by remember { mutableStateOf("") }
    var pendingBackupJson by remember { mutableStateOf("") }
    var lastNativeResultToken by remember { mutableStateOf("") }

    val voicePersonaOptions = listOf(
        Triple("gentle_girl", "Nữ miền Nam nhẹ nhàng", 1.12f),
        Triple("northern_standard", "Nữ miền Bắc chuẩn", 1.02f),
        Triple("deep_male", "Nam trầm ấm", 0.78f),
        Triple("stephen_chow", "Hài hước · Năng lượng", 1.24f),
        Triple("kid_cheerful", "Em bé dễ thương", 1.48f)
    )
    val selectedVoicePersonaLabel = voicePersonaOptions.firstOrNull { it.first == voicePersona }?.second ?: "Nữ miền Nam nhẹ nhàng"

    val invoiceTemplates = listOf(
        "standard" to "Mẫu 1 · Chuẩn Vĩ Lương",
        "classic_table" to "Mẫu 2 · Bảng Đóng Khung",
        "thermal_k80" to "Mẫu 3 · Bill Nhiệt K80",
        "warranty_handover" to "Mẫu 4 · Bàn Giao & Bảo Hành",
        "minimal_vip" to "Mẫu 5 · Tối Giản VIP",
        "thermal_k58" to "Mẫu 6 · Bill Nhiệt K58",
        "corporate_vat" to "Mẫu 7 · Doanh Nghiệp / Chứng Từ",
        "a5_compact" to "Mẫu 8 · Phiếu A5",
        "shipping_cod_label" to "Mẫu 9 · Tem Giao Hàng COD",
        "deposit_receipt" to "Mẫu 10 · Biên Nhận Đặt Cọc",
        "installment_ledger" to "Mẫu 11 · Sổ Công Nợ / Trả Góp",
        "tech_service_ticket" to "Mẫu 12 · Phiếu Kỹ Thuật",
        "showroom_luxury" to "Mẫu 13 · Showroom Sang Trọng",
        "modern_gradient" to "Mẫu 14 · Hiện Đại Sapphire",
        "factory_wholesale" to "Mẫu 15 · Xuất Xưởng Giá Sỉ",
        "qr_banking_focus" to "Mẫu 16 · Chuyển Khoản",
        "two_copy_carbon" to "Mẫu 17 · Hóa Đơn 2 Liên",
        "dark_monochrome" to "Mẫu 18 · Đen Trắng",
        "gift_vip_care" to "Mẫu 19 · Tri Ân VIP",
        "bilingual_en_vi" to "Mẫu 20 · Song Ngữ Việt - Anh"
    )

    val createBackupLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri ->
        if (uri == null) {
            backupStatus = "Đã hủy chọn nơi lưu bản sao."
        } else {
            try {
                val json = pendingBackupJson
                if (json.isBlank()) throw IllegalStateException("Không có dữ liệu sao lưu.")
                context.contentResolver.openOutputStream(uri)?.use { output ->
                    output.write(json.toByteArray(Charsets.UTF_8))
                    output.flush()
                } ?: throw IllegalStateException("Không mở được tệp đích.")
                backupStatus = "Đã xuất bản sao dữ liệu JSON."
            } catch (failure: Exception) {
                backupStatus = failure.message ?: "Không xuất được bản sao JSON."
            }
        }
    }

    val openBackupLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            try {
                val raw = context.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }
                    ?: throw IllegalStateException("Không đọc được tệp sao lưu.")
                val snapshot = JSONObject(raw)
                if (!snapshot.has("orders") && !snapshot.has("customers") && !snapshot.has("inventory")) {
                    throw IllegalArgumentException("Tệp không có cấu trúc bản sao VĨ LƯƠNG BUSINESS.")
                }
                val hasAtLeastOneArray = listOf("orders", "customers", "inventory").any { key ->
                    snapshot.opt(key) is JSONArray
                }
                if (!hasAtLeastOneArray) throw IllegalArgumentException("Tệp không chứa danh sách dữ liệu hợp lệ.")
                pendingRestoreJson = snapshot
                backupStatus = "Đã đọc bản sao. Kiểm tra nội dung rồi xác nhận khôi phục."
            } catch (failure: Exception) {
                backupStatus = failure.message ?: "Tệp sao lưu không hợp lệ."
            }
        }
    }

    fun sendSettingsAction(action: String, payload: JSONObject = JSONObject()) {
        dispatchNativeWebEvent(
            activity,
            "vl-native-shell-action",
            JSONObject().put("action", action).put("payload", payload)
        )
    }

    fun saveWebSettings(patch: JSONObject) {
        dispatchNativeWebEvent(activity, "vl-native-settings-updated", patch)
        saveMessage = "Đã lưu cài đặt"
    }
    fun compressInvoiceAsset(uri: Uri): String {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        val boundsRead = context.contentResolver.openInputStream(uri)?.use { input ->
            BitmapFactory.decodeStream(input, null, bounds)
            true
        } ?: false
        if (!boundsRead) throw IllegalArgumentException("Không đọc được ảnh đã chọn.")
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            throw IllegalArgumentException("Tệp đã chọn không phải ảnh hợp lệ.")
        }
        var sample = 1
        while (bounds.outWidth / sample > 1440 || bounds.outHeight / sample > 1440) sample *= 2
        val options = BitmapFactory.Options().apply { inSampleSize = sample }
        val decoded = context.contentResolver.openInputStream(uri)?.use {
            BitmapFactory.decodeStream(it, null, options)
        } ?: throw IllegalArgumentException("Không giải mã được ảnh.")
        val longest = maxOf(decoded.width, decoded.height).coerceAtLeast(1)
        val scale = minOf(1f, 720f / longest.toFloat())
        val resized = if (scale < 1f) {
            Bitmap.createScaledBitmap(
                decoded,
                (decoded.width * scale).toInt().coerceAtLeast(1),
                (decoded.height * scale).toInt().coerceAtLeast(1),
                true
            )
        } else decoded
        try {
            var encoded: ByteArray
            var quality = 80
            do {
                val output = ByteArrayOutputStream()
                resized.compress(Bitmap.CompressFormat.JPEG, quality, output)
                encoded = output.toByteArray()
                quality -= 10
            } while (encoded.size > 420 * 1024 && quality >= 50)
            if (encoded.size > 420 * 1024) {
                throw IllegalArgumentException("Ảnh quá lớn sau khi nén. Hãy chọn ảnh khác.")
            }
            return "data:image/jpeg;base64," + Base64.encodeToString(encoded, Base64.NO_WRAP)
        } finally {
            if (resized !== decoded) resized.recycle()
            decoded.recycle()
        }
    }

    fun saveInvoiceAsset(uri: Uri, isLogo: Boolean) {
        if (invoiceAssetBusy) return
        invoiceAssetBusy = true
        invoiceAssetStatus = "Đang nén ảnh..."
        settingsScope.launch {
            try {
                val dataUrl = withContext(Dispatchers.IO) { compressInvoiceAsset(uri) }
                if (isLogo) {
                    businessLogoUrl = dataUrl
                    saveWebSettings(JSONObject().put("businessLogoUrl", dataUrl))
                    invoiceAssetStatus = "Đã lưu logo cửa hàng."
                } else {
                    signatureImageUrl = dataUrl
                    saveWebSettings(JSONObject().put("signatureImageUrl", dataUrl))
                    invoiceAssetStatus = "Đã lưu chữ ký."
                }
            } catch (failure: Exception) {
                invoiceAssetStatus = failure.message ?: "Không thể lưu ảnh."
            } finally {
                invoiceAssetBusy = false
            }
        }
    }

    val businessLogoPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri -> if (uri != null) saveInvoiceAsset(uri, true) }
    val signaturePicker = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri -> if (uri != null) saveInvoiceAsset(uri, false) }

    fun updateFirebaseDiagnostics(payload: JSONObject) {
        val web = payload.optJSONObject("web") ?: JSONObject()
        val native = payload.optJSONObject("native")
        val missingRequired = web.optJSONArray("missingRequiredKeys") ?: JSONArray()
        val missingOptional = web.optJSONArray("missingOptionalKeys") ?: JSONArray()
        val source = web.optString("source", "none")
        firebaseWebStatus = if (web.optBoolean("isCompleteForWebAuth", false)) {
            "Firebase Web đã đủ khóa · nguồn: $source · Project ID: ${web.optString("projectId", "")}"
        } else {
            val missing = (0 until missingRequired.length()).joinToString(", ") { missingRequired.optString(it) }
            "Firebase Web còn thiếu: ${missing.ifBlank { "chưa xác định" }}"
        }
        if (missingOptional.length() > 0) {
            firebaseWebStatus += " · Thiếu tùy chọn: " + (0 until missingOptional.length()).joinToString(", ") { missingOptional.optString(it) }
        }
        firebaseNativeStatus = if (native == null) {
            "Không đọc được trạng thái Firebase Android."
        } else {
            val googleServices = if (native.optBoolean("googleServicesConfigured", false)) "google-services.json ✓" else "google-services.json THIẾU"
            val client = if (native.optBoolean("defaultWebClientIdPresent", false)) "OAuth Web Client ID ✓" else "OAuth Web Client ID THIẾU"
            val app = if (native.optBoolean("firebaseAppInitialized", false)) "FirebaseApp ✓" else "FirebaseApp chưa khởi tạo"
            "$googleServices · $client · $app · Project ID: ${native.optString("androidProjectId", "")}"
        }
        firebaseConfigBusy = false
    }
    fun persistNativeVoiceConfig(
        master: Boolean = AiForegroundService.assistantMasterEnabled,
        lock: Boolean = AiForegroundService.lockScreenAssistantEnabled,
        wake: Boolean = AiForegroundService.wakeWordMasterEnabled,
        pocket: Boolean = AiForegroundService.pocketDetectionEnabled,
        nextNoise: Int = AiForegroundService.minNoiseDb,
        nextSensitivity: Int = AiForegroundService.sensitivityBoostPercent,
        nextWakeWord: String = AiForegroundService.customWakeWord
    ) {
        AiForegroundService.saveFullConfig(
            context, master, lock, wake, AiForegroundService.micManuallyPaused,
            AiForegroundService.tingSoundEnabled, pocket, nextSensitivity, nextNoise,
            AiForegroundService.bubbleSilenceTimeoutMs, nextWakeWord
        )
        AiForegroundService.loadConfig(context)
        voiceStatus = AiForegroundService.getBackgroundAssistantStatusJson(context).optString("activeEngineReason", "Đã cập nhật cấu hình giọng nói")
    }
    fun loadNativeSettings() {
        AiForegroundService.loadConfig(context)
        val status = AiForegroundService.getBackgroundAssistantStatusJson(context)
        assistantEnabled = status.optBoolean("assistantEnabled", true)
        wakeEnabled = status.optBoolean("wakeMicEnabled", true)
        lockScreenEnabled = status.optBoolean("lockScreenEnabled", true)
        pocketEnabled = AiForegroundService.pocketDetectionEnabled
        readerEnabled = NotificationReaderService.isReaderEnabled(context)
        notificationAccess = NotificationReaderService.isNotificationAccessGranted(context)
        micGranted = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        wakeWord = status.optString("customWakeWord", "OK trợ lý")
        minNoiseDb = AiForegroundService.minNoiseDb.toFloat()
        sensitivityBoost = AiForegroundService.sensitivityBoostPercent.toFloat()
        voiceStatus = status.optString("activeEngineReason", "Trạng thái Micro chưa sẵn sàng")
    }

    LaunchedEffect(activity, uid) {
        loadNativeSettings()
        readNativeWebStorage(activity, "vl_settings") { raw ->
            val saved = try { JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
            businessName = saved.optString("businessName", "")
            ownerName = saved.optString("ownerName", "")
            ownerPhone = saved.optString("ownerPhone", "")
            shopAddress = saved.optString("shopAddress", "")
            businessLogoUrl = saved.optString("businessLogoUrl", "")
            signatureImageUrl = saved.optString("signatureImageUrl", "")
            shopLat = if (saved.has("shopLat") && !saved.isNull("shopLat")) saved.optDouble("shopLat") else null
            shopLon = if (saved.has("shopLon") && !saved.isNull("shopLon")) saved.optDouble("shopLon") else null
            autoBackupEnabled = saved.optBoolean("autoBackupEnabled", true)
            autoSyncCustomersToContacts = saved.optBoolean("autoSyncCustomersToContacts", false)
            buttonVoicePromptsEnabled = saved.optBoolean("buttonVoicePromptsEnabled", saved.optBoolean("actionVoiceFeedback", true))
            readOrderBackAfterSave = saved.optBoolean("readOrderBackAfterSave", true)
            autoOrderFromBankEnabled = saved.optBoolean("autoOrderFromBankEnabled", true)
            stormAlertsEnabled = saved.optBoolean("stormAlertEnabled", true) && saved.optBoolean("weatherAlertEnabled", true)
            calendarWarrantySync = saved.optBoolean("calendarWarrantySync", true)
            tingSoundEnabled = saved.optBoolean("tingSoundEnabled", true)
            preferOnlineAi = saved.optString("onlinePriorityMode", "prefer_online") != "auto"
            shareSpeechRateWithNotifications = saved.optBoolean("shareSpeechRateWithNotifications", true)
            nativeTtsEngine = saved.optString("nativeTtsEngine", "")
            nativeTtsVoiceName = saved.optString("nativeTtsVoiceName", "")
            googleEmail = saved.optString("googleEmail", "")
            assistantEnabled = saved.optBoolean("assistantEnabled", assistantEnabled)
            wakeEnabled = saved.optBoolean("backgroundAssistantEverywhere", saved.optBoolean("wakeWordEnabled", wakeEnabled))
            lockScreenEnabled = saved.optBoolean("lockScreenAssistantEnabled", lockScreenEnabled)
            pocketEnabled = saved.optBoolean("pocketDetectionEnabled", pocketEnabled)
            readAloud = saved.optBoolean("assistantReadAloud", true)
            antiSelfAudio = saved.optBoolean("antiSelfAudioEnabled", true)
            assistantVolume = saved.optDouble("assistantVolume", 0.9).toFloat().coerceIn(0f, 1f)
            mediaVolume = saved.optDouble("mediaVolume", 75.0).toFloat().coerceIn(0f, 100f)
            speechRate = saved.optDouble("speechRate", 1.0).toFloat().coerceIn(0.6f, 1.6f)
            voicePersona = saved.optString("voicePersona", "gentle_girl").takeIf {
                it in setOf("gentle_girl", "northern_standard", "deep_male", "stephen_chow", "kid_cheerful")
            } ?: "gentle_girl"
            voicePitch = saved.optDouble("voicePitch", 1.12).toFloat().coerceIn(0.6f, 1.6f)
            wakeWord = saved.optString("customWakeWord", wakeWord)
        }
        readNativeWebStorage(activity, "vl_api_key_manager_v1") { raw ->
            val config = try { JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
            apiRoutingMode = config.optString("routingMode", "priority")
            val slots = config.optJSONArray("slots") ?: JSONArray()
            val parsed = ArrayList<NativeApiKeySlotUi>()
            for (i in 0 until slots.length()) {
                val item = slots.optJSONObject(i) ?: continue
                val provider = item.optString("provider", "gemini").let { if (nativeApiProviders.containsKey(it)) it else "gemini" }
                parsed.add(
                    NativeApiKeySlotUi(
                        item.optString("id", "slot-${i + 1}"), provider,
                        item.optString("label", nativeApiProviders[provider]?.first ?: provider),
                        item.optString("apiKey", ""),
                        item.optString("model", nativeApiProviders[provider]?.second ?: ""),
                        item.optString("baseUrl", ""), item.optBoolean("enabled", true),
                        JSONObject(item.toString())
                    )
                )
            }
            apiSlots = parsed
        }
        readNativeWebStorage(activity, "vl_service_api_keys_v1") { raw ->
            val saved = try { JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
            openWeatherKey = saved.optString("openWeather", "")
            youtubeKey = saved.optString("youtube", "")
            googleMapsKey = saved.optString("googleMaps", "")
        }
        readNativeWebStorage(activity, "vl_firebase_web_config_v1") { raw ->
            val saved = try { JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
            firebaseApiKey = saved.optString("apiKey", "")
            firebaseAuthDomain = saved.optString("authDomain", "")
            firebaseProjectId = saved.optString("projectId", "")
            firebaseStorageBucket = saved.optString("storageBucket", "")
            firebaseMessagingSenderId = saved.optString("messagingSenderId", "")
            firebaseAppId = saved.optString("appId", "")
        }
        sendSettingsAction("settings:getFirebaseDiagnostics")
        readNativeWebStorage(activity, "vl_invoice_template_v1") { raw ->
            invoiceTemplateId = raw.ifBlank {
                readNativeWebStorage(activity, "vl_settings") { settingsRaw ->
                    val settings = try { JSONObject(settingsRaw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
                    invoiceTemplateId = settings.optString("defaultInvoiceTemplate", "standard")
                }
                "standard"
            }
        }
        readNativeWebStorage(activity, "vl_saved_wifi_printer_v1") { raw ->
            val saved = try { JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
            wifiPrinterName = saved.optString("name", "")
            wifiPrinterIp = saved.optString("ip", "")
            wifiPrinterPort = saved.optInt("port", 9100).toString()
        }
    }

    val shopGpsPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        if (grants.values.any { it }) {
            shopGpsBusy = true
            shopGpsStatus = "Đang lấy GPS và xác định địa chỉ cửa hàng..."
            dispatchNativeWebEvent(activity, "vl-native-settings-use-shop-gps", JSONObject())
        } else {
            shopGpsBusy = false
            shopGpsStatus = "Chưa được cấp quyền vị trí Android."
        }
    }
    val contactsPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val granted = grants.values.all { it }
        dispatchNativeWebEvent(
            activity,
            "vl-native-settings-contact-sync-toggle",
            JSONObject().put("enabled", granted)
        )
        if (!granted) contactSyncStatus = "Chưa được cấp đủ quyền Danh bạ Android."
    }
    val micPermissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        micGranted = granted
        if (granted) {
            val started = AiForegroundService.setBackgroundAssistantEnabled(context, true, "native_settings_permission_granted")
            wakeEnabled = AiForegroundService.isBackgroundAssistantToggleActive()
            saveWebSettings(JSONObject().put("backgroundAssistantEverywhere", true).put("wakeWordEnabled", true))
            voiceStatus = if (started) "Đã bật nghe câu gọi nền" else "Đã cấp quyền Micro; dịch vụ chưa khởi động được"
        } else voiceStatus = "Chưa được cấp quyền Micro"
    }

    LaunchedEffect(activity) {
        while (true) {
            readNativeWebStorage(activity, "vl_native_settings_contact_sync_result") { raw ->
                if (raw.isNotBlank()) {
                    val result = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = result.optString("updatedAt", "")
                    if (token.isNotBlank() && token != lastContactSyncResultToken) {
                        lastContactSyncResultToken = token
                        contactSyncBusy = false
                        autoSyncCustomersToContacts = result.optBoolean("enabled", autoSyncCustomersToContacts)
                        contactSyncStatus = result.optString("message", "")
                    }
                }
            }
            readNativeWebStorage(activity, "vl_native_settings_tts_catalog") { raw ->
                if (raw.isNotBlank()) {
                    val result = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = result.optString("updatedAt", "")
                    if (token.isNotBlank() && token != lastTtsCatalogToken) {
                        lastTtsCatalogToken = token
                        ttsEngines = result.optJSONArray("engines")?.let { array ->
                            (0 until array.length()).mapNotNull { array.optJSONObject(it)?.let { item -> JSONObject(item.toString()) } }
                        } ?: emptyList()
                        ttsVoices = result.optJSONArray("voices")?.let { array ->
                            (0 until array.length()).mapNotNull { array.optJSONObject(it)?.let { item -> JSONObject(item.toString()) } }
                        } ?: emptyList()
                        ttsCatalogBusy = false
                        ttsCatalogStatus = result.optString("message", "")
                        if (nativeTtsEngine.isBlank()) nativeTtsEngine = result.optString("preferredEngine", result.optString("currentEngine", ""))
                        if (nativeTtsVoiceName.isBlank()) nativeTtsVoiceName = result.optString("selectedVoiceName", result.optString("activeVoiceName", ""))
                    }
                }
            }
            readNativeWebStorage(activity, "vl_native_settings_tts_result") { raw ->
                if (raw.isNotBlank()) {
                    val result = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = result.optString("updatedAt", "")
                    if (token.isNotBlank() && token != lastTtsCatalogToken) {
                        lastTtsCatalogToken = token
                        ttsCatalogStatus = result.optString("message", "")
                        ttsCatalogBusy = false
                    }
                }
            }
            readNativeWebStorage(activity, "vl_native_settings_drive_result") { raw ->
                if (raw.isNotBlank()) {
                    val result = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = result.optString("updatedAt", "")
                    if (token.isNotBlank() && token != lastDriveResultToken) {
                        lastDriveResultToken = token
                        driveStatus = result.optString("message", "")
                        driveBusy = false
                    }
                }
            }
            readNativeWebStorage(activity, "vl_native_settings_drive_files") { raw ->
                if (raw.isNotBlank()) {
                    val parsed = try { JSONArray(raw) } catch (_: Throwable) { JSONArray() }
                    driveFiles = (0 until parsed.length()).mapNotNull { index ->
                        parsed.optJSONObject(index)?.let { JSONObject(it.toString()) }
                    }
                }
            }
            readNativeWebStorage(activity, "vl_native_firebase_sync_status") { raw ->
                if (raw.isNotBlank()) {
                    val result = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = result.optString("updatedAt", "")
                    if (token.isNotBlank() && token != lastFirebaseSyncStatusToken) {
                        lastFirebaseSyncStatusToken = token
                        firebaseSyncStatus = result.optString("message", "Chưa có trạng thái đồng bộ.")
                        firebaseSyncBusy = false
                    }
                }
            }
            readNativeWebStorage(activity, "vl_native_settings_google_auth_result") { raw ->
                if (raw.isNotBlank()) {
                    val result = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = result.optString("updatedAt", "")
                    if (token.isNotBlank() && token != lastGoogleAuthResultToken) {
                        lastGoogleAuthResultToken = token
                        googleAuthStatus = result.optString("message", "")
                        googleAuthBusy = false
                        googleEmail = result.optString("email", googleEmail)
                    }
                }
            }
            readNativeWebStorage(activity, "vl_native_settings_shop_gps_result") { raw ->
                if (raw.isNotBlank()) {
                    val result = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = result.optString("updatedAt", "")
                    if (token.isNotBlank() && token != lastShopGpsResultToken) {
                        lastShopGpsResultToken = token
                        shopGpsStatus = result.optString("message", "")
                        shopGpsBusy = false
                        readNativeWebStorage(activity, "vl_settings") { settingsRaw ->
                            val saved = try { JSONObject(settingsRaw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
                            shopLat = if (saved.has("shopLat") && !saved.isNull("shopLat")) saved.optDouble("shopLat") else shopLat
                            shopLon = if (saved.has("shopLon") && !saved.isNull("shopLon")) saved.optDouble("shopLon") else shopLon
                            shopAddress = saved.optString("shopAddress", shopAddress)
                            businessName = saved.optString("businessName", businessName)
                            ownerPhone = saved.optString("ownerPhone", ownerPhone)
                        }
                    }
                }
            }
            readNativeWebStorage(activity, "vl_native_settings_action_result") { raw ->
                if (raw.isNotBlank()) {
                    val result = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = result.optString("updatedAt", "")
                    if (token.isNotBlank() && token != lastNativeResultToken) {
                        lastNativeResultToken = token
                        val action = result.optString("action", "")
                        val payload = result.optJSONObject("payload") ?: JSONObject()
                        when (action) {
                            "settings:getFirebaseDiagnostics",
                            "settings:syncFirebaseNow",
                            "settings:getFirebaseSyncStatus" -> {
                                firebaseSyncBusy = false
                                firebaseSyncStatus = payload.optString("message", firebaseSyncStatus)
                            }
                            "settings:saveFirebaseConfig",
                            "settings:clearFirebaseConfig" -> {
                                firebaseConfigBusy = false
                                if (action == "settings:saveFirebaseConfig" || action == "settings:clearFirebaseConfig") {
                                    firebaseWebStatus = payload.optString("message", "Đã cập nhật cấu hình Firebase.")
                                }
                                updateFirebaseDiagnostics(payload)
                            }
                            "settings:saveServiceKeys" -> serviceKeyStatus = payload.optString("message", "Đã lưu khóa dịch vụ phụ trợ.")
                            "settings:restoreBackup" -> backupStatus = payload.optString("message", "Đã gửi yêu cầu khôi phục dữ liệu.")
                            "settings:saveInvoiceTemplate" -> saveMessage = payload.optString("message", "Đã lưu mẫu hóa đơn.")
                            "settings:scanWifiPrinters" -> {
                                val items = payload.optJSONArray("printers") ?: JSONArray()
                                val found = ArrayList<JSONObject>()
                                for (i in 0 until items.length()) {
                                    items.optJSONObject(i)?.let { found.add(JSONObject(it.toString())) }
                                }
                                wifiPrinterScanResults = found
                                printerStatus = payload.optString("error").ifBlank {
                                    if (found.isEmpty()) "Không tìm thấy máy in trong mạng hiện tại."
                                    else "Tìm thấy ${found.size} máy in Wi-Fi."
                                }
                            }
                            "settings:testWifiPrinter" -> {
                                printerStatus = if (payload.optBoolean("reachable", false)) {
                                    "Kết nối TCP máy in thành công."
                                } else payload.optString("error").ifBlank { "Không kết nối được máy in." }
                            }
                            "settings:saveWifiPrinter" -> printerStatus = payload.optString("message", "Đã lưu máy in mặc định.")
                            "settings:smartBackup" -> backupStatus = payload.optString("message", "Đã chạy sao lưu.")
                            "settings:shareNativeDbBackup" -> backupStatus = payload.optString("message", "Đã gửi yêu cầu sao lưu DB.")
                        }
                    }
                }
            }
            delay(700L)
        }
    }

    fun exportJsonBackup() {
        backupStatus = "Đang lấy dữ liệu từ kho ứng dụng và đối chiếu Room Native..."
        requestNativeBackupSnapshot(activity) { json ->
            if (json.isBlank()) {
                backupStatus = "Không lấy được dữ liệu từ kho ứng dụng."
            } else {
                val snapshot = try { JSONObject(json) } catch (failure: Exception) {
                    backupStatus = failure.message ?: "Snapshot sao lưu không hợp lệ."
                    return@requestNativeBackupSnapshot
                }
                backupExecutor.execute {
                    try {
                        val roomOrders = backupRepository.orders(uid)
                        val roomCustomers = backupRepository.customers(uid)
                        val roomInventory = backupRepository.inventory(uid)
                        backupMainHandler.post {
                            try {
                                fun toJsonArray(rows: List<JSONObject>): JSONArray {
                                    val array = JSONArray()
                                    rows.forEach { row -> array.put(JSONObject(row.toString())) }
                                    return array
                                }
                                snapshot.put("orders", toJsonArray(roomOrders))
                                snapshot.put("customers", toJsonArray(roomCustomers))
                                snapshot.put("inventory", toJsonArray(roomInventory))
                                pendingBackupJson = snapshot.toString()
                                createBackupLauncher.launch("vi-luong-backup-${java.time.LocalDate.now()}.json")
                                backupStatus = "Đã lấy dữ liệu đơn hàng, khách và kho từ Room Native."
                            } catch (failure: Exception) {
                                backupStatus = failure.message ?: "Không ghép được dữ liệu Room vào bản sao."
                            }
                        }
                    } catch (failure: Exception) {
                        backupMainHandler.post {
                            backupStatus = failure.message ?: "Không đọc được dữ liệu kinh doanh từ Room."
                        }
                    }
                }
            }
        }
    }

    fun saveServiceKeys() {
        val payload = JSONObject()
            .put("openWeather", openWeatherKey.trim())
            .put("youtube", youtubeKey.trim())
            .put("googleMaps", googleMapsKey.trim())
        sendSettingsAction("settings:saveServiceKeys", payload)
        serviceKeyStatus = "Đã gửi khóa dịch vụ phụ trợ vào bộ lưu trữ hiện tại."
    }

    fun saveWifiPrinter() {
        val ip = wifiPrinterIp.trim()
        if (ip.isBlank()) {
            printerStatus = "Nhập địa chỉ IP máy in trước khi lưu."
            return
        }
        val port = wifiPrinterPort.toIntOrNull()?.takeIf { it in 1..65535 } ?: 9100
        val payload = JSONObject()
            .put("name", wifiPrinterName.trim().ifBlank { "Máy in $ip" })
            .put("ip", ip)
            .put("port", port)
            .put("lastConnectedAt", java.time.Instant.now().toString())
        sendSettingsAction("settings:saveWifiPrinter", payload)
    }

    fun saveApiKeys() {
        val slots = JSONArray()
        apiSlots.take(7).forEachIndexed { index, slot ->
            val item = JSONObject(slot.raw.toString())
                .put("id", slot.id).put("slotIndex", index + 1)
                .put("provider", slot.provider).put("label", slot.label)
                .put("apiKey", slot.apiKey.trim()).put("model", slot.model)
                .put("priority", index + 1).put("enabled", slot.enabled)
                .put("status", if (slot.enabled) "active" else "disabled")
            if (slot.baseUrl.isNotBlank()) item.put("baseUrl", slot.baseUrl.trim()) else item.remove("baseUrl")
            slots.put(item)
        }
        val config = JSONObject().put("routingMode", apiRoutingMode).put("cooldownMinutes", 20).put("roundRobinCursor", 0).put("slots", slots)
        dispatchNativeWebEvent(activity, "vl-native-api-key-config-updated", config)
        apiSaveMessage = "Đã gửi cấu hình vào kho API Key bảo mật Android"
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 15.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(11.dp)) {
        GlassPanel {
            Text("Trung tâm cài đặt Native", color = TextPrimary, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Text("Tài khoản: ${uid.take(8)}…", color = TextMuted, fontSize = 10.sp)
            Text("Thay đổi được đồng bộ về cấu hình hiện tại của ứng dụng.", color = TextMuted, fontSize = 11.sp)
            Text(
                if (shopLat != null && shopLon != null) "Tọa độ gốc: %.5f, %.5f".format(shopLat, shopLon)
                else "Chưa có tọa độ GPS gốc cửa hàng.",
                color = TextMuted,
                fontSize = 10.sp
            )
            OutlinedButton(
                onClick = {
                    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    if (!fine && !coarse) {
                        shopGpsBusy = true
                        shopGpsStatus = "Đang xin quyền vị trí Android..."
                        shopGpsPermissionLauncher.launch(arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        ))
                    } else {
                        shopGpsBusy = true
                        shopGpsStatus = "Đang lấy GPS và xác định địa chỉ cửa hàng..."
                        dispatchNativeWebEvent(activity, "vl-native-settings-use-shop-gps", JSONObject())
                    }
                },
                enabled = !shopGpsBusy,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(if (shopGpsBusy) "Đang lấy vị trí..." else "Lấy GPS hiện tại làm cửa hàng")
            }
            if (shopGpsStatus.isNotBlank()) Text(shopGpsStatus, color = TextMuted, fontSize = 11.sp)
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Store, null, tint = GlassCyan)
                Text("CỬA HÀNG", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
            OutlinedTextField(businessName, { businessName = it }, label = { Text("Tên cửa hàng / thương hiệu") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(ownerName, { ownerName = it }, label = { Text("Tên chủ cửa hàng") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(ownerPhone, { ownerPhone = it }, label = { Text("Số điện thoại") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(shopAddress, { shopAddress = it }, label = { Text("Địa chỉ cửa hàng") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Button(onClick = {
                saveWebSettings(JSONObject().put("businessName", businessName.trim()).put("ownerName", ownerName.trim()).put("ownerPhone", ownerPhone.trim()).put("shopAddress", shopAddress.trim()))
            }, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Rounded.Save, null); Text("Lưu thông tin cửa hàng")
            }
            if (saveMessage.isNotBlank()) Text(saveMessage, color = GlassCyan, fontSize = 11.sp)
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Key, null, tint = NativeAssistantViolet)
                Text("AI & API KEY (${apiSlots.size}/7)", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
            Text("API Key được lưu qua bộ quản lý hiện có và đồng bộ vào Android Secure Vault.", color = TextMuted, fontSize = 11.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(apiRoutingMode == "priority", { apiRoutingMode = "priority" }, label = { Text("Ưu tiên") })
                FilterChip(apiRoutingMode == "round_robin", { apiRoutingMode = "round_robin" }, label = { Text("Luân phiên") })
            }
            apiSlots.forEachIndexed { index, slot ->
                var providerMenu by remember(slot.id) { mutableStateOf(false) }
                var showKey by remember(slot.id) { mutableStateOf(false) }
                Card(colors = CardDefaults.cardColors(containerColor = Color.White.copy(alpha = 0.72f)), shape = RoundedCornerShape(16.dp)) {
                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Khe API ${index + 1}", modifier = Modifier.weight(1f), color = TextPrimary, fontWeight = FontWeight.Bold)
                            Switch(slot.enabled, onCheckedChange = { enabled -> apiSlots = apiSlots.toMutableList().also { it[index] = slot.copy(enabled = enabled) } })
                            TextButton(onClick = { apiSlots = apiSlots.filterIndexed { i, _ -> i != index } }) {
                                Icon(Icons.Rounded.Delete, null, tint = Color(0xFFB3261E)); Text("Xóa")
                            }
                        }
                        OutlinedButton(onClick = { providerMenu = true }) { Text(nativeApiProviders[slot.provider]?.first ?: slot.provider) }
                        DropdownMenu(expanded = providerMenu, onDismissRequest = { providerMenu = false }) {
                            nativeApiProviders.forEach { (provider, preset) ->
                                DropdownMenuItem(text = { Text(preset.first) }, onClick = {
                                    apiSlots = apiSlots.toMutableList().also { it[index] = slot.copy(provider = provider, label = preset.first, model = preset.second) }
                                    providerMenu = false
                                })
                            }
                        }
                        OutlinedTextField(
                            slot.apiKey,
                            { value -> apiSlots = apiSlots.toMutableList().also { it[index] = slot.copy(apiKey = value) } },
                            label = { Text("API Key") }, modifier = Modifier.fillMaxWidth(), singleLine = true,
                            visualTransformation = if (showKey) VisualTransformation.None else PasswordVisualTransformation(),
                            trailingIcon = { IconButton(onClick = { showKey = !showKey }) { Icon(if (showKey) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility, null) } }
                        )
                        OutlinedTextField(
                            slot.model,
                            { value -> apiSlots = apiSlots.toMutableList().also { it[index] = slot.copy(model = value) } },
                            label = { Text("Model") }, modifier = Modifier.fillMaxWidth(), singleLine = true
                        )
                        if (slot.provider == "custom") {
                            OutlinedTextField(
                                slot.baseUrl,
                                { value -> apiSlots = apiSlots.toMutableList().also { it[index] = slot.copy(baseUrl = value) } },
                                label = { Text("API Base URL") }, modifier = Modifier.fillMaxWidth(), singleLine = true
                            )
                        }
                    }
                }
            }
            OutlinedButton(
                onClick = {
                    if (apiSlots.size < 7) {
                        val provider = "gemini"
                        apiSlots = apiSlots + NativeApiKeySlotUi(
                            "native-slot-${UUID.randomUUID()}", provider, nativeApiProviders.getValue(provider).first,
                            "", nativeApiProviders.getValue(provider).second, "", true, JSONObject()
                        )
                    }
                },
                enabled = apiSlots.size < 7, modifier = Modifier.fillMaxWidth()
            ) { Icon(Icons.Rounded.Add, null); Text("Thêm khe API") }
            Button(onClick = { saveApiKeys() }, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Rounded.Save, null); Text("Lưu API Key bảo mật")
            }
            if (apiSaveMessage.isNotBlank()) Text(apiSaveMessage, color = GlassCyan, fontSize = 11.sp)
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Key, null, tint = NativeAssistantViolet)
                Text("API KEY DỊCH VỤ BỔ TRỢ", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
            Text("Khóa phụ trợ cho thời tiết, YouTube và bản đồ. Không thay thế 7 khe API AI phía trên.", color = TextMuted, fontSize = 11.sp)
            OutlinedTextField(
                openWeatherKey, { openWeatherKey = it }, label = { Text("OpenWeatherMap API Key") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                visualTransformation = PasswordVisualTransformation()
            )
            OutlinedTextField(
                youtubeKey, { youtubeKey = it }, label = { Text("YouTube Data API v3 Key") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                visualTransformation = PasswordVisualTransformation()
            )
            OutlinedTextField(
                googleMapsKey, { googleMapsKey = it }, label = { Text("Google Maps Platform API Key") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                visualTransformation = PasswordVisualTransformation()
            )
            Button(onClick = { saveServiceKeys() }, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Rounded.Save, null); Text("Lưu khóa dịch vụ phụ trợ")
            }
            if (serviceKeyStatus.isNotBlank()) Text(serviceKeyStatus, color = GlassCyan, fontSize = 11.sp)
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Shield, null, tint = NativeAssistantViolet)
                Text("FIREBASE WEB & ANDROID", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
            Text("Nhập Firebase Web config dùng chung với React. Chẩn đoán Android chỉ hiển thị trạng thái cấu hình, không đưa API key vào log hoặc kết quả đồng bộ.", color = TextMuted, fontSize = 11.sp)
            OutlinedTextField(firebaseApiKey, { firebaseApiKey = it }, label = { Text("VITE_FIREBASE_API_KEY") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(firebaseAuthDomain, { firebaseAuthDomain = it }, label = { Text("VITE_FIREBASE_AUTH_DOMAIN") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(firebaseProjectId, { firebaseProjectId = it }, label = { Text("VITE_FIREBASE_PROJECT_ID") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(firebaseStorageBucket, { firebaseStorageBucket = it }, label = { Text("VITE_FIREBASE_STORAGE_BUCKET") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(firebaseMessagingSenderId, { firebaseMessagingSenderId = it }, label = { Text("VITE_FIREBASE_MESSAGING_SENDER_ID") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(firebaseAppId, { firebaseAppId = it }, label = { Text("VITE_FIREBASE_APP_ID") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Button(
                    onClick = {
                        firebaseConfigBusy = true
                        firebaseWebStatus = "Đang lưu và khởi tạo lại Firebase Web..."
                        sendSettingsAction(
                            "settings:saveFirebaseConfig",
                            JSONObject()
                                .put("apiKey", firebaseApiKey.trim())
                                .put("authDomain", firebaseAuthDomain.trim())
                                .put("projectId", firebaseProjectId.trim())
                                .put("storageBucket", firebaseStorageBucket.trim())
                                .put("messagingSenderId", firebaseMessagingSenderId.trim())
                                .put("appId", firebaseAppId.trim())
                        )
                    },
                    enabled = !firebaseConfigBusy,
                    modifier = Modifier.weight(1f)
                ) { Text("Lưu Firebase") }
                OutlinedButton(
                    onClick = {
                        firebaseConfigBusy = true
                        sendSettingsAction("settings:getFirebaseDiagnostics")
                    },
                    enabled = !firebaseConfigBusy,
                    modifier = Modifier.weight(1f)
                ) { Text("Kiểm tra") }
            }
            OutlinedButton(
                onClick = {
                    firebaseConfigBusy = true
                    sendSettingsAction("settings:clearFirebaseConfig")
                    firebaseApiKey = ""; firebaseAuthDomain = ""; firebaseProjectId = ""
                    firebaseStorageBucket = ""; firebaseMessagingSenderId = ""; firebaseAppId = ""
                },
                enabled = !firebaseConfigBusy,
                modifier = Modifier.fillMaxWidth()
            ) { Text("Xóa cấu hình Firebase lưu tay") }
            Text(firebaseWebStatus, color = TextMuted, fontSize = 11.sp)
            Text(firebaseNativeStatus, color = TextMuted, fontSize = 11.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(7.dp), modifier = Modifier.fillMaxWidth()) {
                Button(
                    onClick = {
                        firebaseSyncBusy = true
                        firebaseSyncStatus = "Đang đưa yêu cầu đồng bộ lên hàng đợi..."
                        sendSettingsAction("settings:syncFirebaseNow")
                    },
                    enabled = !firebaseSyncBusy,
                    modifier = Modifier.weight(1f)
                ) { Text("Đồng bộ ngay") }
                OutlinedButton(
                    onClick = { sendSettingsAction("settings:getFirebaseSyncStatus") },
                    enabled = !firebaseSyncBusy,
                    modifier = Modifier.weight(1f)
                ) { Text("Trạng thái") }
            }
            Text(firebaseSyncStatus, color = TextMuted, fontSize = 11.sp)
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("IN ẤN & MÁY IN", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.weight(1f))
                Text("20 mẫu", color = TextMuted, fontSize = 10.sp)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    onClick = { businessLogoPicker.launch("image/*") },
                    enabled = !invoiceAssetBusy,
                    modifier = Modifier.weight(1f)
                ) { Text(if (businessLogoUrl.isNotBlank()) "Đổi logo cửa hàng" else "Chọn logo cửa hàng") }
                OutlinedButton(
                    onClick = { signaturePicker.launch("image/*") },
                    enabled = !invoiceAssetBusy,
                    modifier = Modifier.weight(1f)
                ) { Text(if (signatureImageUrl.isNotBlank()) "Đổi chữ ký" else "Chọn chữ ký") }
            }
            Text(
                "Logo: " + (if (businessLogoUrl.isNotBlank()) "đã có" else "chưa có") +
                    " · Chữ ký: " + (if (signatureImageUrl.isNotBlank()) "đã có" else "chưa có"),
                color = TextMuted,
                fontSize = 10.sp
            )
            if (invoiceAssetStatus.isNotBlank()) Text(invoiceAssetStatus, color = TextMuted, fontSize = 11.sp)
            var templateExpanded by remember { mutableStateOf(false) }
            OutlinedButton(onClick = { templateExpanded = true }, modifier = Modifier.fillMaxWidth()) {
                Text(invoiceTemplates.firstOrNull { it.first == invoiceTemplateId }?.second ?: "Chọn mẫu hóa đơn")
            }
            DropdownMenu(expanded = templateExpanded, onDismissRequest = { templateExpanded = false }) {
                invoiceTemplates.forEach { (id, label) ->
                    DropdownMenuItem(
                        text = { Text(label) },
                        onClick = {
                            invoiceTemplateId = id
                            templateExpanded = false
                            saveWebSettings(JSONObject().put("defaultInvoiceTemplate", id))
                            sendSettingsAction("settings:saveInvoiceTemplate", JSONObject().put("templateId", id))
                        }
                    )
                }
            }
            Text("Máy in Wi-Fi / LAN (RAW TCP)", color = TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
            OutlinedTextField(wifiPrinterName, { wifiPrinterName = it }, label = { Text("Tên máy in") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(wifiPrinterIp, { wifiPrinterIp = it }, label = { Text("IP máy in") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(wifiPrinterPort, { wifiPrinterPort = it.filter(Char::isDigit) }, label = { Text("Cổng TCP (mặc định 9100)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                OutlinedButton(
                    onClick = { sendSettingsAction("settings:scanWifiPrinters") },
                    modifier = Modifier.weight(1f)
                ) { Text("Quét Wi-Fi") }
                OutlinedButton(
                    onClick = {
                        val port = wifiPrinterPort.toIntOrNull()?.takeIf { it in 1..65535 } ?: 9100
                        sendSettingsAction("settings:testWifiPrinter", JSONObject().put("ip", wifiPrinterIp.trim()).put("port", port))
                        printerStatus = "Đang kiểm tra kết nối..."
                    },
                    enabled = wifiPrinterIp.isNotBlank(),
                    modifier = Modifier.weight(1f)
                ) { Text("Kiểm tra") }
            }
            wifiPrinterScanResults.forEach { item ->
                TextButton(onClick = {
                    wifiPrinterName = item.optString("name", "")
                    wifiPrinterIp = item.optString("ip", "")
                    wifiPrinterPort = item.optInt("port", 9100).toString()
                }) {
                    Text("${item.optString("name")} · ${item.optString("ip")}:${item.optInt("port", 9100)}")
                }
            }
            Button(onClick = { saveWifiPrinter() }, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Rounded.Save, null); Text("Lưu máy in mặc định")
            }
            if (printerStatus.isNotBlank()) Text(printerStatus, color = TextMuted, fontSize = 11.sp)
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("SAO LƯU & KHÔI PHỤC", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Sao lưu tự động lúc 23:00", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Dùng bộ lập lịch chung hiện có của ứng dụng; có thể tắt bất cứ lúc nào.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = autoBackupEnabled,
                    onCheckedChange = { next ->
                        autoBackupEnabled = next
                        saveWebSettings(JSONObject().put("autoBackupEnabled", next))
                    }
                )
            }
            Text("Xuất/nhập bản sao JSON của dữ liệu ứng dụng; không đưa API Key vào tệp sao lưu.", color = TextMuted, fontSize = 11.sp)
            Text(
                if (googleEmail.isNotBlank()) "Google: $googleEmail"
                else "Google Drive: chưa có tài khoản được kết nối.",
                color = TextMuted,
                fontSize = 11.sp
            )
            OutlinedButton(
                onClick = {
                    googleAuthBusy = true
                    googleAuthStatus = "Đang mở đăng nhập Google..."
                    dispatchNativeWebEvent(activity, "vl-native-settings-google-connect", JSONObject())
                },
                enabled = !googleAuthBusy,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(if (googleAuthBusy) "Đang kết nối Google..." else "Kết nối Google Drive / Calendar")
            }
            if (googleAuthStatus.isNotBlank()) Text(googleAuthStatus, color = TextMuted, fontSize = 11.sp)
            OutlinedButton(
                onClick = {
                    driveBusy = true
                    driveStatus = "Đang tải danh sách bản sao Google Drive..."
                    dispatchNativeWebEvent(activity, "vl-native-settings-drive-action", JSONObject().put("action", "list"))
                },
                enabled = !driveBusy,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(if (driveBusy) "Đang tải Drive..." else "Tải danh sách bản sao Drive")
            }
            if (driveStatus.isNotBlank()) Text(driveStatus, color = TextMuted, fontSize = 11.sp)
            if (driveFiles.isNotEmpty()) {
                Text("Bản sao trên Drive (" + driveFiles.size + ")", color = TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                driveFiles.take(8).forEach { file ->
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).padding(vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(file.optString("name", "Bản sao lưu"), color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                            Text(file.optString("modifiedTime", "") + " · " + file.optString("size", ""), color = TextMuted, fontSize = 9.sp)
                        }
                        TextButton(
                            enabled = !driveBusy,
                            onClick = {
                                pendingDriveFile = JSONObject(file.toString())
                                pendingDriveAction = "restore"
                            }
                        ) { Text("Khôi phục") }
                        TextButton(
                            enabled = !driveBusy,
                            onClick = {
                                pendingDriveFile = JSONObject(file.toString())
                                pendingDriveAction = "delete"
                            }
                        ) { Text("Xóa", color = Color(0xFFB3261E)) }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                OutlinedButton(onClick = { exportJsonBackup() }, modifier = Modifier.weight(1f)) {
                    Icon(Icons.Rounded.Save, null); Text("Xuất JSON")
                }
                OutlinedButton(
                    onClick = { openBackupLauncher.launch(arrayOf("application/json", "text/json", "application/octet-stream")) },
                    modifier = Modifier.weight(1f)
                ) { Text("Nhập JSON") }
            }
            Button(
                onClick = { sendSettingsAction("settings:smartBackup"); backupStatus = "Đang sao lưu lên điện thoại và Google Drive..." },
                modifier = Modifier.fillMaxWidth()
            ) { Text("Sao lưu thông minh lên Google Drive") }
            OutlinedButton(
                onClick = { sendSettingsAction("settings:shareNativeDbBackup"); backupStatus = "Đang tạo bản sao DB Native..." },
                modifier = Modifier.fillMaxWidth()
            ) { Text("Chia sẻ bản sao DB Native trước di trú") }
            if (backupStatus.isNotBlank()) Text(backupStatus, color = GlassCyan, fontSize = 11.sp)
        }

        GlassPanel {
            Text("TỰ ĐỘNG HÓA & PHẢN HỒI", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Tự đồng bộ khách hàng vào Danh bạ", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Xin quyền Danh bạ trước khi bật; số đã tồn tại không tạo trùng.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = autoSyncCustomersToContacts,
                    enabled = !contactSyncBusy,
                    onCheckedChange = { next ->
                        contactSyncBusy = true
                        if (next && (
                            context.checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED ||
                            context.checkSelfPermission(Manifest.permission.WRITE_CONTACTS) != PackageManager.PERMISSION_GRANTED
                        )) {
                            contactSyncStatus = "Đang xin quyền Danh bạ Android..."
                            contactsPermissionLauncher.launch(
                                arrayOf(Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS)
                            )
                        } else {
                            contactSyncStatus = if (next) "Đang bật tự đồng bộ..." else "Đang tắt đồng bộ..."
                            dispatchNativeWebEvent(
                                activity,
                                "vl-native-settings-contact-sync-toggle",
                                JSONObject().put("enabled", next)
                            )
                        }
                    }
                )
            }
            if (contactSyncStatus.isNotBlank()) Text(contactSyncStatus, color = TextMuted, fontSize = 10.sp)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Nói khi bấm nút", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Bật/tắt phản hồi giọng nói cho các nút thao tác.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = buttonVoicePromptsEnabled,
                    onCheckedChange = { next ->
                        buttonVoicePromptsEnabled = next
                        saveWebSettings(JSONObject().put("actionVoiceFeedback", next).put("buttonVoicePromptsEnabled", next))
                    }
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Đọc lại đơn sau khi lưu", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Đọc thông tin đơn mới sau khi lưu thành công.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = readOrderBackAfterSave,
                    onCheckedChange = { next ->
                        readOrderBackAfterSave = next
                        saveWebSettings(JSONObject().put("readOrderBackAfterSave", next))
                    }
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Tự tạo đơn từ thông báo ngân hàng", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Chỉ kích hoạt luồng phân tích giao dịch đã có.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = autoOrderFromBankEnabled,
                    onCheckedChange = { next ->
                        autoOrderFromBankEnabled = next
                        saveWebSettings(JSONObject().put("autoOrderFromBankEnabled", next))
                    }
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Cảnh báo mưa bão", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Bật/tắt cảnh báo thời tiết hiện có.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = stormAlertsEnabled,
                    onCheckedChange = { next ->
                        stormAlertsEnabled = next
                        saveWebSettings(JSONObject().put("stormAlertEnabled", next).put("weatherAlertEnabled", next))
                    }
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Đồng bộ bảo hành lên Google Lịch", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Dùng OAuth và Calendar sync hiện có.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = calendarWarrantySync,
                    onCheckedChange = { next ->
                        calendarWarrantySync = next
                        saveWebSettings(JSONObject().put("calendarWarrantySync", next))
                    }
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Âm thanh ting khi nghe", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Âm báo đầu vào của dịch vụ giọng nói.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = tingSoundEnabled,
                    onCheckedChange = { next ->
                        tingSoundEnabled = next
                        saveWebSettings(JSONObject().put("tingSoundEnabled", next))
                    }
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Chia sẻ tốc độ đọc với thông báo", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Dùng chung tốc độ TTS của trợ lý và Notification Reader.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = shareSpeechRateWithNotifications,
                    onCheckedChange = { next ->
                        shareSpeechRateWithNotifications = next
                        saveWebSettings(JSONObject().put("shareSpeechRateWithNotifications", next))
                    }
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Ưu tiên gọi AI Online trước", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Tắt để dùng chế độ cân bằng Online và nội bộ.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(
                    checked = preferOnlineAi,
                    onCheckedChange = { next ->
                        preferOnlineAi = next
                        saveWebSettings(JSONObject().put("onlinePriorityMode", if (next) "prefer_online" else "auto").put("apiSaverMode", !next))
                    }
                )
            }
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.VolumeUp, null, tint = GlassCyan)
                Text("GIỌNG NÓI & MICRO", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text("Trợ lý AI", color = TextPrimary, fontWeight = FontWeight.SemiBold); Text("Bật / tắt khả năng xử lý của trợ lý", color = TextMuted, fontSize = 10.sp) }
                Switch(assistantEnabled, onCheckedChange = { next ->
                    assistantEnabled = next
                    saveWebSettings(JSONObject().put("assistantEnabled", next))
                    persistNativeVoiceConfig(master = next)
                })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text("Nghe câu gọi nền", color = TextPrimary, fontWeight = FontWeight.SemiBold); Text("Độc lập với chức năng đọc thông báo", color = TextMuted, fontSize = 10.sp) }
                Switch(wakeEnabled, onCheckedChange = { next ->
                    if (next && ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        wakeEnabled = true
                        micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    } else {
                        val ok = AiForegroundService.setBackgroundAssistantEnabled(context, next, "native_settings_toggle")
                        wakeEnabled = AiForegroundService.isBackgroundAssistantToggleActive()
                        saveWebSettings(JSONObject().put("backgroundAssistantEverywhere", next).put("wakeWordEnabled", next))
                        voiceStatus = if (ok) { if (next) "Đã bật nghe câu gọi nền" else "Đã tắt nghe câu gọi nền" } else "Không bật được dịch vụ nghe nền. Kiểm tra quyền Micro."
                    }
                })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text("Trợ lý trên màn hình khóa", color = TextPrimary); Text("Cho phép gọi trợ lý khi khóa màn hình", color = TextMuted, fontSize = 10.sp) }
                Switch(lockScreenEnabled, onCheckedChange = { next ->
                    lockScreenEnabled = next
                    saveWebSettings(JSONObject().put("lockScreenAssistantEnabled", next))
                    persistNativeVoiceConfig(lock = next)
                })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text("Tạm nghỉ khi để trong túi", color = TextPrimary); Text("Dùng cảm biến tiệm cận nếu thiết bị hỗ trợ", color = TextMuted, fontSize = 10.sp) }
                Switch(pocketEnabled, onCheckedChange = { next ->
                    pocketEnabled = next
                    saveWebSettings(JSONObject().put("pocketDetectionEnabled", next))
                    persistNativeVoiceConfig(pocket = next)
                })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text("Đọc câu trả lời bằng giọng nói", color = TextPrimary); Text("Phản hồi TTS của trợ lý", color = TextMuted, fontSize = 10.sp) }
                Switch(readAloud, onCheckedChange = { readAloud = it; saveWebSettings(JSONObject().put("assistantReadAloud", it)) })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text("Chống tự nghe tiếng loa", color = TextPrimary); Text("Giảm kích hoạt nhầm khi trợ lý đang nói", color = TextMuted, fontSize = 10.sp) }
                Switch(antiSelfAudio, onCheckedChange = { antiSelfAudio = it; saveWebSettings(JSONObject().put("antiSelfAudioEnabled", it)) })
            }
            OutlinedTextField(wakeWord, { wakeWord = it }, modifier = Modifier.fillMaxWidth(), label = { Text("Câu đánh thức") }, singleLine = true)
            OutlinedButton(onClick = {
                val clean = wakeWord.replace(Regex("\\s+"), " ").trim().ifBlank { "OK trợ lý" }
                wakeWord = clean
                persistNativeVoiceConfig(nextWakeWord = clean)
                saveWebSettings(JSONObject().put("customWakeWord", clean))
            }, modifier = Modifier.fillMaxWidth()) { Icon(Icons.Rounded.Save, null); Text("Lưu câu đánh thức") }
            Text("Ngưỡng lọc ồn: ${minNoiseDb.toInt()} dB", color = TextPrimary, fontSize = 12.sp)
            Slider(minNoiseDb, { minNoiseDb = it }, valueRange = 20f..75f, onValueChangeFinished = { persistNativeVoiceConfig(nextNoise = minNoiseDb.toInt()) })
            Text("Tăng độ nhạy: ${sensitivityBoost.toInt()}%", color = TextPrimary, fontSize = 12.sp)
            Slider(sensitivityBoost, { sensitivityBoost = it }, valueRange = -40f..80f, onValueChangeFinished = { persistNativeVoiceConfig(nextSensitivity = sensitivityBoost.toInt()) })
            Text("Âm lượng Trợ lý: ${(assistantVolume * 100).toInt()}%", color = TextPrimary, fontSize = 12.sp)
            Slider(assistantVolume, { assistantVolume = it; saveWebSettings(JSONObject().put("assistantVolume", it.toDouble())) }, valueRange = 0f..1f)
            Text("Âm lượng Media / Phát nhạc: ${mediaVolume.toInt()}%", color = TextPrimary, fontSize = 12.sp)
            Slider(
                value = mediaVolume,
                onValueChange = { next ->
                    mediaVolume = next
                    dispatchNativeWebEvent(activity, "vl-native-settings-media-volume", JSONObject().put("volume", next.toInt()))
                },
                valueRange = 0f..100f
            )
            Text("Tốc độ đọc: ${"%.2f".format(speechRate)}x", color = TextPrimary, fontSize = 12.sp)
            Slider(speechRate, { speechRate = it; saveWebSettings(JSONObject().put("speechRate", it.toDouble())) }, valueRange = 0.6f..1.6f)
            Text("Giọng đọc hệ thống Android", color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            OutlinedButton(
                onClick = {
                    ttsCatalogBusy = true
                    ttsCatalogStatus = "Đang quét engine và giọng đọc trên máy..."
                    dispatchNativeWebEvent(activity, "vl-native-settings-tts-catalog", JSONObject())
                },
                enabled = !ttsCatalogBusy,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(if (ttsCatalogBusy) "Đang quét..." else "Quét giọng đọc Android")
            }
            if (ttsEngines.isNotEmpty()) {
                Box {
                    OutlinedButton(onClick = { ttsEngineMenuExpanded = true }, modifier = Modifier.fillMaxWidth()) {
                        Text(ttsEngines.firstOrNull { it.optString("name") == nativeTtsEngine }?.optString("label")
                            ?: "Engine: " + nativeTtsEngine.ifBlank { "Mặc định hệ thống" })
                    }
                    DropdownMenu(expanded = ttsEngineMenuExpanded, onDismissRequest = { ttsEngineMenuExpanded = false }) {
                        DropdownMenuItem(
                            text = { Text("Mặc định hệ thống") },
                            onClick = { nativeTtsEngine = ""; ttsEngineMenuExpanded = false }
                        )
                        ttsEngines.forEach { engine ->
                            DropdownMenuItem(
                                text = { Text(engine.optString("label", engine.optString("name"))) },
                                onClick = {
                                    nativeTtsEngine = engine.optString("name")
                                    ttsEngineMenuExpanded = false
                                }
                            )
                        }
                    }
                }
            }
            if (ttsVoices.isNotEmpty()) {
                Box {
                    OutlinedButton(onClick = { ttsVoiceMenuExpanded = true }, modifier = Modifier.fillMaxWidth()) {
                        val selected = ttsVoices.firstOrNull { it.optString("name") == nativeTtsVoiceName }
                        Text(selected?.let { it.optString("name") + " · " + it.optString("locale") }
                            ?: "Giọng: mặc định hệ thống")
                    }
                    DropdownMenu(expanded = ttsVoiceMenuExpanded, onDismissRequest = { ttsVoiceMenuExpanded = false }) {
                        DropdownMenuItem(
                            text = { Text("Giọng mặc định hệ thống") },
                            onClick = { nativeTtsVoiceName = ""; ttsVoiceMenuExpanded = false }
                        )
                        ttsVoices.take(60).forEach { voice ->
                            DropdownMenuItem(
                                text = {
                                    Text(
                                        voice.optString("name") + " · " + voice.optString("locale") +
                                            if (voice.optBoolean("isVietnamese")) " · Tiếng Việt" else ""
                                    )
                                },
                                onClick = {
                                    nativeTtsVoiceName = voice.optString("name")
                                    ttsVoiceMenuExpanded = false
                                }
                            )
                        }
                    }
                }
            }
            OutlinedButton(
                onClick = {
                    saveWebSettings(
                        JSONObject()
                            .put("nativeTtsEngine", nativeTtsEngine)
                            .put("nativeTtsVoiceName", nativeTtsVoiceName)
                    )
                    dispatchNativeWebEvent(
                        activity,
                        "vl-native-settings-tts-apply",
                        JSONObject().put("engine", nativeTtsEngine).put("voiceName", nativeTtsVoiceName)
                    )
                    ttsCatalogStatus = "Đang áp dụng engine và giọng đọc..."
                    ttsCatalogBusy = true
                },
                enabled = !ttsCatalogBusy,
                modifier = Modifier.fillMaxWidth()
            ) { Text("Áp dụng giọng hệ thống") }
            if (ttsCatalogStatus.isNotBlank()) Text(ttsCatalogStatus, color = TextMuted, fontSize = 10.sp)
            Text("Kiểu giọng đọc", color = TextPrimary, fontSize = 12.sp)
            Box {
                OutlinedButton(onClick = { voicePersonaMenuExpanded = true }, modifier = Modifier.fillMaxWidth()) {
                    Text(selectedVoicePersonaLabel)
                }
                DropdownMenu(
                    expanded = voicePersonaMenuExpanded,
                    onDismissRequest = { voicePersonaMenuExpanded = false }
                ) {
                    voicePersonaOptions.forEach { option ->
                        DropdownMenuItem(
                            text = { Text(option.second) },
                            onClick = {
                                voicePersona = option.first
                                voicePitch = option.third
                                voicePersonaMenuExpanded = false
                                saveWebSettings(
                                    JSONObject()
                                        .put("voicePersona", voicePersona)
                                        .put("voicePitch", voicePitch.toDouble())
                                )
                            }
                        )
                    }
                }
            }
            Text("Cao độ giọng: ${"%.2f".format(voicePitch)}x", color = TextPrimary, fontSize = 12.sp)
            Slider(
                value = voicePitch,
                onValueChange = { voicePitch = it },
                valueRange = 0.6f..1.6f,
                onValueChangeFinished = {
                    saveWebSettings(JSONObject().put("voicePitch", voicePitch.toDouble()))
                }
            )
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.NotificationsActive, null, tint = GlassCyan)
                Text("ĐỌC THÔNG BÁO", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Đọc thông báo Zalo / ngân hàng", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Công tắc độc lập, không bật/tắt Micro trợ lý", color = TextMuted, fontSize = 10.sp)
                }
                Switch(readerEnabled, onCheckedChange = { next ->
                    NotificationReaderService.setReaderEnabled(context, next, "native_settings_toggle")
                    readerEnabled = NotificationReaderService.isReaderEnabled(context)
                    if (next && !NotificationReaderService.isNotificationAccessGranted(context)) {
                        notificationAccess = false
                        try { context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                        catch (_: Throwable) { voiceStatus = "Không mở được cài đặt quyền đọc thông báo" }
                    } else notificationAccess = NotificationReaderService.isNotificationAccessGranted(context)
                })
            }
            Text(
                if (notificationAccess) "Quyền đọc thông báo: Đã cấp" else "Quyền đọc thông báo: Chưa cấp",
                color = if (notificationAccess) GlassCyan else Color(0xFFB3261E), fontSize = 11.sp
            )
            OutlinedButton(
                onClick = { try { context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Throwable) { } },
                modifier = Modifier.fillMaxWidth()
            ) { Text("Mở quyền truy cập thông báo") }
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Shield, null, tint = NativeAssistantViolet)
                Text("HỆ THỐNG & CHẨN ĐOÁN", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
            Text("Micro: ${if (micGranted) "Đã cấp quyền" else "Chưa cấp quyền"}", color = if (micGranted) GlassCyan else Color(0xFFB3261E), fontSize = 11.sp)
            Text(voiceStatus, color = TextMuted, fontSize = 11.sp)
            OutlinedButton(onClick = { loadNativeSettings() }, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Rounded.Refresh, null); Text("Làm mới trạng thái")
            }
            OutlinedButton(
                onClick = {
                    try {
                        context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (_: Throwable) { }
                }, modifier = Modifier.fillMaxWidth()
            ) { Icon(Icons.Rounded.Settings, null); Text("Cài đặt quyền ứng dụng") }
            OutlinedButton(
                onClick = {
                    try { context.startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    catch (_: Throwable) { voiceStatus = "Mở Cài đặt Android để chọn trợ lý mặc định" }
                }, modifier = Modifier.fillMaxWidth()
            ) { Icon(Icons.Rounded.Lock, null); Text("Ứng dụng trợ lý mặc định") }
            Text(
                "Quyền bong bóng nổi: ${if (FloatingBubbleService.canDrawOverlaySafely(context)) "Đã cấp" else "Chưa cấp"}",
                color = if (FloatingBubbleService.canDrawOverlaySafely(context)) GlassCyan else Color(0xFFB3261E),
                fontSize = 11.sp
            )
            OutlinedButton(
                onClick = {
                    try {
                        context.startActivity(
                            Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                    } catch (_: Throwable) {
                        voiceStatus = "Không mở được cài đặt bong bóng nổi. Hãy vào Quyền đặc biệt của ứng dụng."
                    }
                },
                modifier = Modifier.fillMaxWidth()
            ) { Icon(Icons.Rounded.Visibility, null); Text("Cấp quyền hiển thị trên ứng dụng khác") }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.BatteryChargingFull, null, tint = GlassCyan)
                Text("HONOR / MagicOS: cho phép tự khởi chạy và chạy nền trong Quản lý pin.", color = TextMuted, fontSize = 11.sp)
            }
            OutlinedButton(
                onClick = {
                    try {
                        context.startActivity(
                            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                    } catch (_: Throwable) {
                        try {
                            context.startActivity(
                                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            )
                        } catch (exception: Throwable) {
                            voiceStatus = exception.message ?: "Không mở được cài đặt pin Android."
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Rounded.BatteryChargingFull, null)
                Text("Mở cài đặt tối ưu pin")
            }
        }
    }
    pendingDriveFile?.let { file ->
        val isRestore = pendingDriveAction == "restore"
        AlertDialog(
            onDismissRequest = {
                if (!driveBusy) {
                    pendingDriveFile = null
                    pendingDriveAction = ""
                }
            },
            title = { Text(if (isRestore) "Khôi phục bản sao Drive?" else "Xóa bản sao Drive?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(file.optString("name", "Bản sao lưu"), color = TextPrimary, fontWeight = FontWeight.Bold)
                    Text(
                        if (isRestore) "Dữ liệu trong bản sao sẽ được khôi phục vào Room Native trước khi cập nhật giao diện. Kiểm tra kỹ bản sao trước khi xác nhận."
                        else "File này sẽ bị xóa khỏi Google Drive. Dữ liệu trên điện thoại không bị xóa.",
                        color = TextMuted,
                        fontSize = 12.sp
                    )
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !driveBusy,
                    onClick = {
                        val action = if (isRestore) "restore" else "delete"
                        val fileId = file.optString("id")
                        if (fileId.isNotBlank()) {
                            driveBusy = true
                            driveStatus = if (isRestore) "Đang tải và khôi phục bản sao..." else "Đang xóa bản sao..."
                            dispatchNativeWebEvent(
                                activity,
                                "vl-native-settings-drive-action",
                                JSONObject().put("action", action).put("fileId", fileId)
                            )
                        }
                        pendingDriveFile = null
                        pendingDriveAction = ""
                    }
                ) { Text(if (isRestore) "Xác nhận khôi phục" else "Xác nhận xóa") }
            },
            dismissButton = {
                TextButton(
                    enabled = !driveBusy,
                    onClick = {
                        pendingDriveFile = null
                        pendingDriveAction = ""
                    }
                ) { Text("Hủy") }
            }
        )
    }

    pendingRestoreJson?.let { snapshot ->
        AlertDialog(
            onDismissRequest = { pendingRestoreJson = null },
            title = { Text("Xác nhận khôi phục dữ liệu?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Tệp sẽ thay thế các danh sách có trong bản sao. Dữ liệu bị thay thế sẽ không tự khôi phục được.")
                    Text("Đơn hàng: ${snapshot.optJSONArray("orders")?.length() ?: "Không có"}", color = TextMuted, fontSize = 12.sp)
                    Text("Khách hàng: ${snapshot.optJSONArray("customers")?.length() ?: "Không có"}", color = TextMuted, fontSize = 12.sp)
                    Text("Kho hàng: ${snapshot.optJSONArray("inventory")?.length() ?: "Không có"}", color = TextMuted, fontSize = 12.sp)
                    Text("API Key không được nhập từ tệp JSON này.", color = TextMuted, fontSize = 11.sp)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val restoreSnapshot = JSONObject(snapshot.toString())
                    pendingRestoreJson = null
                    dispatchNativeWebEvent(
                        activity,
                        "vl-native-shell-action",
                        JSONObject().put("action", "settings:restoreBackup").put("payload", restoreSnapshot)
                    )
                    backupStatus = "Đã gửi yêu cầu khôi phục. Đang xác minh Room Native..."
                }) { Text("Khôi phục", color = Color(0xFFB3261E)) }
            },
            dismissButton = {
                TextButton(onClick = { pendingRestoreJson = null }) { Text("Hủy") }
            }
        )
    }
}
