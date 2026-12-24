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
                    desktopMode: localStorage.getItem('vl_web_desktop_mode_v1'),
                    adBlockEnabled: localStorage.getItem('vl_web_ad_block_enabled_v1'),
                    autoTranslate: localStorage.getItem('web_auto_translate_vi')
                });
            } catch (e) { return ''; }
        })()
    """

    @JvmStatic
    fun show(activity: MainActivity, firebaseUid: String) {
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed || firebaseUid.isBlank()) return@runOnUiThread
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
            val payload = JSONObject(payloadText)

            val historyPrefs = activity.getSharedPreferences("vl_native_web_history", android.content.Context.MODE_PRIVATE)
            val existingHistory = JSONArray(historyPrefs.getString("entries", "[]") ?: "[]")
            val importedHistory = payload.optJSONArray("history") ?: JSONArray()
            historyPrefs.edit().putString(
                "entries",
                mergeEntries(existingHistory, importedHistory, 40).toString()
            ).apply()

            val bookmarkPrefs = activity.getSharedPreferences("vl_native_web_bookmarks", android.content.Context.MODE_PRIVATE)
            val existingBookmarks = JSONArray(bookmarkPrefs.getString("entries", "[]") ?: "[]")
            val importedBookmarks = payload.optJSONArray("bookmarks") ?: JSONArray()
            bookmarkPrefs.edit().putString(
                "entries",
                mergeEntries(existingBookmarks, importedBookmarks, 60).toString()
            ).apply()

            val settings = activity.getSharedPreferences("vl_web_settings", android.content.Context.MODE_PRIVATE)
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
            if (changed) editor.apply()
        } catch (_: Throwable) {
            // Bad or unavailable legacy localStorage must never block Native Shell startup.
        }
    }

    private fun parseLegacyBoolean(value: String): Boolean? = when (value.trim().lowercase()) {
        "true" -> true
        "false" -> false
        else -> null
    }

    private fun mergeEntries(existing: JSONArray, imported: JSONArray, limit: Int): JSONArray {
        val merged = JSONArray()
        val seen = HashSet<String>()
        fun append(source: JSONArray) {
            for (index in 0 until source.length()) {
                if (merged.length() >= limit) break
                val item = source.optJSONObject(index) ?: continue
                var url = item.optString("url", "").trim()
                val query = item.optString("query", "").trim()
                if (!(url.startsWith("https://", true) || url.startsWith("http://", true))) {
                    if (query.isBlank()) continue
                    url = "https://www.google.com/search?q=" + Uri.encode(query)
                }
                if (!seen.add(url)) continue
                val title = item.optString("title", "").ifBlank { query.ifBlank { url } }
                merged.put(JSONObject().put("title", title).put("url", url))
            }
        }
        append(existing)
        append(imported)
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
        EmbeddedBrowserManager.getInstance().setNativeShellOverlaySuppressed(true)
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

    @JvmStatic
    fun hide(activity: MainActivity) {
        activity.runOnUiThread {
            EmbeddedBrowserManager.getInstance().detachFromNativeShellBrowser(activity)
            val root = activity.findViewById<ViewGroup>(android.R.id.content) ?: return@runOnUiThread
            val overlay = root.findViewWithTag<ComposeView>(OVERLAY_TAG)
            if (overlay != null) {
                root.removeView(overlay)
                overlay.disposeComposition()
            }
            // Always release browser suppression, even if the overlay was already
            // detached by Activity recreation or an earlier back-navigation path.
            EmbeddedBrowserManager.getInstance().setNativeShellOverlaySuppressed(false)
        }
    }
}
