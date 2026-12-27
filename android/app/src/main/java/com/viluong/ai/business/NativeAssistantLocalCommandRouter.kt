package com.viluong.ai.business

import org.json.JSONObject
import java.text.Normalizer
import java.util.Locale

/**
 * Native deterministic router for low-risk assistant commands.
 * It classifies only; React keeps the existing UI and media presentation handlers.
 */
internal object NativeAssistantLocalCommandRouter {
    private val mediaActions = setOf("pause", "resume", "next", "prev", "stop", "open_youtube")

    @JvmStatic
    fun match(rawCommand: String): JSONObject? {
        val command = normalize(rawCommand)
        if (command.isBlank()) return null

        if (
            command.contains("dung doc thong bao") ||
            command.contains("tat doc thong bao") ||
            command.contains("ngung doc thong bao") ||
            command.contains("thoi doc thong bao") ||
            command == "ngung doc" ||
            command == "dung doc" ||
            command == "im di"
        ) {
            return JSONObject().put("kind", "stop_notification_reading")
        }

        if (
            command.contains("doc thong bao") ||
            command.contains("thong bao hom nay") ||
            command.contains("hom nay co thong bao") ||
            command.contains("doc lai thong bao")
        ) {
            return JSONObject().put("kind", "read_today_notifications")
        }

        val mediaAction = when {
            command.contains("mo bang youtube") ||
                command.contains("xem tren youtube") ||
                command.contains("chuyen sang youtube") -> "open_youtube"
            command.contains("tat trinh phat") ||
                command.contains("dong trinh phat") ||
                command.contains("tat phim") -> "stop"
            command.contains("chuyen bai") ||
                command.contains("bai tiep") ||
                command.contains("qua bai") ||
                command.contains("bai ke tiep") ||
                command == "next" -> "next"
            command.contains("bai truoc") ||
                command.contains("quay lai bai") -> "prev"
            command.contains("tiep tuc phat") ||
                command.contains("phat tiep") ||
                command.contains("mo tiep nhac") ||
                command.contains("nghe tiep") ||
                command == "tiep tuc" -> "resume"
            command == "tam dung" ||
                command.contains("tam dung nhac") ||
                command.contains("tam dung phim") ||
                command == "dung lai" -> "pause"
            else -> null
        }
        if (mediaAction != null && mediaAction in mediaActions) {
            return JSONObject()
                .put("kind", "media_control")
                .put("action", mediaAction)
        }

        val systemScreen = when {
            command == "ve man hinh chinh" || command == "tro ve man hinh chinh" ->
                "home" to "màn hình chính"
            command == "mo cai dat" || command == "vao cai dat" ->
                "general" to "Cài đặt"
            command.contains("cai dat wifi") -> "wifi" to "Wi-Fi"
            command.contains("cai dat bluetooth") -> "bluetooth" to "Bluetooth"
            command.contains("cai dat mang") || command.contains("du lieu di dong") ->
                "mobile_data" to "mạng di động"
            command.contains("cai dat vi tri") || command.contains("bat dinh vi") ->
                "location" to "Vị trí"
            command.contains("cai dat pin") -> "battery" to "Pin"
            command.contains("cai dat man hinh") || command.contains("do sang") ->
                "display" to "Màn hình"
            command.contains("cai dat am thanh") -> "sound" to "Âm thanh"
            else -> null
        }
        if (systemScreen != null) {
            return JSONObject()
                .put("kind", "system_screen")
                .put("screen", systemScreen.first)
                .put("label", systemScreen.second)
        }

        val deviceAction = when {
            command == "bat den pin" || command == "mo den pin" ||
                command.contains("bat den flash") -> "flashlight_on"
            command == "tat den pin" || command == "ngung den pin" ||
                command.contains("tat den flash") -> "flashlight_off"
            command.endsWith("tat chuong") || command.endsWith("im lang") ||
                command.endsWith("che do im lang") || command.endsWith("khong lam phien") ->
                "ringer_silent"
            command.contains("bat rung") || command.contains("che do rung") ||
                command.contains("chuyen sang rung") -> "ringer_vibrate"
            command.contains("bat chuong") || command.contains("mo chuong") ||
                command.contains("che do binh thuong") -> "ringer_normal"
            command.contains("bat wifi") || command.contains("tat wifi") ||
                command.contains("mo cai dat wifi") || command == "mo wifi" -> "wifi_panel"
            command.contains("bat bluetooth") || command == "mo bluetooth" -> "bluetooth_on"
            command.contains("tat bluetooth") || command.contains("cai dat bluetooth") ->
                "bluetooth_settings"
            else -> null
        }
        if (deviceAction != null) {
            return JSONObject()
                .put("kind", "device_control")
                .put("action", deviceAction)
        }

        val volumeStream = when {
            command.contains("chuong") -> "ring"
            command.contains("thong bao") -> "notification"
            command.contains("bao thuc") -> "alarm"
            command.contains("cuoc goi") || command.contains("dam thoai") -> "call"
            else -> null
        }
        if (volumeStream != null &&
            (command.contains("am luong") || command.contains("to len") || command.contains("nho lai"))
        ) {
            val setMatch = Regex(
                """(?:dat|chinh|de)\s+am\s+luong\s+(?:chuong|thong bao|bao thuc|cuoc goi|dam thoai)\s*(?:ve|muc)?\s*(\d{1,3})\s*%?"""
            ).find(command)
            val operation = when {
                setMatch != null -> "set"
                command.contains("tang") || command.contains("to len") -> "up"
                command.contains("giam") || command.contains("nho lai") -> "down"
                else -> "read"
            }
            val label = when (volumeStream) {
                "ring" -> "chuông"
                "notification" -> "thông báo"
                "alarm" -> "báo thức"
                else -> "cuộc gọi"
            }
            return JSONObject()
                .put("kind", "device_volume")
                .put("stream", volumeStream)
                .put("operation", operation)
                .put("value", setMatch?.groupValues?.getOrNull(1)?.toIntOrNull()?.coerceIn(0, 100))
                .put("label", label)
        }

        val mediaVolumeSet = Regex(
            """(?:dat|chinh|de)\s+am\s+luong\s*(?:nhac|phim|media)?\s*(?:len|xuong|ve|thanh)?\s*(\d{1,3})\s*%?"""
        ).find(command)
        if (mediaVolumeSet != null) {
            return JSONObject()
                .put("kind", "media_control")
                .put("action", "volume_set")
                .put("volumeValue", mediaVolumeSet.groupValues[1].toIntOrNull()?.coerceIn(0, 100) ?: 50)
        }
        if (
            command.contains("tang am luong nhac") ||
            command.contains("tang am luong phim") ||
            command.contains("mo nhac to len") ||
            command.contains("nhac to len") ||
            command == "to len" ||
            command == "tang am luong"
        ) {
            return JSONObject().put("kind", "media_control").put("action", "volume_up")
        }
        if (
            command.contains("giam am luong nhac") ||
            command.contains("giam am luong phim") ||
            command.contains("mo nhac nho lai") ||
            command.contains("nhac nho lai") ||
            command.contains("nho nhac lai") ||
            command == "nho lai" ||
            command == "giam am luong"
        ) {
            return JSONObject().put("kind", "media_control").put("action", "volume_down")
        }

        val isMediaLaunch = command.startsWith("mo nhac") ||
            command.startsWith("mo bai") || command.startsWith("mo ca khuc") ||
            command.startsWith("mo phim") || command.startsWith("mo video") ||
            command.startsWith("bat nhac") || command.startsWith("bat bai")
        if (!isMediaLaunch && (command.startsWith("mo ") || command.startsWith("bat "))) {
            val appName = command.substringAfter(' ').trim()
            if (appName.isNotBlank()) {
                return JSONObject()
                    .put("kind", "open_app")
                    .put("appName", appName.take(120))
            }
        }

        val messagePattern = Regex(
            """(?:nhắn\\s*(?:tin)?(?:\\s*(?:zalo|messenger|sms))?\\s*(?:cho|tới|đến)\\s+|soạn\\s*(?:tin nhắn|sms)\\s*(?:cho|tới|đến)\\s+)([^:,\\n]+?)(?:\\s+(?:là|rằng|nội dung|:)\\s+(.+))?$""",
            RegexOption.IGNORE_CASE
        )
        val messageMatch = messagePattern.find(rawCommand.trim())
        if (messageMatch != null || command.startsWith("nhan tin") ||
            command.startsWith("nhan zalo") || command.startsWith("soan tin nhan")
        ) {
            val target = messageMatch?.groupValues?.getOrNull(1)?.trim().orEmpty().ifBlank { "Anh Sơn" }
            val body = messageMatch?.groupValues?.getOrNull(2)?.trim().orEmpty()
                .ifBlank { "Chào bạn, nhắn từ Vĩ Lương Business" }
            val channel = when {
                command.contains("messenger") -> "messenger"
                command.contains("sms") || command.startsWith("soan tin nhan") ||
                    command.startsWith("soan sms") -> "sms"
                else -> "zalo"
            }
            return JSONObject()
                .put("kind", "send_message")
                .put("contactName", target.take(160))
                .put("channel", channel)
                .put("messageText", body.take(1000))
        }

        val callPattern = Regex(
            """(?:gọi\\s*(?:điện(?:\\s*thoại)?|ngay)?\\s*(?:cho|tới|đến|số)\\s+)(.+)$""",
            RegexOption.IGNORE_CASE
        )
        val callMatch = callPattern.find(rawCommand.trim())
        if (callMatch != null) {
            val target = callMatch.groupValues[1]
                .replace(Regex("""\\b(?:giúp\\s+tôi|cho\\s+tôi|nhé|nha|đi)\\b""", RegexOption.IGNORE_CASE), "")
                .trim()
            if (target.isNotBlank() && !target.contains("trợ lý", ignoreCase = true) &&
                !target.contains("vĩ lương", ignoreCase = true)
            ) {
                return JSONObject()
                    .put("kind", "call_contact")
                    .put("contactName", target.take(160))
            }
        }
        return null
    }

    private fun normalize(value: String): String {
        val decomposed = Normalizer.normalize(value.lowercase(Locale.ROOT), Normalizer.Form.NFD)
        val output = StringBuilder()
        var pendingSpace = false
        for (character in decomposed) {
            val current = if (character == 'đ') 'd' else character
            if (Character.getType(current) == Character.NON_SPACING_MARK.toInt()) continue
            when {
                current.isLetterOrDigit() -> {
                    if (pendingSpace && output.isNotEmpty()) output.append(' ')
                    output.append(current)
                    pendingSpace = false
                }
                current.isWhitespace() -> pendingSpace = output.isNotEmpty()
                else -> pendingSpace = output.isNotEmpty()
            }
        }
        return output.toString().trim()
    }
}
