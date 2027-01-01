package com.viluong.ai.business

import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

private data class NativeHistoryRow(
    val id: String,
    val heading: String,
    val subheading: String,
    val message: String,
    val timestamp: Long,
    val raw: JSONObject
)

private fun nativeHistoryMoneyText(value: Double): String = NativeMoneyFormatter.formatVnd(value)

private val nativeHistoryGroups = listOf(
    "bank_transfer" to "Ngân hàng & chuyển khoản",
    "deposit_debt" to "Đặt cọc & công nợ",
    "customer_inquiry" to "Khách hỏi mua & báo giá",
    "delivery_warranty" to "Giao máy & bảo hành"
)

@Composable
internal fun NativeHistoryScreen(
    uid: String,
    onOpenNotificationsTab: () -> Unit,
    onCreateOrderFromSuggestion: (JSONObject) -> Unit
) {
    val context = LocalContext.current
    val activity = context as? MainActivity
    val executor = remember { NativeSalesRepository.sharedExecutor() }
    val main = remember { Handler(Looper.getMainLooper()) }
    var logs by remember { mutableStateOf(emptyList<NativeHistoryRow>()) }
    var suggestions by remember { mutableStateOf(emptyList<NativeHistoryRow>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var historyWriteError by remember { mutableStateOf("") }
    var missingSnapshot by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var showAllSuggestions by remember { mutableStateOf(false) }
    var confirmClearLogs by remember { mutableStateOf(false) }
    var confirmClearSuggestions by remember { mutableStateOf(false) }
    var selectedSuggestionDetail by remember { mutableStateOf<NativeHistoryRow?>(null) }
    var proactiveEnabled by remember { mutableStateOf(true) }
    var proactiveVoiceEnabled by remember { mutableStateOf(true) }
    var quietHoursEnabled by remember { mutableStateOf(false) }
    var quietStartHour by remember { mutableStateOf(22f) }
    var quietEndHour by remember { mutableStateOf(7f) }
    var retentionMonths by remember { mutableStateOf(3) }
    var groupToggles by remember {
        mutableStateOf(
            mapOf(
                "bank_transfer" to true,
                "deposit_debt" to true,
                "customer_inquiry" to true,
                "delivery_warranty" to true
            )
        )
    }

    fun updateSettings(patch: JSONObject) {
        dispatchNativeWebEvent(activity, "vl-native-settings-updated", patch)
    }

    fun sendHistoryAction(action: String, payload: JSONObject? = null) {
        val detail = JSONObject().put("action", action)
        if (payload != null) detail.put("payload", payload)
        dispatchNativeWebEvent(activity, "vl-native-shell-action", detail)
    }

    fun persistHistoryRows(recordKey: String, rows: List<NativeHistoryRow>) {
        if (uid.isBlank()) {
            historyWriteError = "Không xác định được tài khoản để lưu lịch sử."
            return
        }
        val snapshot = JSONArray()
        rows.forEach { snapshot.put(JSONObject(it.raw.toString())) }
        executor.execute {
            try {
                val database = NativeBusinessDatabase.getInstance(context)
                val encrypted = NativePayloadCipher.encryptForStore(
                    snapshot.toString(),
                    !database.hasEncryptedPayloadRows()
                )
                val record = NativeRecordEntity().apply {
                    this.uid = uid
                    this.recordKey = recordKey
                    this.payloadJson = ""
                    this.payloadIv = encrypted[0]
                    this.payloadCiphertext = encrypted[1]
                    this.updatedAt = System.currentTimeMillis()
                }
                val dao = database.migrationDao()
                database.runInTransaction { dao.insertRecords(listOf(record)) }
                // Enqueue only after the encrypted Room transaction commits, so Drive never
                // captures a pre-commit snapshot or backs up a rolled-back History change.
                NativeDriveSyncScheduler.requestSync(context.applicationContext)
                main.post { historyWriteError = "" }
            } catch (failure: Exception) {
                main.post {
                    historyWriteError = failure.message ?: "Không thể lưu thay đổi lịch sử vào Room Native."
                }
            }
        }
    }

    fun updateSuggestionStatus(suggestionId: String, status: String, deferReason: String? = null) {
        if (suggestionId.isBlank()) return
        val updatedSuggestions = suggestions.map { row ->
            if (row.id != suggestionId) row
            else {
                val updatedRaw = JSONObject(row.raw.toString()).put("status", status)
                if (!deferReason.isNullOrBlank()) updatedRaw.put("deferReason", deferReason)
                row.copy(subheading = status, raw = updatedRaw)
            }
        }
        suggestions = updatedSuggestions
        persistHistoryRows("vl_proactive_notifs_v1", updatedSuggestions)
    }

    fun openNativeOrderFromSuggestion(row: NativeHistoryRow) {
        sendHistoryAction("history:markSuggestionOrdered", JSONObject().put("id", row.id))
        updateSuggestionStatus(row.id, "ordered")
        onCreateOrderFromSuggestion(JSONObject(row.raw.toString()))
    }

    fun historyGroupLabel(group: String): String = when (group) {
        "bank_transfer" -> "Ngân hàng & chuyển khoản"
        "deposit_debt" -> "Đặt cọc & công nợ"
        "customer_inquiry" -> "Khách hỏi mua & báo giá"
        "delivery_warranty" -> "Giao máy & bảo hành"
        else -> "Thông báo"
    }

    fun loadHistory() {
        loading = true
        error = ""
        executor.execute {
            try {
                val dao = NativeBusinessDatabase.getInstance(context).migrationDao()
                fun readArray(key: String): JSONArray {
                    val row = dao.getRecordByKey(uid, key) ?: return JSONArray()
                    val raw = if (row.payloadIv.isNullOrEmpty()) row.payloadJson
                        else NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext)
                    return JSONArray(raw.ifBlank { "[]" })
                }
                val logArray = readArray("vl_notification_logs")
                val suggestionArray = readArray("vl_proactive_notifs_v1")
                val parsedLogs = ArrayList<NativeHistoryRow>(logArray.length())
                for (index in 0 until logArray.length()) {
                    val item = logArray.optJSONObject(index) ?: continue
                    val timestamp = item.optLong("timestampMs", 0L).takeIf { it > 0L }
                        ?: runCatching { java.time.Instant.parse(item.optString("time", "")).toEpochMilli() }.getOrDefault(0L)
                    parsedLogs.add(
                        NativeHistoryRow(
                            id = item.optString("id").trim().ifBlank { "log-$index-$timestamp" },
                            heading = item.optString("appName", "Thông báo"),
                            subheading = item.optString("sender", item.optString("packageName", "")),
                            message = item.optString("content", item.optString("message", item.optString("logLine", ""))),
                            timestamp = timestamp,
                            raw = JSONObject(item.toString())
                        )
                    )
                }
                val parsedSuggestions = ArrayList<NativeHistoryRow>(suggestionArray.length())
                for (index in 0 until suggestionArray.length()) {
                    val item = suggestionArray.optJSONObject(index) ?: continue
                    parsedSuggestions.add(
                        NativeHistoryRow(
                            id = item.optString("id").trim().ifBlank { "suggestion-$index" },
                            heading = item.optString("shortSummary", item.optString("appName", "Gợi ý trợ lý")),
                            subheading = item.optString("status", "pending"),
                            message = item.optString("rawMessage", item.optString("speechPrompt", "")),
                            timestamp = item.optLong("timestampMs", 0L),
                            raw = JSONObject(item.toString())
                        )
                    )
                }
                val snapshotMissing = dao.getRecordByKey(uid, "vl_notification_logs") == null &&
                    dao.getRecordByKey(uid, "vl_proactive_notifs_v1") == null
                main.post {
                    logs = parsedLogs.sortedByDescending { it.timestamp }
                    suggestions = parsedSuggestions.sortedByDescending { it.timestamp }
                    missingSnapshot = snapshotMissing
                    historyWriteError = ""
                    loading = false
                }
            } catch (failure: Exception) {
                main.post {
                    error = failure.message ?: "Không đọc được dữ liệu lịch sử Native."
                    loading = false
                }
            }
        }
    }

    LaunchedEffect(uid) {
        loadHistory()
        readNativeWebStorage(activity, "vl_settings") { raw ->
            val saved = runCatching { JSONObject(raw.ifBlank { "{}" }) }.getOrDefault(JSONObject())
            proactiveEnabled = saved.optBoolean("proactiveNotifAssistantEnabled", true)
            proactiveVoiceEnabled = saved.optBoolean("proactiveNotifVoiceEnabled", true)
            quietHoursEnabled = saved.optBoolean("proactiveQuietHoursEnabled", false)
            quietStartHour = saved.optInt("proactiveQuietStartHour", 22).toFloat().coerceIn(0f, 23f)
            quietEndHour = saved.optInt("proactiveQuietEndHour", 7).toFloat().coerceIn(0f, 23f)
            retentionMonths = saved.optInt("historyRetentionMonths", 3).let { if (it in listOf(1, 2, 3, 6, 12)) it else 3 }
            val groups = saved.optJSONObject("proactiveNotifGroups")
            groupToggles = groupToggles.mapValues { (key, default) -> groups?.optBoolean(key, default) ?: default }
        }
    }

    val filteredLogs = logs.filter { row ->
        val term = query.trim()
        term.isBlank() || row.heading.contains(term, true) ||
            row.subheading.contains(term, true) || row.message.contains(term, true)
    }
    val visibleSuggestions = suggestions.filter { row ->
        (showAllSuggestions || row.subheading == "pending" || row.subheading == "deferred") &&
            (query.isBlank() || row.heading.contains(query, true) || row.message.contains(query, true) || row.subheading.contains(query, true))
    }

    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Lịch sử", color = TextPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            OutlinedButton(onClick = { loadHistory() }) {
                androidx.compose.material3.Icon(Icons.Rounded.Refresh, null)
                Text("Tải lại")
            }
        }
        OutlinedTextField(
            value = query, onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Tìm ứng dụng, người gửi, nội dung...") },
            singleLine = true
        )
        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(bottom = 18.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (historyWriteError.isNotBlank()) {
                item(key = "history-write-error") {
                    GlassPanel {
                        Text("Chưa lưu được thay đổi lịch sử vào Room Native", color = Color(0xFFB3261E), fontWeight = FontWeight.Bold)
                        Text(historyWriteError, color = TextMuted, fontSize = 11.sp)
                        TextButton(onClick = { loadHistory() }) { Text("Tải lại dữ liệu đã lưu") }
                    }
                }
            }
            item(key = "history-proactive-settings") {
                GlassPanel {
                    Text("TRỢ LÝ CHỦ ĐỘNG", color = GlassCyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Phân tích thông báo", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                            Text("Nhận diện chuyển khoản, đặt cọc, hỏi mua và giao máy", color = TextMuted, fontSize = 10.sp)
                        }
                        Switch(proactiveEnabled, onCheckedChange = {
                            proactiveEnabled = it
                            updateSettings(JSONObject().put("proactiveNotifAssistantEnabled", it))
                        })
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Đọc gợi ý bằng giọng nói", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                            Text("Độc lập với chức năng đọc thông báo", color = TextMuted, fontSize = 10.sp)
                        }
                        Switch(proactiveVoiceEnabled, onCheckedChange = {
                            proactiveVoiceEnabled = it
                            updateSettings(JSONObject().put("proactiveNotifVoiceEnabled", it))
                        })
                    }
                    nativeHistoryGroups.forEach { (key, label) ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(label, color = TextPrimary, fontSize = 11.sp, modifier = Modifier.weight(1f))
                            Switch(groupToggles[key] ?: true, onCheckedChange = { enabled ->
                                groupToggles = groupToggles + (key to enabled)
                                val json = JSONObject()
                                groupToggles.forEach { (name, value) -> json.put(name, value) }
                                updateSettings(JSONObject().put("proactiveNotifGroups", json))
                            })
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Giờ yên lặng", color = TextPrimary, modifier = Modifier.weight(1f))
                        Switch(quietHoursEnabled, onCheckedChange = {
                            quietHoursEnabled = it
                            updateSettings(JSONObject().put("proactiveQuietHoursEnabled", it))
                        })
                    }
                    if (quietHoursEnabled) {
                        Text("Bắt đầu: ${quietStartHour.toInt()}:00", color = TextMuted, fontSize = 11.sp)
                        Slider(quietStartHour, {
                            quietStartHour = it
                            updateSettings(JSONObject().put("proactiveQuietStartHour", it.toInt()))
                        }, valueRange = 0f..23f, steps = 22)
                        Text("Kết thúc: ${quietEndHour.toInt()}:00", color = TextMuted, fontSize = 11.sp)
                        Slider(quietEndHour, {
                            quietEndHour = it
                            updateSettings(JSONObject().put("proactiveQuietEndHour", it.toInt()))
                        }, valueRange = 0f..23f, steps = 22)
                    }
                    Text("Lưu lịch sử: $retentionMonths tháng", color = TextPrimary, fontSize = 11.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        listOf(1, 2, 3, 6, 12).forEach { months ->
                            FilterChip(
                                selected = retentionMonths == months,
                                onClick = {
                                    retentionMonths = months
                                    updateSettings(JSONObject().put("historyRetentionMonths", months))
                                },
                                label = { Text("$months") }
                            )
                        }
                    }
                }
            }
            if (loading) {
                item(key = "history-loading") { GlassPanel { Text("Đang đọc lịch sử từ Room Native...", color = TextMuted, fontSize = 12.sp) } }
            } else if (error.isNotBlank()) {
                item(key = "history-error") {
                    GlassPanel {
                        Text("Không thể đọc lịch sử Native", color = Color(0xFFB3261E), fontWeight = FontWeight.Bold)
                        Text(error, color = TextMuted, fontSize = 12.sp)
                        Text("Dữ liệu gốc không bị thay đổi.", color = TextMuted, fontSize = 11.sp)
                    }
                }
            } else {
                if (missingSnapshot) {
                    item(key = "missing-snapshot") {
                        GlassPanel {
                            Text("Chưa có bản sao lịch sử trong Room Native.", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                            Text("Chưa có dữ liệu lịch sử được chuyển đổi. Dữ liệu cũ vẫn được giữ nguyên.", color = TextMuted, fontSize = 11.sp)
                        }
                    }
                }
                item(key = "suggestions-title") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Gợi ý chủ động (${suggestions.size})", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            Text("Đang chờ: ${suggestions.count { it.subheading == "pending" || it.subheading == "deferred" }}", color = TextMuted, fontSize = 10.sp)
                        }
                        FilterChip(showAllSuggestions, { showAllSuggestions = !showAllSuggestions }, label = { Text(if (showAllSuggestions) "Tất cả" else "Đang chờ") })
                        TextButton(onClick = { confirmClearSuggestions = true }, enabled = suggestions.isNotEmpty()) { Text("Dọn") }
                    }
                }
                if (visibleSuggestions.isEmpty()) {
                    item(key = "suggestions-empty") { Text("Không có gợi ý phù hợp.", color = TextMuted, fontSize = 11.sp) }
                } else {
                    itemsIndexed(visibleSuggestions, key = { index, row -> "suggestion-${row.id}-$index" }) { _, row ->
                        val group = row.raw.optString("group", "customer_inquiry")
                        val extracted = row.raw.optJSONObject("extracted") ?: JSONObject()
                        val timeLabel = if (row.timestamp > 0L) {
                            android.text.format.DateFormat.format("dd/MM/yyyy HH:mm", row.timestamp).toString()
                        } else ""
                        GlassPanel {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(row.raw.optString("appName", "Thông báo") + " · " + historyGroupLabel(group), color = GlassCyan, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                    Text(row.heading, color = TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                    if (row.raw.optString("sender").isNotBlank()) Text(row.raw.optString("sender"), color = TextMuted, fontSize = 10.sp)
                                    if (timeLabel.isNotBlank()) Text(timeLabel, color = TextMuted, fontSize = 10.sp)
                                }
                                Text("Trạng thái: ${row.subheading}", color = TextMuted, fontSize = 10.sp)
                            }
                            if (row.message.isNotBlank()) Text(row.message, color = TextMuted, fontSize = 11.sp)
                            val customerName = extracted.optString("customerName")
                            val phone = extracted.optString("phone")
                            val productName = extracted.optString("productName")
                            val amount = extracted.optDouble("amount", 0.0)
                            if (customerName.isNotBlank() || phone.isNotBlank() || productName.isNotBlank() || amount > 0.0) {
                                Text(
                                    listOfNotNull(
                                        customerName.takeIf { it.isNotBlank() }?.let { "Khách: $it" },
                                        phone.takeIf { it.isNotBlank() }?.let { "SĐT: $it" },
                                        productName.takeIf { it.isNotBlank() }?.let { "Máy: $it" },
                                        amount.takeIf { it > 0.0 }?.let { "Số tiền: " + nativeHistoryMoneyText(it) }
                                    ).joinToString(" · "),
                                    color = TextMuted,
                                    fontSize = 10.sp
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                TextButton(onClick = { sendHistoryAction("history:replaySuggestion", row.raw) }) { Text("Nghe câu hỏi") }
                                if (group == "bank_transfer" || group == "deposit_debt") {
                                    TextButton(onClick = { openNativeOrderFromSuggestion(row) }) { Text("Tạo đơn") }
                                }
                                TextButton(onClick = {
                                    sendHistoryAction("history:saveReminderFromSuggestion", row.raw)
                                    updateSuggestionStatus(row.id, "reminded")
                                }) { Text("Lưu khách & nhắc") }
                                TextButton(onClick = { selectedSuggestionDetail = row }) { Text("Xem gốc") }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                if (row.subheading != "deferred" && row.subheading != "replied" && group == "unanswered_message") {
                                    TextButton(onClick = {
                                        sendHistoryAction("history:deferSuggestion", JSONObject().put("id", row.id))
                                        updateSuggestionStatus(row.id, "deferred", "Người dùng chọn chờ xử lý; tiếp tục nhắc mỗi 15 phút")
                                    }) { Text("Chờ xử lý") }
                                }
                                if (group == "unanswered_message" && row.subheading != "replied") {
                                    TextButton(onClick = {
                                        sendHistoryAction("history:markSuggestionReplied", JSONObject().put("id", row.id))
                                        updateSuggestionStatus(row.id, "replied", "Người dùng xác nhận đã xử lý")
                                    }) { Text("Đã xử lý", color = Color(0xFF16834A)) }
                                }
                                if (row.subheading != "dismissed") {
                                    TextButton(onClick = {
                                        sendHistoryAction("history:dismissSuggestion", JSONObject().put("id", row.id))
                                        updateSuggestionStatus(row.id, "dismissed")
                                    }) { Text("Bỏ qua", color = Color(0xFFB3261E)) }
                                }
                            }
                        }
                    }
                }
                item(key = "logs-title") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Nhật ký thông báo (${logs.size})", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            Text("Đang hiển thị ${filteredLogs.size} bản ghi", color = TextMuted, fontSize = 10.sp)
                        }
                        TextButton(onClick = onOpenNotificationsTab) {
                            androidx.compose.material3.Icon(Icons.Rounded.NotificationsActive, null)
                            Text("Thông báo")
                        }
                        TextButton(onClick = { confirmClearLogs = true }, enabled = logs.isNotEmpty()) { Text("Xóa") }
                    }
                }
                if (filteredLogs.isEmpty()) {
                    item(key = "logs-empty") { Text("Chưa có nhật ký phù hợp.", color = TextMuted, fontSize = 11.sp) }
                } else {
                    itemsIndexed(filteredLogs, key = { index, row -> "log-${row.id}-$index" }) { _, row ->
                        GlassPanel {
                            Text(row.heading, color = GlassCyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            if (row.subheading.isNotBlank()) Text(row.subheading, color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            Text(row.message, color = TextMuted, fontSize = 12.sp)
                            if (row.timestamp > 0L) Text(
                                android.text.format.DateFormat.format("dd/MM/yyyy HH:mm", row.timestamp).toString(),
                                color = TextMuted, fontSize = 10.sp
                            )
                            TextButton(onClick = { sendHistoryAction("history:replayLog", row.raw) }) { Text("Đọc lại") }
                        }
                    }
                }
            }
        }
    }

    if (confirmClearLogs) {
        AlertDialog(
            onDismissRequest = { confirmClearLogs = false },
            title = { Text("Xóa toàn bộ lịch sử?") },
            text = { Text("Thao tác này xóa nhật ký đọc thông báo của ứng dụng. Không xóa thông báo Android gốc.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmClearLogs = false
                    sendHistoryAction("history:clearAll", JSONObject())
                    logs = emptyList()
                    persistHistoryRows("vl_notification_logs", emptyList())
                }) { Text("Xóa lịch sử", color = Color(0xFFB3261E)) }
            },
            dismissButton = { TextButton(onClick = { confirmClearLogs = false }) { Text("Hủy") } }
        )
    }
    selectedSuggestionDetail?.let { row ->
        val extracted = row.raw.optJSONObject("extracted") ?: JSONObject()
        val group = row.raw.optString("group", "customer_inquiry")
        AlertDialog(
            onDismissRequest = { selectedSuggestionDetail = null },
            title = { Text("Thông báo gốc") },
            text = {
                Column(
                    modifier = Modifier.heightIn(max = 440.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        row.raw.optString("appName", "Thông báo") + " · " + historyGroupLabel(group),
                        color = GlassCyan,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(row.raw.optString("sender", row.heading), color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    if (row.timestamp > 0L) {
                        Text(android.text.format.DateFormat.format("dd/MM/yyyy HH:mm", row.timestamp).toString(), color = TextMuted, fontSize = 10.sp)
                    }
                    Text("Nội dung gốc nhận được:", color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    Text(
                        row.raw.optString("rawMessage", row.message).ifBlank { row.message },
                        color = TextPrimary,
                        fontSize = 13.sp
                    )
                    if (row.raw.optString("speechPrompt").isNotBlank()) {
                        Text("Câu hỏi trợ lý:", color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        Text(row.raw.optString("speechPrompt"), color = TextPrimary, fontSize = 12.sp)
                    }
                    listOf(
                        "Khách hàng" to extracted.optString("customerName"),
                        "Số điện thoại" to extracted.optString("phone"),
                        "Sản phẩm" to extracted.optString("productName"),
                        "Lý do hẹn lại" to row.raw.optString("deferReason")
                    ).filter { it.second.isNotBlank() }.forEach { (label, value) ->
                        Text("$label: $value", color = TextMuted, fontSize = 11.sp)
                    }
                    val amount = extracted.optDouble("amount", 0.0)
                    if (amount > 0.0) Text("Số tiền: " + nativeHistoryMoneyText(amount), color = GlassCyan, fontWeight = FontWeight.Bold)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    selectedSuggestionDetail = null
                    sendHistoryAction("history:saveReminderFromSuggestion", row.raw)
                    updateSuggestionStatus(row.id, "reminded")
                }) { Text("Lưu khách & nhắc") }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (group == "bank_transfer" || group == "deposit_debt") {
                        TextButton(onClick = {
                            selectedSuggestionDetail = null
                            openNativeOrderFromSuggestion(row)
                        }) { Text("Tạo đơn") }
                    }
                    TextButton(onClick = { selectedSuggestionDetail = null }) { Text("Đóng") }
                }
            }
        )
    }
    if (confirmClearSuggestions) {
        AlertDialog(
            onDismissRequest = { confirmClearSuggestions = false },
            title = { Text("Dọn tất cả gợi ý?") },
            text = { Text("Các gợi ý chủ động sẽ được xóa khỏi danh sách. Nhật ký thông báo không bị ảnh hưởng.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmClearSuggestions = false
                    sendHistoryAction("history:clearSuggestions", JSONObject())
                    suggestions = emptyList()
                    persistHistoryRows("vl_proactive_notifs_v1", emptyList())
                }) { Text("Dọn gợi ý", color = Color(0xFFB3261E)) }
            },
            dismissButton = { TextButton(onClick = { confirmClearSuggestions = false }) { Text("Hủy") } }
        )
    }
}
