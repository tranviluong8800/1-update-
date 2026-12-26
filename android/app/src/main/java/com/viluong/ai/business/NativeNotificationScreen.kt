package com.viluong.ai.business

import android.app.Activity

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
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

private fun nativeNotificationId(item: JSONObject): String {
    val timestamp = item.optLong("timestamp", item.optLong("postTime", System.currentTimeMillis()))
        .takeIf { it > 0L } ?: System.currentTimeMillis()
    return item.optString("uniqueKey").ifBlank {
        "notif-${item.optString("profileId", "0")}-${item.optString("packageName")}-${item.optString("notifId", "0")}-$timestamp"
    }
}

private fun nativeNotificationItemForJs(item: JSONObject): JSONObject {
    val timestamp = item.optLong("timestamp", item.optLong("postTime", System.currentTimeMillis()))
        .takeIf { it > 0L } ?: System.currentTimeMillis()
    val id = nativeNotificationId(item)
    return JSONObject()
        .put("id", id)
        .put("profileId", item.optString("profileId", "0"))
        .put("packageName", item.optString("packageName", ""))
        .put("appName", item.optString("appName", "Ứng dụng"))
        .put("sender", item.optString("sender", ""))
        .put("message", item.optString("message", item.optString("logLine", "")))
        .put("timestamp", Instant.ofEpochMilli(timestamp).toString())
        .put("readAloud", item.optBoolean("readAloud", item.optBoolean("read", false)))
}

@Composable
internal fun NativeNotificationScreen(onOpenSettings: () -> Unit) {
    val context = LocalContext.current
    val activity = context as? Activity
    val lifecycle = (context as? ComponentActivity)?.lifecycle
    var accessGranted by remember { mutableStateOf(NotificationReaderService.isNotificationAccessGranted(context)) }
    var readerEnabled by remember { mutableStateOf(NotificationReaderService.isReaderEnabled(context)) }
    var notifications by remember { mutableStateOf(emptyList<JSONObject>()) }
    var monitoredApps by remember { mutableStateOf(emptyList<JSONObject>()) }
    var monitoredAppsExpanded by remember { mutableStateOf(false) }
    var readStatusById by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
    var query by remember { mutableStateOf("") }
    var readMode by remember { mutableStateOf("selected") }
    var readDuringDnd by remember { mutableStateOf(false) }

    fun loadSharedNotificationSettings() {
        readNativeWebStorage(activity, "vl_settings") { raw ->
            val saved = runCatching { JSONObject(raw.ifBlank { "{}" }) }.getOrDefault(JSONObject())
            readMode = saved.optString("notificationReadMode", "selected").takeIf {
                it in setOf("all", "selected", "important", "off")
            } ?: "selected"
            readDuringDnd = saved.optBoolean("readNotificationsDuringDnd", false)
        }
    }

    fun loadNotificationReadStatuses() {
        readNativeWebStorage(activity, "vl_notifications") { raw ->
            val array = runCatching { JSONArray(raw.ifBlank { "[]" }) }.getOrDefault(JSONArray())
            val next = LinkedHashMap<String, Boolean>()
            (0 until array.length()).forEach { index ->
                val saved = array.optJSONObject(index) ?: return@forEach
                val id = saved.optString("id")
                if (id.isNotBlank()) next[id] = saved.optBoolean("readAloud", false)
            }
            readStatusById = next
        }
    }

    fun loadMonitoredApps() {
        readNativeWebStorage(activity, "vl_monitored_apps") { raw ->
            val array = runCatching { JSONArray(raw.ifBlank { "[]" }) }.getOrDefault(JSONArray())
            monitoredApps = (0 until array.length()).mapNotNull { index ->
                array.optJSONObject(index)?.let { JSONObject(it.toString()) }
            }
        }
    }

    fun saveMonitoredApps(next: List<JSONObject>) {
        val safe = next.map { JSONObject(it.toString()) }
        monitoredApps = safe
        val array = JSONArray()
        safe.forEach { array.put(JSONObject(it.toString())) }
        dispatchNativeWebEvent(
            activity,
            "vl-native-monitored-apps-updated",
            JSONObject().put("apps", array)
        )
    }

    fun updateReadMode(mode: String) {
        if (mode !in setOf("all", "selected", "important", "off")) return
        readMode = mode
        dispatchNativeWebEvent(
            activity,
            "vl-native-settings-updated",
            JSONObject().put("notificationReadMode", mode)
        )
    }

    fun updateReadDuringDnd(enabled: Boolean) {
        readDuringDnd = enabled
        dispatchNativeWebEvent(
            activity,
            "vl-native-settings-updated",
            JSONObject().put("readNotificationsDuringDnd", enabled)
        )
    }

    fun refresh() {
        accessGranted = NotificationReaderService.isNotificationAccessGranted(context)
        readerEnabled = NotificationReaderService.isReaderEnabled(context)
        notifications = NotificationReaderService.getStoredRecentNotifications(context)
        loadNotificationReadStatuses()
    }

    fun sendNotificationAction(action: String, item: JSONObject? = null) {
        val detail = JSONObject().put("action", action)
        if (item != null) {
            detail.put("payload", nativeNotificationItemForJs(item))
            if (action == "notification:read" || action == "notification:markRead") {
                readStatusById = readStatusById + (nativeNotificationId(item) to true)
            }
        }
        dispatchNativeWebEvent(activity, "vl-native-shell-action", detail)
    }

    fun markAllSelectedNotificationsRead() {
        val selectedPackages = monitoredApps
            .filter { it.optBoolean("installed", false) && it.optBoolean("selected", false) }
            .map { it.optString("packageName") }
            .filter { it.isNotBlank() }
            .toSet()
        val selectedIds = notifications
            .filter { it.optString("packageName") in selectedPackages }
            .map { nativeNotificationId(it) }
        sendNotificationAction("notification:markAllRead")
        readStatusById = readStatusById + selectedIds.associateWith { true }
    }

    LaunchedEffect(Unit) {
        refresh()
        loadSharedNotificationSettings()
        loadMonitoredApps()
        loadNotificationReadStatuses()
    }

    DisposableEffect(lifecycle) {
        if (lifecycle == null) {
            onDispose { }
        } else {
            val observer = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_RESUME) {
                    refresh()
                    loadSharedNotificationSettings()
                    loadMonitoredApps()
                    loadNotificationReadStatuses()
                }
            }
            lifecycle.addObserver(observer)
            onDispose { lifecycle.removeObserver(observer) }
        }
    }

    val selectedPackages = remember(monitoredApps) {
        monitoredApps.filter { it.optBoolean("installed", false) && it.optBoolean("selected", false) }
            .map { it.optString("packageName") }.filter { it.isNotBlank() }.toSet()
    }
    val unreadSelectedNotifications = notifications.filter { item ->
        item.optString("packageName") in selectedPackages &&
            !readStatusById.getOrDefault(nativeNotificationId(item), item.optBoolean("readAloud", false))
    }
    val filtered = unreadSelectedNotifications.filter { item ->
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
            HorizontalDivider(color = Color.White.copy(alpha = .65f))
            Text("Chế độ đọc thông báo", color = TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
            val readModes = listOf(
                Triple("all", "Tất cả", "Đọc mọi thông báo"),
                Triple("selected", "App đã chọn", "Theo danh sách app"),
                Triple("important", "Quan trọng", "Ngân hàng, cuộc gọi"),
                Triple("off", "Tắt đọc", "Chỉ lưu lịch sử")
            )
            readModes.chunked(2).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    row.forEach { option ->
                        val active = readMode == option.first
                        if (active) {
                            Button(
                                onClick = { updateReadMode(option.first) },
                                modifier = Modifier.weight(1f)
                            ) { Text(option.second, fontSize = 11.sp) }
                        } else {
                            OutlinedButton(
                                onClick = { updateReadMode(option.first) },
                                modifier = Modifier.weight(1f)
                            ) { Text(option.second, fontSize = 11.sp) }
                        }
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Đọc khi bật Không làm phiền", color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text("Chỉ đọc khi Android/MagicOS cho phép nhận thông báo.", color = TextMuted, fontSize = 10.sp)
                }
                Switch(checked = readDuringDnd, onCheckedChange = ::updateReadDuringDnd)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                val selectedCount = monitoredApps.count { it.optBoolean("installed", false) && it.optBoolean("selected", false) }
                Column(Modifier.weight(1f)) {
                    Text("Ứng dụng được theo dõi ($selectedCount)", color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text("Danh sách dùng chung với tab Thông báo.", color = TextMuted, fontSize = 10.sp)
                }
                TextButton(onClick = { monitoredAppsExpanded = !monitoredAppsExpanded }) {
                    Text(if (monitoredAppsExpanded) "Thu gọn" else "Quản lý")
                }
            }
            if (monitoredAppsExpanded) {
                if (monitoredApps.isEmpty()) {
                    Text(
                        "Chưa có ứng dụng trong danh sách. Thêm ứng dụng từ tab Thông báo trong giao diện Web.",
                        color = TextMuted,
                        fontSize = 10.sp
                    )
                } else {
                    monitoredApps.forEachIndexed { index, app ->
                        val installed = app.optBoolean("installed", false)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(app.optString("name", app.optString("packageName", "Ứng dụng")), color = TextPrimary, fontSize = 11.sp)
                                Text(app.optString("packageName"), color = TextMuted, fontSize = 9.sp)
                            }
                            Switch(
                                checked = installed && app.optBoolean("selected", false),
                                enabled = installed,
                                onCheckedChange = { selected ->
                                    val updated = monitoredApps.mapIndexed { appIndex, current ->
                                        if (appIndex == index) JSONObject(current.toString()).put("selected", selected)
                                        else JSONObject(current.toString())
                                    }
                                    saveMonitoredApps(updated)
                                }
                            )
                        }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = { markAllSelectedNotificationsRead() },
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
            Text("Chưa đọc từ app đã chọn (${unreadSelectedNotifications.size})", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            Text("${filtered.size} kết quả", color = TextMuted, fontSize = 10.sp)
        }
        if (filtered.isEmpty()) {
            GlassPanel {
                Text(
                    if (notifications.isEmpty()) "Chưa có thông báo được lưu trên thiết bị."
                    else if (selectedPackages.isEmpty()) "Chưa chọn ứng dụng nào để theo dõi."
                    else if (unreadSelectedNotifications.isEmpty()) "Không còn thông báo chưa đọc từ các ứng dụng đã chọn."
                    else "Không tìm thấy thông báo phù hợp.",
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
