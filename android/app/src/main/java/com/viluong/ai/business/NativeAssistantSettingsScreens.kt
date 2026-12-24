package com.viluong.ai.business

import android.Manifest
import android.content.Intent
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.util.UUID

private val NativeAssistantViolet = Color(0xFF8B55E8)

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

internal fun readNativeWebStorage(activity: MainActivity?, key: String, callback: (String) -> Unit) {
    if (activity == null || activity.isFinishing || activity.isDestroyed) { callback(""); return }
    val webView = activity.getBridge()?.getWebView()
    if (webView == null) { callback(""); return }
    val script = "(function(){try{return localStorage.getItem(" + JSONObject.quote(key) + ")||'';}catch(e){return '';}})()"
    activity.runOnUiThread {
        try {
            webView.evaluateJavascript(script) { encoded ->
                val value = try { JSONTokener(encoded ?: "\"\"").nextValue() as? String ?: "" }
                catch (_: Throwable) { "" }
                callback(value)
            }
        } catch (_: Throwable) { callback("") }
    }
}

internal fun dispatchNativeWebEvent(activity: MainActivity?, eventName: String, detail: JSONObject) {
    if (activity == null || activity.isFinishing || activity.isDestroyed) return
    val webView = activity.getBridge()?.getWebView() ?: return
    val script = "window.dispatchEvent(new CustomEvent(" + JSONObject.quote(eventName) +
        ",{detail:" + detail.toString() + "}));"
    activity.runOnUiThread { try { webView.evaluateJavascript(script, null) } catch (_: Throwable) { } }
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
internal fun NativeAssistantScreen(uid: String) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val activity = context as? MainActivity
    val handler = remember { Handler(Looper.getMainLooper()) }
    val coordinator = remember(context) { AudioCoordinator.getInstance(context) }
    var messages by remember { mutableStateOf(emptyList<NativeAssistantMessage>()) }
    var input by rememberSaveable { mutableStateOf("") }
    var listening by remember { mutableStateOf(false) }
    var partialText by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("Trợ lý AI sẵn sàng") }
    var pendingBaseline by remember { mutableStateOf(-1) }
    val listState = rememberLazyListState()

    LaunchedEffect(activity, uid) {
        while (true) {
            readNativeWebStorage(activity, "vl_chat_messages") { raw ->
                val next = parseNativeChatMessages(raw)
                if (next != messages) messages = next
            }
            delay(900L)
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

    fun sendCommand(raw: String) {
        val command = raw.trim()
        if (command.isEmpty() || busy) return
        pendingBaseline = messages.size
        busy = true
        status = "Đang xử lý câu hỏi..."
        input = ""
        val delivered = ViLuongBridgePlugin.emitNativeVoiceCommand(0L, command, false, "native_shell")
        if (!delivered) status = "Đã xếp lệnh chờ đồng bộ với Trợ lý AI"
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
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            OutlinedTextField(
                value = input, onValueChange = { input = it }, modifier = Modifier.weight(1f),
                placeholder = { Text("Nhập câu hỏi hoặc lệnh...") }, maxLines = 3
            )
            Button(
                onClick = { sendCommand(input) }, enabled = input.isNotBlank() && !busy,
                modifier = Modifier.size(52.dp), contentPadding = PaddingValues(0.dp)
            ) { Icon(Icons.Rounded.Send, contentDescription = "Gửi") }
        }
    }
}

@Composable
internal fun NativeSettingsScreen(uid: String) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val activity = context as? MainActivity
    var businessName by remember { mutableStateOf("") }
    var ownerName by remember { mutableStateOf("") }
    var ownerPhone by remember { mutableStateOf("") }
    var shopAddress by remember { mutableStateOf("") }
    var assistantEnabled by remember { mutableStateOf(true) }
    var wakeEnabled by remember { mutableStateOf(true) }
    var lockScreenEnabled by remember { mutableStateOf(true) }
    var pocketEnabled by remember { mutableStateOf(false) }
    var readerEnabled by remember { mutableStateOf(true) }
    var readAloud by remember { mutableStateOf(true) }
    var antiSelfAudio by remember { mutableStateOf(true) }
    var assistantVolume by remember { mutableStateOf(0.9f) }
    var speechRate by remember { mutableStateOf(1f) }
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

    fun saveWebSettings(patch: JSONObject) {
        dispatchNativeWebEvent(activity, "vl-native-settings-updated", patch)
        saveMessage = "Đã lưu cài đặt"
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
            assistantEnabled = saved.optBoolean("assistantEnabled", assistantEnabled)
            wakeEnabled = saved.optBoolean("backgroundAssistantEverywhere", saved.optBoolean("wakeWordEnabled", wakeEnabled))
            lockScreenEnabled = saved.optBoolean("lockScreenAssistantEnabled", lockScreenEnabled)
            pocketEnabled = saved.optBoolean("pocketDetectionEnabled", pocketEnabled)
            readAloud = saved.optBoolean("assistantReadAloud", true)
            antiSelfAudio = saved.optBoolean("antiSelfAudioEnabled", true)
            assistantVolume = saved.optDouble("assistantVolume", 0.9).toFloat().coerceIn(0f, 1f)
            speechRate = saved.optDouble("speechRate", 1.0).toFloat().coerceIn(0.6f, 1.6f)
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
            Text("Tốc độ đọc: ${"%.2f".format(speechRate)}x", color = TextPrimary, fontSize = 12.sp)
            Slider(speechRate, { speechRate = it; saveWebSettings(JSONObject().put("speechRate", it.toDouble())) }, valueRange = 0.6f..1.6f)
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
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.BatteryChargingFull, null, tint = GlassCyan)
                Text("HONOR / MagicOS: cho phép tự khởi chạy và chạy nền trong Quản lý pin.", color = TextMuted, fontSize = 11.sp)
            }
        }
    }
}
