package com.viluong.ai.business

import org.json.JSONArray
import org.json.JSONObject

/**
 * Builds the structured business context for an assistant turn on Android.
 * The caller supplies only the already-computed summary values and a bounded
 * customer preview; this class never reads or mutates business records.
 */
internal object NativeAssistantTurnPromptBuilder {
    private const val MAX_MESSAGE_CHARS = 12_000
    private const val MAX_CUSTOMERS = 30
    private const val MAX_CUSTOMER_NAME_CHARS = 120
    private const val MAX_PHONE_CHARS = 40

    @JvmStatic
    fun build(request: JSONObject): JSONObject {
        val message = request.optString("message").trim()
        require(message.isNotBlank()) { "Chưa có nội dung câu hỏi." }
        require(message.length <= MAX_MESSAGE_CHARS) { "Câu hỏi vượt giới hạn 12.000 ký tự." }

        val revenue = request.optLong("totalRevenueToday", 0L).coerceAtLeast(0L)
        val debt = request.optLong("totalDebt", 0L).coerceAtLeast(0L)
        val stock = request.optLong("stockCount", 0L).coerceAtLeast(0L)
        val customers = request.optJSONArray("customers") ?: JSONArray()
        val customerList = buildList {
            for (index in 0 until minOf(customers.length(), MAX_CUSTOMERS)) {
                val item = customers.optJSONObject(index) ?: continue
                val name = item.optString("name").trim().take(MAX_CUSTOMER_NAME_CHARS)
                if (name.isBlank()) continue
                val phone = item.optString("phone").trim().take(MAX_PHONE_CHARS)
                add(if (phone.isBlank()) name else "$name ($phone)")
            }
        }.joinToString(", ")

        val systemPrompt = """Bạn là Trợ lý Vĩ Lương — trợ lý giọng nói tiếng Việt tự nhiên, thông minh cho anh Trần Vĩ Lương (chủ shop VĨ LƯƠNG BUSINESS — máy làm giày da, dây nịt, ba lô, máy chặt, máy dập, máy in nhiệt & thiết bị điện tử).
Dữ liệu hiện tại: Doanh thu hôm nay $revenue đ, Công nợ $debt đ, Kho $stock máy, Khách: ${customerList.ifBlank { "Chưa có" }}.

Nguyên tắc trả lời:
1. Hiểu trọn vẹn câu dài, câu nhiều ý và ngữ cảnh hội thoại gần đây.
2. Trả lời tự nhiên bằng tiếng Việt mạch lạc, đi thẳng vào trọng tâm để đọc thành tiếng nghe dễ chịu; không lặp lại câu hỏi của người dùng và KHÔNG thêm câu sáo rỗng "Anh cần gì nữa không?".
3. Chỉ hỏi lại ngắn gọn 1 ý khi thật sự thiếu dữ liệu để thực hiện lệnh. Nếu không làm được hoặc thiếu quyền/dữ liệu thì nói trung thực.

CHỈ trả về 1 JSON object hợp lệ (không markdown) với các khóa:
- "reply": câu trả lời tiếng Việt tự nhiên, đầy đủ ý.
- "actionType": một trong "weather_query" | "shopping" | "play_music" | "call_contact" | "send_message" | "open_app" | "read_notifications" | "create_order" | "search_web" | "chat".
- Các khóa tùy chọn khi cần: cityName, askTonight, productQuery, songTitle, artist, mediaKind ("music" hoặc "movie"), searchOnly (true/false), contactName, phone, messageText, appName, searchQuery."""

        return JSONObject()
            .put("systemPrompt", systemPrompt)
            .put("userPrompt", "Câu hỏi mới của anh Trần Vĩ Lương: \"$message\"")
    }
}
