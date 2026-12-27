package com.viluong.ai.business

import android.app.Activity

import android.content.Intent
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.draw.scale
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.style.TextOverflow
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
private fun NotificationGlassPanel(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit
) {
    val shape = RoundedCornerShape(18.dp)
    Box(
        modifier.shadow(10.dp, shape).clip(shape)
            .background(Color.White.copy(alpha = 0.18f))
            .border(
                BorderStroke(
                    1.dp,
                    Brush.linearGradient(
                        listOf(
                            Color.White.copy(alpha = 0.82f),
                            Color(0xFF6CCBEA).copy(alpha = 0.48f),
                            Color(0xFF8E9EF0).copy(alpha = 0.38f),
                            Color(0xFFE56B83).copy(alpha = 0.22f)
                        )
                    )
                ),
                shape
            )
            .padding(8.dp)
    ) {
        Box(
            Modifier.matchParentSize().clip(shape)
                .background(
                    Brush.linearGradient(
                        listOf(
                            Color(0xA6F8FDFF),
                            Color(0x72DDF3FC),
                            Color(0x66D6E3FA),
                            Color(0x22F28B9D),
                            Color(0x88FFFFFF)
                        )
                    )
                )
                .blur(12.dp)
        )
        Column(
            verticalArrangement = Arrangement.spacedBy(4.dp),
            content = content
        )
    }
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
    var hourlyAnnouncementHours by remember { mutableStateOf((0..23).toList()) }
    var weatherAlertEnabled by remember { mutableStateOf(true) }
    var weatherRepeatMinutes by remember { mutableStateOf(30) }
    var weatherSnapshot by remember { mutableStateOf<JSONObject?>(null) }

    fun loadSharedNotificationSettings() {
        readNativeWebStorage(activity, "vl_settings") { raw ->
            val saved = runCatching { JSONObject(raw.ifBlank { "{}" }) }.getOrDefault(JSONObject())
            readMode = saved.optString("notificationReadMode", "selected").takeIf {
                it in setOf("all", "selected", "important", "off")
            } ?: "selected"
            readDuringDnd = saved.optBoolean("readNotificationsDuringDnd", false)
            hourlyAnnouncementHours = saved.optJSONArray("hourlyAnnouncementHours")?.let { array ->
                (0 until array.length()).map { array.optInt(it, -1) }.filter { it in 0..23 }.distinct().sorted()
            } ?: (0..23).toList()
            weatherAlertEnabled = saved.optBoolean("weatherAlertEnabled", true)
            weatherRepeatMinutes = saved.optInt("weatherRepeatMinutes", 30).takeIf { it == 15 || it == 30 } ?: 30
        }
    }

    fun loadWeatherSnapshot() {
        readNativeWebStorage(activity, "vl_weather_snapshot") { raw ->
            weatherSnapshot = runCatching { JSONObject(raw.ifBlank { "{}" }) }.getOrNull()
        }
    }

    fun updateHourlyHours(hour: Int) {
        val next = if (hour in hourlyAnnouncementHours) hourlyAnnouncementHours - hour else (hourlyAnnouncementHours + hour).sorted()
        hourlyAnnouncementHours = next
        dispatchNativeWebEvent(activity, "vl-native-settings-updated", JSONObject().put("hourlyAnnouncementHours", JSONArray(next)))
    }

    fun updateWeatherSettings(enabled: Boolean = weatherAlertEnabled, repeat: Int = weatherRepeatMinutes) {
        weatherAlertEnabled = enabled
        weatherRepeatMinutes = if (repeat == 15) 15 else 30
        dispatchNativeWebEvent(activity, "vl-native-settings-updated", JSONObject().put("weatherAlertEnabled", weatherAlertEnabled).put("weatherRepeatMinutes", weatherRepeatMinutes).put("stormAlertEnabled", weatherAlertEnabled))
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
        loadWeatherSnapshot()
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
                    loadWeatherSnapshot()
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
        Modifier.fillMaxSize().padding(horizontal = 12.dp, vertical = 3.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Đọc thông báo", color = TextPrimary, fontSize = 21.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            IconButton(onClick = { refresh() }, modifier = Modifier.size(36.dp)) { Icon(Icons.Rounded.Refresh, "Làm mới", tint = TextPrimary, modifier = Modifier.size(19.dp)) }
        }

        NotificationGlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.NotificationsActive, null, tint = GlassCyan, modifier = Modifier.size(21.dp))
                Spacer(Modifier.width(9.dp))
                Column(Modifier.weight(1f)) {
                    Text("Quyền đọc thông báo", color = TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                    Text(
                        if (accessGranted) "Đã cấp quyền hệ thống" else "Chưa cấp quyền Notification Listener",
                        color = if (accessGranted) Color(0xFF16834A) else Color(0xFFB3261E),
                        fontSize = 10.sp,
                        maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis
                    )
                }
                if (!accessGranted) {
                    Button(
                        onClick = {
                            runCatching {
                                context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                            }
                        },
                        contentPadding = PaddingValues(horizontal = 9.dp, vertical = 5.dp)
                    ) {
                        Text("Cấp quyền", fontSize = 10.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            HorizontalDivider(color = Color.White.copy(alpha = .65f))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Đọc thông báo bằng giọng nói", color = TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                    Text("Công tắc độc lập với Trợ lý giọng nói", color = TextMuted, fontSize = 10.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }
                Switch(
                    checked = readerEnabled,
                    modifier = Modifier.scale(0.86f),
                    onCheckedChange = { enabled ->
                        NotificationReaderService.setReaderEnabled(context, enabled, "native_screen")
                        readerEnabled = NotificationReaderService.isReaderEnabled(context)
                    }
                )
            }
            HorizontalDivider(color = Color.White.copy(alpha = .65f))
            Text("Chế độ đọc thông báo", color = TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 11.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
            val readModes = listOf(
                Triple("all", "Tất cả", "Đọc mọi thông báo"),
                Triple("selected", "App đã chọn", "Theo danh sách app"),
                Triple("important", "Quan trọng", "Ngân hàng, cuộc gọi"),
                Triple("off", "Tắt đọc", "Chỉ lưu lịch sử")
            )
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    readModes.forEach { option ->
                        val active = readMode == option.first
                        if (active) {
                            Button(
                                onClick = { updateReadMode(option.first) },
                                modifier = Modifier.weight(1f).heightIn(min = 32.dp),
                                contentPadding = PaddingValues(horizontal = 3.dp, vertical = 4.dp)
                            ) { Text(option.second, fontSize = 10.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                        } else {
                            OutlinedButton(
                                onClick = { updateReadMode(option.first) },
                                modifier = Modifier.weight(1f).heightIn(min = 32.dp),
                                contentPadding = PaddingValues(horizontal = 3.dp, vertical = 4.dp)
                            ) { Text(option.second, fontSize = 10.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                        }
                    }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Đọc khi bật Không làm phiền", color = TextPrimary, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                    Text("Chỉ đọc khi Android/MagicOS cho phép nhận thông báo.", color = TextMuted, fontSize = 9.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }
                Switch(checked = readDuringDnd, onCheckedChange = ::updateReadDuringDnd, modifier = Modifier.scale(0.86f))
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                val selectedCount = monitoredApps.count { it.optBoolean("installed", false) && it.optBoolean("selected", false) }
                Column(Modifier.weight(1f)) {
                    Text("Ứng dụng được theo dõi ($selectedCount)", color = TextPrimary, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                    Text("Danh sách dùng chung với tab Thông báo.", color = TextMuted, fontSize = 9.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }
                TextButton(onClick = { monitoredAppsExpanded = !monitoredAppsExpanded }, contentPadding = PaddingValues(horizontal = 7.dp, vertical = 4.dp)) {
                    Text(if (monitoredAppsExpanded) "Thu gọn" else "Quản lý", fontSize = 10.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }
            }
            if (monitoredAppsExpanded) {
                if (monitoredApps.isEmpty()) {
                    Text(
                        "Chưa có ứng dụng trong danh sách. Thêm ứng dụng từ tab Thông báo trong giao diện Web.",
                        color = TextMuted,
                        fontSize = 9.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                } else {
                    monitoredApps.forEachIndexed { index, app ->
                        val installed = app.optBoolean("installed", false)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(app.optString("name", app.optString("packageName", "Ứng dụng")), color = TextPrimary, fontSize = 10.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                                Text(app.optString("packageName"), color = TextMuted, fontSize = 8.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                            }
                            Switch(
                                checked = installed && app.optBoolean("selected", false),
                                enabled = installed,
                                modifier = Modifier.scale(0.86f),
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
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedButton(
                    onClick = { markAllSelectedNotificationsRead() },
                    modifier = Modifier.weight(1f).heightIn(min = 36.dp),
                    contentPadding = PaddingValues(horizontal = 7.dp, vertical = 6.dp)
                ) {
                    Text("Đánh dấu tất cả đã đọc", fontSize = 9.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }
                OutlinedButton(
                    onClick = onOpenSettings,
                    modifier = Modifier.weight(1f).heightIn(min = 36.dp),
                    contentPadding = PaddingValues(horizontal = 7.dp, vertical = 6.dp)
                ) {
                    Icon(Icons.Rounded.Settings, null, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(3.dp))
                    Text("Cài đặt", fontSize = 10.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                }
            }
        }

        NotificationGlassPanel {
            Text("Đọc giờ 24h tự động", color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text("Chọn từng mốc giờ cần đọc; bộ hẹn giờ Native tiếp tục chạy khi ứng dụng ở nền.", color = TextMuted, fontSize = 10.sp)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                (0..23).forEach { hour ->
                    val selected = hour in hourlyAnnouncementHours
                    FilterChip(selected = selected, onClick = { updateHourlyHours(hour) }, label = { Text(hour.toString().padStart(2, '0') + "h", fontSize = 10.sp) })
                }
            }
            Text("Đang bật ${hourlyAnnouncementHours.size}/24 mốc giờ", color = GlassCyan, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
        }
        NotificationGlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Cảnh báo thời tiết / mưa bão", color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    Text(if (weatherAlertEnabled) "Đang bật cảnh báo" else "Đang tắt cảnh báo", color = if (weatherAlertEnabled) GlassCyan else TextMuted, fontSize = 10.sp)
                }
                Switch(checked = weatherAlertEnabled, onCheckedChange = { updateWeatherSettings(enabled = it) })
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = weatherRepeatMinutes == 15, onClick = { updateWeatherSettings(repeat = 15) }, label = { Text("Lặp 15 phút") })
                FilterChip(selected = weatherRepeatMinutes == 30, onClick = { updateWeatherSettings(repeat = 30) }, label = { Text("Lặp 30 phút") })
                TextButton(onClick = { dispatchNativeWebEvent(activity, "vl-native-overview-refresh-weather", JSONObject()); loadWeatherSnapshot() }) { Text("Cập nhật") }
            }
            val snapshot = weatherSnapshot
            Text(if (snapshot == null || snapshot.optString("checkedAt").isBlank()) "Chưa có trạng thái thời tiết. Bấm Cập nhật để lấy dữ liệu."
                else "${snapshot.optString("city")} · ${snapshot.optString("tempC")}°C · ${snapshot.optString("condition")} · ${snapshot.optString("checkedAt")}", color = TextMuted, fontSize = 10.sp)
            if (snapshot?.optString("summary").orEmpty().isNotBlank()) Text(snapshot?.optString("summary").orEmpty(), color = TextMuted, fontSize = 10.sp)
        }
        NotificationGlassPanel {
            Text("Hướng dẫn quyền ROM Trung Quốc (HONOR / MagicOS / Xiaomi / OPPO)", color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text("1. Bật quyền Truy cập thông báo cho Vĩ Lương Business.\n2. Cho phép Tự khởi chạy / Khởi động cùng hệ thống.\n3. Cho phép chạy nền và không giới hạn pin.\n4. Cho phép hiển thị thông báo, âm thanh và hoạt động khi khóa màn hình.\n5. Nếu ROM có mục Khóa ứng dụng trong đa nhiệm, hãy khóa Vĩ Lương Business.", color = TextMuted, fontSize = 10.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { runCatching { context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }, modifier = Modifier.weight(1f)) { Text("Quyền thông báo") }
                OutlinedButton(onClick = { runCatching { context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }, modifier = Modifier.weight(1f)) { Text("Quyền pin") }
            }
            OutlinedButton(onClick = { runCatching { context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }, modifier = Modifier.fillMaxWidth()) { Text("Mở cài đặt ứng dụng") }
        }
        OutlinedTextField(
            value = query, onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth().height(52.dp),
            label = { Text("Tìm ứng dụng, người gửi, nội dung...", fontSize = 11.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) },
            singleLine = true,
            textStyle = MaterialTheme.typography.bodySmall
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Chưa đọc từ app đã chọn (${unreadSelectedNotifications.size})", color = TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text("${filtered.size} kết quả", color = TextMuted, fontSize = 9.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
        }
        if (filtered.isEmpty()) {
            NotificationGlassPanel {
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
                    NotificationGlassPanel {
                        Text(item.optString("appName", item.optString("packageName", "Ứng dụng")), color = GlassCyan, fontSize = 10.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                        Text(item.optString("sender", "").ifBlank { "Thông báo" }, color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                        Text(item.optString("message", item.optString("logLine", "")), color = TextMuted, fontSize = 11.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                android.text.format.DateFormat.format("dd/MM/yyyy HH:mm", item.optLong("timestamp")).toString(),
                                color = TextMuted, fontSize = 10.sp, modifier = Modifier.weight(1f)
                            )
                            TextButton(onClick = { sendNotificationAction("notification:read", item) }, contentPadding = PaddingValues(horizontal = 6.dp, vertical = 4.dp)) {
                                Text("Đọc lại", fontSize = 10.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                            }
                            TextButton(onClick = { sendNotificationAction("notification:markRead", item) }, contentPadding = PaddingValues(horizontal = 6.dp, vertical = 4.dp)) {
                                Text("Đã đọc", fontSize = 10.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
        }
    }
}
