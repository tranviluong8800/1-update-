package com.viluong.ai.business

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStream
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

/**
 * Native, WebView-independent chat transport.
 * API keys are read from the Android Keystore-backed NativeSettingsStore.
 */
internal object NativeAssistantEngine {
    private const val TAG = "ViluongNativeAI"
    private const val CONNECT_TIMEOUT_MS = 15_000
    private const val READ_TIMEOUT_MS = 55_000
    private const val MAX_RESPONSE_BYTES = 4 * 1024 * 1024
    private val SYSTEM_PROMPT = """
        Bạn là Trợ lý AI Vĩ Lương Business, hỗ trợ điều hành hoạt động kinh doanh và bán máy móc
        ngành sản xuất giày dép, da, ba lô và túi xách tại Việt Nam.
        Trả lời bằng tiếng Việt, thẳng ý, dễ hiểu, ngắn gọn nhưng đủ thông tin.
        Khi tư vấn máy móc, hãy hỏi rõ sản phẩm, vật liệu, công đoạn, năng suất và ngân sách nếu thiếu dữ liệu.
        Không tự bịa giá, tồn kho, đơn hàng, khách hàng, lịch giao máy hoặc dữ liệu trong ứng dụng.
        Không tự khẳng định đã tạo, sửa, xóa hay đồng bộ dữ liệu khi chưa có kết quả xác nhận từ ứng dụng.
        Với yêu cầu thao tác dữ liệu, hướng dẫn người dùng mở đúng phân hệ và xác nhận trước thao tác ghi hoặc xóa.
    """.trimIndent()

    data class ChatMessage(val role: String, val text: String)

    fun reply(context: Context, history: List<ChatMessage>): String {
        val config = try {
            NativeSettingsStore.getJson(context, "vl_api_key_manager_v1")
        } catch (error: Throwable) {
            throw IllegalStateException("Không mở được kho API Key bảo mật Android: ${error.message}")
        }
        val slots = config.optJSONArray("slots") ?: JSONArray()
        val candidates = ArrayList<JSONObject>()
        for (index in 0 until slots.length()) {
            val slot = slots.optJSONObject(index) ?: continue
            if (!slot.optBoolean("enabled", true)) continue
            if (slot.optString("apiKey").isBlank()) continue
            candidates.add(JSONObject(slot.toString()))
        }
        if (candidates.isEmpty()) {
            throw IllegalStateException("Chưa có API Key AI đang bật. Vào Cài đặt → AI & API KEY để thêm khóa.")
        }

        val failures = ArrayList<String>()
        for (slot in candidates) {
            try {
                val answer = requestProvider(slot, history)
                if (answer.isNotBlank()) return answer
                failures.add("${slot.optString("label", slot.optString("provider"))}: phản hồi rỗng")
            } catch (error: Throwable) {
                val label = slot.optString("label", slot.optString("provider", "AI"))
                val message = error.message?.take(220).orEmpty().ifBlank { "lỗi kết nối" }
                failures.add("$label: $message")
                Log.w(TAG, "AI provider ${slot.optString("provider")} failed; trying next configured key.", error)
            }
        }
        throw IllegalStateException(
            "Không có API AI nào phản hồi thành công. " + failures.joinToString(" · ")
        )
    }

    private fun requestProvider(slot: JSONObject, history: List<ChatMessage>): String {
        val provider = slot.optString("provider", "gemini").lowercase()
        val apiKey = slot.optString("apiKey").trim()
        val model = slot.optString("model").trim().ifBlank { defaultModel(provider) }
        return when (provider) {
            "gemini" -> requestGemini(apiKey, model, history)
            "anthropic" -> requestAnthropic(apiKey, model, history)
            "openai", "openrouter", "groq", "deepseek", "custom" ->
                requestOpenAiCompatible(provider, apiKey, model, slot.optString("baseUrl"), history)
            else -> throw IllegalArgumentException("Nhà cung cấp AI '$provider' chưa được hỗ trợ trong Android.")
        }
    }

    private fun defaultModel(provider: String): String = when (provider) {
        "gemini" -> "gemini-2.5-flash"
        "openai", "custom" -> "gpt-4o-mini"
        "openrouter" -> "meta-llama/llama-3.3-70b-instruct:free"
        "groq" -> "llama-3.3-70b-versatile"
        "deepseek" -> "deepseek-chat"
        "anthropic" -> "claude-3-5-haiku-latest"
        else -> "gpt-4o-mini"
    }

    private fun requestGemini(apiKey: String, model: String, history: List<ChatMessage>): String {
        val contents = JSONArray()
        history.takeLast(24).forEach { message ->
            if (message.text.isBlank()) return@forEach
            contents.put(JSONObject()
                .put("role", if (message.role == "assistant") "model" else "user")
                .put("parts", JSONArray().put(JSONObject().put("text", message.text))))
        }
        if (contents.length() == 0) throw IllegalArgumentException("Chưa có nội dung câu hỏi.")
        val url = "https://generativelanguage.googleapis.com/v1beta/models/" +
            URLEncoder.encode(model, "UTF-8") + ":generateContent?key=" + URLEncoder.encode(apiKey, "UTF-8")
        val result = postJson(url, JSONObject().put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", SYSTEM_PROMPT))))
            .put("contents", contents)
            .put("generationConfig", JSONObject().put("temperature", 0.5).put("maxOutputTokens", 2048)))
        val candidates = result.optJSONArray("candidates") ?: JSONArray()
        val candidate = candidates.optJSONObject(0) ?: throw providerError(result)
        val parts = candidate.optJSONObject("content")?.optJSONArray("parts") ?: JSONArray()
        val answer = buildString {
            for (index in 0 until parts.length()) {
                val part = parts.optJSONObject(index) ?: continue
                append(part.optString("text"))
            }
        }.trim()
        if (answer.isBlank()) throw IllegalStateException("Gemini không trả về nội dung văn bản.")
        return answer
    }

    private fun requestOpenAiCompatible(
        provider: String,
        apiKey: String,
        model: String,
        customBaseUrl: String,
        history: List<ChatMessage>
    ): String {
        val base = when (provider) {
            "openai" -> "https://api.openai.com/v1"
            "openrouter" -> "https://openrouter.ai/api/v1"
            "groq" -> "https://api.groq.com/openai/v1"
            "deepseek" -> "https://api.deepseek.com/v1"
            else -> customBaseUrl.trim().trimEnd('/')
        }
        val endpoint = normalizeChatEndpoint(base)
        require(endpoint.startsWith("https://", true)) { "API Base URL tùy chỉnh phải dùng HTTPS." }
        val messages = JSONArray()
        messages.put(JSONObject().put("role", "system").put("content", SYSTEM_PROMPT))
        history.takeLast(24).forEach { item ->
            if (item.text.isBlank()) return@forEach
            val role = if (item.role == "assistant") "assistant" else "user"
            messages.put(JSONObject().put("role", role).put("content", item.text))
        }
        val result = postJson(endpoint, JSONObject()
            .put("model", model)
            .put("messages", messages)
            .put("temperature", 0.5)
            .put("max_tokens", 2048),
            mapOf("Authorization" to "Bearer $apiKey"))
        val choices = result.optJSONArray("choices") ?: JSONArray()
        val first = choices.optJSONObject(0) ?: throw providerError(result)
        val answer = first.optJSONObject("message")?.optString("content").orEmpty().trim()
        if (answer.isBlank()) throw IllegalStateException("$provider không trả về nội dung văn bản.")
        return answer
    }

    private fun requestAnthropic(apiKey: String, model: String, history: List<ChatMessage>): String {
        val messages = JSONArray()
        history.takeLast(24).forEach { item ->
            if (item.text.isBlank()) return@forEach
            messages.put(JSONObject()
                .put("role", if (item.role == "assistant") "assistant" else "user")
                .put("content", JSONArray().put(JSONObject().put("type", "text").put("text", item.text))))
        }
        val result = postJson(
            "https://api.anthropic.com/v1/messages",
            JSONObject().put("model", model).put("system", SYSTEM_PROMPT)
                .put("max_tokens", 2048).put("messages", messages),
            mapOf("x-api-key" to apiKey, "anthropic-version" to "2023-06-01")
        )
        val parts = result.optJSONArray("content") ?: JSONArray()
        val answer = buildString {
            for (index in 0 until parts.length()) {
                val part = parts.optJSONObject(index) ?: continue
                if (part.optString("type") == "text") append(part.optString("text"))
            }
        }.trim()
        if (answer.isBlank()) throw IllegalStateException("Anthropic không trả về nội dung văn bản.")
        return answer
    }

    private fun normalizeChatEndpoint(baseUrl: String): String {
        var base = baseUrl.trim().trimEnd('/')
        require(base.isNotBlank()) { "Chưa nhập API Base URL cho nhà cung cấp tùy chỉnh." }
        if (base.endsWith("/chat/completions", true)) return base
        if (base.endsWith("/v1", true)) return "$base/chat/completions"
        return "$base/v1/chat/completions"
    }

    private fun postJson(
        endpoint: String,
        body: JSONObject,
        headers: Map<String, String> = emptyMap()
    ): JSONObject {
        var connection: HttpURLConnection? = null
        try {
            connection = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                doOutput = true
                useCaches = false
                // API credentials are sent in headers or query parameters. Never
                // follow an untrusted 3xx target with those credentials attached.
                instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                headers.forEach { (key, value) -> setRequestProperty(key, value) }
            }
            connection.outputStream.use { output ->
                output.write(body.toString().toByteArray(StandardCharsets.UTF_8))
                output.flush()
            }
            val status = connection.responseCode
            if (status in 300..399) {
                throw IllegalStateException("Máy chủ API chuyển hướng yêu cầu; đã chặn để bảo vệ API Key.")
            }
            val stream: InputStream? = if (status in 200..299) connection.inputStream else connection.errorStream
            val responseText = stream?.use(::readLimited).orEmpty()
            val parsed = try { JSONObject(responseText) } catch (_: Throwable) { JSONObject() }
            if (status !in 200..299) {
                val details = parsed.optJSONObject("error")?.optString("message")
                    ?: parsed.optString("message").ifBlank { responseText.take(360) }
                throw IllegalStateException("HTTP $status: ${details.ifBlank { "Nhà cung cấp từ chối yêu cầu." }}")
            }
            return parsed
        } finally {
            connection?.disconnect()
        }
    }

    private fun readLimited(stream: InputStream): String {
        val output = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        var total = 0
        while (true) {
            val read = stream.read(buffer)
            if (read < 0) break
            total += read
            if (total > MAX_RESPONSE_BYTES) throw IllegalStateException("Phản hồi AI vượt giới hạn 4 MB.")
            output.write(buffer, 0, read)
        }
        return output.toString("UTF-8")
    }

    private fun providerError(response: JSONObject): Exception {
        val message = response.optJSONObject("error")?.optString("message").orEmpty()
        return IllegalStateException(message.ifBlank { "Nhà cung cấp AI không trả về lựa chọn phù hợp." })
    }
}
