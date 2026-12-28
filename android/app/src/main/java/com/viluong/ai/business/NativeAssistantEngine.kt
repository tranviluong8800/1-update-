package com.viluong.ai.business

import android.content.Context
import android.util.Log
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.InputStream
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.LinkedHashMap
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
    private const val MAX_SYSTEM_PROMPT_CHARS = 32_000
    private const val MAX_USER_PROMPT_CHARS = 48_000
    private const val MAX_HISTORY_MESSAGES = 12
    private const val MAX_HISTORY_MESSAGE_CHARS = 8_000
    private const val MAX_IMAGE_BASE64_CHARS = 12 * 1024 * 1024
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

    private class NativeAssistantHttpException(val statusCode: Int, message: String) : IllegalStateException(message)

    /** One-slot transport using the existing encrypted API vault. React never sends API Key material. */
    @JvmStatic
    fun completeConfiguredSlot(context: Context, request: JSONObject): JSONObject {
        var credentialForRedaction = ""
        return try {
            val slotId = request.optString("slotId").trim()
            require(slotId.isNotEmpty()) { "Thiếu ID khe API Key." }
            val config = NativeApiKeyVault.readConfig(context)
            val slots = config.optJSONArray("slots") ?: JSONArray()
            var selected: JSONObject? = null
            for (index in 0 until slots.length()) {
                val candidate = slots.optJSONObject(index) ?: continue
                if (candidate.optString("id") == slotId) { selected = candidate; break }
            }
            val slot = selected ?: throw IllegalStateException("Không tìm thấy khe API Key trong Android Keystore.")
            if (!slot.optBoolean("enabled", true) || slot.optString("status") == "disabled") {
                throw IllegalStateException("Khe API Key này đang bị tắt.")
            }
            val apiKey = slot.optString("apiKey").trim()
            credentialForRedaction = apiKey
            require(apiKey.length > 5) { "Khe API Key chưa có khóa hợp lệ." }
            val systemPrompt = request.optString("systemPrompt").trim()
            val userPrompt = request.optString("userPrompt").trim()
            validateRequestText(systemPrompt, userPrompt)

            val provider = slot.optString("provider", "gemini").lowercase()
            val rawModel = slot.optString("model").trim().ifBlank { defaultModel(provider) }
            val model = if (provider == "gemini") {
                val normalized = rawModel.trimStart('/')
                    .replace(Regex("^models/", RegexOption.IGNORE_CASE), "")
                    .replace(Regex(":generateContent$", RegexOption.IGNORE_CASE), "")
                if (normalized.matches(Regex("^(gemini-pro|gemini-pro-vision|gemini-1\\.0-.*|gemini-1\\.5-.*|gemini-2\\.0-.*|gemini-4-hydrogen)$", RegexOption.IGNORE_CASE))) {
                    "gemini-2.5-flash"
                } else normalized.ifBlank { "gemini-2.5-flash" }
            } else rawModel

            val history = boundedHistory(request.optJSONArray("history"))
            val timeoutMs = request.optInt("timeoutMs", CONNECT_TIMEOUT_MS).coerceIn(5_000, 120_000)
            val temperature = request.optDouble("temperature", 0.4).coerceIn(0.0, 2.0)
            val imageBase64 = request.optString("imageBase64").trim()
            require(imageBase64.length <= MAX_IMAGE_BASE64_CHARS) { "Ảnh gửi AI vượt giới hạn an toàn 12 MB." }
            val mimeType = request.optString("mimeType").trim().ifBlank { "image/jpeg" }
            val answer = requestConfiguredProvider(
                slot, provider, apiKey, model, systemPrompt, userPrompt, history,
                request.optBoolean("expectJson", false), temperature, timeoutMs, imageBase64, mimeType
            )
            if (answer.isBlank()) throw IllegalStateException("Nhà cung cấp AI trả về nội dung rỗng.")
            JSONObject()
                .put("ok", true).put("text", answer).put("provider", provider)
                .put("slotId", slotId).put("slotIndex", slot.optInt("slotIndex", 1)).put("model", model)
        } catch (error: Throwable) {
            val statusCode = (error as? NativeAssistantHttpException)?.statusCode ?: 0
            JSONObject()
                .put("ok", false)
                .put("statusCode", statusCode)
                .put("errorCode", if (statusCode == 401 || statusCode == 403) "AUTH_INVALID" else if (statusCode == 402 || statusCode == 429) "QUOTA_EXHAUSTED" else "NATIVE_AI_ERROR")
                .put("message", redactCredential(error.message.orEmpty(), credentialForRedaction)
                    .ifBlank { "Không thể gọi AI bằng Native Android." })
        }
    }


    /** Transcribes a short WAV chunk from Media3's decoded audio using configured AI credentials. */
    @JvmStatic
    fun transcribeConfiguredAudio(context: Context, request: JSONObject): JSONObject {
        var lastError: Throwable? = null
        val audioBase64 = request.optString("audioBase64").trim()
        require(audioBase64.isNotBlank() && audioBase64.length <= 2_000_000) {
            "Đoạn âm thanh ASR trống hoặc vượt giới hạn."
        }
        val mimeType = request.optString("mimeType", "audio/wav").ifBlank { "audio/wav" }
        val requestedSlotId = request.optString("slotId").trim()
        val candidates = enabledCandidates(context).filter {
            requestedSlotId.isBlank() || it.optString("id") == requestedSlotId
        }
        require(candidates.isNotEmpty()) { "Chưa có API Key AI phù hợp để nhận dạng lời thoại." }
        for (slot in candidates) {
            try {
                val provider = slot.optString("provider", "gemini").lowercase()
                val apiKey = slot.optString("apiKey").trim()
                val transcript = when (provider) {
                    "gemini" -> transcribeGeminiAudio(slot, apiKey, audioBase64, mimeType)
                    "openai", "groq", "custom" -> transcribeOpenAiCompatibleAudio(
                        slot, provider, apiKey, audioBase64, mimeType
                    )
                    else -> continue
                }
                if (transcript.isNotBlank()) {
                    return JSONObject().put("ok", true).put("text", transcript)
                        .put("provider", provider).put("slotId", slot.optString("id"))
                }
            } catch (error: Throwable) {
                lastError = error
                Log.w(TAG, "Audio transcription provider failed (" + slot.optString("provider") + "): " + error.javaClass.simpleName)
            }
        }
        return JSONObject().put("ok", false)
            .put("message", lastError?.message ?: "Các API Key hiện tại chưa hỗ trợ nhận dạng âm thanh.")
    }

    private fun transcribeGeminiAudio(slot: JSONObject, apiKey: String, audioBase64: String, mimeType: String): String {
        require(apiKey.length > 5) { "Gemini API Key không hợp lệ." }
        val rawModel = slot.optString("model").trim().ifBlank { "gemini-2.5-flash" }
        val model = rawModel.trimStart('/').replace(Regex("^models/", RegexOption.IGNORE_CASE), "")
        val parts = JSONArray()
            .put(JSONObject().put("text", "Nghe đoạn âm thanh phim và chép lại chính xác lời thoại bằng ngôn ngữ gốc. Không dịch, không giải thích, không mô tả âm thanh; chỉ trả về lời thoại nghe được. Nếu không có lời nói thì trả về chuỗi rỗng."))
            .put(JSONObject().put("inlineData", JSONObject().put("mimeType", mimeType).put("data", audioBase64)))
        val body = JSONObject()
            .put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", parts)))
            .put("generationConfig", JSONObject().put("temperature", 0.0).put("maxOutputTokens", 1024))
        val endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
            URLEncoder.encode(model, "UTF-8") + ":generateContent?key=" + URLEncoder.encode(apiKey, "UTF-8")
        val result = postJson(endpoint, body, emptyMap(), 20_000, 35_000)
        val candidate = result.optJSONArray("candidates")?.optJSONObject(0)
            ?: throw providerError(result)
        val responseParts = candidate.optJSONObject("content")?.optJSONArray("parts") ?: JSONArray()
        return buildString {
            for (index in 0 until responseParts.length()) {
                append(responseParts.optJSONObject(index)?.optString("text").orEmpty())
            }
        }.trim()
    }

    private fun transcribeOpenAiCompatibleAudio(
        slot: JSONObject, provider: String, apiKey: String, audioBase64: String, mimeType: String
    ): String {
        require(apiKey.length > 5) { "API Key nhận dạng âm thanh không hợp lệ." }
        val base = when (provider) {
            "openai" -> "https://api.openai.com/v1"
            "groq" -> "https://api.groq.com/openai/v1"
            else -> slot.optString("baseUrl").trim()
                .removeSuffix("/chat/completions").removeSuffix("/responses").removeSuffix("/")
        }
        require(base.startsWith("https://", true)) { "API nhận dạng âm thanh phải dùng HTTPS." }
        val endpoint = NativeAssistantEndpointGuard.requireAllowed(
            if (base.endsWith("/v1")) "$base/audio/transcriptions" else "$base/v1/audio/transcriptions"
        )
        val model = if (provider == "groq") "whisper-large-v3-turbo" else "whisper-1"
        val audio = Base64.decode(audioBase64, Base64.DEFAULT)
        val boundary = "----ViluongASR" + System.nanoTime().toString()
        val connection = (URL(endpoint).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 20_000
            readTimeout = 45_000
            doOutput = true
            setRequestProperty("Authorization", "Bearer $apiKey")
            setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
            setRequestProperty("Accept", "application/json")
        }
        try {
            DataOutputStream(connection.outputStream).use { out ->
                fun field(name: String, value: String) {
                    out.writeBytes("--$boundary\r\n")
                    out.writeBytes("Content-Disposition: form-data; name=\"$name\"\r\n\r\n")
                    out.write(value.toByteArray(StandardCharsets.UTF_8))
                    out.writeBytes("\r\n")
                }
                field("model", model)
                field("response_format", "json")
                out.writeBytes("--$boundary\r\n")
                out.writeBytes("Content-Disposition: form-data; name=\"file\"; filename=\"video-audio.wav\"\r\n")
                out.writeBytes("Content-Type: $mimeType\r\n\r\n")
                out.write(audio)
                out.writeBytes("\r\n--$boundary--\r\n")
                out.flush()
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (status !in 200..299) throw NativeAssistantHttpException(status, "ASR $provider HTTP $status: $response")
            return JSONObject(response).optString("text").trim()
        } finally {
            connection.disconnect()
        }
    }

    /** Native-only fallback using the legacy Gemini service key in its own Keystore vault. */
    @JvmStatic
    fun completeGeminiServiceFallback(context: Context, request: JSONObject): JSONObject {
        var credentialForRedaction = ""
        return try {
            val config = NativeApiKeyVault.readServiceConfig(context)
            val apiKey = config.optString("gemini").trim()
            credentialForRedaction = apiKey
            require(apiKey.length > 5) { "Chưa có Gemini service key trong Android Keystore." }
            val systemPrompt = request.optString("systemPrompt").trim()
            val userPrompt = request.optString("userPrompt").trim()
            validateRequestText(systemPrompt, userPrompt)

            val history = boundedHistory(request.optJSONArray("history"))
            val timeoutMs = request.optInt("timeoutMs", CONNECT_TIMEOUT_MS).coerceIn(5_000, 120_000)
            val temperature = request.optDouble("temperature", 0.4).coerceIn(0.0, 2.0)
            val answer = requestConfiguredGemini(
                apiKey, "gemini-2.5-flash", systemPrompt, userPrompt, history,
                true, temperature, timeoutMs, "", "image/jpeg"
            )
            JSONObject()
                .put("ok", true)
                .put("text", answer)
                .put("provider", "gemini-service-fallback")
                .put("model", "gemini-2.5-flash")
        } catch (error: Throwable) {
            val statusCode = (error as? NativeAssistantHttpException)?.statusCode ?: 0
            JSONObject()
                .put("ok", false)
                .put("statusCode", statusCode)
                .put("errorCode", if (statusCode == 401 || statusCode == 403) "AUTH_INVALID" else if (statusCode == 402 || statusCode == 429) "QUOTA_EXHAUSTED" else "NATIVE_AI_ERROR")
                .put("message", redactCredential(error.message.orEmpty(), credentialForRedaction)
                    .ifBlank { "Không thể gọi Gemini dự phòng bằng Native Android." })
        }
    }

    /** Remove raw and URL-encoded API credentials from provider error text before it crosses the bridge. */
    private fun redactCredential(message: String, apiKey: String): String {
        var safe = message
        val credential = apiKey.trim()
        if (credential.isNotEmpty()) {
            safe = safe.replace(credential, "[REDACTED]")
            val encoded = URLEncoder.encode(credential, "UTF-8")
            if (encoded != credential) safe = safe.replace(encoded, "[REDACTED]")
        }
        return safe.take(700)
    }

    /** Reject oversized prompt/image payloads before allocating a network request. */
    private fun validateRequestText(systemPrompt: String, userPrompt: String) {
        require(systemPrompt.isNotBlank() && userPrompt.isNotBlank()) { "Thiếu nội dung yêu cầu AI." }
        require(systemPrompt.length <= MAX_SYSTEM_PROMPT_CHARS) { "System prompt vượt giới hạn an toàn 32.000 ký tự." }
        require(userPrompt.length <= MAX_USER_PROMPT_CHARS) { "Nội dung gửi AI vượt giới hạn an toàn 48.000 ký tự." }
    }

    /** Keep only the newest bounded context; malformed or blank history entries are ignored. */
    private fun boundedHistory(input: JSONArray?): JSONArray {
        val source = input ?: JSONArray()
        val first = (source.length() - MAX_HISTORY_MESSAGES).coerceAtLeast(0)
        val result = JSONArray()
        for (index in first until source.length()) {
            val item = source.optJSONObject(index) ?: continue
            val text = item.optString("text").trim()
            if (text.isBlank()) continue
            result.put(JSONObject()
                .put("role", if (item.optString("role") == "assistant") "assistant" else "user")
                .put("text", text.take(MAX_HISTORY_MESSAGE_CHARS)))
        }
        return result
    }

    private fun requestConfiguredProvider(
        slot: JSONObject, provider: String, apiKey: String, model: String,
        systemPrompt: String, userPrompt: String, history: JSONArray,
        expectJson: Boolean, temperature: Double, timeoutMs: Int,
        imageBase64: String, mimeType: String
    ): String = when (provider) {
        "gemini" -> requestConfiguredGemini(apiKey, model, systemPrompt, userPrompt, history,
            expectJson, temperature, timeoutMs, imageBase64, mimeType)
        "anthropic" -> requestConfiguredAnthropic(apiKey, model, systemPrompt, userPrompt, history,
            timeoutMs, imageBase64, mimeType)
        "openai", "openrouter", "groq", "deepseek", "custom" ->
            requestConfiguredOpenAiCompatible(slot, provider, apiKey, model, systemPrompt, userPrompt,
                history, expectJson, temperature, timeoutMs, imageBase64, mimeType)
        else -> throw IllegalArgumentException("Nhà cung cấp AI '$provider' chưa được hỗ trợ trong Android.")
    }

    private fun requestConfiguredGemini(
        apiKey: String, model: String, systemPrompt: String, userPrompt: String,
        history: JSONArray, expectJson: Boolean, temperature: Double, timeoutMs: Int,
        imageBase64: String, mimeType: String
    ): String {
        val parts = JSONArray()
        if (imageBase64.isNotBlank()) {
            parts.put(JSONObject().put("inlineData", JSONObject()
                .put("mimeType", mimeType)
                .put("data", imageBase64.replace(Regex("^data:[^;]+;base64,"), ""))))
        }
        val historyBlock = buildString {
            for (index in (history.length() - 6).coerceAtLeast(0) until history.length()) {
                val item = history.optJSONObject(index) ?: continue
                if (isNotEmpty()) append('\n')
                append(if (item.optString("role") == "assistant") "Trợ lý" else "Người dùng")
                    .append(": ").append(item.optString("text"))
            }
        }
        parts.put(JSONObject().put("text", if (historyBlock.isBlank()) userPrompt else "$historyBlock\n\n$userPrompt"))
        val generation = JSONObject().put("temperature", temperature).put("maxOutputTokens", 2048)
        if (expectJson) generation.put("responseMimeType", "application/json")
        val body = JSONObject()
            .put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", systemPrompt))))
            .put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", parts)))
            .put("generationConfig", generation)
        val endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
            URLEncoder.encode(model, "UTF-8") + ":generateContent?key=" + URLEncoder.encode(apiKey, "UTF-8")
        val result = try {
            postJson(endpoint, body, emptyMap(), timeoutMs, timeoutMs)
        } catch (error: NativeAssistantHttpException) {
            if (error.statusCode != 404 || model == "gemini-2.5-flash") throw error
            val fallbackEndpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" +
                URLEncoder.encode(apiKey, "UTF-8")
            postJson(fallbackEndpoint, body, emptyMap(), timeoutMs, timeoutMs)
        }
        val candidates = result.optJSONArray("candidates") ?: JSONArray()
        val candidate = candidates.optJSONObject(0) ?: throw providerError(result)
        val responseParts = candidate.optJSONObject("content")?.optJSONArray("parts") ?: JSONArray()
        return buildString {
            for (index in 0 until responseParts.length()) {
                append(responseParts.optJSONObject(index)?.optString("text").orEmpty())
            }
        }.trim().also { if (it.isBlank()) throw IllegalStateException("Gemini không trả về nội dung văn bản.") }
    }

    private fun requestConfiguredOpenAiCompatible(
        slot: JSONObject, provider: String, apiKey: String, model: String,
        systemPrompt: String, userPrompt: String, history: JSONArray,
        expectJson: Boolean, temperature: Double, timeoutMs: Int,
        imageBase64: String, mimeType: String
    ): String {
        val base = when (provider) {
            "openai" -> "https://api.openai.com/v1"
            "openrouter" -> "https://openrouter.ai/api/v1"
            "groq" -> "https://api.groq.com/openai/v1"
            "deepseek" -> "https://api.deepseek.com/chat/completions"
            else -> slot.optString("baseUrl").trim().ifBlank { "https://api.together.xyz/v1/chat/completions" }
        }
        val endpoint = NativeAssistantEndpointGuard.requireAllowed(normalizeChatEndpoint(base))
        val messages = JSONArray().put(JSONObject().put("role", "system").put("content", systemPrompt))
        for (index in (history.length() - 6).coerceAtLeast(0) until history.length()) {
            val item = history.optJSONObject(index) ?: continue
            messages.put(JSONObject()
                .put("role", if (item.optString("role") == "assistant") "assistant" else "user")
                .put("content", item.optString("text")))
        }
        val userContent: Any = if (imageBase64.isNotBlank()) {
            val encoded = if (imageBase64.startsWith("data:")) imageBase64 else "data:$mimeType;base64,$imageBase64"
            JSONArray()
                .put(JSONObject().put("type", "text").put("text", userPrompt))
                .put(JSONObject().put("type", "image_url").put("image_url", JSONObject().put("url", encoded)))
        } else userPrompt
        messages.put(JSONObject().put("role", "user").put("content", userContent))
        val payload = JSONObject().put("model", model).put("messages", messages)
            .put("temperature", temperature).put("max_tokens", 2048)
        if (expectJson && provider in setOf("openai", "groq", "deepseek")) {
            payload.put("response_format", JSONObject().put("type", "json_object"))
        }
        val headers = LinkedHashMap<String, String>()
        headers["Authorization"] = "Bearer $apiKey"
        if (provider == "openrouter") {
            headers["HTTP-Referer"] = "https://viluong.business"
            headers["X-Title"] = "Vi Luong Business"
        }
        val result = postJson(endpoint, payload, headers, timeoutMs, timeoutMs)
        val choices = result.optJSONArray("choices") ?: JSONArray()
        val first = choices.optJSONObject(0) ?: throw providerError(result)
        return first.optJSONObject("message")?.optString("content").orEmpty().trim()
            .also { if (it.isBlank()) throw IllegalStateException("$provider không trả về nội dung văn bản.") }
    }

    private fun requestConfiguredAnthropic(
        apiKey: String, model: String, systemPrompt: String, userPrompt: String,
        history: JSONArray, timeoutMs: Int, imageBase64: String, mimeType: String
    ): String {
        val messages = JSONArray()
        for (index in (history.length() - 6).coerceAtLeast(0) until history.length()) {
            val item = history.optJSONObject(index) ?: continue
            messages.put(JSONObject()
                .put("role", if (item.optString("role") == "assistant") "assistant" else "user")
                .put("content", item.optString("text")))
        }
        val content = JSONArray()
        if (imageBase64.isNotBlank()) {
            content.put(JSONObject().put("type", "image")
                .put("source", JSONObject().put("type", "base64").put("media_type", mimeType)
                    .put("data", imageBase64.replace(Regex("^data:[^;]+;base64,"), ""))))
        }
        content.put(JSONObject().put("type", "text").put("text", userPrompt))
        messages.put(JSONObject().put("role", "user").put("content", content))
        val body = JSONObject().put("model", model).put("system", systemPrompt)
            .put("max_tokens", 2048).put("messages", messages)
        val result = postJson(
            "https://api.anthropic.com/v1/messages", body,
            mapOf("x-api-key" to apiKey, "anthropic-version" to "2023-06-01"),
            timeoutMs, timeoutMs
        )
        val responseParts = result.optJSONArray("content") ?: JSONArray()
        return buildString {
            for (index in 0 until responseParts.length()) {
                val part = responseParts.optJSONObject(index) ?: continue
                if (part.optString("type") == "text") append(part.optString("text"))
            }
        }.trim().also { if (it.isBlank()) throw IllegalStateException("Anthropic không trả về nội dung văn bản.") }
    }


    data class ReplyResult(
        val text: String,
        val action: JSONObject,
        val parsed: Boolean
    )

    fun reply(context: Context, uid: String, history: List<ChatMessage>): String =
        replyWithAction(context, uid, history).text

    fun replyWithAction(context: Context, uid: String, history: List<ChatMessage>): ReplyResult {
        val latestUserMessage = history.lastOrNull { it.role != "assistant" }?.text.orEmpty()
        val roomPrompt = NativeAssistantRoomContext.build(context, uid, latestUserMessage)
        val activeSystemPrompt = roomPrompt?.optString("systemPrompt")
            ?.takeIf { it.isNotBlank() } ?: SYSTEM_PROMPT
        val candidates = enabledCandidates(context)

        val failures = ArrayList<String>()
        for (slot in candidates) {
            try {
                val answer = requestProvider(slot, history, activeSystemPrompt)
                val normalized = NativeAssistantResponseParser.parse(answer)
                val normalizedReply = normalized.optString("reply").trim()
                if (normalizedReply.isNotBlank()) {
                    return ReplyResult(
                        text = normalizedReply,
                        action = JSONObject(normalized.optJSONObject("action")?.toString() ?: "{}"),
                        parsed = normalized.optBoolean("parsed", false)
                    )
                }
                failures.add("${slot.optString("label", slot.optString("provider"))}: phản hồi rỗng")
            } catch (error: Throwable) {
                val label = slot.optString("label", slot.optString("provider", "AI"))
                val message = redactCredential(
                    error.message.orEmpty(), slot.optString("apiKey")
                ).take(220).ifBlank { "lỗi kết nối" }
                failures.add("$label: $message")
                // Never log the exception object: provider URLs may contain API credentials.
                Log.w(TAG, "AI provider ${slot.optString("provider")} failed (${error.javaClass.simpleName}); trying next configured key.")
            }
        }
        throw IllegalStateException(
            "Không có API AI nào phản hồi thành công. " + failures.joinToString(" · ")
        )
    }

    fun extractOrder(
        context: Context,
        sourceText: String,
        imageBase64: String = "",
        mimeType: String = "image/jpeg"
    ): JSONObject {
        val safeImage = imageBase64.trim()
        require(safeImage.length <= MAX_IMAGE_BASE64_CHARS) {
            "Ảnh đơn hàng vượt giới hạn an toàn 12 MB."
        }
        val safeMimeType = mimeType.lowercase().takeIf {
            it in setOf("image/jpeg", "image/png", "image/webp")
        } ?: "image/jpeg"
        val prompt = NativeAssistantOrderPromptBuilder.build(
            JSONObject().put("text", sourceText).put("hasImage", safeImage.isNotBlank())
        )
        val systemPrompt = prompt.optString("systemPrompt")
        val userPrompt = prompt.optString("userPrompt")
        validateRequestText(systemPrompt, userPrompt)
        val history = JSONArray()
        val failures = ArrayList<String>()
        for (slot in enabledCandidates(context)) {
            val provider = slot.optString("provider", "gemini").lowercase()
            val apiKey = slot.optString("apiKey").trim()
            val model = slot.optString("model").trim().ifBlank { defaultModel(provider) }
            try {
                val raw = requestConfiguredProvider(
                    slot, provider, apiKey, model, systemPrompt, userPrompt, history,
                    true, 0.2, READ_TIMEOUT_MS, safeImage, safeMimeType
                )
                return NativeAssistantOrderParser.parse(raw)
            } catch (error: Throwable) {
                val label = slot.optString("label", slot.optString("provider", "AI"))
                val safeMessage = redactCredential(error.message.orEmpty(), apiKey)
                    .take(180).ifBlank { "không trích xuất được dữ liệu đơn" }
                failures.add("$label: $safeMessage")
                Log.w(TAG, "Order extraction provider $provider failed (${error.javaClass.simpleName}); trying next configured key.")
            }
        }
        throw IllegalStateException(
            "Không phân tích được đơn hàng bằng các API Key đang bật. " + failures.joinToString(" · ")
        )
    }

    private fun enabledCandidates(context: Context): List<JSONObject> {
        val config = try {
            val storedNativeConfig = NativeSettingsStore.get(context, "vl_api_key_manager_v1")
            if (storedNativeConfig.isBlank()) {
                // First native Assistant launch may happen before Compose Settings
                // imports the legacy Android Keystore vault. Read without changing
                // the legacy vault, then cache the verified payload encrypted.
                val existingVaultConfig = NativeApiKeyVault.readConfig(context)
                if ((existingVaultConfig.optJSONArray("slots")?.length() ?: 0) > 0) {
                    NativeSettingsStore.put(context, "vl_api_key_manager_v1", existingVaultConfig.toString())
                }
                existingVaultConfig
            } else JSONObject(storedNativeConfig)
        } catch (error: Throwable) {
            throw IllegalStateException("Không mở được kho API Key bảo mật Android: ${error.message}")
        }
        val slots = config.optJSONArray("slots") ?: JSONArray()
        val candidates = ArrayList<JSONObject>()
        for (index in 0 until slots.length()) {
            val slot = slots.optJSONObject(index) ?: continue
            if (!slot.optBoolean("enabled", true) || slot.optString("apiKey").isBlank()) continue
            candidates.add(JSONObject(slot.toString()))
        }
        if (candidates.isEmpty()) {
            throw IllegalStateException("Chưa có API Key AI đang bật. Vào Cài đặt → AI & API KEY để thêm khóa.")
        }
        return candidates
    }

    private fun requestProvider(slot: JSONObject, history: List<ChatMessage>, systemPrompt: String): String {
        val provider = slot.optString("provider", "gemini").lowercase()
        val apiKey = slot.optString("apiKey").trim()
        val model = slot.optString("model").trim().ifBlank { defaultModel(provider) }
        return when (provider) {
            "gemini" -> requestGemini(apiKey, model, history, systemPrompt)
            "anthropic" -> requestAnthropic(apiKey, model, history, systemPrompt)
            "openai", "openrouter", "groq", "deepseek", "custom" ->
                requestOpenAiCompatible(provider, apiKey, model, slot.optString("baseUrl"), history, systemPrompt)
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

    private fun requestGemini(apiKey: String, model: String, history: List<ChatMessage>, systemPrompt: String): String {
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
        val result = postJson(url, JSONObject().put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", systemPrompt))))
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
        history: List<ChatMessage>,
        systemPrompt: String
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
        messages.put(JSONObject().put("role", "system").put("content", systemPrompt))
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

    private fun requestAnthropic(apiKey: String, model: String, history: List<ChatMessage>, systemPrompt: String): String {
        val messages = JSONArray()
        history.takeLast(24).forEach { item ->
            if (item.text.isBlank()) return@forEach
            messages.put(JSONObject()
                .put("role", if (item.role == "assistant") "assistant" else "user")
                .put("content", JSONArray().put(JSONObject().put("type", "text").put("text", item.text))))
        }
        val result = postJson(
            "https://api.anthropic.com/v1/messages",
            JSONObject().put("model", model).put("system", systemPrompt)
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
        headers: Map<String, String> = emptyMap(),
        connectTimeoutMs: Int = CONNECT_TIMEOUT_MS,
        readTimeoutMs: Int = READ_TIMEOUT_MS
    ): JSONObject {
        var connection: HttpURLConnection? = null
        try {
            connection = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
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
                throw NativeAssistantHttpException(302, "Máy chủ API chuyển hướng yêu cầu; đã chặn để bảo vệ API Key.")
            }
            val stream: InputStream? = if (status in 200..299) connection.inputStream else connection.errorStream
            val responseText = stream?.use(::readLimited).orEmpty()
            val parsed = try { JSONObject(responseText) } catch (_: Throwable) { JSONObject() }
            if (status !in 200..299) {
                val details = parsed.optJSONObject("error")?.optString("message")
                    ?: parsed.optString("message").ifBlank { responseText.take(360) }
                throw NativeAssistantHttpException(status, "HTTP $status: ${details.ifBlank { "Nhà cung cấp từ chối yêu cầu." }}")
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
