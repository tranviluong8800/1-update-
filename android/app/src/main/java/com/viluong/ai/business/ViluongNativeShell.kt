package com.viluong.ai.business

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Inventory2
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.ShoppingBag
import androidx.compose.material.icons.rounded.Store
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import android.app.Activity
import android.widget.FrameLayout
import android.net.Uri
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

private val NightBlue = Color(0xFF102C55)
private val DeepBlue = Color(0xFFF1FAFF)
internal val GlassCyan = Color(0xFF26AFC5)
private val GlassViolet = Color(0xFF8B55E8)
internal val TextPrimary = Color(0xFF23354D)
internal val TextMuted = Color(0xFF657A91)

private const val NATIVE_WEB_TRANSLATE_DETECT_SCRIPT =
    "(function(){try{var url=location.href;var root=document.body||document.documentElement;if(!root)return JSON.stringify({url:url,foreign:false});var sample=(root.innerText||'').slice(0,1800);if(!sample.trim())return JSON.stringify({url:url,foreign:false});var lang=(document.documentElement.lang||'').toLowerCase();if(lang)return JSON.stringify({url:url,foreign:!/^vi(?:-|$)/i.test(lang)});var vi=(sample.match(/[ăâđêôơưĂÂĐÊÔƠƯ]/g)||[]).length;var latin=(sample.match(/[a-z]/gi)||[]).length;return JSON.stringify({url:url,foreign:latin>35&&vi<Math.max(2,latin*0.008)})}catch(e){return JSON.stringify({url:location.href,foreign:false})}})()"

private enum class VlMainTab(val title: String, val icon: ImageVector) {
    OVERVIEW("Tổng quan", Icons.Rounded.Dashboard),
    SALES("Bán hàng", Icons.Rounded.ShoppingBag),
    WEB("Web", Icons.Rounded.Language),
    ASSISTANT("Trợ lý AI", Icons.Rounded.AutoAwesome),
    NOTICES("Đọc tin", Icons.Rounded.NotificationsActive),
    HISTORY("Lịch sử", Icons.Rounded.History),
    SETTINGS("Cài đặt", Icons.Rounded.Settings)
}

private enum class VlSalesSection(val title: String) {
    CREATE("Tạo đơn"),
    CUSTOMERS("Khách hàng"),
    INVENTORY("Kho hàng"),
    INVOICE("Hóa đơn")
}

private data class NativeBrowserTab(val id: Int, val title: String, val url: String)
private data class NativeBrowserHistoryEntry(val title: String, val url: String)
private data class NativeBrowserBookmark(val title: String, val url: String)
private data class NativeBrowserCustomSource(
    val id: String,
    val name: String,
    val domain: String,
    val searchUrlTemplate: String,
    val packageName: String,
    val enabled: Boolean,
    val builtin: Boolean
)

private fun splitNativeReaderText(raw: String, maxChars: Int = 420): List<String> {
    val normalized = raw.replace(Regex("\\s+"), " ").trim()
    if (normalized.isEmpty()) return emptyList()
    val chunks = mutableListOf<String>()
    var remaining = normalized
    while (remaining.length > maxChars) {
        val sentenceBreak = remaining.lastIndexOfAny(charArrayOf('.', '!', '?', ';', ':', ','), maxChars - 1)
        val wordBreak = remaining.lastIndexOf(' ', maxChars - 1)
        val endExclusive = when {
            sentenceBreak >= maxChars / 2 -> sentenceBreak + 1
            wordBreak >= maxChars / 2 -> wordBreak
            else -> maxChars
        }
        chunks.add(remaining.substring(0, endExclusive).trim())
        remaining = remaining.substring(endExclusive).trimStart()
    }
    if (remaining.isNotEmpty()) chunks.add(remaining)
    return chunks
}

@Composable
internal fun ViluongNativeTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = GlassCyan,
            secondary = GlassViolet,
            background = NightBlue,
            surface = DeepBlue,
            onPrimary = NightBlue,
            onBackground = TextPrimary,
            onSurface = TextPrimary
        ),
        content = content
    )
}

@Composable
internal fun ViluongNativeShell(firebaseUid: String) {
    var selectedTab by rememberSaveable { mutableStateOf(VlMainTab.OVERVIEW) }
    var selectedSalesSection by rememberSaveable { mutableStateOf(VlSalesSection.CREATE) }
    var selectedInvoiceOrderId by rememberSaveable { mutableStateOf("") }
    var orderPrefill by remember { mutableStateOf<NativeCustomerPrefill?>(null) }
    var orderEditPrefill by remember { mutableStateOf<JSONObject?>(null) }
    var orderInventoryPrefill by remember { mutableStateOf<NativeInventoryPrefill?>(null) }
    val context = LocalContext.current
    val activity = context as? Activity

    // The parallel Compose shell sits above MainActivity. System Back must close
    // the overlay instead of falling through to the hidden WebView/activity.
    BackHandler(enabled = true) {
        if (activity is MainActivity) NativeShellOverlayHost.hide(activity)
        else activity?.finish()
    }

    DisposableEffect(activity) {
        NativeShellNavigation.setHandler { target ->
            activity?.runOnUiThread {
                when (target) {
                    "orders", "sales_create" -> {
                        selectedSalesSection = VlSalesSection.CREATE
                        selectedTab = VlMainTab.SALES
                    }
                    "sales_customers" -> {
                        selectedSalesSection = VlSalesSection.CUSTOMERS
                        selectedTab = VlMainTab.SALES
                    }
                    "sales_inventory" -> {
                        selectedSalesSection = VlSalesSection.INVENTORY
                        selectedTab = VlMainTab.SALES
                    }
                    "sales_invoice" -> {
                        selectedSalesSection = VlSalesSection.INVOICE
                        selectedTab = VlMainTab.SALES
                    }
                    "overview" -> selectedTab = VlMainTab.OVERVIEW
                    "web" -> selectedTab = VlMainTab.WEB
                    "assistant" -> selectedTab = VlMainTab.ASSISTANT
                    "notifications" -> selectedTab = VlMainTab.NOTICES
                    "history" -> selectedTab = VlMainTab.HISTORY
                    "settings" -> selectedTab = VlMainTab.SETTINGS
                }
            }
        }
        onDispose { NativeShellNavigation.clearHandler() }
    }

    LaunchedEffect(activity) {
        val preferences = activity?.getSharedPreferences("vl_native_shell_navigation", Activity.MODE_PRIVATE)
        val pendingTab = preferences?.getString("pending_tab", "").orEmpty()
        if (pendingTab.isNotBlank()) {
            preferences?.edit()?.remove("pending_tab")?.commit()
            when (pendingTab) {
                "orders" -> {
                    selectedSalesSection = VlSalesSection.CREATE
                    selectedTab = VlMainTab.SALES
                }
                "web" -> selectedTab = VlMainTab.WEB
                "assistant" -> selectedTab = VlMainTab.ASSISTANT
                "notifications" -> selectedTab = VlMainTab.NOTICES
                "history" -> selectedTab = VlMainTab.HISTORY
                "settings" -> selectedTab = VlMainTab.SETTINGS
            }
        }
    }

    Box(
        modifier = Modifier.fillMaxSize().background(
            Brush.linearGradient(listOf(Color(0xFFF0F0FF), Color(0xFFC9EAF9), Color(0xFFDDF5FC), Color(0xFFE9F8FF)))
        )
    ) {
        AmbientGlassLights()
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            NativeTopBar()
            AnimatedContent(
                targetState = selectedTab,
                modifier = Modifier.weight(1f).fillMaxWidth().padding(bottom = 102.dp),
                transitionSpec = { fadeIn() togetherWith fadeOut() },
                label = "native-tab-content"
            ) { tab ->
                when (tab) {
                    VlMainTab.OVERVIEW -> OverviewScreen(
                        firebaseUid,
                        onNavigate = { selectedTab = it },
                        onOpenSalesSection = { section -> selectedSalesSection = section; selectedTab = VlMainTab.SALES },
                        onEditOrder = { order ->
                            orderPrefill = null
                            orderInventoryPrefill = null
                            orderEditPrefill = JSONObject(order.toString())
                            selectedSalesSection = VlSalesSection.CREATE
                            selectedTab = VlMainTab.SALES
                        },
                        onOpenInvoice = { order ->
                            dispatchNativeWebEvent(context as? Activity, "vl-native-shell-action", JSONObject()
                                .put("action", "invoice:openReact")
                                .put("payload", JSONObject().put("orderId", order.optString("id"))))
                        }
                    )
                    VlMainTab.SALES -> SalesScreen(
                        firebaseUid, selectedSalesSection, orderPrefill, orderEditPrefill, orderInventoryPrefill, selectedInvoiceOrderId,
                        onPrefillConsumed = { orderPrefill = null },
                        onEditOrderPrefillConsumed = { orderEditPrefill = null },
                        onInventoryPrefillConsumed = { orderInventoryPrefill = null },
                        onSelect = { selectedSalesSection = it },
                        onSellMore = { orderInventoryPrefill = null; orderEditPrefill = null; orderPrefill = it; selectedSalesSection = VlSalesSection.CREATE },
                        onEditOrder = { order -> orderInventoryPrefill = null; orderPrefill = null; orderEditPrefill = JSONObject(order.toString()); selectedSalesSection = VlSalesSection.CREATE },
                        onOpenInvoice = {
                            dispatchNativeWebEvent(context as? Activity, "vl-native-shell-action", JSONObject()
                                .put("action", "invoice:openReact").put("payload", JSONObject()))
                        },
                        onQuickCreateOrder = { item ->
                            orderPrefill = null
                            orderEditPrefill = null
                            orderInventoryPrefill = item
                            selectedSalesSection = VlSalesSection.CREATE
                        }
                    )
                    VlMainTab.WEB -> NativeWebScreen()
                    VlMainTab.ASSISTANT -> NativeAssistantScreen(firebaseUid) { prefill ->
                        orderPrefill = prefill
                        orderEditPrefill = null
                        orderInventoryPrefill = null
                        selectedSalesSection = VlSalesSection.CREATE
                        selectedTab = VlMainTab.SALES
                    }
                    VlMainTab.NOTICES -> NativeNotificationScreen {
                        selectedTab = VlMainTab.SETTINGS
                    }
                    VlMainTab.HISTORY -> NativeHistoryScreen(
                        firebaseUid,
                        onOpenNotificationsTab = { selectedTab = VlMainTab.NOTICES },
                        onCreateOrderFromSuggestion = { suggestion ->
                            val extracted = suggestion.optJSONObject("extracted") ?: JSONObject()
                            val group = suggestion.optString("group", "customer_inquiry")
                            orderPrefill = NativeCustomerPrefill(
                                name = extracted.optString("customerName").ifBlank { suggestion.optString("sender") },
                                phone = extracted.optString("phone"),
                                address = extracted.optString("address"),
                                productName = extracted.optString("productName"),
                                depositAmount = if (group == "bank_transfer") {
                                    extracted.optDouble("amount", 0.0).takeIf { it > 0.0 }
                                } else null,
                                depositMethod = if (group == "bank_transfer") "transfer" else "",
                                bankName = extracted.optString("bankName"),
                                deliveryDate = extracted.optString("deliveryDate"),
                                notes = extracted.optString("notes")
                            )
                            orderEditPrefill = null
                            orderInventoryPrefill = null
                            selectedSalesSection = VlSalesSection.CREATE
                            selectedTab = VlMainTab.SALES
                        }
                    )
                    VlMainTab.SETTINGS -> NativeSettingsScreen(firebaseUid)
                }
            }
        }
        NativeBottomBar(
            Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(start = 10.dp, end = 10.dp, bottom = 7.dp),
            selectedTab
        ) { tab ->
            when (tab) {
                VlMainTab.OVERVIEW, VlMainTab.SALES, VlMainTab.NOTICES, VlMainTab.HISTORY -> selectedTab = tab
                VlMainTab.WEB -> selectedTab = tab
                VlMainTab.ASSISTANT, VlMainTab.SETTINGS -> selectedTab = tab
            }
        }
    }
}

@Composable
private fun NativeWebScreen() {
    val context = LocalContext.current
    val activity = context as? Activity
    val browser = remember { EmbeddedBrowserManager.getInstance() }
    var browserHostFrame by remember(activity) { mutableStateOf<FrameLayout?>(null) }
    var address by rememberSaveable { mutableStateOf("https://www.google.com/") }
    var searchQuery by rememberSaveable { mutableStateOf("") }
    var searchSource by rememberSaveable { mutableStateOf("web") }
    var voiceListening by remember { mutableStateOf(false) }
    var voicePartialText by remember { mutableStateOf("") }
    var voiceSession by remember { mutableStateOf(0) }
    var minPriceInput by rememberSaveable { mutableStateOf("") }
    var maxPriceInput by rememberSaveable { mutableStateOf("") }
    var sortMode by rememberSaveable { mutableStateOf("relevance") }
    var mallOnly by rememberSaveable { mutableStateOf(false) }
    var compareMode by rememberSaveable { mutableStateOf(false) }
    var sortMenuOpen by remember { mutableStateOf(false) }
    var currentPageUrl by rememberSaveable { mutableStateOf("") }
    var isEditingAddress by remember { mutableStateOf(false) }
    val editingAddressState by rememberUpdatedState(isEditingAddress)
    val voiceListeningState by rememberUpdatedState(voiceListening)
    val voiceSessionState by rememberUpdatedState(voiceSession)
    var requestedVoicePermissionSession by remember { mutableStateOf(-1) }
    var pageTitle by rememberSaveable { mutableStateOf("") }
    var browserNotice by rememberSaveable { mutableStateOf("") }
    var pendingExternalPackage by remember { mutableStateOf("") }
    var pendingExternalUrl by remember { mutableStateOf("") }
    var pageTranslated by remember { mutableStateOf(false) }
    var translationBusy by remember { mutableStateOf(false) }
    var translationStateCheckId by remember { mutableStateOf(0) }
    var lastTranslationStateUrl by remember { mutableStateOf("") }
    var progress by remember { mutableStateOf(0) }
    var canGoBack by remember { mutableStateOf(false) }
    var canGoForward by remember { mutableStateOf(false) }
    val browserTabsPrefs = remember(activity) {
        activity?.getSharedPreferences("vl_native_web_tabs", Activity.MODE_PRIVATE)
    }
    var tabs by remember(activity) {
        val restored = mutableListOf<NativeBrowserTab>()
        try {
            val array = JSONArray(browserTabsPrefs?.getString("entries", "[]") ?: "[]")
            for (index in 0 until minOf(array.length(), 6)) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optInt("id", 0)
                val title = item.optString("title", "").ifBlank { "Trang mới" }
                val url = item.optString("url", "")
                if (id > 0 && (url.startsWith("http://") || url.startsWith("https://"))) {
                    restored.add(NativeBrowserTab(id, title, url))
                }
            }
        } catch (_: Throwable) { }
        mutableStateOf(restored.distinctBy { it.id }.ifEmpty {
            listOf(NativeBrowserTab(1, "Trang mới", "https://www.google.com/"))
        })
    }
    var activeTabId by remember(activity) {
        mutableStateOf(browserTabsPrefs?.getInt("active_tab_id", tabs.first().id)
            ?.takeIf { saved -> tabs.any { it.id == saved } } ?: tabs.first().id)
    }
    val activeTabIdState by rememberUpdatedState(activeTabId)
    var nextTabId by remember(activity) {
        mutableStateOf(maxOf(
            browserTabsPrefs?.getInt("next_tab_id", 2) ?: 2,
            (tabs.maxOfOrNull { it.id } ?: 1) + 1
        ))
    }
    LaunchedEffect(tabs, activeTabId, nextTabId, browserTabsPrefs) {
        if (tabs.isEmpty()) {
            tabs = listOf(NativeBrowserTab(1, "Trang mới", "https://www.google.com/"))
            return@LaunchedEffect
        }
        val validActiveId = tabs.firstOrNull { it.id == activeTabId }?.id ?: tabs.first().id
        if (validActiveId != activeTabId) activeTabId = validActiveId
        try {
            val saved = JSONArray()
            tabs.take(6).forEach { tab ->
                saved.put(JSONObject().put("id", tab.id).put("title", tab.title).put("url", tab.url))
            }
            browserTabsPrefs?.edit()
                ?.putString("entries", saved.toString())
                ?.putInt("active_tab_id", validActiveId)
                ?.putInt("next_tab_id", maxOf(nextTabId, (tabs.maxOfOrNull { it.id } ?: 1) + 1))
                ?.apply()
        } catch (_: Throwable) { }
    }
    val historyPrefs = remember(activity) {
        activity?.getSharedPreferences("vl_native_web_history", Activity.MODE_PRIVATE)
    }
    var history by remember(activity) {
        val restored = mutableListOf<NativeBrowserHistoryEntry>()
        try {
            val array = JSONArray(historyPrefs?.getString("entries", "[]") ?: "[]")
            for (index in 0 until minOf(array.length(), 40)) {
                val item = array.optJSONObject(index) ?: continue
                val url = item.optString("url", "")
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    restored.add(NativeBrowserHistoryEntry(item.optString("title", url), url))
                }
            }
        } catch (_: Throwable) { }
        mutableStateOf(restored.toList())
    }
    val bookmarkPrefs = remember(activity) {
        activity?.getSharedPreferences("vl_native_web_bookmarks", Activity.MODE_PRIVATE)
    }
    var bookmarks by remember(activity) {
        val restored = mutableListOf<NativeBrowserBookmark>()
        try {
            val array = JSONArray(bookmarkPrefs?.getString("entries", "[]") ?: "[]")
            for (index in 0 until minOf(array.length(), 100)) {
                val item = array.optJSONObject(index) ?: continue
                val url = item.optString("url", "")
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    restored.add(NativeBrowserBookmark(item.optString("title", url), url))
                }
            }
        } catch (_: Throwable) { }
        mutableStateOf(restored.toList())
    }
    val customSourcePrefs = remember(activity) {
        activity?.getSharedPreferences("vl_native_web_custom_sources", android.content.Context.MODE_PRIVATE)
    }
    var customSources by remember(activity) {
        val restored = mutableListOf<NativeBrowserCustomSource>()
        try {
            val array = JSONArray(customSourcePrefs?.getString("entries", "[]") ?: "[]")
            for (index in 0 until minOf(array.length(), 40)) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("id", "").trim()
                val name = item.optString("name", "").trim()
                val domain = item.optString("domain", "").trim()
                val template = item.optString("searchUrlTemplate", "").trim()
                val testUrl = (if (template.startsWith("https://", true)) template else "https://$template")
                    .replace("{query}", "test")
                val parsed = try { Uri.parse(testUrl) } catch (_: Throwable) { null }
                if (id.isBlank() || name.length < 2 || domain.isBlank() || template.isBlank()
                    || parsed?.scheme != "https" || parsed.host.isNullOrBlank()) continue
                restored.add(NativeBrowserCustomSource(
                    id, name, domain, template, item.optString("packageName", ""),
                    item.optBoolean("enabled", true), item.optBoolean("builtin", false)
                ))
            }
        } catch (_: Throwable) { }
        mutableStateOf(restored.toList())
    }
    val customSourcesState by rememberUpdatedState(customSources)
    val historyState by rememberUpdatedState(history)
    val tabsState by rememberUpdatedState(tabs)
    var historyMenuOpen by remember { mutableStateOf(false) }
    var settingsMenuOpen by remember { mutableStateOf(false) }
    var bookmarksMenuOpen by remember { mutableStateOf(false) }
    var selectedImageUrl by remember { mutableStateOf("") }
    var pendingVideoUrl by remember { mutableStateOf("") }
    var showCustomSourceDialog by remember { mutableStateOf(false) }
    var showCustomSourcesManagerDialog by remember { mutableStateOf(false) }
    var newCustomSourceName by remember { mutableStateOf("") }
    var newCustomSourceTemplate by remember { mutableStateOf("") }
    var newCustomSourceError by remember { mutableStateOf("") }
    var readerOpen by remember { mutableStateOf(false) }
    var readerTitle by remember { mutableStateOf("") }
    var readerText by remember { mutableStateOf("") }
    var readerChunks by remember { mutableStateOf<List<String>>(emptyList()) }
    var readerChunkIndex by remember { mutableStateOf(0) }
    var readerSession by remember { mutableStateOf(0) }
    var readerPlaying by remember { mutableStateOf(false) }
    val browserSettingsPrefs = remember(activity) {
        activity?.getSharedPreferences("vl_web_settings", Activity.MODE_PRIVATE)
    }
    var desktopMode by remember(activity) {
        mutableStateOf(browserSettingsPrefs?.getBoolean("desktop_mode", false) ?: false)
    }
    var adBlockEnabled by remember(activity) {
        mutableStateOf(browserSettingsPrefs?.getBoolean("ad_block_enabled", true) ?: true)
    }
    var autoTranslateVi by remember(activity) {
        mutableStateOf(browserSettingsPrefs?.getBoolean("auto_translate_vi", false) ?: false)
    }
    var autoTranslateCheckId by remember { mutableStateOf(0) }
    val autoTranslateEnabledState by rememberUpdatedState(autoTranslateVi)
    val translationBusyState by rememberUpdatedState(translationBusy)
    val pageTranslatedState by rememberUpdatedState(pageTranslated)

    fun sourceFromBrowserUrl(rawUrl: String): String {
        val host = try { Uri.parse(rawUrl).host?.lowercase().orEmpty() } catch (_: Throwable) { "" }
        // Keep recognizing a saved custom source for an already-open page even
        // after the source is disabled for new searches.
        val custom = customSourcesState.firstOrNull {
            val domain = it.domain.lowercase()
            host == domain || host.endsWith(".$domain")
        }
        if (custom != null) return custom.id
        return when {
            host.contains("shopee") -> "shopee"
            host.contains("tiktok") -> "tiktok"
            host.contains("lazada") -> "lazada"
            host.contains("tiki") -> "tiki"
            host.contains("sendo") -> "sendo"
            host.contains("youtube") || host == "youtu.be" -> "youtube"
            host.contains("chotot") -> "chotot"
            host.contains("thegioididong") -> "tgdd"
            host.contains("dienmayxanh") -> "dmx"
            else -> "web"
        }
    }

    fun queryFromBrowserUrl(rawUrl: String): String {
        val uri = try { Uri.parse(rawUrl) } catch (_: Throwable) { return "" }
        for (key in arrayOf("q", "keyword", "search_query", "key")) {
            val value = uri.getQueryParameter(key)?.trim()
            if (!value.isNullOrEmpty()) return value
        }
        val host = uri.host?.lowercase().orEmpty()
        // Disabled sources remain valid metadata for existing tabs and history.
        val custom = customSourcesState.firstOrNull {
            val domain = it.domain.lowercase()
            host == domain || host.endsWith(".$domain")
        }
        if (custom != null) {
            val template = custom.searchUrlTemplate
            val queryKey = if (template.contains("{query}")) {
                template.substringBefore("{query}")
                    .substringAfterLast('&').substringAfterLast('?')
                    .substringBefore('=').takeIf { it.isNotBlank() }
            } else {
                "q"
            }
            if (!queryKey.isNullOrBlank()) {
                val value = uri.getQueryParameter(queryKey)?.trim()
                if (!value.isNullOrEmpty()) return value
            }
            if (template.contains("{query}") && !template.substringBefore("{query}").contains("?")) {
                val marker = "__vl_custom_query__"
                val marked = template.replace("{query}", marker)
                val prefix = marked.substringBefore(marker)
                val suffix = marked.substringAfter(marker)
                val current = rawUrl
                if (current.startsWith(prefix) && current.endsWith(suffix) && current.length >= prefix.length + suffix.length) {
                    val encoded = current.substring(prefix.length, current.length - suffix.length)
                    try {
                        val decoded = Uri.decode(encoded).trim()
                        if (decoded.isNotEmpty()) return decoded
                    } catch (_: Throwable) { }
                }
            }
        }
        return ""
    }


    BackHandler(enabled = true) {
        if (browser.exitFullscreenIfActive()) {
            return@BackHandler
        }
        if (browser.goBackSyncState()) {
            return@BackHandler
        }
        if (activity is MainActivity) NativeShellOverlayHost.hide(activity)
        else activity?.finish()
    }

    fun maybeAutoTranslatePage(expectedUrl: String, forceEnabled: Boolean = false) {
        if (expectedUrl.isBlank() || !(forceEnabled || autoTranslateEnabledState)
            || translationBusyState || pageTranslatedState) return
        val requestId = ++autoTranslateCheckId
        browser.evaluatePageJavaScript(NATIVE_WEB_TRANSLATE_DETECT_SCRIPT) { raw ->
            val detected = try { JSONObject(raw).optBoolean("foreign", false) &&
                JSONObject(raw).optString("url", "") == expectedUrl } catch (_: Throwable) { false }
            if (requestId != autoTranslateCheckId || !detected
                || !(forceEnabled || autoTranslateEnabledState)
                || translationBusyState || pageTranslatedState) return@evaluatePageJavaScript
            translationBusy = true
            browserNotice = "Đang tự động dịch trang sang tiếng Việt…"
            browser.translateNativeShellPage(expectedUrl) { message ->
                if (requestId == autoTranslateCheckId) {
                    translationBusy = false
                    pageTranslated = message.startsWith("Đã dịch")
                    browserNotice = message
                }
            }
        }
    }

    DisposableEffect(activity, browser) {
        val listener = object : EmbeddedBrowserManager.NativeShellBrowserListener {
            override fun onBrowserStateChanged(
                url: String, title: String, nextProgress: Int, back: Boolean, forward: Boolean
            ) {
                if (url.isNotBlank() && url != "about:blank") {
                    currentPageUrl = url
                    if (!editingAddressState) {
                        address = url
                        searchSource = sourceFromBrowserUrl(url)
                        searchQuery = queryFromBrowserUrl(url)
                    }
                    tabs = tabsState.map { tab ->
                        if (tab.id == activeTabIdState) tab.copy(
                            url = url,
                            title = title.ifBlank { tab.title }
                        ) else tab
                    }
                }
                pageTitle = title
                progress = nextProgress
                canGoBack = back
                canGoForward = forward
                if (url.isNotBlank() && url != "about:blank" && lastTranslationStateUrl != url) {
                    lastTranslationStateUrl = url
                    val checkId = ++translationStateCheckId
                    browser.evaluatePageJavaScript(
                        "(function(){try{return !!(window.__vlTranslateState && !window.__vlTranslateState.stopped)}catch(e){return false}})()"
                    ) { raw ->
                        if (checkId == translationStateCheckId && lastTranslationStateUrl == url) {
                            pageTranslated = raw == "true"
                        }
                    }
                }
            }

            override fun onBrowserEvent(
                eventType: String, url: String, title: String, eventProgress: Int,
                errorCode: Int, description: String, packageHint: String
            ) {
                browserNotice = when (eventType) {
                    "started" -> {
                        if (voiceListeningState) {
                            voiceSession++
                            voiceListening = false
                            voicePartialText = ""
                            AudioCoordinator.getExistingInstance()?.stopCommandRecognition()
                        }
                        autoTranslateCheckId++
                        translationStateCheckId++
                        lastTranslationStateUrl = ""
                        pageTranslated = false
                        translationBusy = false
                        pendingExternalPackage = ""
                        pendingExternalUrl = ""
                        pendingVideoUrl = ""
                        ""
                    }
                    "error", "ssl_error", "blocked_or_captcha", "login_required",
                    "app_link", "download_started", "download_error" -> {
                        translationBusy = false
                        description.ifBlank { "Trình duyệt vừa nhận được một thông báo." }
                    }
                    else -> browserNotice
                }
                if ((eventType == "app_link" || eventType == "blocked_or_captcha" || eventType == "login_required")
                    && url.startsWith("http")) {
                    pendingExternalPackage = packageHint
                    pendingExternalUrl = url
                }
                if (eventType == "image_long_press" && url.startsWith("http")) {
                    selectedImageUrl = url
                }
                if (eventType == "finished" && url.startsWith("http")) {
                    maybeAutoTranslatePage(url)
                    val entry = NativeBrowserHistoryEntry(title.ifBlank { url }, url)
                    val updatedHistory = (listOf(entry) + historyState.filterNot { it.url == url }).take(40)
                    history = updatedHistory
                    try {
                        val saved = JSONArray()
                        updatedHistory.forEach { item ->
                            saved.put(JSONObject().put("title", item.title).put("url", item.url))
                        }
                        historyPrefs?.edit()?.putString("entries", saved.toString())?.apply()
                    } catch (_: Throwable) { }
                    tabs = tabsState.map { tab ->
                        if (tab.id == activeTabIdState) tab.copy(url = url, title = entry.title) else tab
                    }
                }
            }
        }
        browser.setNativeShellBrowserListener(listener)
        onDispose {
            browser.clearNativeShellBrowserListener(listener)
            if (voiceListeningState) {
                voiceSession++
                AudioCoordinator.getExistingInstance()?.stopCommandRecognition()
            }
            // Preserve the active tab's full WebBackForwardList before the
            // Compose host is removed or the Activity is recreated.
            val disposingHost = browserHostFrame
            if (disposingHost != null) {
                browser.saveNativeShellTabState(activeTabIdState.toString(), disposingHost)
                activity?.let { browser.detachFromNativeShellBrowser(it, disposingHost) }
            }
        }
    }

    fun speakReaderChunk(index: Int, session: Int) {
        if (session != readerSession || !readerPlaying) return
        if (index >= readerChunks.size) {
            readerChunkIndex = 0
            readerPlaying = false
            return
        }
        val coordinator = activity?.let { AudioCoordinator.getInstance(it) }
        if (coordinator == null) {
            readerPlaying = false
            browserNotice = "Không thể khởi tạo bộ đọc giọng nói dùng chung."
            return
        }
        readerChunkIndex = index
        coordinator.enqueueAssistantSpeech(readerChunks[index], false) {
            if (session == readerSession && readerPlaying) {
                speakReaderChunk(index + 1, session)
            }
        }
    }

    fun pauseReaderPlayback() {
        readerSession++
        readerPlaying = false
        AudioCoordinator.getExistingInstance()?.stopAssistantTtsOnly()
    }

    fun startReaderPlayback() {
        if (readerChunks.isEmpty()) {
            browserNotice = "Không có nội dung để đọc."
            return
        }
        val coordinator = activity?.let { AudioCoordinator.getInstance(it) }
        if (coordinator == null) {
            browserNotice = "Không thể khởi tạo bộ đọc giọng nói dùng chung."
            readerPlaying = false
            return
        }
        coordinator.stopAssistantTtsOnly()
        readerSession++
        if (readerChunkIndex !in readerChunks.indices) readerChunkIndex = 0
        readerPlaying = true
        speakReaderChunk(readerChunkIndex, readerSession)
    }

    DisposableEffect(readerPlaying) {
        onDispose {
            if (readerPlaying) AudioCoordinator.getExistingInstance()?.stopAssistantTtsOnly()
        }
    }

    fun openAddress(raw: String) {
        val clean = raw.trim()
        if (clean.isEmpty()) return
        val isDirectUrl = clean.startsWith("http://", true) || clean.startsWith("https://", true)
            || (clean.contains(".") && !clean.contains(" "))
        searchQuery = if (isDirectUrl) "" else clean
        val target = if (clean.startsWith("http://", true) || clean.startsWith("https://", true)) clean
            else if (clean.contains(".") && !clean.contains(" ")) "https://$clean"
            else "https://www.google.com/search?q=" + Uri.encode(clean)
        address = target
        searchSource = if (isDirectUrl) sourceFromBrowserUrl(target) else "web"
        currentPageUrl = target
        isEditingAddress = false
        browserNotice = ""
        tabs = tabs.map { tab ->
            if (tab.id == activeTabId) tab.copy(url = target, title = target) else tab
        }
        browser.openFromNativeShell(target)
    }


    fun persistNativeCustomSources(items: List<NativeBrowserCustomSource>) {
        try {
            val array = JSONArray()
            items.forEach { item ->
                array.put(
                    JSONObject()
                        .put("id", item.id)
                        .put("name", item.name)
                        .put("domain", item.domain)
                        .put("searchUrlTemplate", item.searchUrlTemplate)
                        .put("packageName", item.packageName)
                        .put("enabled", item.enabled)
                        .put("builtin", item.builtin)
                )
            }
            customSourcePrefs?.edit()?.putString("entries", array.toString())?.apply()
        } catch (_: Throwable) { }
    }

    fun openSearchSource(source: String, label: String) {
        val query = searchQuery.trim()
        searchSource = source
        val minPrice = minPriceInput.filter { it.isDigit() }.toLongOrNull()?.takeIf { it > 0L }
        val maxPrice = maxPriceInput.filter { it.isDigit() }.toLongOrNull()?.takeIf { it > 0L }
        val sortPhrase = when (sortMode) {
            "price_asc" -> "giá thấp nhất"
            "price_desc" -> "giá cao nhất"
            "sales" -> "bán chạy"
            else -> ""
        }
        val filterTerms = buildList {
            if (mallOnly) add("mall chính hãng")
            if (minPrice != null && maxPrice != null) add("từ $minPrice đến $maxPrice đồng")
            else if (minPrice != null) add("trên $minPrice đồng")
            else if (maxPrice != null) add("dưới $maxPrice đồng")
            if (sortPhrase.isNotBlank()) add(sortPhrase)
        }
        val filteredQuery = (listOf(query) + filterTerms).filter { it.isNotBlank() }.joinToString(" ")
        val encoded = Uri.encode(query)
        val filterEncoded = Uri.encode(filteredQuery)
        val sortCode = when (sortMode) {
            "price_asc" -> "asc"
            "price_desc" -> "desc"
            "sales" -> "sales"
            else -> ""
        }
        val normalizedQuery = query.lowercase()
        val isNewsQuery = listOf(
            "tin tức", "tin tuc", "bản tin", "ban tin", "thời sự", "thoi su",
            "tin mới", "tin moi", "tin nóng", "tin nong", "điểm tin", "diem tin",
            "báo chí", "bao chi", "đọc báo", "doc bao", "news", "24h qua"
        ).any { normalizedQuery.contains(it) }
        val useNewsSearch = source == "web" && isNewsQuery && !mallOnly
            && minPrice == null && maxPrice == null && sortMode == "relevance"
        val customSource = customSourcesState.firstOrNull { it.id == source && it.enabled }
        val customTarget = customSource?.let { custom ->
            val home = "https://${custom.domain}"
            if (query.isBlank()) home
            else if (custom.searchUrlTemplate.contains("{query}")) {
                val rawTemplate = if (custom.searchUrlTemplate.startsWith("https://", true))
                    custom.searchUrlTemplate else "https://${custom.searchUrlTemplate}"
                rawTemplate.replace("{query}", filterEncoded)
            } else {
                val rawTemplate = if (custom.searchUrlTemplate.startsWith("https://", true))
                    custom.searchUrlTemplate else "https://${custom.searchUrlTemplate}"
                rawTemplate + (if (rawTemplate.contains("?")) "&" else "?") + "q=$filterEncoded"
            }
        }
        val target = customTarget ?: when (source) {
            "shopee" -> {
                if (query.isBlank()) "https://shopee.vn" else buildString {
                    append("https://shopee.vn/search?keyword=$encoded")
                    if (sortCode.isNotBlank()) {
                        append("&sortBy=${if (sortCode == "sales") "sales" else "price"}")
                        if (sortCode != "sales") append("&order=$sortCode")
                    }
                    if (mallOnly) append("&shopee_mall=true")
                    if (minPrice != null) append("&minPrice=$minPrice")
                    if (maxPrice != null) append("&maxPrice=$maxPrice")
                }
            }
            "tiktok" -> if (query.isBlank()) "https://www.tiktok.com/shop"
                else "https://www.tiktok.com/search/shop?q=$filterEncoded"
            "lazada" -> if (query.isBlank()) "https://www.lazada.vn" else buildString {
                append("https://www.lazada.vn/catalog/?q=$encoded")
                when (sortMode) {
                    "price_asc" -> append("&sort=priceasc")
                    "price_desc" -> append("&sort=pricedesc")
                    "sales" -> append("&sort=popularity")
                }
                if (mallOnly) append("&service=official")
                if (minPrice != null || maxPrice != null) append("&price=${minPrice ?: ""}-${maxPrice ?: ""}")
            }
            "tiki" -> if (query.isBlank()) "https://tiki.vn" else buildString {
                append("https://tiki.vn/search?q=$encoded")
                when (sortMode) {
                    "price_asc" -> append("&sort=price%2Casc")
                    "price_desc" -> append("&sort=price%2Cdesc")
                    "sales" -> append("&sort=top_seller")
                }
                if (mallOnly) append("&tiki_now=1")
                if (minPrice != null || maxPrice != null) append("&price=${minPrice ?: 0},${maxPrice ?: ""}")
            }
            "sendo" -> if (query.isBlank()) "https://www.sendo.vn" else buildString {
                append("https://www.sendo.vn/tim-kiem?q=$encoded")
                when (sortMode) {
                    "price_asc" -> append("&sortType=price_asc")
                    "price_desc" -> append("&sortType=price_desc")
                    "sales" -> append("&sortType=vasup_desc")
                }
                if (mallOnly) append("&is_certified=1")
                if (minPrice != null) append("&gtprice=$minPrice")
                if (maxPrice != null) append("&ltprice=$maxPrice")
            }
            "youtube" -> if (query.isBlank()) "https://m.youtube.com" else "https://m.youtube.com/results?search_query=$encoded"
            "chotot" -> if (query.isBlank()) "https://www.chotot.com" else "https://www.chotot.com/mua-ban?q=$filterEncoded"
            "tgdd" -> if (query.isBlank()) "https://www.thegioididong.com" else "https://www.thegioididong.com/tim-kiem?key=$filterEncoded"
            "dmx" -> if (query.isBlank()) "https://www.dienmayxanh.com" else "https://www.dienmayxanh.com/tim-kiem?key=$filterEncoded"
            else -> when {
                query.isBlank() -> "https://www.google.com"
                useNewsSearch -> "https://news.google.com/search?q=$encoded&hl=vi&gl=VN&ceid=VN%3Avi"
                else -> "https://www.google.com/search?q=$filterEncoded"
            }
        }
        address = target
        currentPageUrl = target
        isEditingAddress = false
        browserNotice = ""
        tabs = tabs.map { tab ->
            if (tab.id == activeTabId) tab.copy(url = target, title = if (query.isBlank()) label else "$label: $query") else tab
        }
        browser.openFromNativeShell(target)
    }

    fun beginNativeVoiceRecognition(session: Int) {
        val act = activity
        if (act == null || act.isFinishing || act.isDestroyed || session != voiceSession) {
            voiceListening = false
            return
        }
        val coordinator = AudioCoordinator.getInstance(act)
        coordinator.startCommandRecognition(object : AudioCoordinator.CommandSpeechCallback {
            override fun onReady() {
                if (session == voiceSession) {
                    voiceListening = true
                    browserNotice = "Micro sẵn sàng. Hãy nói từ khóa tìm kiếm."
                }
            }

            override fun onPartial(text: String) {
                if (session != voiceSession) return
                val partial = text.trim()
                if (partial.isNotEmpty()) {
                    voicePartialText = partial
                    searchQuery = partial
                    address = partial
                }
            }

            override fun onResult(text: String) {
                if (session != voiceSession) return
                val finalText = text.trim().ifBlank { voicePartialText.trim() }
                voiceListening = false
                voicePartialText = ""
                if (finalText.isNotBlank()) {
                    searchQuery = finalText
                    address = finalText
                    openSearchSource(searchSource, "Tìm kiếm")
                } else {
                    browserNotice = "Không nhận được từ khóa giọng nói."
                }
            }

            override fun onError(errorCode: Int) {
                if (session != voiceSession) return
                voiceListening = false
                browserNotice = when (errorCode) {
                    android.speech.SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                        "Chưa được cấp quyền micro."
                    android.speech.SpeechRecognizer.ERROR_RECOGNIZER_BUSY ->
                        "Micro đang được chức năng khác sử dụng."
                    android.speech.SpeechRecognizer.ERROR_SPEECH_TIMEOUT,
                    android.speech.SpeechRecognizer.ERROR_NO_MATCH ->
                        "Chưa nghe rõ từ khóa. Hãy thử lại."
                    else -> "Không thể nhận diện giọng nói (mã $errorCode)."
                }
            }

            override fun onEnded() {
                if (session == voiceSession) voiceListening = false
            }
        })
    }

    val voicePermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val session = requestedVoicePermissionSession
        if (session != voiceSessionState) return@rememberLauncherForActivityResult
        if (granted) beginNativeVoiceRecognition(session)
        else {
            voiceListening = false
            browserNotice = "Chưa được cấp quyền micro."
        }
    }

    fun toggleNativeVoiceSearch() {
        if (voiceListening) {
            voiceSession++
            voiceListening = false
            voicePartialText = ""
            AudioCoordinator.getExistingInstance()?.stopCommandRecognition()
            return
        }
        val session = ++voiceSession
        voiceListening = true
        voicePartialText = ""
        browserNotice = "Đang mở micro nhận diện tiếng Việt…"
        val act = activity
        if (act == null || act.isFinishing || act.isDestroyed) {
            voiceListening = false
            browserNotice = "Không thể mở micro lúc này."
            return
        }
        if (act.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
            != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestedVoicePermissionSession = session
            voicePermissionLauncher.launch(android.Manifest.permission.RECORD_AUDIO)
        } else {
            beginNativeVoiceRecognition(session)
        }
    }

    Column(Modifier.fillMaxSize().padding(horizontal = 10.dp, vertical = 6.dp)) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp))
                .background(Color.White.copy(alpha = 0.84f))
                .border(1.dp, Color.White, RoundedCornerShape(16.dp))
                .padding(horizontal = 8.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            BasicTextField(
                value = address,
                onValueChange = {
                    address = it
                    searchQuery = it
                    isEditingAddress = true
                },
                singleLine = true,
                textStyle = androidx.compose.ui.text.TextStyle(color = TextPrimary, fontSize = 13.sp),
                modifier = Modifier.weight(1f).padding(horizontal = 7.dp, vertical = 9.dp),
                decorationBox = { inner ->
                    Box {
                        if (address.isBlank()) Text("Nhập địa chỉ hoặc từ khóa tìm kiếm", color = TextMuted, fontSize = 12.sp)
                        inner()
                    }
                }
            )
            Box(
                modifier = Modifier.size(36.dp).clip(CircleShape)
                    .background(if (voiceListening) Color(0xFFE34F68) else Color(0xFF347FE0))
                    .clickable { toggleNativeVoiceSearch() },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    Icons.Rounded.Mic,
                    contentDescription = if (voiceListening) "Dừng tìm kiếm bằng giọng nói" else "Tìm kiếm bằng giọng nói",
                    tint = Color.White,
                    modifier = Modifier.size(18.dp)
                )
            }
            Text(
                "Mở", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(11.dp))
                    .background(Brush.linearGradient(listOf(Color(0xFF347FE0), Color(0xFF7658D8))))
                    .clickable { openAddress(address) }.padding(horizontal = 14.dp, vertical = 9.dp)
            )
        }

        if (voiceListening || voicePartialText.isNotBlank()) {
            Text(
                if (voicePartialText.isBlank()) "Đang nghe tiếng Việt…" else "Đang nghe: $voicePartialText",
                color = if (voiceListening) Color(0xFFB43F58) else TextMuted,
                fontSize = 10.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 5.dp, vertical = 2.dp)
            )
        }

        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 5.dp, bottom = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(5.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            listOf(
                "Google" to "web",
                "Shopee" to "shopee",
                "TikTok Shop" to "tiktok",
                "Lazada" to "lazada",
                "Tiki" to "tiki",
                "Sendo" to "sendo",
                "YouTube" to "youtube"
            ).forEach { (label, source) ->
                Text(
                    label,
                    color = TextPrimary,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clip(RoundedCornerShape(9.dp))
                        .background(Color.White.copy(alpha = 0.78f))
                        .clickable { openSearchSource(source, label) }
                        .padding(horizontal = 9.dp, vertical = 6.dp)
                )
            }
            customSources.filter { it.enabled }.forEach { item ->
                Row(
                    modifier = Modifier.clip(RoundedCornerShape(9.dp))
                        .background(Color(0xFFEAF3FF))
                        .padding(start = 8.dp, end = 5.dp, top = 3.dp, bottom = 3.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        item.name,
                        color = TextPrimary,
                        fontSize = 10.sp,
                        modifier = Modifier.clickable { openSearchSource(item.id, item.name) }
                            .padding(vertical = 3.dp)
                    )
                    if (!item.builtin) {
                        Text(
                            "×",
                            color = Color(0xFFB84B5A),
                            fontSize = 11.sp,
                            modifier = Modifier.clickable {
                                customSources = customSources.filterNot { it.id == item.id }
                                persistNativeCustomSources(customSources)
                            }.padding(start = 5.dp, top = 3.dp, end = 0.dp, bottom = 3.dp)
                        )
                    }
                }
            }
            Text(
                "+ Nguồn",
                color = Color.White,
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(9.dp))
                    .background(Color(0xFF7658D8))
                    .clickable { showCustomSourceDialog = true; newCustomSourceError = "" }
                    .padding(horizontal = 9.dp, vertical = 6.dp)
            )
        }

        if (currentPageUrl.isBlank() || currentPageUrl == "https://www.google.com/") {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                    .background(Color.White.copy(alpha = 0.58f)).padding(10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    "TRUNG TÂM TÌM KIẾM ĐA SÀN",
                    color = TextPrimary,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.ExtraBold
                )
                Text(
                    "Tìm sản phẩm và máy móc bằng kết quả thật từ website chính thức. Không tạo giá hoặc sản phẩm giả.",
                    color = TextMuted,
                    fontSize = 10.sp
                )
                Text("Gợi ý tìm nhanh", color = TextPrimary, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                Row(
                    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    listOf(
                        "quần áo nam đẹp giá tốt",
                        "máy may công nghiệp cũ",
                        "máy ép nhiệt ngành giày",
                        "máy làm túi xách",
                        "phụ kiện ba lô túi xách",
                        "giày da nam"
                    ).forEach { query ->
                        Text(
                            query,
                            color = TextPrimary,
                            fontSize = 10.sp,
                            modifier = Modifier.clip(RoundedCornerShape(9.dp))
                                .background(Color(0xFFEAF3FF))
                                .clickable {
                                    searchQuery = query
                                    address = query
                                    openSearchSource(searchSource, "Tìm kiếm")
                                }
                                .padding(horizontal = 9.dp, vertical = 7.dp)
                        )
                    }
                }
            }
        }

        Row(
            Modifier.fillMaxWidth().padding(top = 2.dp, bottom = 3.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            BasicTextField(
                value = minPriceInput,
                onValueChange = { minPriceInput = it.filter(Char::isDigit).take(12) },
                singleLine = true,
                textStyle = androidx.compose.ui.text.TextStyle(color = TextPrimary, fontSize = 10.sp),
                modifier = Modifier.width(76.dp).clip(RoundedCornerShape(8.dp))
                    .background(Color.White.copy(alpha = 0.82f)).padding(horizontal = 7.dp, vertical = 7.dp),
                decorationBox = { inner ->
                    Box {
                        if (minPriceInput.isBlank()) Text("Giá từ", color = TextMuted, fontSize = 10.sp)
                        inner()
                    }
                }
            )
            BasicTextField(
                value = maxPriceInput,
                onValueChange = { maxPriceInput = it.filter(Char::isDigit).take(12) },
                singleLine = true,
                textStyle = androidx.compose.ui.text.TextStyle(color = TextPrimary, fontSize = 10.sp),
                modifier = Modifier.width(76.dp).clip(RoundedCornerShape(8.dp))
                    .background(Color.White.copy(alpha = 0.82f)).padding(horizontal = 7.dp, vertical = 7.dp),
                decorationBox = { inner ->
                    Box {
                        if (maxPriceInput.isBlank()) Text("Giá đến", color = TextMuted, fontSize = 10.sp)
                        inner()
                    }
                }
            )
            Box {
                Text(
                    when (sortMode) {
                        "price_asc" -> "Giá thấp"
                        "price_desc" -> "Giá cao"
                        "sales" -> "Bán chạy"
                        else -> "Liên quan"
                    },
                    color = TextPrimary,
                    fontSize = 10.sp,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp))
                        .background(Color.White.copy(alpha = 0.82f))
                        .clickable { sortMenuOpen = true }
                        .padding(horizontal = 8.dp, vertical = 7.dp)
                )
                DropdownMenu(expanded = sortMenuOpen, onDismissRequest = { sortMenuOpen = false }) {
                    listOf(
                        "relevance" to "Liên quan",
                        "price_asc" to "Giá thấp nhất",
                        "price_desc" to "Giá cao nhất",
                        "sales" to "Bán chạy"
                    ).forEach { (value, label) ->
                        DropdownMenuItem(
                            text = { Text(label) },
                            onClick = { sortMode = value; sortMenuOpen = false }
                        )
                    }
                }
            }
            Text(
                if (mallOnly) "Mall ✓" else "Mall",
                color = if (mallOnly) Color.White else TextPrimary,
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(8.dp))
                    .background(if (mallOnly) Color(0xFF347FE0) else Color.White.copy(alpha = 0.82f))
                    .clickable { mallOnly = !mallOnly }
                    .padding(horizontal = 8.dp, vertical = 7.dp)
            )
            Text(
                "Lọc",
                color = Color.White,
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(8.dp))
                    .background(Brush.linearGradient(listOf(Color(0xFF347FE0), Color(0xFF7658D8))))
                    .clickable { openSearchSource(searchSource, "Tìm kiếm") }
                    .padding(horizontal = 9.dp, vertical = 7.dp)
            )
            Text(
                if (compareMode) "Đóng so sánh" else "So sánh sàn",
                color = if (compareMode) Color.White else TextPrimary,
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(8.dp))
                    .background(if (compareMode) Color(0xFFD79A2B) else Color.White.copy(alpha = 0.82f))
                    .clickable { compareMode = !compareMode }
                    .padding(horizontal = 8.dp, vertical = 7.dp)
            )
        }

        if (compareMode) {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                    .background(Color(0x1AD79A2B)).padding(10.dp),
                verticalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                Text(
                    if (searchQuery.isBlank()) "Đối chiếu nhanh đa sàn"
                    else "Đối chiếu nhanh đa sàn: “$searchQuery”",
                    color = TextPrimary,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    "Mở trang tìm kiếm công khai chính thức của từng sàn để đối chiếu giá thật. Ứng dụng không tạo bảng giá giả hoặc khẳng định có API giá trực tiếp.",
                    color = TextMuted,
                    fontSize = 10.sp
                )
                Row(
                    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    listOf(
                        "Shopee" to "shopee",
                        "TikTok Shop" to "tiktok",
                        "Lazada" to "lazada",
                        "Tiki" to "tiki",
                        "Sendo" to "sendo",
                        "Chợ Tốt" to "chotot"
                    ).forEach { (label, source) ->
                        Text(
                            label,
                            color = Color.White,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.clip(RoundedCornerShape(8.dp))
                                .background(Color(0xFFD79A2B))
                                .clickable { openSearchSource(source, label) }
                                .padding(horizontal = 9.dp, vertical = 6.dp)
                        )
                    }
                }
            }
        }

        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 5.dp, bottom = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(5.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            tabs.forEach { tab ->
                val selected = tab.id == activeTabId
                Row(
                    Modifier.clip(RoundedCornerShape(10.dp))
                        .background(if (selected) Color(0xFF347FE0) else Color.White.copy(alpha = 0.76f))
                        .clickable {
                            if (tab.id != activeTabId) browser.switchNativeShellTab(activeTabId.toString(), tab.id.toString(), tab.url)
                            activeTabId = tab.id
                            address = tab.url
                            searchSource = sourceFromBrowserUrl(tab.url)
                            searchQuery = queryFromBrowserUrl(tab.url)
                            currentPageUrl = tab.url
                            pageTitle = tab.title
                            isEditingAddress = false
                        }.padding(start = 10.dp, end = 7.dp, top = 7.dp, bottom = 7.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(tab.title.take(14), color = if (selected) Color.White else TextPrimary,
                        fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(" ×", color = if (selected) Color.White else TextMuted, fontSize = 12.sp,
                        modifier = Modifier.clickable {
                            if (tabs.size == 1) {
                                val fresh = NativeBrowserTab(nextTabId, "Trang mới", "https://www.google.com/")
                                nextTabId++
                                browser.switchNativeShellTab(activeTabId.toString(), fresh.id.toString(), fresh.url)
                                browser.removeNativeShellTabState(activeTabId.toString())
                                tabs = listOf(fresh)
                                activeTabId = fresh.id
                                address = fresh.url
                                searchSource = "web"
                                searchQuery = ""
                                currentPageUrl = fresh.url
                                pageTitle = fresh.title
                                isEditingAddress = false
                            } else {
                                val remaining = tabs.filterNot { it.id == tab.id }
                                tabs = remaining
                                if (selected) {
                                    val next = remaining.last()
                                    browser.switchNativeShellTab(activeTabId.toString(), next.id.toString(), next.url)
                                    browser.removeNativeShellTabState(tab.id.toString())
                                } else {
                                    browser.removeNativeShellTabState(tab.id.toString())
                                }
                                if (selected) {
                                    val next = remaining.last()
                                    activeTabId = next.id
                                    address = next.url
                                    searchSource = sourceFromBrowserUrl(next.url)
                                    searchQuery = queryFromBrowserUrl(next.url)
                                    currentPageUrl = next.url
                                    pageTitle = next.title
                                    isEditingAddress = false
                                }
                            }
                        })
                }
            }
            Text(
                "+", color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(9.dp)).background(Color(0xFF7658D8))
                    .clickable {
                        if (tabs.size < 6) {
                            val fresh = NativeBrowserTab(nextTabId, "Tab mới", "https://www.google.com/")
                            nextTabId++
                            browser.switchNativeShellTab(activeTabId.toString(), fresh.id.toString(), fresh.url)
                            tabs = tabs + fresh
                            activeTabId = fresh.id
                            address = fresh.url
                            searchSource = "web"
                            searchQuery = ""
                            currentPageUrl = fresh.url
                            pageTitle = fresh.title
                            isEditingAddress = false
                        } else {
                            browserNotice = "Đã đạt giới hạn 6 tab."
                        }
                    }.padding(horizontal = 11.dp, vertical = 4.dp)
            )
        }

        Row(
            Modifier.fillMaxWidth().padding(vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(7.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            listOf(
                Triple("←", "back", canGoBack),
                Triple("→", "forward", canGoForward),
                Triple("↻", "reload", true)
            ).forEach { (label, action, enabled) ->
                Text(
                    label, color = if (enabled) TextPrimary else TextMuted.copy(alpha = 0.38f),
                    fontSize = 19.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(10.dp))
                        .background(Color.White.copy(alpha = 0.72f))
                        .clickable(enabled = enabled) {
                            when (action) {
                                "back" -> browser.goBackSyncState()
                                "forward" -> browser.goForwardFromNativeShell()
                                else -> browser.reloadFromNativeShell()
                            }
                        }.padding(horizontal = 13.dp, vertical = 5.dp)
                )
            }
            Box {
                Text("Lịch sử", color = TextPrimary, fontSize = 10.sp,
                    modifier = Modifier.clip(RoundedCornerShape(9.dp))
                        .background(Color.White.copy(alpha = 0.72f))
                        .clickable { historyMenuOpen = true }.padding(horizontal = 9.dp, vertical = 9.dp))
                DropdownMenu(expanded = historyMenuOpen, onDismissRequest = { historyMenuOpen = false }) {
                    if (history.isEmpty()) {
                        DropdownMenuItem(text = { Text("Chưa có lịch sử") }, onClick = { historyMenuOpen = false })
                    } else {
                        history.take(20).forEach { item ->
                            DropdownMenuItem(
                                text = {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Column(Modifier.weight(1f)) {
                                            Text(item.title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text(item.url, color = TextMuted, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                        Text("×", color = Color(0xFFB84B5A), modifier = Modifier.clickable {
                                            val updated = history.filterNot { it.url == item.url }
                                            history = updated
                                            try {
                                                val saved = JSONArray()
                                                updated.forEach { entry ->
                                                    saved.put(JSONObject().put("title", entry.title).put("url", entry.url))
                                                }
                                                historyPrefs?.edit()?.putString("entries", saved.toString())?.apply()
                                            } catch (_: Throwable) { }
                                            historyMenuOpen = false
                                        }.padding(9.dp))
                                    }
                                },
                                onClick = {
                                    historyMenuOpen = false
                                    address = item.url
                                    searchSource = sourceFromBrowserUrl(item.url)
                                    searchQuery = queryFromBrowserUrl(item.url)
                                    isEditingAddress = false
                                    tabs = tabs.map { tab -> if (tab.id == activeTabId) tab.copy(url = item.url, title = item.title) else tab }
                                    browser.openFromNativeShell(item.url)
                                }
                            )
                        }
                    }
                }
            }
            Box {
                Text("⋮", color = TextPrimary, fontSize = 18.sp,
                    modifier = Modifier.clip(RoundedCornerShape(9.dp))
                        .background(Color.White.copy(alpha = 0.72f))
                        .clickable { settingsMenuOpen = true }.padding(horizontal = 12.dp, vertical = 5.dp))
                DropdownMenu(expanded = settingsMenuOpen, onDismissRequest = { settingsMenuOpen = false }) {
                    DropdownMenuItem(
                        text = { Text(if (desktopMode) "Tắt giao diện máy tính" else "Bật giao diện máy tính") },
                        onClick = {
                            desktopMode = !desktopMode
                            browser.setDesktopMode(desktopMode)
                            settingsMenuOpen = false
                        }
                    )
                    DropdownMenuItem(
                        text = { Text(if (adBlockEnabled) "Tắt chặn quảng cáo" else "Bật chặn quảng cáo") },
                        onClick = {
                            adBlockEnabled = !adBlockEnabled
                            browser.setAdBlockEnabled(adBlockEnabled)
                            settingsMenuOpen = false
                        }
                    )
                    DropdownMenuItem(
                        text = { Text(if (autoTranslateVi) "Tắt tự động dịch sang tiếng Việt" else "Tự động dịch sang tiếng Việt") },
                        onClick = {
                            autoTranslateVi = !autoTranslateVi
                            browserSettingsPrefs?.edit()?.putBoolean("auto_translate_vi", autoTranslateVi)?.apply()
                            autoTranslateCheckId++
                            settingsMenuOpen = false
                            if (autoTranslateVi) {
                                browser.cancelNativeShellPageTranslation()
                                maybeAutoTranslatePage(currentPageUrl, true)
                                browserNotice = "Đã bật tự động dịch cho các trang tiếp theo."
                            } else {
                                browser.cancelNativeShellPageTranslation()
                                translationBusy = false
                                if (pageTranslated) {
                                    val expectedUrl = currentPageUrl
                                    browser.restoreNativeShellPageTranslation(expectedUrl) { message ->
                                        pageTranslated = false
                                        browserNotice = message
                                    }
                                } else {
                                    browserNotice = "Đã tắt tự động dịch."
                                }
                            }
                        }
                    )
                    DropdownMenuItem(
                        text = { Text(when { translationBusy -> "Đang dịch trang…"; pageTranslated -> "Khôi phục nội dung gốc"; else -> "Dịch trang sang tiếng Việt" }) },
                        onClick = {
                            settingsMenuOpen = false
                            if (translationBusy) {
                                browserNotice = "Đang xử lý bản dịch, vui lòng đợi."
                            } else if (pageTranslated) {
                                val expectedUrl = currentPageUrl
                                browser.restoreNativeShellPageTranslation(expectedUrl) { message ->
                                    pageTranslated = false
                                    browserNotice = message
                                }
                            } else {
                                translationBusy = true
                                val expectedUrl = currentPageUrl
                                browserNotice = "Đang dịch trang sang tiếng Việt…"
                                browser.translateNativeShellPage(expectedUrl) { message ->
                                    translationBusy = false
                                    pageTranslated = message.startsWith("Đã dịch")
                                    browserNotice = message
                                }
                            }
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Quản lý nguồn tìm kiếm (${customSources.size})") },
                        onClick = {
                            settingsMenuOpen = false
                            showCustomSourcesManagerDialog = true
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Thêm nguồn tìm kiếm") },
                        onClick = {
                            settingsMenuOpen = false
                            showCustomSourceDialog = true
                            newCustomSourceError = ""
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Chế độ đọc trang") },
                        onClick = {
                            settingsMenuOpen = false
                            val script = "(function(){try{var m=document.querySelector('article,[role=main],main');var t=(m&&m.innerText||document.body&&document.body.innerText||'').trim();return JSON.stringify({title:document.title||'',text:t.slice(0,50000)});}catch(e){return JSON.stringify({title:document.title||'',text:''});}})()"
                            browser.evaluatePageJavaScript(script) { raw ->
                                try {
                                    val data = JSONObject(raw)
                                    readerTitle = data.optString("title", pageTitle)
                                    readerText = data.optString("text", "")
                                    if (readerText.isBlank()) {
                                        browserNotice = "Trang này không có nội dung văn bản để đọc."
                                    } else {
                                        readerChunks = splitNativeReaderText(readerText)
                                        readerChunkIndex = 0
                                        readerOpen = true
                                        startReaderPlayback()
                                    }
                                } catch (_: Throwable) {
                                    browserNotice = "Không trích xuất được nội dung trang."
                                }
                            }
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Lưu trang hiện tại") },
                        onClick = {
                            if (currentPageUrl.startsWith("http")) {
                                val item = NativeBrowserBookmark(pageTitle.ifBlank { currentPageUrl }, currentPageUrl)
                                val updated = (listOf(item) + bookmarks.filterNot { it.url == item.url }).take(100)
                                bookmarks = updated
                                try {
                                    val saved = JSONArray()
                                    updated.forEach { saved.put(JSONObject().put("title", it.title).put("url", it.url)) }
                                    bookmarkPrefs?.edit()?.putString("entries", saved.toString())?.apply()
                                } catch (_: Throwable) { }
                                browserNotice = "Đã lưu trang vào mục yêu thích."
                            } else {
                                browserNotice = "Chưa có trang web để lưu."
                            }
                            settingsMenuOpen = false
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Trang đã lưu (${bookmarks.size})") },
                        onClick = {
                            bookmarksMenuOpen = true
                            settingsMenuOpen = false
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Quản lý tải xuống") },
                        onClick = {
                            if (!browser.openDownloadsFromNativeShell()) {
                                browserNotice = "Không mở được trình quản lý tải xuống Android."
                            }
                            settingsMenuOpen = false
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Tìm video đang phát") },
                        onClick = {
                            settingsMenuOpen = false
                            browser.getCurrentVideoUrl { url ->
                                if (url.isNotBlank()) {
                                    pendingVideoUrl = url
                                    browserNotice = "Đã tìm thấy nguồn video trực tiếp."
                                } else {
                                    browserNotice = "Không tìm thấy URL video trực tiếp. Nguồn có thể dùng iframe, blob hoặc streaming."
                                }
                            }
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Xóa lịch sử") },
                        onClick = {
                            history = emptyList()
                            historyPrefs?.edit()?.putString("entries", "[]")?.apply()
                            settingsMenuOpen = false
                        }
                    )
                }
                DropdownMenu(expanded = bookmarksMenuOpen, onDismissRequest = { bookmarksMenuOpen = false }) {
                    if (bookmarks.isEmpty()) {
                        DropdownMenuItem(text = { Text("Chưa có trang đã lưu") }, onClick = { bookmarksMenuOpen = false })
                    } else {
                        bookmarks.forEach { item ->
                            DropdownMenuItem(
                                text = {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Column(Modifier.weight(1f)) {
                                            Text(item.title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text(item.url, color = TextMuted, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                        Text("×", color = Color(0xFFB84B5A), modifier = Modifier.clickable {
                                            val updated = bookmarks.filterNot { it.url == item.url }
                                            bookmarks = updated
                                            try {
                                                val saved = JSONArray()
                                                updated.forEach { entry ->
                                                    saved.put(JSONObject().put("title", entry.title).put("url", entry.url))
                                                }
                                                bookmarkPrefs?.edit()?.putString("entries", saved.toString())?.apply()
                                            } catch (_: Throwable) { }
                                            bookmarksMenuOpen = false
                                        }.padding(9.dp))
                                    }
                                },
                                onClick = {
                                    bookmarksMenuOpen = false
                                    address = item.url
                                    searchSource = sourceFromBrowserUrl(item.url)
                                    searchQuery = queryFromBrowserUrl(item.url)
                                    isEditingAddress = false
                                    tabs = tabs.map { tab -> if (tab.id == activeTabId) tab.copy(url = item.url, title = item.title) else tab }
                                    browser.openFromNativeShell(item.url)
                                }
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.weight(1f))
            Text("${tabs.size}/6 tab", color = TextMuted, fontSize = 9.sp)
        }

        Box(Modifier.fillMaxWidth().height(2.dp).background(Color(0x22347FE0))) {
            if (progress in 1..99) {
                Box(Modifier.fillMaxWidth(progress / 100f).height(2.dp).background(Color(0xFF347FE0)))
            }
        }
        if (browserNotice.isNotBlank()) {
            Text(
                browserNotice,
                color = Color(0xFF8A4A13),
                fontSize = 10.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 3.dp)
            )
        }
        if (pendingExternalUrl.isNotBlank()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 3.dp, vertical = 3.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "Mở ứng dụng chính thức / trình duyệt ngoài",
                    color = Color(0xFF347FE0),
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.clickable {
                        val opened = EmbeddedBrowserManager.openOfficialAppOrWeb(
                            activity, pendingExternalPackage, pendingExternalUrl
                        )
                        if (!opened) browserNotice = "Không tìm thấy ứng dụng phù hợp hoặc trình duyệt ngoài."
                        pendingExternalUrl = ""
                        pendingExternalPackage = ""
                    }.padding(vertical = 4.dp)
                )
                Text(
                    "Đóng",
                    color = TextMuted,
                    fontSize = 10.sp,
                    modifier = Modifier.clickable {
                        pendingExternalUrl = ""
                        pendingExternalPackage = ""
                    }.padding(vertical = 4.dp)
                )
            }
        }
        if (pendingVideoUrl.isNotBlank()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 3.dp, vertical = 3.dp)
                    .clip(RoundedCornerShape(10.dp)).background(Color(0xFFE7F0FF))
                    .padding(horizontal = 9.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "Nguồn video trực tiếp đã tìm thấy",
                    color = TextPrimary,
                    fontSize = 10.sp,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    "Phát",
                    color = Color.White,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp))
                        .background(Color(0xFF168A86))
                        .clickable {
                            val launchError = NativeMediaLauncher.openDirectVideo(
                                context,
                                pendingVideoUrl,
                                pageTitle.ifBlank { "Video" }
                            )
                            if (launchError == null) {
                                pendingVideoUrl = ""
                                browserNotice = "Đang mở trình phát video native Media3."
                            } else {
                                browserNotice = launchError
                            }
                        }.padding(horizontal = 10.dp, vertical = 6.dp)
                )
                Text(
                    "Tải xuống",
                    color = Color.White,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp))
                        .background(Color(0xFF347FE0))
                        .clickable {
                            browser.downloadDirectVideoFromNativeShell(pendingVideoUrl)
                            pendingVideoUrl = ""
                        }.padding(horizontal = 10.dp, vertical = 6.dp)
                )
                Text(" ×", color = TextMuted, modifier = Modifier.clickable {
                    pendingVideoUrl = ""
                }.padding(start = 7.dp))
            }
        }
        if (pageTitle.isNotBlank()) {
            Text(pageTitle, color = TextMuted, fontSize = 10.sp, maxLines = 1,
                overflow = TextOverflow.Ellipsis, modifier = Modifier.fillMaxWidth().padding(horizontal = 3.dp, vertical = 3.dp))
        }
        if (selectedImageUrl.isNotBlank()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 2.dp, vertical = 3.dp)
                    .clip(RoundedCornerShape(11.dp)).background(Color(0xFFFFF3D8))
                    .padding(horizontal = 9.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Đã chọn ảnh trên trang", color = TextPrimary, fontSize = 10.sp,
                    modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("Lưu ảnh", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Color(0xFF347FE0))
                        .clickable {
                            browser.downloadImageFromNativeShell(selectedImageUrl)
                            selectedImageUrl = ""
                        }.padding(horizontal = 10.dp, vertical = 6.dp))
                Text(" ×", color = TextMuted, modifier = Modifier.clickable { selectedImageUrl = "" }.padding(start = 7.dp))
            }
        }
        if (showCustomSourcesManagerDialog) {
            AlertDialog(
                onDismissRequest = { showCustomSourcesManagerDialog = false },
                title = { Text("Quản lý nguồn tìm kiếm") },
                text = {
                    Column(
                        Modifier.fillMaxWidth().heightIn(max = 420.dp).verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(7.dp)
                    ) {
                        Text(
                            "Bật/tắt từng nguồn. Nguồn mặc định không thể xóa; nguồn tự thêm có thể xóa.",
                            color = TextMuted,
                            fontSize = 10.sp
                        )
                        if (customSources.isEmpty()) {
                            Text("Chưa có nguồn tìm kiếm tùy chỉnh.", color = TextMuted, fontSize = 11.sp)
                        }
                        customSources.forEach { source ->
                            Row(
                                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                                    .background(Color(0xFFEFF5FC)).padding(horizontal = 9.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        source.name,
                                        color = TextPrimary,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        source.domain,
                                        color = TextMuted,
                                        fontSize = 9.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (source.builtin) {
                                        Text("Nguồn mặc định", color = Color(0xFF347FE0), fontSize = 9.sp)
                                    }
                                }
                                Text(
                                    if (source.enabled) "Đang bật" else "Đang tắt",
                                    color = if (source.enabled) Color(0xFF237D58) else TextMuted,
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.clip(RoundedCornerShape(7.dp))
                                        .background(Color.White)
                                        .clickable {
                                            val updated = customSources.map {
                                                if (it.id == source.id) it.copy(enabled = !it.enabled) else it
                                            }
                                            customSources = updated
                                            persistNativeCustomSources(updated)
                                        }.padding(horizontal = 7.dp, vertical = 6.dp)
                                )
                                if (!source.builtin) {
                                    Text(
                                        "Xóa",
                                        color = Color(0xFFB84B5A),
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.clickable {
                                            val updated = customSources.filterNot { it.id == source.id }
                                            customSources = updated
                                            persistNativeCustomSources(updated)
                                        }.padding(horizontal = 4.dp, vertical = 6.dp)
                                    )
                                }
                            }
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = { showCustomSourcesManagerDialog = false }) { Text("Đóng") }
                },
                dismissButton = {
                    TextButton(onClick = {
                        showCustomSourcesManagerDialog = false
                        showCustomSourceDialog = true
                        newCustomSourceError = ""
                    }) { Text("Thêm nguồn") }
                }
            )
        }
        if (showCustomSourceDialog) {
            AlertDialog(
                onDismissRequest = { showCustomSourceDialog = false },
                title = { Text("Thêm website tìm kiếm") },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                        BasicTextField(
                            value = newCustomSourceName,
                            onValueChange = { newCustomSourceName = it.take(48) },
                            singleLine = true,
                            textStyle = androidx.compose.ui.text.TextStyle(color = TextPrimary, fontSize = 13.sp),
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp))
                                .background(Color(0xFFF0F5FB)).padding(10.dp),
                            decorationBox = { inner ->
                                Box {
                                    if (newCustomSourceName.isBlank()) Text("Tên website", color = TextMuted, fontSize = 12.sp)
                                    inner()
                                }
                            }
                        )
                        BasicTextField(
                            value = newCustomSourceTemplate,
                            onValueChange = { newCustomSourceTemplate = it.take(500) },
                            singleLine = true,
                            textStyle = androidx.compose.ui.text.TextStyle(color = TextPrimary, fontSize = 11.sp),
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp))
                                .background(Color(0xFFF0F5FB)).padding(10.dp),
                            decorationBox = { inner ->
                                Box {
                                    if (newCustomSourceTemplate.isBlank()) Text(
                                        "https://example.com/search?q={query}", color = TextMuted, fontSize = 11.sp
                                    )
                                    inner()
                                }
                            }
                        )
                        Text(
                            "Dùng {query} ở vị trí từ khóa. Chỉ nhận website HTTPS.",
                            color = TextMuted,
                            fontSize = 10.sp
                        )
                        if (newCustomSourceError.isNotBlank()) {
                            Text(newCustomSourceError, color = Color(0xFFB84B5A), fontSize = 10.sp)
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = {
                        val name = newCustomSourceName.trim()
                        val rawTemplate = newCustomSourceTemplate.trim()
                        val template = if (rawTemplate.startsWith("https://", true))
                            rawTemplate else "https://${rawTemplate.removePrefix("http://")}"
                        val sampleUrl = template.replace("{query}", "test")
                        val parsed = try { Uri.parse(sampleUrl) } catch (_: Throwable) { null }
                        if (name.length < 2) {
                            newCustomSourceError = "Tên website cần ít nhất 2 ký tự."
                        } else if (parsed?.scheme != "https" || parsed.host.isNullOrBlank()) {
                            newCustomSourceError = "Địa chỉ HTTPS không hợp lệ."
                        } else {
                            val source = NativeBrowserCustomSource(
                                id = "custom:${System.currentTimeMillis().toString(36)}",
                                name = name,
                                domain = parsed.host ?: "",
                                searchUrlTemplate = template,
                                packageName = "",
                                enabled = true,
                                builtin = false
                            )
                            customSources = customSources + source
                            persistNativeCustomSources(customSources)
                            newCustomSourceName = ""
                            newCustomSourceTemplate = ""
                            showCustomSourceDialog = false
                        }
                    }) { Text("Lưu nguồn") }
                },
                dismissButton = {
                    TextButton(onClick = { showCustomSourceDialog = false }) { Text("Hủy") }
                }
            )
        }
        if (readerOpen) {
            AlertDialog(
                onDismissRequest = {
                    pauseReaderPlayback()
                    readerOpen = false
                },
                title = { Text(readerTitle.ifBlank { "Chế độ đọc" }) },
                text = {
                    Column(Modifier.fillMaxWidth().heightIn(max = 480.dp).verticalScroll(rememberScrollState())) {
                        Text(readerText, color = TextPrimary, fontSize = 14.sp)
                    }
                },
                confirmButton = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "Đoạn ${if (readerChunks.isEmpty()) 0 else minOf(readerChunkIndex + 1, readerChunks.size)}/${readerChunks.size}",
                            color = TextMuted,
                            fontSize = 10.sp,
                            modifier = Modifier.padding(end = 8.dp)
                        )
                        TextButton(onClick = {
                            if (readerPlaying) pauseReaderPlayback() else startReaderPlayback()
                        }) {
                            Text(if (readerPlaying) "Tạm dừng" else "Đọc tiếp")
                        }
                        TextButton(onClick = {
                            pauseReaderPlayback()
                            readerChunkIndex = 0
                            readerOpen = false
                        }) { Text("Dừng") }
                    }
                }
            )
        }
        AndroidView(
            factory = { viewContext ->
                FrameLayout(viewContext).apply {
                    browserHostFrame = this
                    setBackgroundColor(android.graphics.Color.WHITE)
                    if (activity != null) {
                        val activeTab = tabs.firstOrNull { it.id == activeTabId }
                        browser.attachToNativeShellBrowser(
                            activity, this, activeTab?.id?.toString(), activeTab?.url
                        )
                    }
                }
            },
            modifier = Modifier.weight(1f).fillMaxWidth().clip(RoundedCornerShape(15.dp)),
            update = { frame ->
                if (frame.width > 0 && frame.height > 0) {
                    browser.updateNativeShellBrowserSize(frame, frame.width, frame.height)
                }
            }
        )
    }
}
@Composable
private fun BoxScope.AmbientGlassLights() {
    Box(Modifier.align(Alignment.TopEnd).offset(x = 72.dp, y = 80.dp).size(220.dp).blur(72.dp).background(Color(0x8877BFF0), CircleShape))
    Box(Modifier.align(Alignment.CenterStart).offset(x = (-105).dp, y = 20.dp).size(210.dp).blur(78.dp).background(Color(0x779E8AF0), CircleShape))
    Box(Modifier.align(Alignment.BottomEnd).offset(x = 65.dp, y = 50.dp).size(190.dp).blur(74.dp).background(Color(0x8875D9E8), CircleShape))
}

@Composable
private fun NativeTopBar() {
    Row(
        Modifier.fillMaxWidth().padding(start = 17.dp, end = 17.dp, top = 5.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            Modifier.shadow(12.dp, RoundedCornerShape(28.dp))
                .clip(RoundedCornerShape(28.dp))
                .background(Brush.linearGradient(listOf(Color(0xFF172C60), Color(0xFF383D83), Color(0xFF263A73))))
                .border(1.dp, Color.White.copy(alpha = 0.80f), RoundedCornerShape(28.dp))
                .padding(horizontal = 13.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("ⓘ", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Text(
                "Gợi ý thông minh",
                color = Color.White,
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(start = 7.dp)
            )
            Spacer(Modifier.width(11.dp))
            Box(Modifier.size(8.dp).clip(CircleShape).background(Color(0xFF64E7FF)).border(1.dp, Color.White.copy(alpha = 0.70f), CircleShape))
        }
    }
}

@Composable
private fun GlassIcon(icon: ImageVector, description: String) {
    Box(
        Modifier.size(39.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.085f))
            .border(1.dp, Color.White.copy(alpha = 0.20f), CircleShape),
        contentAlignment = Alignment.Center
    ) {
        Icon(icon, description, tint = TextPrimary, modifier = Modifier.size(19.dp))
    }
}

@Composable
private fun NativeBottomBar(modifier: Modifier, selected: VlMainTab, onSelect: (VlMainTab) -> Unit) {
    val shape = RoundedCornerShape(27.dp)
    val glassGradient = Brush.linearGradient(
        listOf(Color(0xC4274B77), Color(0xC4172B50), Color(0xC92B315F))
    )
    Box(modifier.fillMaxWidth()) {
        Box(
            Modifier.matchParentSize().clip(shape)
                .background(glassGradient)
                .blur(16.dp)
        )
        Row(
            Modifier.fillMaxWidth().shadow(24.dp, shape).clip(shape)
                .background(glassGradient)
                .border(
                    BorderStroke(
                        1.dp,
                        Brush.linearGradient(
                            listOf(
                                Color.White.copy(alpha = 0.62f),
                                GlassCyan.copy(alpha = 0.46f),
                                GlassViolet.copy(alpha = 0.42f)
                            )
                        )
                    ),
                    shape
                ).padding(horizontal = 3.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceEvenly
        ) {
            VlMainTab.values().forEach { tab ->
                if (tab == VlMainTab.ASSISTANT) AssistantNavItem(selected == tab) { onSelect(tab) }
                else StandardNavItem(tab, selected == tab) { onSelect(tab) }
            }
        }
    }
}

@Composable
private fun RowScope.StandardNavItem(tab: VlMainTab, selected: Boolean, onClick: () -> Unit) {
    val tint = if (selected) Color(0xFF9DF4FF) else Color(0xFFC1CDE1)
    Column(
        Modifier.weight(1f).clip(RoundedCornerShape(15.dp)).clickable(onClick = onClick).padding(vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Icon(tab.icon, tab.title, tint = tint, modifier = Modifier.size(21.dp))
        Spacer(Modifier.height(3.dp))
        Text(tab.title, color = if (selected) Color.White else Color(0xFFD6E3F7), fontSize = 8.5.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Clip)
    }
}

@Composable
private fun RowScope.AssistantNavItem(selected: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.weight(1.12f).offset(y = (-8).dp).clip(RoundedCornerShape(18.dp)).clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(
            Modifier.size(49.dp).shadow(15.dp, CircleShape).clip(CircleShape)
                .background(Brush.linearGradient(listOf(Color(0xFFE2FFFF), Color(0xFF74DFF7), Color(0xFF7D9CFF), Color(0xFFB08CFF))))
                .border(1.3.dp, Color.White.copy(alpha = 0.85f), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Box(Modifier.size(39.dp).clip(CircleShape).background(Color(0x553A4C91))
                .border(1.dp, Color.White.copy(alpha = 0.48f), CircleShape), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.AutoAwesome, "Trợ lý AI", tint = Color.White, modifier = Modifier.size(24.dp))
            }
        }
        Text("Trợ lý AI", color = Color(0xFFE8F8FF), fontSize = 8.5.sp, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun OverviewScreen(
    uid: String,
    onNavigate: (VlMainTab) -> Unit,
    onOpenSalesSection: (VlSalesSection) -> Unit,
    onEditOrder: (org.json.JSONObject) -> Unit,
    onOpenInvoice: (org.json.JSONObject) -> Unit
) {
    val context = LocalContext.current
    val repo = remember { NativeSalesRepository(NativeBusinessDatabase.getInstance(context)) }
    val executor = remember { NativeSalesRepository.sharedExecutor() }
    val main = remember { android.os.Handler(android.os.Looper.getMainLooper()) }
    var orders by remember { mutableStateOf(listOf<org.json.JSONObject>()) }
    var customers by remember { mutableStateOf(listOf<org.json.JSONObject>()) }
    var inventory by remember { mutableStateOf(listOf<org.json.JSONObject>()) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf("") }
    var weather by remember { mutableStateOf<org.json.JSONObject?>(null) }
    var weatherLoading by remember { mutableStateOf(false) }
    var notificationLogs by remember { mutableStateOf(listOf<String>()) }
    var pendingDeleteOrder by remember { mutableStateOf<org.json.JSONObject?>(null) }
    var deletingOrder by remember { mutableStateOf(false) }
    var deleteOrderError by remember { mutableStateOf("") }
    var activeOrderMenuId by remember { mutableStateOf("") }

    fun loadData() {
        loading = true
        loadError = ""
        executor.execute {
            try {
                val loadedOrders = repo.orders(uid)
                val loadedCustomers = repo.customers(uid)
                val loadedInventory = repo.inventory(uid)
                main.post {
                    orders = loadedOrders
                    customers = loadedCustomers
                    inventory = loadedInventory
                    loading = false
                    loadError = ""
                }
            } catch (failure: Exception) {
                main.post {
                    loading = false
                    loadError = failure.message ?: "Không đọc được dữ liệu kinh doanh."
                }
            }
        }
    }

    LaunchedEffect(uid) {
        loadData()
        val nativeActivity = context as? Activity
        readNativeWebStorage(nativeActivity, "vl_weather_snapshot") { raw ->
            weather = try { org.json.JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { null }
        }
        readNativeWebStorage(nativeActivity, "vl_notification_logs") { raw ->
            notificationLogs = try {
                val array = org.json.JSONArray(raw.ifBlank { "[]" })
                (0 until array.length()).mapNotNull { index ->
                    array.optJSONObject(index)?.optString("logLine")?.takeIf { it.isNotBlank() }
                }.take(6)
            } catch (_: Throwable) { emptyList() }
        }
    }

    val todayUtc = java.time.Instant.now().toString().take(10)
    val todayOrders = orders.filter { it.optString("createdAt").take(10) == todayUtc }
    val revenueToday = todayOrders.sumOf { it.optDouble("totalPrice", 0.0) }
    val totalRevenue = orders.sumOf { it.optDouble("totalPrice", 0.0) }
    val debt = orders.sumOf { it.optDouble("remainingAmount", 0.0).coerceAtLeast(0.0) }
    val machines = inventory.sumOf { it.optDouble("stock", 0.0).coerceAtLeast(0.0) }
    val fmt = java.text.NumberFormat.getNumberInstance(java.util.Locale("vi", "VN"))
    fun vnd(value: Double): String = NativeMoneyFormatter.formatVnd(value)
    fun compactVnd(value: Double): String = NativeMoneyFormatter.formatShortVnd(value)

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 17.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(13.dp)
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Tổng quan", color = TextPrimary, fontSize = 26.sp, fontWeight = FontWeight.Bold)
                Text("Xin chào, Trần Vĩ Lương", color = TextMuted, fontSize = 13.sp)
            }
            Text(
                "Tải lại",
                color = GlassCyan,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable { loadData() }.padding(10.dp)
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            GlassPanel(Modifier.width(124.dp).clickable { onOpenSalesSection(VlSalesSection.CREATE) }) {
                Icon(Icons.Rounded.Add, null, tint = GlassCyan, modifier = Modifier.size(20.dp))
                Text("Tạo đơn mới", color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
            GlassPanel(Modifier.width(124.dp).clickable { onOpenSalesSection(VlSalesSection.CUSTOMERS) }) {
                Icon(Icons.Rounded.Person, null, tint = GlassCyan, modifier = Modifier.size(20.dp))
                Text("Khách hàng", color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
            GlassPanel(Modifier.width(124.dp).clickable { onOpenSalesSection(VlSalesSection.INVENTORY) }) {
                Icon(Icons.Rounded.Inventory2, null, tint = GlassCyan, modifier = Modifier.size(20.dp))
                Text("Kho hàng", color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
            GlassPanel(Modifier.width(124.dp).clickable { onNavigate(VlMainTab.ASSISTANT) }) {
                Icon(Icons.Rounded.AutoAwesome, null, tint = GlassCyan, modifier = Modifier.size(20.dp))
                Text("Trợ lý AI", color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
            GlassPanel(Modifier.width(124.dp).clickable { onNavigate(VlMainTab.NOTICES) }) {
                Icon(Icons.Rounded.NotificationsActive, null, tint = GlassCyan, modifier = Modifier.size(20.dp))
                Text("Đọc thông báo", color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
            GlassPanel(Modifier.width(124.dp).clickable { onNavigate(VlMainTab.HISTORY) }) {
                Icon(Icons.Rounded.History, null, tint = GlassCyan, modifier = Modifier.size(20.dp))
                Text("Lịch sử", color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
        }

        if (loading) {
            GlassPanel { Text("Đang tải dữ liệu kinh doanh...", color = TextMuted, fontSize = 12.sp) }
        } else if (loadError.isNotBlank()) {
            GlassPanel {
                Text("Không thể tải dữ liệu", color = Color(0xFFB3261E), fontWeight = FontWeight.Bold)
                Text(loadError, color = TextMuted, fontSize = 12.sp)
                Text(
                    "Thử tải lại",
                    color = GlassCyan,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.clickable { loadData() }.padding(vertical = 6.dp)
                )
            }
        } else {
            GlassPanel {
                Text("DOANH THU HÔM NAY", color = GlassCyan, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                Text(vnd(revenueToday), color = TextPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                Text("${todayOrders.size} đơn hôm nay · Tổng giá trị đơn đã lưu: ${vnd(totalRevenue)}", color = TextMuted, fontSize = 11.sp)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SummaryTile("Đơn hôm nay", todayOrders.size.toString(), Icons.Rounded.ShoppingBag, Modifier.weight(1f))
                SummaryTile("Khách hàng", customers.size.toString(), Icons.Rounded.Person, Modifier.weight(1f)) {
                    onOpenSalesSection(VlSalesSection.CUSTOMERS)
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SummaryTile("Kho hàng", fmt.format(machines) + " máy", Icons.Rounded.Inventory2, Modifier.weight(1f)) {
                    onOpenSalesSection(VlSalesSection.INVENTORY)
                }
                SummaryTile("Công nợ", compactVnd(debt), Icons.Rounded.AccountBalanceWallet, Modifier.weight(1f)) {
                    onOpenSalesSection(VlSalesSection.CUSTOMERS)
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                GlassPanel(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Thời tiết AI", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                        Text(
                            if (weatherLoading) "Đang cập nhật" else "Cập nhật",
                            color = GlassCyan,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable {
                                val nativeActivity = context as? Activity
                                val previousCheckedAt = weather?.optString("checkedAt").orEmpty()
                                weatherLoading = true
                                dispatchNativeWebEvent(nativeActivity, "vl-native-overview-refresh-weather", JSONObject())
                                val handler = android.os.Handler(android.os.Looper.getMainLooper())
                                fun pollWeather(attempt: Int) {
                                    readNativeWebStorage(nativeActivity, "vl_weather_snapshot") { raw ->
                                        val next = try { JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { null }
                                        val checkedAt = next?.optString("checkedAt").orEmpty()
                                        if (next != null && checkedAt.isNotBlank() && checkedAt != previousCheckedAt) {
                                            weather = next
                                            weatherLoading = false
                                        } else if (attempt >= 14) {
                                            if (next != null) weather = next
                                            weatherLoading = false
                                        } else {
                                            handler.postDelayed({ pollWeather(attempt + 1) }, 1000L)
                                        }
                                    }
                                }
                                handler.postDelayed({ pollWeather(0) }, 1000L)
                            }.padding(6.dp)
                        )
                    }
                    if (weather == null) {
                        Text("Chưa có dữ liệu. Cập nhật để lấy dự báo theo vị trí hoặc địa điểm đã chọn.", color = TextMuted, fontSize = 10.sp)
                    } else {
                        Text(
                            "${weather?.optString("tempC", "--")}°C · ${weather?.optString("condition", "Chưa rõ")}",
                            color = TextPrimary, fontSize = 17.sp, fontWeight = FontWeight.Bold
                        )
                        Text(
                            "${weather?.optString("city", "")} · Ẩm ${weather?.optString("humidity", "--")}% · Gió ${weather?.optString("windKmh", "--")} km/h",
                            color = TextMuted, fontSize = 10.sp
                        )
                        Text(weather?.optString("summary").orEmpty(), color = TextMuted, fontSize = 10.sp)
                        Text(
                            "Cập nhật: " + weather?.optString("checkedAt").orEmpty(),
                            color = TextMuted, fontSize = 9.sp
                        )
                    }
                }
                GlassPanel(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Đọc thông báo nền", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                        Text(
                            "Test 10x",
                            color = GlassCyan,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable {
                                // Reuse the Notification Reader's existing native history and shared AudioCoordinator.
                                // Preserve the same latest-notification fallback as the Web dashboard.
                                val latestNotification = NotificationReaderService
                                    .getStoredRecentNotifications(context)
                                    .firstOrNull()
                                val fallbackText = latestNotification?.let {
                                    "Thông báo từ ${it.optString("appName", "")}. ${it.optString("sender", "")}: ${it.optString("message", "")}"
                                } ?: "Kiểm tra đọc thông báo Vĩ Lương Business"
                                NotificationReaderService.replayLastNotificationTenTimes(context, fallbackText)
                            }.padding(6.dp)
                        )
                    }
                    if (notificationLogs.isEmpty()) {
                        Text("Chưa có nhật ký thông báo trong phiên hiện tại.", color = TextMuted, fontSize = 10.sp)
                    } else {
                        notificationLogs.take(6).forEach { line ->
                            Text(line, color = TextMuted, fontSize = 9.sp, maxLines = 2)
                        }
                    }
                }
            }
            GlassPanel {
                Text("Hoạt động gần đây", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                if (orders.isEmpty()) {
                    Text("Chưa có đơn hàng trong dữ liệu Native.", color = TextMuted, fontSize = 11.sp)
                } else {
                    orders.sortedByDescending { it.optString("createdAt", "") }.take(6).forEach { order ->
                        Column(
                            Modifier.fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .combinedClickable(
                                    onClick = { onEditOrder(org.json.JSONObject(order.toString())) },
                                    onLongClick = { activeOrderMenuId = order.optString("id") }
                                )
                                .padding(vertical = 7.dp, horizontal = 5.dp)
                        ) {
                            Text(
                                "#" + order.optString("orderCode", "Chưa có mã") + " · " + order.optString("customerName", ""),
                                color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold
                            )
                            val createdAt = order.optString("createdAt")
                            val depositMethod = order.optString("depositMethod").ifBlank { "Chưa chọn" }
                            Text(
                                order.optString("productName", "") + " · " + vnd(order.optDouble("totalPrice", 0.0)),
                                color = TextMuted, fontSize = 11.sp
                            )
                            Text(
                                (if (createdAt.isNotBlank()) createdAt.take(10) else "") +
                                    " · " + depositMethod +
                                    " · Còn: " + vnd(order.optDouble("remainingAmount", 0.0).coerceAtLeast(0.0)),
                                color = TextMuted, fontSize = 9.sp
                            )
                            DropdownMenu(
                                expanded = activeOrderMenuId == order.optString("id"),
                                onDismissRequest = { activeOrderMenuId = "" }
                            ) {
                                DropdownMenuItem(
                                    text = { Text("Sửa đơn") },
                                    onClick = {
                                        activeOrderMenuId = ""
                                        onEditOrder(org.json.JSONObject(order.toString()))
                                    }
                                )
                                DropdownMenuItem(
                                    text = { Text("In phiếu") },
                                    onClick = {
                                        activeOrderMenuId = ""
                                        onOpenInvoice(org.json.JSONObject(order.toString()))
                                    }
                                )
                                DropdownMenuItem(
                                    text = { Text("Mở Zalo") },
                                    onClick = {
                                        activeOrderMenuId = ""
                                        dispatchNativeWebEvent(
                                            context as? Activity,
                                            "vl-native-overview-open-zalo",
                                            JSONObject().put("phone", order.optString("phone"))
                                        )
                                    }
                                )
                                DropdownMenuItem(
                                    text = { Text("Xóa đơn", color = Color(0xFFB3261E)) },
                                    onClick = {
                                        activeOrderMenuId = ""
                                        deleteOrderError = ""
                                        pendingDeleteOrder = org.json.JSONObject(order.toString())
                                    }
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text(
                                    "Sửa",
                                    color = GlassCyan,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.clickable {
                                        onEditOrder(org.json.JSONObject(order.toString()))
                                    }.padding(vertical = 5.dp)
                                )
                                Text(
                                    "Zalo",
                                    color = GlassCyan,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.clickable {
                                        dispatchNativeWebEvent(
                                            context as? Activity,
                                            "vl-native-overview-open-zalo",
                                            JSONObject().put("phone", order.optString("phone"))
                                        )
                                    }.padding(vertical = 5.dp)
                                )
                                Text(
                                    "In phiếu",
                                    color = GlassCyan,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.clickable {
                                        onOpenInvoice(org.json.JSONObject(order.toString()))
                                    }.padding(vertical = 5.dp)
                                )
                                Text(
                                    "Xóa",
                                    color = Color(0xFFB3261E),
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.clickable {
                                        deleteOrderError = ""
                                        pendingDeleteOrder = org.json.JSONObject(order.toString())
                                    }.padding(vertical = 5.dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    pendingDeleteOrder?.let { orderToDelete ->
        AlertDialog(
            onDismissRequest = { if (!deletingOrder) pendingDeleteOrder = null },
            title = { Text("Xóa đơn ${orderToDelete.optString("orderCode")}?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        "Đơn sẽ bị xóa khỏi dữ liệu Native. Nếu đơn đã trừ kho, số lượng sẽ được hoàn lại và công nợ khách sẽ được tính lại.",
                        color = TextMuted
                    )
                    if (deleteOrderError.isNotBlank()) {
                        Text(deleteOrderError, color = Color(0xFFB3261E), fontSize = 12.sp)
                    }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !deletingOrder,
                    onClick = {
                        if (!deletingOrder) {
                            deletingOrder = true
                            val orderId = orderToDelete.optString("id")
                            executor.execute {
                                try {
                                    repo.deleteOrder(uid, orderId)
                                    val refreshedOrders = repo.orders(uid)
                                    val refreshedCustomers = repo.customers(uid)
                                    val refreshedInventory = repo.inventory(uid)
                                    main.post {
                                        orders = refreshedOrders
                                        customers = refreshedCustomers
                                        inventory = refreshedInventory
                                        deletingOrder = false
                                        pendingDeleteOrder = null
                                        loadError = ""
                                    }
                                } catch (failure: Exception) {
                                    main.post {
                                        deletingOrder = false
                                        deleteOrderError = failure.message ?: "Không xóa được đơn hàng."
                                    }
                                }
                            }
                        }
                    }
                ) { Text(if (deletingOrder) "Đang xóa..." else "Xác nhận xóa") }
            },
            dismissButton = {
                TextButton(enabled = !deletingOrder, onClick = { pendingDeleteOrder = null }) { Text("Hủy") }
            }
        )
    }
}

@Composable
private fun SummaryTile(
    title: String,
    value: String,
    icon: ImageVector,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null
) {
    val tileModifier = if (onClick != null) modifier.clickable(onClick = onClick) else modifier
    GlassPanel(tileModifier) {
        Icon(icon, null, tint = GlassCyan, modifier = Modifier.size(20.dp))
        Text(title, color = TextMuted, fontSize = 11.sp)
        Text(value, color = TextPrimary, fontSize = 23.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun SalesScreen(
    uid: String,
    selected: VlSalesSection,
    prefill: NativeCustomerPrefill?,
    editOrderPrefill: JSONObject?,
    inventoryPrefill: NativeInventoryPrefill?,
    invoiceOrderId: String,
    onPrefillConsumed: () -> Unit,
    onEditOrderPrefillConsumed: () -> Unit,
    onInventoryPrefillConsumed: () -> Unit,
    onQuickCreateOrder: (NativeInventoryPrefill) -> Unit,
    onSelect: (VlSalesSection) -> Unit,
    onSellMore: (NativeCustomerPrefill) -> Unit,
    onEditOrder: (JSONObject) -> Unit,
    onOpenInvoice: () -> Unit
) {
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Bán hàng", color = TextPrimary, fontSize = 25.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            Text("Hóa đơn & máy in", color = GlassCyan, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(12.dp)).clickable(onClick = onOpenInvoice).padding(horizontal = 9.dp, vertical = 8.dp))
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 15.dp, vertical = 4.dp).clip(RoundedCornerShape(17.dp))
                .background(Color.White.copy(alpha = 0.075f)).border(1.dp, Color.White.copy(alpha = 0.16f), RoundedCornerShape(17.dp)).padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            VlSalesSection.values().forEach { section ->
                val active = selected == section
                Box(
                    Modifier.weight(1f).clip(RoundedCornerShape(13.dp))
                        .background(if (active) Brush.linearGradient(listOf(Color(0xFF4F91E9), Color(0xFF785DE0))) else Brush.linearGradient(listOf(Color.Transparent, Color.Transparent)))
                        .clickable { onSelect(section) }.padding(vertical = 11.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(section.title, color = TextPrimary, fontSize = 11.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium, maxLines = 1)
                }
            }
        }
        AnimatedContent(
            targetState = selected, modifier = Modifier.weight(1f),
            transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "sales-subtab-content"
        ) { section ->
            when (section) {
                VlSalesSection.CREATE -> NativeCreateOrderScreen(
                    uid, prefill, onPrefillConsumed, editOrderPrefill, onEditOrderPrefillConsumed,
                    inventoryPrefill, onInventoryPrefillConsumed
                )
                VlSalesSection.CUSTOMERS -> NativeCustomersScreen(uid, onSellMore, onEditOrder)
                VlSalesSection.INVENTORY -> NativeInventoryScreen(uid, onQuickCreateOrder)
                VlSalesSection.INVOICE -> NativeInvoiceScreen(uid, initialOrderId = invoiceOrderId)
            }
        }
    }
}

@Composable
private fun SimpleNativeScreen(title: String, subtitle: String) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(title, color = TextPrimary, fontSize = 25.sp, fontWeight = FontWeight.Bold)
        GlassPanel {
            Text(subtitle, color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Text("Khung giao diện Native đang được dựng song song. Chức năng hiện tại chưa bị thay thế hoặc ngắt kết nối.", color = TextMuted, fontSize = 11.sp)
        }
    }
}

@Composable
internal fun GlassPanel(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.shadow(13.dp, RoundedCornerShape(21.dp)).clip(RoundedCornerShape(21.dp))
            .background(Brush.linearGradient(listOf(Color(0xCCF8FDFF), Color(0xA9E4F5FC), Color(0x9BCADCF7), Color(0xC7FFFFFF))))
            .border(BorderStroke(1.dp, Brush.linearGradient(listOf(Color.White.copy(alpha = 0.95f), GlassCyan.copy(alpha = 0.34f), GlassViolet.copy(alpha = 0.30f)))), RoundedCornerShape(21.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp),
        content = content
    )
}
