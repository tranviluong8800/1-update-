package com.viluong.ai.business

import android.net.Uri
import android.view.View
import android.view.ViewGroup
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

/**
 * Hosts the parallel Compose UI above the existing Capacitor activity.
 * This keeps one Activity, one Capacitor bridge and the existing embedded WebView.
 */
object NativeShellOverlayHost {
    private const val OVERLAY_TAG = "vl_native_shell_compose_overlay"

    private const val LEGACY_BROWSER_DATA_SCRIPT = """
        (function(){
            try {
                function readArray(key) {
                    try {
                        var value = JSON.parse(localStorage.getItem(key) || '[]');
                        return Array.isArray(value) ? value : [];
                    } catch (e) { return []; }
                }
                return JSON.stringify({
                    history: readArray('vl_mini_browser_history_v1'),
                    bookmarks: readArray('vl_web_saved_pages_v1'),
                    customSources: readArray('vl_mini_browser_custom_sources_v1'),
                    desktopMode: localStorage.getItem('vl_web_desktop_mode_v1'),
                    adBlockEnabled: localStorage.getItem('vl_web_ad_block_enabled_v1'),
                    autoTranslate: localStorage.getItem('web_auto_translate_vi')
                });
            } catch (e) { return ''; }
        })()
    """

    @JvmStatic
    fun show(activity: MainActivity, firebaseUid: String, targetTab: String? = null) {
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed || firebaseUid.isBlank()) return@runOnUiThread
            val requestedTab = targetTab?.trim()?.takeIf {
                it in setOf("web", "assistant", "orders", "notifications", "history", "settings")
            }
            if (requestedTab != null) NativeShellNavigation.navigate(requestedTab)
            val appWebView = activity.getBridge()?.getWebView()
            if (appWebView == null) {
                showOverlayNow(activity, firebaseUid)
                return@runOnUiThread
            }
            try {
                // Import legacy Web browser data before Compose reads Native Shell preferences.
                // This reuses the existing Capacitor WebView; no additional WebView is created.
                appWebView.evaluateJavascript(LEGACY_BROWSER_DATA_SCRIPT) { raw ->
                    if (!activity.isFinishing && !activity.isDestroyed) {
                        migrateLegacyBrowserData(activity, raw)
                        showOverlayNow(activity, firebaseUid)
                    }
                }
            } catch (_: Throwable) {
                showOverlayNow(activity, firebaseUid)
            }
        }
    }

    private fun migrateLegacyBrowserData(activity: MainActivity, raw: String?) {
        try {
            val payloadText = JSONTokener(raw ?: "null").nextValue() as? String ?: return
            if (payloadText.isBlank()) return
            migrateLegacyBrowserData(activity, JSONObject(payloadText))
        } catch (_: Throwable) {
            // Bad or unavailable legacy localStorage must never block Native Shell startup.
        }
    }

    @JvmStatic
    fun migrateLegacyBrowserData(context: android.content.Context, payload: JSONObject) {
        // Each preference write is checked. The one-time legacy migration must not
        // mark itself complete after silently losing browser history or bookmarks.
        val historyPrefs = context.getSharedPreferences("vl_native_web_history", android.content.Context.MODE_PRIVATE)
        val existingHistory = JSONArray(historyPrefs.getString("entries", "[]") ?: "[]")
        val importedHistory = payload.optJSONArray("history") ?: JSONArray()
        check(historyPrefs.edit().putString(
            "entries",
            mergeEntries(existingHistory, importedHistory, 40, payload.optJSONArray("customSources") ?: JSONArray()).toString()
        ).commit()) { "Không lưu được lịch sử trình duyệt cũ." }

        val bookmarkPrefs = context.getSharedPreferences("vl_native_web_bookmarks", android.content.Context.MODE_PRIVATE)
        val existingBookmarks = JSONArray(bookmarkPrefs.getString("entries", "[]") ?: "[]")
        val importedBookmarks = payload.optJSONArray("bookmarks") ?: JSONArray()
        check(bookmarkPrefs.edit().putString(
            "entries",
            mergeEntries(existingBookmarks, importedBookmarks, 100, JSONArray()).toString()
        ).commit()) { "Không lưu được dấu trang trình duyệt cũ." }

        val customPrefs = context.getSharedPreferences("vl_native_web_custom_sources", android.content.Context.MODE_PRIVATE)
        val existingCustom = JSONArray(customPrefs.getString("entries", "[]") ?: "[]")
        val importedCustom = payload.optJSONArray("customSources") ?: JSONArray()
        check(customPrefs.edit().putString(
            "entries",
            mergeCustomSources(existingCustom, importedCustom, 40).toString()
        ).commit()) { "Không lưu được nguồn tìm kiếm tùy chỉnh cũ." }

        val settings = context.getSharedPreferences("vl_web_settings", android.content.Context.MODE_PRIVATE)
        val editor = settings.edit()
        var changed = false
        if (!settings.contains("desktop_mode")) {
            parseLegacyBoolean(payload.optString("desktopMode", ""))?.let {
                editor.putBoolean("desktop_mode", it)
                changed = true
            }
        }
        if (!settings.contains("ad_block_enabled")) {
            parseLegacyBoolean(payload.optString("adBlockEnabled", ""))?.let {
                editor.putBoolean("ad_block_enabled", it)
                changed = true
            }
        }
        if (!settings.contains("auto_translate_vi")) {
            parseLegacyBoolean(payload.optString("autoTranslate", ""))?.let {
                editor.putBoolean("auto_translate_vi", it)
                changed = true
            }
        }
        if (changed) {
            check(editor.commit()) { "Không lưu được cài đặt trình duyệt cũ." }
        }
    }

    private fun parseLegacyBoolean(value: String): Boolean? = when (value.trim().lowercase()) {
        "true" -> true
        "false" -> false
        else -> null
    }

    private fun mergeCustomSources(existing: JSONArray, imported: JSONArray, limit: Int): JSONArray {
        val merged = JSONArray()
        val seen = HashSet<String>()
        fun append(source: JSONArray) {
            for (index in 0 until source.length()) {
                if (merged.length() >= limit) break
                val item = source.optJSONObject(index) ?: continue
                val id = item.optString("id", "").trim()
                val name = item.optString("name", "").trim()
                val rawTemplate = item.optString("searchUrlTemplate", "").trim()
                if (!id.startsWith("custom:") || name.length < 2 || rawTemplate.isBlank()) continue
                val sampleUrl = (if (rawTemplate.startsWith("https://", true)) rawTemplate else "https://$rawTemplate")
                    .replace("{query}", "test")
                val parsed = try { Uri.parse(sampleUrl) } catch (_: Throwable) { null }
                if (!"https".equals(parsed?.scheme, true) || parsed?.host.isNullOrBlank()) continue
                val domain = item.optString("domain", "").trim().ifBlank { parsed?.host ?: "" }
                if (domain.isBlank() || !seen.add(id)) continue
                merged.put(
                    JSONObject()
                        .put("id", id)
                        .put("name", name)
                        .put("domain", domain)
                        .put("searchUrlTemplate", rawTemplate)
                        .put("packageName", item.optString("packageName", ""))
                        .put("enabled", item.optBoolean("enabled", true))
                        .put("builtin", item.optBoolean("builtin", false))
                )
            }
        }
        // Import legacy changes first so a full Native history cannot hide newer entries.
        append(imported)
        append(existing)
        val builtIns = arrayOf(
            NativeBrowserBuiltIn("custom:chotot", "Chợ Tốt", "www.chotot.com",
                "https://www.chotot.com/mua-ban?q={query}", "com.chotot.vn"),
            NativeBrowserBuiltIn("custom:tgdd", "Thế Giới Di Động", "www.thegioididong.com",
                "https://www.thegioididong.com/tim-kiem?key={query}", ""),
            NativeBrowserBuiltIn("custom:dmx", "Điện Máy Xanh", "www.dienmayxanh.com",
                "https://www.dienmayxanh.com/tim-kiem?key={query}", "")
        )
        builtIns.forEach { source ->
            if (merged.length() >= limit || seen.contains(source.id)) return@forEach
            merged.put(
                JSONObject()
                    .put("id", source.id)
                    .put("name", source.name)
                    .put("domain", source.domain)
                    .put("searchUrlTemplate", source.template)
                    .put("packageName", source.packageName)
                    .put("enabled", false)
                    .put("builtin", true)
            )
            seen.add(source.id)
        }
        return merged
    }

    private data class NativeBrowserBuiltIn(
        val id: String,
        val name: String,
        val domain: String,
        val template: String,
        val packageName: String
    )

    private fun mergeEntries(
        existing: JSONArray,
        imported: JSONArray,
        limit: Int,
        customSources: JSONArray
    ): JSONArray {
        val merged = JSONArray()
        val seen = HashSet<String>()

        fun legacySearchUrl(source: String, query: String): String {
            val encoded = Uri.encode(query)
            if (source.startsWith("custom:")) {
                for (index in 0 until customSources.length()) {
                    val custom = customSources.optJSONObject(index) ?: continue
                    if (custom.optString("id", "") != source) continue
                    val template = custom.optString("searchUrlTemplate", "").trim()
                    if (template.isBlank()) break
                    val base = if (template.startsWith("https://", true)) template else "https://$template"
                    val candidate = if (base.contains("{query}")) {
                        base.replace("{query}", encoded)
                    } else {
                        base + (if (base.contains("?")) "&" else "?") + "q=$encoded"
                    }
                    val parsed = try { Uri.parse(candidate) } catch (_: Throwable) { null }
                    if ("https".equals(parsed?.scheme, true) && !parsed?.host.isNullOrBlank()) return candidate
                    break
                }
            }
            return when (source) {
                "shopee" -> "https://shopee.vn/search?keyword=$encoded"
                "tiktok" -> "https://www.tiktok.com/search/shop?q=$encoded"
                "lazada" -> "https://www.lazada.vn/catalog/?q=$encoded"
                "tiki" -> "https://tiki.vn/search?q=$encoded"
                "sendo" -> "https://www.sendo.vn/tim-kiem?q=$encoded"
                "youtube" -> "https://m.youtube.com/results?search_query=$encoded"
                "chotot", "custom:chotot" -> "https://www.chotot.com/mua-ban?q=$encoded"
                "tgdd", "custom:tgdd" -> "https://www.thegioididong.com/tim-kiem?key=$encoded"
                "dmx", "custom:dmx" -> "https://www.dienmayxanh.com/tim-kiem?key=$encoded"
                else -> "https://www.google.com/search?q=$encoded"
            }
        }

        fun append(source: JSONArray) {
            for (index in 0 until source.length()) {
                if (merged.length() >= limit) break
                val item = source.optJSONObject(index) ?: continue
                var url = item.optString("url", "").trim()
                val query = item.optString("query", "").trim()
                if (!(url.startsWith("https://", true) || url.startsWith("http://", true))) {
                    if (query.isBlank()) continue
                    url = if (query.startsWith("https://", true) || query.startsWith("http://", true)) {
                        query
                    } else {
                        legacySearchUrl(item.optString("source", "web"), query)
                    }
                }
                val parsed = try { Uri.parse(url) } catch (_: Throwable) { null }
                if (!(("https".equals(parsed?.scheme, true) || "http".equals(parsed?.scheme, true))
                    && !parsed?.host.isNullOrBlank())) continue
                if (!seen.add(url)) continue
                val title = item.optString("title", "").ifBlank { query.ifBlank { url } }
                merged.put(JSONObject().put("title", title).put("url", url))
            }
        }

        // Import legacy changes first so a full Native history cannot hide newer entries.
        append(imported)
        append(existing)
        return merged
    }

    private fun showOverlayNow(activity: MainActivity, firebaseUid: String) {
        if (activity.isFinishing || activity.isDestroyed) return
        val root = activity.findViewById<ViewGroup>(android.R.id.content) ?: return
        try {
            activity.getBridge()?.getWebView()?.evaluateJavascript(
                "window.dispatchEvent(new Event('vl:native-shell-open'));window.dispatchEvent(new Event('vl:pause-external-media'));",
                null
            )
        } catch (_: Throwable) {
        }
        EmbeddedBrowserManager.getInstance().setNativeShellOverlaySuppressed(activity, true)
        val existing = root.findViewWithTag<ComposeView>(OVERLAY_TAG)
        if (existing != null && existing.contentDescription == firebaseUid) {
            existing.visibility = View.VISIBLE
            return
        }
        if (existing != null) {
            root.removeView(existing)
            existing.disposeComposition()
        }

        val overlay = ComposeView(activity).apply {
            tag = OVERLAY_TAG
            contentDescription = firebaseUid
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            setContent {
                ViluongNativeTheme {
                    ViluongNativeShell(firebaseUid)
                }
            }
        }
        root.addView(
            overlay,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
    }

    private fun syncNativeBrowserDataToLegacy(activity: MainActivity) {
        try {
            val historyPrefs = activity.getSharedPreferences("vl_native_web_history", android.content.Context.MODE_PRIVATE)
            val bookmarkPrefs = activity.getSharedPreferences("vl_native_web_bookmarks", android.content.Context.MODE_PRIVATE)
            val settings = activity.getSharedPreferences("vl_web_settings", android.content.Context.MODE_PRIVATE)
            val sourceHistory = JSONArray(historyPrefs.getString("entries", "[]") ?: "[]")
            val customPrefs = activity.getSharedPreferences("vl_native_web_custom_sources", android.content.Context.MODE_PRIVATE)
            val sourceCustom = JSONArray(customPrefs.getString("entries", "[]") ?: "[]")
            val legacyHistory = JSONArray()
            val timestamp = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.format(java.util.Date())

            fun customSourceForHost(host: String): JSONObject? {
                for (sourceIndex in 0 until sourceCustom.length()) {
                    val source = sourceCustom.optJSONObject(sourceIndex) ?: continue
                    // History keeps its original source even if that source was later disabled.
                    val domain = source.optString("domain", "").trim().lowercase()
                    if (domain.isNotBlank() && (host == domain || host.endsWith(".$domain"))) return source
                }
                return null
            }

            fun safeQueryParameter(uri: Uri, key: String): String {
                return try { uri.getQueryParameter(key)?.trim().orEmpty() } catch (_: Throwable) { "" }
            }

            fun searchQueryFromUrl(uri: Uri, rawUrl: String, custom: JSONObject?): String {
                for (key in arrayOf("q", "keyword", "search_query", "key")) {
                    val value = safeQueryParameter(uri, key)
                    if (value.isNotEmpty()) return value
                }
                val template = custom?.optString("searchUrlTemplate", "")?.trim().orEmpty()
                if (template.isNotBlank()) {
                    val marker = "{query}"
                    val before = template.substringBefore(marker)
                    val queryKey = if (template.contains(marker)) {
                        before.substringAfterLast('&').substringAfterLast('?').substringBefore('=').trim()
                    } else ""
                    if (queryKey.isNotBlank()) {
                        val value = safeQueryParameter(uri, queryKey)
                        if (value.isNotEmpty()) return value
                    }
                    if (template.contains(marker)) {
                        val sample = template.replace(marker, "__vl_native_query__")
                        val prefix = sample.substringBefore("__vl_native_query__")
                        val suffix = sample.substringAfter("__vl_native_query__")
                        if (rawUrl.startsWith(prefix) && rawUrl.endsWith(suffix)
                            && rawUrl.length >= prefix.length + suffix.length) {
                            val encoded = rawUrl.substring(prefix.length, rawUrl.length - suffix.length)
                            val decoded = try { Uri.decode(encoded).trim() } catch (_: Throwable) { "" }
                            if (decoded.isNotEmpty()) return decoded
                        }
                    }
                }
                return ""
            }

            fun legacySourceForHost(host: String, custom: JSONObject?): String {
                val customId = custom?.optString("id", "")?.trim().orEmpty()
                if (customId.startsWith("custom:")) return customId
                return when {
                    host.contains("shopee") -> "shopee"
                    host.contains("tiktok") -> "tiktok"
                    host.contains("lazada") -> "lazada"
                    host.contains("tiki") -> "tiki"
                    host.contains("sendo") -> "sendo"
                    host.contains("youtube") || host == "youtu.be" -> "youtube"
                    host.contains("chotot") -> "custom:chotot"
                    host.contains("thegioididong") -> "custom:tgdd"
                    host.contains("dienmayxanh") -> "custom:dmx"
                    else -> "web"
                }
            }

            for (index in 0 until minOf(sourceHistory.length(), 30)) {
                val item = sourceHistory.optJSONObject(index) ?: continue
                val url = item.optString("url", "")
                if (!(url.startsWith("https://", true) || url.startsWith("http://", true))) continue
                val title = item.optString("title", "").ifBlank { url }
                val uri = try { Uri.parse(url) } catch (_: Throwable) { null } ?: continue
                val host = uri.host?.lowercase().orEmpty()
                val custom = customSourceForHost(host)
                val query = searchQueryFromUrl(uri, url, custom).ifBlank { title }
                val source = legacySourceForHost(host, custom)
                legacyHistory.put(
                    JSONObject()
                        .put("id", "native-web-${index}-${url.hashCode()}")
                        .put("query", query)
                        .put("source", source)
                        .put("url", url)
                        .put("title", title)
                        .put("timestamp", timestamp)
                )
            }

            val sourceBookmarks = JSONArray(bookmarkPrefs.getString("entries", "[]") ?: "[]")
            val legacyBookmarks = JSONArray()
            val legacyCustom = JSONArray()
            for (index in 0 until minOf(sourceCustom.length(), 40)) {
                val item = sourceCustom.optJSONObject(index) ?: continue
                val id = item.optString("id", "").trim()
                val name = item.optString("name", "").trim()
                val domain = item.optString("domain", "").trim()
                val template = item.optString("searchUrlTemplate", "").trim()
                val sample = (if (template.startsWith("https://", true)) template else "https://$template")
                    .replace("{query}", "test")
                val parsed = try { Uri.parse(sample) } catch (_: Throwable) { null }
                if (id.isBlank() || name.length < 2 || parsed?.scheme != "https" || parsed.host.isNullOrBlank()) continue
                legacyCustom.put(
                    JSONObject()
                        .put("id", id)
                        .put("name", name)
                        .put("domain", domain.ifBlank { parsed.host ?: "" })
                        .put("searchUrlTemplate", template)
                        .put("packageName", item.optString("packageName", ""))
                        .put("enabled", item.optBoolean("enabled", true))
                        .put("builtin", item.optBoolean("builtin", false))
                )
            }
            for (index in 0 until minOf(sourceBookmarks.length(), 100)) {
                val item = sourceBookmarks.optJSONObject(index) ?: continue
                val url = item.optString("url", "")
                if (!(url.startsWith("https://", true) || url.startsWith("http://", true))) continue
                val title = item.optString("title", "").ifBlank { url }
                legacyBookmarks.put(
                    JSONObject()
                        .put("id", "native-saved-${index}-${url.hashCode()}")
                        .put("title", title)
                        .put("url", url)
                )
            }

            val payload = JSONObject()
                .put("history", legacyHistory)
                .put("bookmarks", legacyBookmarks)
                .put("customSources", legacyCustom)
                .put("desktopMode", settings.getBoolean("desktop_mode", false))
                .put("adBlockEnabled", settings.getBoolean("ad_block_enabled", true))
                .put("autoTranslate", settings.getBoolean("auto_translate_vi", false))
            val appWebView = activity.getBridge()?.getWebView()
            appWebView?.evaluateJavascript(
                """
                (function(data){
                    try {
                        function read(key) {
                            try {
                                var value = JSON.parse(localStorage.getItem(key) || '[]');
                                return Array.isArray(value) ? value : [];
                            } catch (e) { return []; }
                        }
                        function merge(incoming, existing, limit, identity) {
                            var out = [];
                            var seen = Object.create(null);
                            function add(items, incomingWins) {
                                items.forEach(function(item) {
                                    if (!item || typeof item !== 'object') return;
                                    var key = identity(item);
                                    if (!key) return;
                                    if (Object.prototype.hasOwnProperty.call(seen, key)) {
                                        var position = seen[key];
                                        var merged = Object.create(null);
                                        var older = incomingWins ? item : out[position];
                                        var newer = incomingWins ? out[position] : item;
                                        Object.keys(older).forEach(function(field) { merged[field] = older[field]; });
                                        Object.keys(newer).forEach(function(field) { merged[field] = newer[field]; });
                                        out[position] = merged;
                                        return;
                                    }
                                    if (out.length >= limit) return;
                                    seen[key] = out.length;
                                    out.push(item);
                                });
                            }
                            // Native data is authoritative for current values; retain extra
                            // legacy fields for the same URL and append legacy-only records.
                            add(incoming, false);
                            add(existing, true);
                            return out;
                        }
                        var history = merge(
                            Array.isArray(data.history) ? data.history : [],
                            read('vl_mini_browser_history_v1'),
                            30,
                            function(item) { return item.url || ((item.source || 'web') + ':' + (item.query || '')); }
                        );
                        var bookmarks = merge(
                            Array.isArray(data.bookmarks) ? data.bookmarks : [],
                            read('vl_web_saved_pages_v1'),
                            100,
                            function(item) { return item.url || ''; }
                        );
                        var customSources = merge(
                            Array.isArray(data.customSources) ? data.customSources : [],
                            read('vl_mini_browser_custom_sources_v1'),
                            40,
                            function(item) { return item.id || ''; }
                        );
                        localStorage.setItem('vl_mini_browser_history_v1', JSON.stringify(history));
                        localStorage.setItem('vl_web_saved_pages_v1', JSON.stringify(bookmarks));
                        localStorage.setItem('vl_mini_browser_custom_sources_v1', JSON.stringify(customSources));
                        localStorage.setItem('vl_web_desktop_mode_v1', String(data.desktopMode));
                        localStorage.setItem('vl_web_ad_block_enabled_v1', String(data.adBlockEnabled));
                        localStorage.setItem('web_auto_translate_vi', String(data.autoTranslate));
                        return 'synced';
                    } catch(e) { return 'error'; }
                })($payload.toString())
                """.trimIndent(),
                null
            )
        } catch (_: Throwable) {
            // Keep Native Shell preferences intact when legacy WebView storage is unavailable.
        }
    }

    @JvmStatic
    fun hide(activity: MainActivity) {
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
            syncNativeBrowserDataToLegacy(activity)
            EmbeddedBrowserManager.getInstance().detachFromNativeShellBrowser(activity)
            val root = activity.findViewById<ViewGroup>(android.R.id.content) ?: return@runOnUiThread
            val overlay = root.findViewWithTag<ComposeView>(OVERLAY_TAG)
            if (overlay != null) {
                root.removeView(overlay)
                overlay.disposeComposition()
            }
            // Always release browser suppression, even if the overlay was already
            // detached by Activity recreation or an earlier back-navigation path.
            EmbeddedBrowserManager.getInstance().setNativeShellOverlaySuppressed(activity, false)
            // The hidden React tree owns legacy sales screens and Google Drive backup.
            // Refresh it from Room after Native CRUD so both layers stay in sync.
            try {
                activity.getBridge()?.getWebView()?.evaluateJavascript(
                    "window.dispatchEvent(new Event('vl:native-business-data-refresh'));",
                    null
                )
            } catch (_: Throwable) {
                // A missing/destroyed WebView must not prevent the Native overlay from closing.
            }
        }
    }
}
