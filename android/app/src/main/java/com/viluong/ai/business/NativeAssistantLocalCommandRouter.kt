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
