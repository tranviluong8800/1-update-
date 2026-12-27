package com.viluong.ai.business

import org.json.JSONException
import org.json.JSONObject

/**
 * Parses and bounds structured assistant output on Android before it crosses the
 * Capacitor bridge. The WebView receives only a small, normalized action contract.
 *
 * This parser does not execute actions. Calls, messages, orders and other side
 * effects remain subject to their existing app/UI confirmation boundaries.
 */
internal object NativeAssistantResponseParser {
    private val allowedActions = setOf(
        "weather_query", "shopping", "play_music", "call_contact",
        "send_message", "open_app", "read_notifications", "create_order",
        "search_web", "chat", "play_movie", "search_media", "web_embed",
        "switch_source"
    )

    @JvmStatic
    fun parse(raw: String): JSONObject {
        val source = raw.trim()
        if (source.isEmpty()) return fallback("")
        val candidate = extractJson(source) ?: return fallback(source)
        val parsed = try {
            JSONObject(candidate)
        } catch (_: JSONException) {
            return fallback(source)
        }

        val reply = boundedString(parsed, "reply", 4000).ifBlank { source.take(4000) }
        val requestedAction = boundedString(parsed, "actionType", 48).lowercase()
        val actionType = requestedAction.takeIf { it in allowedActions } ?: "chat"
        val action = JSONObject().put("type", actionType)

        val mediaKind = boundedString(parsed, "mediaKind", 12).lowercase()
        if (mediaKind == "music" || mediaKind == "movie") action.put("mediaKind", mediaKind)
        if (parsed.has("searchOnly") && !parsed.isNull("searchOnly")) {
            action.put("searchOnly", parsed.optBoolean("searchOnly", false))
        }

        copyString(parsed, action, "productQuery", 500)
        copyString(parsed, action, "songTitle", 300)
        copyString(parsed, action, "artist", 200)
        copyString(parsed, action, "contactName", 160)
        copyString(parsed, action, "phone", 40)
        copyString(parsed, action, "messageText", 1000)
        copyString(parsed, action, "appName", 120)
        copyString(parsed, action, "searchQuery", 500, "query")
        copyString(parsed, action, "cityName", 120)
        if (parsed.has("askTonight") && !parsed.isNull("askTonight")) {
            action.put("askTonight", parsed.optBoolean("askTonight", false))
        }

        return JSONObject()
            .put("reply", reply)
            .put("action", action)
            .put("parsed", true)
    }

    private fun extractJson(source: String): String? {
        var cleaned = source
            .removePrefix("\u0060\u0060\u0060json")
            .removePrefix("\u0060\u0060\u0060")
            .removeSuffix("\u0060\u0060\u0060")
            .trim()
        val first = cleaned.indexOf('{')
        val last = cleaned.lastIndexOf('}')
        if (first < 0 || last <= first) return null
        cleaned = cleaned.substring(first, last + 1)
        return cleaned.takeIf { it.length <= 64 * 1024 }
    }

    private fun boundedString(source: JSONObject, key: String, maxLength: Int): String {
        val value = source.opt(key)
        if (value !is String) return ""
        return value.replace(Regex("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F]"), " ")
            .trim().take(maxLength)
    }

    private fun copyString(
        source: JSONObject,
        target: JSONObject,
        sourceKey: String,
        maxLength: Int,
        targetKey: String = sourceKey
    ) {
        val value = boundedString(source, sourceKey, maxLength)
        if (value.isNotBlank()) target.put(targetKey, value)
    }

    private fun fallback(raw: String): JSONObject =
        JSONObject()
            .put("reply", raw.take(4000))
            .put("action", JSONObject().put("type", "chat"))
            .put("parsed", false)
}
