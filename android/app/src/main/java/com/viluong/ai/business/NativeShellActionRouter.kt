package com.viluong.ai.business

import android.content.Context
import android.content.Intent
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Looper
import java.util.Locale
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import androidx.core.content.FileProvider
import java.io.File
import android.media.AudioManager
import android.util.Log
import org.json.JSONArray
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
                    NativeDriveBackupScheduler.schedule(appContext)
                }
                "vl-native-api-key-config-updated" -> {
                    NativeSettingsStore.put(appContext, "vl_api_key_manager_v1", detail.toString())
                }
                "vl-native-settings-tts-catalog" -> {
                    val snapshot = AudioCoordinator.getInstance(appContext).getTtsVoiceCatalogSnapshot()
                    snapshot.put("updatedAt", java.time.Instant.now().toString())
                    NativeSettingsStore.put(appContext, "vl_native_settings_tts_catalog", snapshot.toString())
                }
                "vl-native-settings-tts-apply" -> applyTtsSelection(appContext, detail)
                "vl-native-settings-google-connect" -> {
                    val currentUser = com.google.firebase.auth.FirebaseAuth.getInstance().currentUser
                        ?: throw IllegalStateException("Chưa đăng nhập Firebase. Hãy đăng nhập lại.")
                    appContext.startActivity(
                        Intent(appContext, NativeLoginActivity::class.java)
                            .putExtra(NativeLoginActivity.EXTRA_AUTH_ONLY, true)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    )
                }
                "vl-native-settings-use-shop-gps" -> captureShopLocation(appContext)
                "vl-native-settings-drive-action" -> runDriveAction(
                    appContext,
                    detail.optString("action", "").trim(),
                    detail.optString("fileId", "").trim()
                )
                "vl-native-settings-contact-sync-toggle" -> {
                    val enabled = detail.optBoolean("enabled", false)
                    val hasPermission = androidx.core.content.ContextCompat.checkSelfPermission(
                        appContext, android.Manifest.permission.READ_CONTACTS
                    ) == android.content.pm.PackageManager.PERMISSION_GRANTED &&
                    androidx.core.content.ContextCompat.checkSelfPermission(
                        appContext, android.Manifest.permission.WRITE_CONTACTS
                    ) == android.content.pm.PackageManager.PERMISSION_GRANTED
                    val applied = enabled && hasPermission
                    val settingsPatch = JSONObject().put("autoSyncCustomersToContacts", applied)
                    NativeSettingsStore.mergeJson(appContext, "vl_settings", settingsPatch)
                    val status = JSONObject()
                        .put("enabled", applied)
                        .put("updatedAt", java.time.Instant.now().toString())
                        .put("message", when {
                            !enabled -> "Đã tắt tự đồng bộ Danh bạ."
                            hasPermission -> "Đã bật tự đồng bộ Danh bạ. Số điện thoại trùng sẽ không tạo liên hệ mới."
                            else -> "Chưa được cấp quyền Danh bạ. Hãy cấp quyền trong Cài đặt Android rồi bật lại."
                        })
                    NativeSettingsStore.put(appContext, "vl_native_settings_contact_sync_result", status.toString())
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
            "settings:syncFirebaseNow" -> {
                NativeCloudSyncScheduler.syncNow(context)
                publishActionResult(context, action, JSONObject()
                    .put("ok", true)
                    .put("message", "Đã đưa yêu cầu đồng bộ Firebase Native vào hàng đợi.")
                )
            }
            "settings:getFirebaseSyncStatus" -> {
                val status = NativeSettingsStore.getJson(context, "vl_native_firebase_sync_status")
                publishActionResult(context, action, status.put("ok", status.optBoolean("ok", false)))
            }
            "settings:saveWifiPrinter" -> {
                NativeSettingsStore.putJson(context, "vl_saved_wifi_printer_v1", payload)
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã lưu máy in trên Android."))
            }
            "settings:scanWifiPrinters" -> runHistoryAction(context, action) {
                val printers = scanLocalPrinters()
                JSONObject()
                    .put("ok", true)
                    .put("printers", printers)
                    .put("message", if (printers.length() == 0) "Không tìm thấy máy in RAW TCP, IPP hoặc LPD trong mạng Wi-Fi hiện tại."
                        else "Tìm thấy ${printers.length()} thiết bị có cổng máy in trong mạng nội bộ.")
            }
            "settings:testWifiPrinter" -> runHistoryAction(context, action) {
                val ip = payload.optString("ip").trim()
                val port = payload.optInt("port", 9100).takeIf { it in 1..65535 } ?: 9100
                val reachable = testPrinterPort(ip, port)
                JSONObject()
                    .put("ok", reachable)
                    .put("reachable", reachable)
                    .put("ip", ip)
                    .put("port", port)
                    .put("message", if (reachable) "Kết nối TCP máy in thành công." else "Không kết nối được máy in tại $ip:$port.")
                    .put("error", if (reachable) "" else "Máy in không phản hồi trên cổng TCP $port.")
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
            "settings:restoreBackup" -> runHistoryAction(context, action) {
                restoreNativeSnapshot(context, payload)
            }
            "settings:smartBackup" -> runHistoryAction(context, action) {
                val snapshot = buildNativeBackupSnapshot(context)
                val local = NativeLocalBackupArchive.save(context, snapshot)
                val uploaded = NativeGoogleDriveClient.uploadBackup(context, snapshot.toString(), local.fileName)
                val files = NativeGoogleDriveClient.listBackups(context).optJSONArray("files") ?: JSONArray()
                NativeSettingsStore.put(context, "vl_native_settings_drive_files", files.toString())
                JSONObject()
                    .put("ok", true)
                    .put("message", "Đã sao lưu ${snapshot.optJSONArray("orders")?.length() ?: 0} đơn hàng, ${snapshot.optJSONArray("customers")?.length() ?: 0} khách hàng và ${snapshot.optJSONArray("inventory")?.length() ?: 0} mặt hàng lên Google Drive.")
                    .put("fileName", uploaded.optJSONObject("file")?.optString("name").orEmpty())
            }
            "settings:shareNativeDbBackup" -> {
                try {
                    val snapshot = buildNativeBackupSnapshot(context)
                    val file = File(context.cacheDir, "viluong-native-backup-${System.currentTimeMillis()}.json")
                    file.writeText(snapshot.toString(), Charsets.UTF_8)
                    val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
                    val share = Intent(Intent.ACTION_SEND)
                        .setType("application/json")
                        .putExtra(Intent.EXTRA_STREAM, uri)
                        .putExtra(Intent.EXTRA_SUBJECT, "VĨ LƯƠNG BUSINESS · Native DB Backup")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(Intent.createChooser(share, "Chia sẻ bản sao dữ liệu VĨ LƯƠNG"))
                    publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã tạo và mở chia sẻ bản sao Native DB."))
                } catch (error: Throwable) {
                    publishActionResult(context, action, JSONObject().put("ok", false)
                        .put("message", error.message ?: "Không tạo được bản sao Native DB."))
                }
            }
            "history:clearAll" -> runHistoryAction(context, action) {
                NativeRoomRecordStore.clearHistory(context, false)
                JSONObject().put("ok", true).put("message", "Đã xóa lịch sử thông báo trong Room.")
            }
            "history:clearSuggestions" -> runHistoryAction(context, action) {
                NativeRoomRecordStore.clearHistory(context, true)
                JSONObject().put("ok", true).put("message", "Đã dọn danh sách gợi ý trong Room.")
            }
            "history:markSuggestionOrdered" -> runHistoryAction(context, action) {
                val changed = NativeRoomRecordStore.updateSuggestionStatus(
                    context, payload.optString("id"), "ordered"
                )
                JSONObject().put("ok", changed).put("message",
                    if (changed) "Đã cập nhật trạng thái gợi ý." else "Không tìm thấy gợi ý cần cập nhật.")
            }
            "history:deferSuggestion" -> runHistoryAction(context, action) {
                val changed = NativeRoomRecordStore.updateSuggestionStatus(
                    context, payload.optString("id"), "deferred",
                    payload.optString("deferReason").ifBlank { "Người dùng chọn nhắc lại sau" }
                )
                JSONObject().put("ok", changed).put("message",
                    if (changed) "Đã lưu gợi ý để xử lý sau." else "Không tìm thấy gợi ý cần cập nhật.")
            }
            "history:dismissSuggestion" -> runHistoryAction(context, action) {
                val changed = NativeRoomRecordStore.updateSuggestionStatus(
                    context, payload.optString("id"), "dismissed"
                )
                JSONObject().put("ok", changed).put("message",
                    if (changed) "Đã bỏ qua gợi ý." else "Không tìm thấy gợi ý cần cập nhật.")
            }
            "history:replayLog" -> {
                val speech = payload.optString("speechText").ifBlank {
                    payload.optString("content").ifBlank { payload.optString("message") }
                }
                speakHistoryText(context, action, speech)
            }
            "history:replaySuggestion" -> {
                val speech = payload.optString("speechPrompt").ifBlank {
                    payload.optString("rawMessage")
                }
                speakHistoryText(context, action, speech)
            }
            "history:saveReminderFromSuggestion" -> {
                val result = saveSuggestionReminder(context, payload)
                publishActionResult(context, action, result)
            }
            "notification:read" -> {
                val text = listOf(payload.optString("sender"), payload.optString("message"))
                    .filter { it.isNotBlank() }.joinToString(": ")
                if (text.isNotBlank()) NotificationTtsQueue.enqueue(context, text, true)
                markNotificationRead(context, payload)
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã gửi thông báo vào hàng đợi Đọc tin."))
            }
            "notification:markRead" -> {
                markNotificationRead(context, payload)
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã đánh dấu thông báo đã đọc."))
            }
            "notification:markAllRead" -> {
                markAllNotificationsRead(context)
                publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã đánh dấu tất cả thông báo đã đọc."))
            }
            "customers:syncGoogleContacts" -> {
                publishActionResult(context, action, NativeGoogleContactsCalendar.syncContact(context, payload))
            }
            "customers:syncGoogleCalendar" -> {
                publishActionResult(context, action, NativeGoogleContactsCalendar.syncCalendar(context, payload))
            }
            else -> {
                publishActionResult(context, action, JSONObject()
                    .put("ok", false)
                    .put("requestId", payload.optString("requestId", ""))
                    .put("message", "Thao tác '$action' chưa được chuyển xong sang Android Native."))
            }
        }
    }

    private fun scanLocalPrinters(): JSONArray {
        val localAddresses = ArrayList<ByteArray>()
        val interfaces = NetworkInterface.getNetworkInterfaces()
        while (interfaces.hasMoreElements()) {
            val network = interfaces.nextElement()
            if (!network.isUp || network.isLoopback || !network.name.startsWith("wlan", true) && !network.name.startsWith("eth", true)) continue
            val addresses = network.inetAddresses
            while (addresses.hasMoreElements()) {
                val address = addresses.nextElement()
                if (address !is Inet4Address || address.isLoopbackAddress || address.isLinkLocalAddress) continue
                val bytes = address.address
                val first = bytes[0].toInt() and 0xff
                val second = bytes[1].toInt() and 0xff
                if (first == 10 || first == 192 && second == 168 || first == 172 && second in 16..31) {
                    localAddresses.add(bytes)
                }
            }
        }
        if (localAddresses.isEmpty()) return JSONArray()

        // Scan only the current private IPv4 /24, only after the user taps Scan.
        // Ports are standard printer services; no payload is sent to discovered hosts.
        val targets = LinkedHashSet<String>()
        localAddresses.forEach { bytes ->
            for (host in 1..254) {
                if (host == (bytes[3].toInt() and 0xff)) continue
                targets.add("${bytes[0].toInt() and 0xff}.${bytes[1].toInt() and 0xff}.${bytes[2].toInt() and 0xff}.$host")
            }
        }
        val executor = Executors.newFixedThreadPool(24)
        return try {
            val tasks = targets.map { ip ->
                Callable {
                    val printerPorts = listOf(9100, 631, 515)
                    val openPort = printerPorts.firstOrNull { port -> testPrinterPort(ip, port, 220) }
                    if (openPort != null) JSONObject()
                        .put("name", "Máy in $ip")
                        .put("ip", ip)
                        .put("port", openPort)
                    else null
                }
            }
            val results = executor.invokeAll(tasks, 7, TimeUnit.SECONDS)
            val found = JSONArray()
            results.forEach { future ->
                try { future.get()?.let(found::put) } catch (_: Throwable) { }
            }
            found
        } finally {
            executor.shutdownNow()
        }
    }

    private fun testPrinterPort(ip: String, port: Int, timeoutMs: Int = 2500): Boolean {
        if (ip.isBlank() || port !in 1..65535) return false
        return try {
            Socket().use { socket ->
                socket.connect(InetSocketAddress(InetAddress.getByName(ip), port), timeoutMs)
                socket.isConnected
            }
        } catch (_: Throwable) {
            false
        }
    }

    private fun captureShopLocation(context: Context) {
        val fineGranted = androidx.core.content.ContextCompat.checkSelfPermission(
            context, android.Manifest.permission.ACCESS_FINE_LOCATION
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED
        val coarseGranted = androidx.core.content.ContextCompat.checkSelfPermission(
            context, android.Manifest.permission.ACCESS_COARSE_LOCATION
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (!fineGranted && !coarseGranted) {
            NativeSettingsStore.put(context, "vl_native_settings_shop_gps_result",
                JSONObject().put("updatedAt", java.time.Instant.now().toString())
                    .put("ok", false).put("message", "Android chưa được cấp quyền vị trí. Hãy cấp quyền vị trí rồi thử lại.").toString())
            return
        }

        val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        if (manager == null) {
            publishShopLocationFailure(context, "Thiết bị không có dịch vụ định vị Android.")
            return
        }
        val providers = manager.getProviders(true).filter {
            it == LocationManager.GPS_PROVIDER || it == LocationManager.NETWORK_PROVIDER
        }
        if (providers.isEmpty()) {
            publishShopLocationFailure(context, "Hãy bật GPS hoặc vị trí trong Cài đặt Android.")
            return
        }

        var best: Location? = null
        for (provider in providers) {
            try {
                val candidate = manager.getLastKnownLocation(provider)
                if (candidate != null && (best == null || candidate.time > best.time)) best = candidate
            } catch (error: SecurityException) {
                Log.w(TAG, "Cannot read last known shop location.", error)
            }
        }
        val last = best
        val isFresh = last != null && System.currentTimeMillis() - last.time < 10 * 60 * 1000L
        if (isFresh) {
            persistShopLocation(context, last!!)
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                manager.getCurrentLocation(providers.first(), CancellationSignal(), context.mainExecutor) { location ->
                    if (location != null) persistShopLocation(context, location)
                    else if (last != null) persistShopLocation(context, last)
                    else publishShopLocationFailure(context, "Chưa lấy được vị trí hiện tại. Hãy ra nơi thoáng và thử lại.")
                }
            } catch (error: Throwable) {
                Log.w(TAG, "Could not request current shop location.", error)
                if (last != null) persistShopLocation(context, last)
                else publishShopLocationFailure(context, error.message ?: "Không lấy được GPS hiện tại.")
            }
        } else if (last != null) {
            persistShopLocation(context, last)
        } else {
            publishShopLocationFailure(context, "Thiết bị chưa trả vị trí GPS. Hãy thử lại sau.")
        }
    }

    private fun persistShopLocation(context: Context, location: Location) {
        NativeSalesRepository.sharedExecutor().execute {
            try {
                var address = ""
                try {
                    if (Geocoder.isPresent()) {
                        val geocoder = Geocoder(context, Locale("vi", "VN"))
                        @Suppress("DEPRECATION")
                        val results = geocoder.getFromLocation(location.latitude, location.longitude, 1)
                        address = results?.firstOrNull()?.getAddressLine(0).orEmpty()
                    }
                } catch (error: Throwable) {
                    Log.w(TAG, "Native reverse geocoding failed; coordinates will still be saved.", error)
                }
                val current = NativeSettingsStore.getJson(context, "vl_settings")
                val next = JSONObject()
                    .put("shopLat", location.latitude)
                    .put("shopLon", location.longitude)
                if (address.isNotBlank()) next.put("shopAddress", address)
                NativeSettingsStore.mergeJson(context, "vl_settings", next)
                val savedAddress = address.ifBlank { current.optString("shopAddress") }
                NativeSettingsStore.put(context, "vl_native_settings_shop_gps_result",
                    JSONObject()
                        .put("updatedAt", java.time.Instant.now().toString())
                        .put("ok", true)
                        .put("latitude", location.latitude)
                        .put("longitude", location.longitude)
                        .put("address", savedAddress)
                        .put("message", if (address.isNotBlank()) "Đã lưu GPS và địa chỉ cửa hàng: $address" else "Đã lưu tọa độ GPS cửa hàng; chưa xác định được địa chỉ văn bản.")
                        .toString())
            } catch (error: Throwable) {
                Log.e(TAG, "Could not persist native shop location.", error)
                publishShopLocationFailure(context, error.message ?: "Không lưu được GPS cửa hàng.")
            }
        }
    }

    private fun publishShopLocationFailure(context: Context, message: String) {
        try {
            NativeSettingsStore.put(context, "vl_native_settings_shop_gps_result",
                JSONObject().put("updatedAt", java.time.Instant.now().toString())
                    .put("ok", false).put("message", message).toString())
        } catch (_: Throwable) { }
    }

    private fun runDriveAction(context: Context, driveAction: String, fileId: String) {
        NativeSalesRepository.sharedExecutor().execute {
            val result = try {
                when (driveAction) {
                    "list" -> {
                        val listing = NativeGoogleDriveClient.listBackups(context)
                        val files = listing.optJSONArray("files") ?: JSONArray()
                        NativeSettingsStore.put(context, "vl_native_settings_drive_files", files.toString())
                        JSONObject().put("ok", true)
                            .put("message", "Đã tải ${files.length()} bản sao Google Drive.")
                            .put("folderName", listing.optString("folderName"))
                    }
                    "delete" -> {
                        NativeGoogleDriveClient.deleteBackup(context, fileId)
                        val listing = NativeGoogleDriveClient.listBackups(context)
                        val files = listing.optJSONArray("files") ?: JSONArray()
                        NativeSettingsStore.put(context, "vl_native_settings_drive_files", files.toString())
                        JSONObject().put("ok", true).put("message", "Đã xóa bản sao khỏi Google Drive.")
                    }
                    "restore" -> {
                        val snapshotText = NativeGoogleDriveClient.downloadBackup(context, fileId)
                        val snapshot = JSONObject(snapshotText)
                        val restored = restoreNativeSnapshot(context, snapshot)
                        val listing = NativeGoogleDriveClient.listBackups(context)
                        NativeSettingsStore.put(context, "vl_native_settings_drive_files",
                            (listing.optJSONArray("files") ?: JSONArray()).toString())
                        JSONObject().put("ok", true)
                            .put("message", "Đã khôi phục bản sao Google Drive vào Room Native. ${restored.optString("message")}")
                    }
                    else -> JSONObject().put("ok", false).put("message", "Thao tác Google Drive không hợp lệ.")
                }
            } catch (error: Throwable) {
                Log.e(TAG, "Native Google Drive action failed: $driveAction", error)
                JSONObject().put("ok", false)
                    .put("message", error.message ?: "Không thực hiện được thao tác Google Drive.")
            }
            NativeSettingsStore.put(context, "vl_native_settings_drive_result",
                result.put("updatedAt", java.time.Instant.now().toString()).toString())
        }
    }

    private fun restoreNativeSnapshot(context: Context, snapshot: JSONObject): JSONObject {
        val uid = NativeRoomRecordStore.currentUid()
        if (uid.isBlank()) throw IllegalStateException("Không có phiên Firebase hợp lệ để khôi phục.")
        require(snapshot.has("orders") || snapshot.has("customers") || snapshot.has("inventory")) {
            "Tệp sao lưu không có dữ liệu kinh doanh."
        }
        val repository = NativeSalesRepository(NativeBusinessDatabase.getInstance(context))
        repository.restoreSnapshot(
            uid,
            snapshot.optJSONArray("orders"),
            snapshot.optJSONArray("customers"),
            snapshot.optJSONArray("inventory")
        )
        val safeSettings = snapshot.optJSONObject("settings")
        if (safeSettings != null) {
            NativeSettingsStore.putJson(context, "vl_settings", sanitizeBackupSettings(safeSettings))
        }
        val safeKeys = arrayOf(
            "savedBank" to "vl_saved_bank",
            "monitoredApps" to "vl_monitored_apps",
            "notifications" to "vl_notifications",
            "notificationLogs" to "vl_notification_logs",
            "proactiveSuggestions" to "vl_proactive_notifs_v1",
            "chatMessages" to "vl_chat_messages",
            "learnedHabits" to "vl_learned_habits",
            "clearedHabitKeys" to "vl_cleared_habit_keys",
            "calendarReminders" to "vl_calendar_reminders",
            "classification" to "vl_classification_config"
        )
        for ((jsonKey, storeKey) in safeKeys) {
            if (snapshot.has(jsonKey) && !snapshot.isNull(jsonKey)) {
                NativeSettingsStore.put(context, storeKey, snapshot.get(jsonKey).toString())
            }
        }
        return JSONObject()
            .put("ok", true)
            .put("message", "Khôi phục dữ liệu Room đã hoàn tất. API Key và token đăng nhập được giữ nguyên, không nhập từ tệp.")
            .put("orderCount", snapshot.optJSONArray("orders")?.length() ?: repository.orders(uid).size)
            .put("customerCount", snapshot.optJSONArray("customers")?.length() ?: repository.customers(uid).size)
            .put("inventoryCount", snapshot.optJSONArray("inventory")?.length() ?: repository.inventory(uid).size)
    }

    internal fun buildNativeBackupSnapshot(context: Context): JSONObject {
        val uid = NativeRoomRecordStore.currentUid()
        if (uid.isBlank()) throw IllegalStateException("Không có phiên Firebase hợp lệ để sao lưu.")
        val repository = NativeSalesRepository(NativeBusinessDatabase.getInstance(context))
        fun rowsToArray(rows: List<JSONObject>): JSONArray {
            val array = JSONArray()
            rows.forEach { array.put(JSONObject(it.toString())) }
            return array
        }
        fun storedJson(key: String, fallback: String): Any {
            val raw = NativeSettingsStore.get(context, key)
            if (raw.isBlank()) return JSONObjectOrArray(fallback)
            return try { org.json.JSONTokener(raw).nextValue() ?: JSONObjectOrArray(fallback) }
                catch (_: Throwable) { JSONObjectOrArray(fallback) }
        }
        val settings = try { sanitizeBackupSettings(NativeSettingsStore.getJson(context, "vl_settings")) }
            catch (_: Throwable) { JSONObject() }
        return JSONObject()
            .put("app", "VĨ LƯƠNG BUSINESS")
            .put("version", "1.0.0")
            .put("exportedAt", java.time.Instant.now().toString())
            .put("orders", rowsToArray(repository.orders(uid)))
            .put("customers", rowsToArray(repository.customers(uid)))
            .put("inventory", rowsToArray(repository.inventory(uid)))
            .put("settings", settings)
            .put("savedBank", storedJson("vl_saved_bank", "{}"))
            .put("monitoredApps", storedJson("vl_monitored_apps", "[]"))
            .put("notifications", storedJson("vl_notifications", "[]"))
            .put("notificationLogs", storedJson("vl_notification_logs", "[]"))
            .put("proactiveSuggestions", storedJson("vl_proactive_notifs_v1", "[]"))
            .put("chatMessages", storedJson("vl_chat_messages", "[]"))
            .put("learnedHabits", storedJson("vl_learned_habits", "{}"))
            .put("clearedHabitKeys", storedJson("vl_cleared_habit_keys", "[]"))
            .put("calendarReminders", storedJson("vl_calendar_reminders", "[]"))
            .put("classification", storedJson("vl_classification_config", "{}"))
    }

    private fun JSONObjectOrArray(raw: String): Any = try {
        org.json.JSONTokener(raw).nextValue() ?: JSONObject()
    } catch (_: Throwable) { JSONObject() }

    private fun sanitizeBackupSettings(input: JSONObject): JSONObject {
        val output = JSONObject()
        val keys = input.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            if (!NativeCredentialFieldGuard.isSensitiveKey(key)) {
                output.put(key, sanitizeBackupValue(input.get(key)))
            }
        }
        return output
    }

    private fun sanitizeBackupValue(value: Any?): Any? = when (value) {
        is JSONObject -> sanitizeBackupSettings(value)
        is JSONArray -> JSONArray().also { output ->
            for (index in 0 until value.length()) {
                output.put(sanitizeBackupValue(value.opt(index)))
            }
        }
        else -> value
    }

    private fun runHistoryAction(
        context: Context,
        action: String,
        operation: () -> JSONObject
    ) {
        NativeSalesRepository.sharedExecutor().execute {
            val result = try {
                operation()
            } catch (error: Throwable) {
                JSONObject().put("ok", false)
                    .put("message", error.message ?: "Không cập nhật được dữ liệu lịch sử Room.")
            }
            publishActionResult(context, action, result)
        }
    }

    private fun speakHistoryText(context: Context, action: String, rawText: String) {
        val text = rawText.trim()
        if (text.isBlank()) {
            publishActionResult(context, action, JSONObject().put("ok", false).put("message", "Không có nội dung để đọc lại."))
            return
        }
        try {
            AudioCoordinator.getInstance(context).enqueueAssistantSpeech(text, true)
            publishActionResult(context, action, JSONObject().put("ok", true).put("message", "Đã phát lại nội dung bằng giọng nói."))
        } catch (error: Throwable) {
            publishActionResult(context, action, JSONObject().put("ok", false)
                .put("message", error.message ?: "Không đọc lại được nội dung."))
        }
    }

    private fun saveSuggestionReminder(context: Context, suggestion: JSONObject): JSONObject {
        val id = suggestion.optString("id").trim()
        if (id.isBlank()) return JSONObject().put("ok", false).put("message", "Gợi ý không có mã ID.")
        val extracted = suggestion.optJSONObject("extracted") ?: JSONObject()
        val date = extracted.optString("deliveryDate").trim().ifBlank {
            java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
        }
        val name = extracted.optString("customerName").ifBlank { suggestion.optString("sender") }
        val product = extracted.optString("productName").ifBlank { suggestion.optString("group") }
        val phone = extracted.optString("phone")
        val targetDisplay = try {
            val parts = date.split("-")
            if (parts.size == 3) "${parts[2]}/${parts[1]}/${parts[0]}" else date
        } catch (_: Throwable) { date }
        val reminderId = "rem-pro-$id"
        val record = JSONObject()
            .put("id", reminderId)
            .put("orderId", id)
            .put("orderCode", "NHAC-TB")
            .put("customerName", name.ifBlank { "Khách từ thông báo" })
            .put("phone", phone)
            .put("productName", product)
            .put("type", "delivery")
            .put("targetDateIso", date)
            .put("targetDateDisplay", targetDisplay)
            .put("title", "[Nhắc việc] ${name.ifBlank { suggestion.optString("appName") }}")
            .put("description", suggestion.optString("rawMessage"))
            .put("location", "")
            .put("syncStatus", "pending")
            .put("updatedAt", java.time.Instant.now().toString())
        val existing = try { JSONArray(NativeSettingsStore.get(context, "vl_calendar_reminders").ifBlank { "[]" }) }
            catch (_: Throwable) { JSONArray() }
        val merged = JSONArray()
        var replaced = false
        for (index in 0 until existing.length()) {
            val item = existing.optJSONObject(index) ?: continue
            if (item.optString("id") == reminderId) {
                merged.put(record)
                replaced = true
            } else merged.put(item)
        }
        if (!replaced) merged.put(record)
        NativeSettingsStore.put(context, "vl_calendar_reminders", merged.toString())
        NativeSalesRepository.sharedExecutor().execute {
            try { NativeRoomRecordStore.updateSuggestionStatus(context, id, "reminded") }
            catch (error: Throwable) { Log.w(TAG, "Could not update reminder suggestion state.", error) }
        }
        return JSONObject().put("ok", true).put("message", "Đã lưu nhắc việc trên Android. Mục này đang chờ đồng bộ lịch.")
    }

    private fun markNotificationRead(context: Context, notification: JSONObject) {
        updateNotificationStatuses(context) { item ->
            if (matchesNotification(item, notification)) {
                item.put("readAloud", true).put("read", true)
            }
        }
    }

    private fun markAllNotificationsRead(context: Context) {
        updateNotificationStatuses(context) { item ->
            item.put("readAloud", true).put("read", true)
        }
    }

    private fun updateNotificationStatuses(context: Context, mutation: (JSONObject) -> Unit) {
        try {
            val existing = JSONArray(NativeSettingsStore.get(context, "vl_notifications").ifBlank { "[]" })
            for (index in 0 until existing.length()) {
                val item = existing.optJSONObject(index) ?: continue
                mutation(item)
            }
            NativeSettingsStore.put(context, "vl_notifications", existing.toString())
        } catch (error: Throwable) {
            Log.w(TAG, "Could not update native notification read statuses.", error)
        }
    }

    private fun matchesNotification(stored: JSONObject, incoming: JSONObject): Boolean {
        val incomingId = incoming.optString("id").trim()
        val storedId = stored.optString("id").trim()
        if (incomingId.isNotBlank() && (incomingId == storedId ||
            incomingId == stored.optString("uniqueKey") ||
            incomingId == stored.optString("notifId"))) return true
        val packageName = incoming.optString("packageName")
        val notifId = incoming.optString("notifId")
        val timestamp = incoming.optString("timestamp")
        return packageName.isNotBlank() && packageName == stored.optString("packageName") &&
            notifId.isNotBlank() && notifId == stored.optString("notifId") &&
            (timestamp.isBlank() || timestamp == stored.optString("timestamp"))
    }

    private fun applyTtsSelection(context: Context, selection: JSONObject) {
        val prefs = context.getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE)
        val enabled = prefs.getBoolean(NotificationReaderService.KEY_TTS_ENABLED, true)
        val volume = prefs.getInt(NotificationReaderService.KEY_TTS_VOLUME, 90).coerceIn(0, 100)
        val persona = prefs.getString(NotificationReaderService.KEY_TTS_PERSONA, "gentle_girl") ?: "gentle_girl"
        val rate = prefs.getFloat(NotificationReaderService.KEY_TTS_SPEECH_RATE, 1.0f).coerceIn(0.6f, 1.6f)
        val shareRate = prefs.getBoolean(NotificationReaderService.KEY_TTS_SHARE_RATE_NOTIF, true)
        val readDuringDnd = prefs.getBoolean(NotificationReaderService.KEY_READ_DURING_DND, false)
        val readMode = prefs.getString(NotificationReaderService.KEY_READ_MODE, "selected") ?: "selected"
        val pitch = prefs.getFloat(NotificationReaderService.KEY_TTS_CUSTOM_PITCH, 0f)
        val voice = selection.optString("voiceName", prefs.getString(NotificationReaderService.KEY_TTS_NATIVE_VOICE, "") ?: "")
        val engine = selection.optString("engine", prefs.getString(NotificationReaderService.KEY_TTS_ENGINE, "") ?: "")
        NotificationReaderService.saveTtsConfig(
            context, enabled, volume, persona, rate, shareRate, readDuringDnd, readMode,
            pitch, voice, engine
        )
        AudioCoordinator.getInstance(context).updateLiveTtsConfig(
            enabled, volume, persona, rate, shareRate, pitch, voice, engine
        )
        NativeSettingsStore.mergeJson(context, "vl_settings",
            JSONObject().put("nativeTtsEngine", engine).put("nativeTtsVoiceName", voice))
        val result = JSONObject()
            .put("ok", true)
            .put("engine", engine)
            .put("voiceName", voice)
            .put("updatedAt", java.time.Instant.now().toString())
            .put("message", "Đã áp dụng engine và giọng đọc Android.")
        NativeSettingsStore.put(context, "vl_native_settings_tts_result", result.toString())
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
