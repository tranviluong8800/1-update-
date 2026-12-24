package com.viluong.ai.business

import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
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

private data class NativeHistoryRow(
    val id: String,
    val heading: String,
    val subheading: String,
    val message: String,
    val timestamp: Long
)

@Composable
internal fun NativeHistoryScreen(uid: String, onOpenFullHistory: () -> Unit) {
    val context = LocalContext.current
    val executor = remember { NativeSalesRepository.sharedExecutor() }
    val main = remember { Handler(Looper.getMainLooper()) }
    var logs by remember { mutableStateOf(emptyList<NativeHistoryRow>()) }
    var suggestions by remember { mutableStateOf(emptyList<NativeHistoryRow>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var missingSnapshot by remember { mutableStateOf(false) }
    var showAllSuggestions by remember { mutableStateOf(false) }

    LaunchedEffect(uid) {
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
                    parsedLogs.add(
                        NativeHistoryRow(
                            id = item.optString("id").trim().ifBlank {
                                "log-" + index + "-" + item.optLong("timestampMs", item.optLong("timestamp", 0L))
                            },
                            heading = item.optString("appName", "Thông báo"),
                            subheading = item.optString("sender", item.optString("packageName", "")),
                            message = item.optString("content", item.optString("message", item.optString("logLine", ""))),
                            timestamp = item.optLong("timestampMs", 0L).takeIf { it > 0L }
                                ?: item.optLong("timestamp", 0L)
                        )
                    )
                }
                val parsedSuggestions = ArrayList<NativeHistoryRow>(suggestionArray.length())
                for (index in 0 until suggestionArray.length()) {
                    val item = suggestionArray.optJSONObject(index) ?: continue
                    parsedSuggestions.add(
                        NativeHistoryRow(
                            id = item.optString("id").trim().ifBlank {
                                "suggestion-" + index + "-" + item.optLong("timestampMs", item.optLong("timestamp", 0L))
                            },
                            heading = item.optString("shortSummary", item.optString("appName", "Gợi ý trợ lý")),
                            subheading = item.optString("status", "pending"),
                            message = item.optString("rawMessage", item.optString("speechPrompt", "")),
                            timestamp = item.optLong("timestampMs", 0L).takeIf { it > 0L }
                                ?: item.optLong("timestamp", 0L)
                        )
                    )
                }
                val snapshotMissing = dao.getRecordByKey(uid, "vl_notification_logs") == null &&
                    dao.getRecordByKey(uid, "vl_proactive_notifs_v1") == null
                main.post {
                    logs = parsedLogs.sortedByDescending { it.timestamp }
                    suggestions = parsedSuggestions.sortedByDescending { it.timestamp }
                    missingSnapshot = snapshotMissing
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

    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Text("Lịch sử", color = TextPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold)
        OutlinedButton(onClick = onOpenFullHistory, modifier = Modifier.fillMaxWidth()) {
            Text("Mở quản lý lịch sử đầy đủ")
        }
        if (loading) {
            Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                CircularProgressIndicator()
                Text("Đang đọc dữ liệu lịch sử đã chuyển đổi...", color = TextMuted, fontSize = 12.sp)
            }
        } else if (error.isNotBlank()) {
            GlassPanel {
                Text("Không thể đọc lịch sử Native", color = Color(0xFFB3261E), fontWeight = FontWeight.Bold)
                Text(error, color = TextMuted, fontSize = 12.sp)
                Text("Dữ liệu gốc không bị thay đổi.", color = TextMuted, fontSize = 11.sp)
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (missingSnapshot) {
                    item(key = "missing-snapshot") {
                        GlassPanel {
                            Text("Chưa có bản sao lịch sử trong Room Native.", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                            Text("Mở quản lý lịch sử đầy đủ để tiếp tục dùng dữ liệu hiện tại. Không tự xóa hay ghi đè dữ liệu cũ.", color = TextMuted, fontSize = 11.sp)
                        }
                    }
                }
                item(key = "logs-heading") {
                    Text("Nhật ký thông báo (${logs.size})", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                }
                if (logs.isEmpty()) {
                    item(key = "logs-empty") {
                        Text("Chưa có nhật ký được chuyển sang Native.", color = TextMuted, fontSize = 12.sp)
                    }
                } else {
                    itemsIndexed(logs, key = { index, item -> "log-${item.id}-$index" }) { _, item ->
                        GlassPanel {
                            Text(item.heading, color = GlassCyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            if (item.subheading.isNotBlank()) Text(item.subheading, color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            Text(item.message, color = TextMuted, fontSize = 12.sp)
                            if (item.timestamp > 0L) Text(
                                android.text.format.DateFormat.format("dd/MM/yyyy HH:mm", item.timestamp).toString(),
                                color = TextMuted, fontSize = 10.sp
                            )
                        }
                    }
                }
                if (suggestions.isNotEmpty()) {
                    item(key = "suggestions-heading") {
                        Text("Gợi ý chủ động (${suggestions.size})", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    }
                    itemsIndexed(if (showAllSuggestions) suggestions else suggestions.take(5), key = { index, item -> "suggestion-${item.id}-$index" }) { _, item ->
                        GlassPanel {
                            Text(item.heading, color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            Text(item.message, color = TextMuted, fontSize = 11.sp)
                            Text("Trạng thái: ${item.subheading}", color = TextMuted, fontSize = 10.sp)
                        }
                    }
                }
                if (suggestions.size > 5) {
                    item(key = "suggestions-expand") {
                        TextButton(onClick = { showAllSuggestions = !showAllSuggestions }) {
                            Text(if (showAllSuggestions) "Thu gọn gợi ý" else "Xem tất cả " + suggestions.size + " gợi ý")
                        }
                    }
                }
            }
        }
    }
}
