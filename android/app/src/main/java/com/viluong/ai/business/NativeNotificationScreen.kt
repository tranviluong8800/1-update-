package com.viluong.ai.business

import android.content.Intent
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject
import java.time.Instant

private fun nativeNotificationItemForJs(item: JSONObject): JSONObject {
    val timestamp = item.optLong("timestamp", item.optLong("postTime", System.currentTimeMillis()))
        .takeIf { it > 0L } ?: System.currentTimeMillis()
    val id = item.optString("uniqueKey").ifBlank {
        item.optString("notifId").ifBlank { item.optString("packageName") + "-" + timestamp }
    }
    return JSONObject()
        .put("id", id)
        .put("profileId", item.optString("profileId", "0"))
        .put("packageName", item.optString("packageName", ""))
        .put("appName", item.optString("appName", "Ứng dụng"))
        .put("sender", item.optString("sender", ""))
        .put("message", item.optString("message", item.optString("logLine", "")))
        .put("timestamp", Instant.ofEpochMilli(timestamp).toString())
        .put("readAloud", false)
}

@Composable
internal fun NativeNotificationScreen(onOpenSettings: () -> Unit) {
    val context = LocalContext.current
    val activity = context as? MainActivity
    val lifecycle = (context as? ComponentActivity)?.lifecycle
    var accessGranted by remember { mutableStateOf(NotificationReaderService.isNotificationAccessGranted(context)) }
    var readerEnabled by remember { mutableStateOf(NotificationReaderService.isReaderEnabled(context)) }
    var notifications by remember { mutableStateOf(emptyList<JSONObject>()) }
    var query by remember { mutableStateOf("") }

    fun refresh() {
        accessGranted = NotificationReaderService.isNotificationAccessGranted(context)
        readerEnabled = NotificationReaderService.isReaderEnabled(context)
        notifications = NotificationReaderService.getStoredRecentNotifications(context)
    }

    fun sendNotificationAction(action: String, item: JSONObject? = null) {
        val detail = JSONObject().put("action", action)
        if (item != null) detail.put("payload", nativeNotificationItemForJs(item))
        dispatchNativeWebEvent(activity, "vl-native-shell-action", detail)
    }

    LaunchedEffect(Unit) { refresh() }

    DisposableEffect(lifecycle) {
        if (lifecycle == null) {
            onDispose { }
        } else {
            val observer = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_RESUME) refresh()
            }
            lifecycle.addObserver(observer)
            onDispose { lifecycle.removeObserver(observer) }
        }
    }

    val filtered = notifications.filter { item ->
        val term = query.trim()
        term.isBlank() ||
            item.optString("appName").contains(term, true) ||
            item.optString("sender").contains(term, true) ||
            item.optString("message").contains(term, true) ||
            item.optString("packageName").contains(term, true)
    }

    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Đọc thông báo", color = TextPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            IconButton(onClick = { refresh() }) { Icon(Icons.Rounded.Refresh, "Làm mới", tint = TextPrimary) }
        }

        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.NotificationsActive, null, tint = GlassCyan, modifier = Modifier.size(24.dp))
                Spacer(Modifier.width(9.dp))
                Column(Modifier.weight(1f)) {
                    Text("Quyền đọc thông báo", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text(
                        if (accessGranted) "Đã cấp quyền hệ thống" else "Chưa cấp quyền Notification Listener",
                        color = if (accessGranted) Color(0xFF16834A) else Color(0xFFB3261E),
                        fontSize = 11.sp
                    )
                }
                if (!accessGranted) {
                    Button(onClick = {
                        runCatching {
                            context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        }
                    }) { Text("Cấp quyền") }
                }
            }
            HorizontalDivider(color = Color.White.copy(alpha = .65f))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Đọc thông báo bằng giọng nói", color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Công tắc độc lập với Trợ lý giọng nói", color = TextMuted, fontSize = 11.sp)
                }
                Switch(
                    checked = readerEnabled,
                    onCheckedChange = { enabled ->
                        NotificationReaderService.setReaderEnabled(context, enabled, "native_screen")
                        readerEnabled = NotificationReaderService.isReaderEnabled(context)
                    }
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = { sendNotificationAction("notification:markAllRead") },
                    modifier = Modifier.weight(1f)
                ) { Text("Đánh dấu tất cả đã đọc") }
                OutlinedButton(
                    onClick = onOpenSettings,
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Rounded.Settings, null)
                    Spacer(Modifier.width(4.dp))
                    Text("Cài đặt")
                }
            }
        }

        OutlinedTextField(
            value = query, onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Tìm ứng dụng, người gửi, nội dung...") },
            singleLine = true
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Thông báo gần đây (${notifications.size})", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            Text("${filtered.size} kết quả", color = TextMuted, fontSize = 10.sp)
        }
        if (filtered.isEmpty()) {
            GlassPanel {
                Text(
                    if (notifications.isEmpty()) "Chưa có thông báo được lưu trên thiết bị." else "Không tìm thấy thông báo phù hợp.",
                    color = TextMuted, fontSize = 12.sp
                )
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(bottom = 12.dp)) {
                itemsIndexed(filtered, key = { index, item ->
                    val base = item.optString("uniqueKey").takeIf { it.isNotBlank() }
                        ?: "notif-" + item.optString("notifId") + "-" + item.optLong("timestamp")
                    base + "-" + index
                }) { _, item ->
                    GlassPanel {
                        Text(item.optString("appName", item.optString("packageName", "Ứng dụng")), color = GlassCyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        Text(item.optString("sender", "").ifBlank { "Thông báo" }, color = TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        Text(item.optString("message", item.optString("logLine", "")), color = TextMuted, fontSize = 12.sp)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                android.text.format.DateFormat.format("dd/MM/yyyy HH:mm", item.optLong("timestamp")).toString(),
                                color = TextMuted, fontSize = 10.sp, modifier = Modifier.weight(1f)
                            )
                            TextButton(onClick = { sendNotificationAction("notification:read", item) }) { Text("Đọc lại") }
                            TextButton(onClick = { sendNotificationAction("notification:markRead", item) }) { Text("Đã đọc") }
                        }
                    }
                }
            }
        }
    }
}
