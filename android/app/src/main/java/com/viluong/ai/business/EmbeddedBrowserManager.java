package com.viluong.ai.business;

import android.annotation.SuppressLint;
import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.Environment;
import android.os.Parcel;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.view.MotionEvent;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import android.webkit.HttpAuthHandler;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.ValueCallback;
import android.webkit.PermissionRequest;
import android.webkit.WebBackForwardList;
import android.webkit.WebViewClient;
import android.webkit.URLUtil;
import android.widget.FrameLayout;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import java.lang.ref.WeakReference;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.List;
import java.util.HashSet;
import java.util.HashMap;
import java.util.Map;
import java.util.Locale;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.TimeZone;
import java.util.Set;
import java.util.function.Consumer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONTokener;
import org.json.JSONObject;
import org.json.JSONArray;

/**
 * Manages a single hardened native Android WebView docked inside MainActivity's
 * content FrameLayout so websites open directly inside Tab Assistant's Mini Browser.
 *
 * Security guarantees:
 * - Only https:// and http:// URLs are loaded in WebView (blocks javascript:, file:, data:, content:).
 * - SSL errors are ALWAYS cancelled via handler.cancel() — never bypassed.
 * - File/content access and mixed content are strictly disabled.
 * - Official app URI schemes (shopee://, lazada://, tiktok://, sendo://, intent://, etc.)
 *   are intercepted and surfaced to React with an allowlisted package hint instead of crashing.
 */
public final class EmbeddedBrowserManager {
    public interface NativeShellBrowserListener {
        void onBrowserStateChanged(String url, String title, int progress, boolean canGoBack, boolean canGoForward);

        default void onBrowserEvent(String eventType, String url, String title, int progress,
                                    int errorCode, String description, String packageHint) { }

        default void onBrowserEngineChanged(boolean geckoActive, String message) { }
    }

    private static final EmbeddedBrowserManager INSTANCE = new EmbeddedBrowserManager();

    private static final Set<String> ALLOWED_APP_PACKAGES = new HashSet<>(Arrays.asList(
        "com.shopee.vn",
        "com.lazada.android",
        "com.ss.android.ugc.trill",
        "com.zhiliaoapp.musically",
        "com.sendo",
        "vn.tiki.app.tikiandroid",
        "com.google.android.youtube",
        "com.chotot.vn",
        "com.zing.zalo"
    ));

    private static final String[] BLOCK_OR_CAPTCHA_MARKERS = new String[] {
        "/verify/captcha",
        "/captcha",
        "verify/traffic",
        "challenges.cloudflare.com",
        "x5secdata",
        "/punish",
        "sec.lazada",
        "robot-check",
        "/validate_captcha",
        "security-check"
    };

    private static final String[] LOGIN_WALL_MARKERS = new String[] {
        "shopee.vn/buyer/login",
        "member.lazada.vn/user/login",
        "tiktok.com/login"
    };

    private static final String NATIVE_SHELL_SAVED_STATES_KEY = "vl.native.shell.browser.saved_states";
    private static final String NATIVE_SHELL_ACTIVE_TAB_KEY = "vl.native.shell.browser.active_tab";
    // Leave headroom below Binder's transaction limit for the rest of Activity state.
    private static final int MAX_NATIVE_SHELL_SAVED_STATE_BYTES = 384 * 1024;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static final ExecutorService BROWSER_HISTORY_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Object BROWSER_HISTORY_LOCK = new Object();
    // Keep mobile pages comfortably readable while showing slightly more content by default.
    private static final int DEFAULT_BROWSER_INITIAL_SCALE_PERCENT = 100;
    private static final int DEFAULT_BROWSER_TEXT_ZOOM_PERCENT = 110;
    private WeakReference<Activity> activityRef = new WeakReference<>(null);
    private WebView webView;
    private volatile NativeShellBrowserListener nativeShellBrowserListener;
    private final Map<String, Bundle> nativeShellTabStates = new HashMap<>();
    private final ExecutorService nativeShellTranslationExecutor = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "vl-native-web-translation");
        thread.setDaemon(true);
        return thread;
    });
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private FrameLayout fullscreenContainer;
    private int previousCustomViewRequestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
    private boolean customViewRequestedOrientationSaved = false;
    private int previousFullscreenContentPaddingLeft = -1;
    private int previousFullscreenContentPaddingTop = -1;
    private int previousFullscreenContentPaddingRight = -1;
    private int previousFullscreenContentPaddingBottom = -1;
    private int previousFullscreenCutoutMode = -1;
    private String currentUrl = "";
    private String currentTitle = "";
    // Invalidates queued translations as soon as the active document navigates.
    private long nativeShellPageGeneration = 0L;
    private String defaultUserAgent = "";
    private boolean desktopMode = false;
    private volatile boolean adBlockEnabled = true;
    private boolean isVisible = false;
    // Browser-wide background media state. The WebView remains the media decoder.
    private volatile boolean browserMediaBackgroundEnabled = true;
    private volatile boolean browserMediaActive = false;
    // True while the visible browser is held awake in the background.
    private volatile boolean keptForBackground = false;
    private volatile boolean browserMediaPlaying = false;
    // Written directly from the JavascriptInterface callback before posting to main.
    // This closes the race where Activity.onPause could pause Chromium before the
    // queued media-state update had started the foreground service.
    private volatile boolean browserMediaPlaybackPending = false;
    private final AtomicLong browserMediaSignalGeneration = new AtomicLong(0L);
    private static final long BROWSER_MEDIA_PAUSE_CONFIRMATION_MS = 1800L;
    private volatile android.content.Context applicationContext;
    private volatile boolean browserMediaVideo = false;
    private volatile String browserMediaTitle = "";
    private volatile String browserMediaArtist = "";
    private volatile long browserMediaPositionMs = 0L;
    private volatile long browserMediaDurationMs = 0L;
    private volatile long lastBrowserMediaPublishAtMs = 0L;
    private volatile String browserMediaDocumentToken = java.util.UUID.randomUUID().toString();
    // Keep the docked browser session alive but completely hidden while the in-app video owns fullscreen.
    private boolean mediaFullscreenSuppressed = false;
    // Preserve browser visibility while the parallel Native Compose shell covers the legacy UI.
    private boolean nativeShellOverlaySuppressed = false;
    private boolean nativeShellWasBrowserVisible = false;
    private boolean nativeShellBrowserActive = false;
    private volatile GeckoViewEngine geckoViewEngine;
    private String nativeShellActiveTabId = "";
    private WeakReference<FrameLayout> nativeShellBrowserContainerRef = new WeakReference<>(null);
    private boolean nativeShellLegacyBoundsSaved = false;
    private int nativeShellLegacyX = 0;
    private int nativeShellLegacyY = 0;
    private int nativeShellLegacyWidth = 0;
    private int nativeShellLegacyHeight = 0;
    private int boundX = 0;
    private int boundY = 0;
    private int boundWidth = 0;
    private int boundHeight = 0;
    private long lastScrollEventAt = 0L;
    private float tabSwipeStartX = 0f;
    private float tabSwipeStartY = 0f;
    private boolean tabSwipeTracking = false;
    private boolean tabSwipeDispatched = false;
    private volatile boolean browserFullscreenMode = false;
    private Window unifiedFullscreenWindow;
    private Drawable previousDecorBackground;
    private Drawable previousContentBackground;
    private ViewGroup previousContentRoot;
    private int previousStatusBarColor;
    private int previousNavigationBarColor;
    private boolean unifiedFullscreenStateSaved = false;
    private boolean previousSystemBarsVisible = true;
    private int previousSystemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_DEFAULT;

    private EmbeddedBrowserManager() {
    }

    public void setBrowserFullscreenMode(boolean enabled) {
        mainHandler.post(() -> {
            browserFullscreenMode = enabled;
            tabSwipeTracking = false;
            tabSwipeDispatched = false;
        });
    }

    private void dispatchBrowserEdgeBack() {
        if (!isVisible && !nativeShellBrowserActive) return;
        if (nativeShellBrowserActive) {
            // The Native Shell Compose browser is not listening to the legacy
            // Capacitor event bus. Navigate its shared WebView directly instead.
            // A missing previous page is consumed here; it must never dismiss
            // the Native Shell overlay or finish MainActivity.
            goBackSyncState();
            return;
        }
        JSObject payload = new JSObject();
        payload.put("event", "browser_edge_back");
        payload.put("visible", true);
        emitEventPayload(payload);
    }

    private void dispatchBrowserVerticalSwipe(String direction) {
        if (!isVisible || browserFullscreenMode) return;
        JSObject payload = new JSObject();
        payload.put("event", "browser_vertical_swipe");
        payload.put("direction", direction);
        payload.put("visible", true);
        emitEventPayload(payload);
    }

    /**
     * Temporarily suppress the native docked browser while the in-app video player owns
     * the fullscreen window. URL, cookies, history and last measured bounds are retained.
     */
    public void setMediaFullscreenSuppressed(boolean suppressed) {
        mainHandler.post(() -> {
            if (mediaFullscreenSuppressed == suppressed) return;
            mediaFullscreenSuppressed = suppressed;
            try {
                if (suppressed) {
                    if (customView != null || fullscreenContainer != null) {
                        exitCustomViewInternal();
                    }
                    if (webView != null) webView.setVisibility(shouldKeepBrowserMediaInBackground() ? View.INVISIBLE : View.GONE);
                } else {
                    // isVisible and the latest bounds are deliberately preserved while suppressed.
                    setVisibilityInternal(isVisible);
                }
            } catch (Throwable ignored) {
            }
        });
    }

    /**
     * Hide the existing browser surface while the Native Shell is visible without
     * clearing its URL, cookies, history, measured bounds, or prior visibility state.
     */
    /** Backward-compatible entry point for callers without an Activity owner. */
    public void setNativeShellOverlaySuppressed(boolean suppressed) {
        setNativeShellOverlaySuppressed(null, suppressed);
    }

    /**
     * Change overlay suppression only for the Activity that still owns this browser.
     * A delayed hide from a destroyed/replaced Activity must not change the state of
     * a WebView that has already been attached to its replacement.
     */
    public void setNativeShellOverlaySuppressed(Activity expectedActivity, boolean suppressed) {
        mainHandler.post(() -> {
            if (expectedActivity != null) {
                if (expectedActivity.isFinishing() || expectedActivity.isDestroyed()) return;
                Activity currentActivity = activityRef.get();
                if (currentActivity != null && currentActivity != expectedActivity
                    && !currentActivity.isFinishing() && !currentActivity.isDestroyed()) return;
            }
            if (nativeShellOverlaySuppressed == suppressed) return;
            nativeShellOverlaySuppressed = suppressed;
            try {
                if (suppressed) {
                    nativeShellWasBrowserVisible = isVisible;
                    if (customView != null || fullscreenContainer != null) exitCustomViewInternal();
                    if (webView != null) {
                        pauseMediaInWebViewInternal();
                        webView.setVisibility(View.GONE);
                    }
                } else {
                    nativeShellBrowserActive = false;
                    boolean restoreVisible = nativeShellWasBrowserVisible;
                    nativeShellWasBrowserVisible = false;
                    setVisibilityInternal(restoreVisible);
                }
            } catch (Throwable ignored) {
            }
        });
    }

    public static EmbeddedBrowserManager getInstance() {
        return INSTANCE;
    }

    /** True while Chromium owns the Activity content with its fullscreen custom view. */
    public boolean isCustomViewFullscreenActive() {
        return customView != null && fullscreenContainer != null;
    }

    private static String normalizeSafeWebUrl(String raw) {
        if (raw == null) return null;
        String trimmed = raw.trim();
        if (trimmed.isEmpty() || trimmed.length() > 2048) return null;
        Uri parsed;
        try {
            parsed = Uri.parse(trimmed);
        } catch (Exception ignored) {
            return null;
        }
        String scheme = parsed.getScheme();
        if (scheme == null) return null;
        String lowerScheme = scheme.toLowerCase(Locale.ROOT);
        if (!"https".equals(lowerScheme) && !"http".equals(lowerScheme)) {
            return null;
        }
        String host = parsed.getHost();
        if (host == null || host.trim().isEmpty()) {
            return null;
        }
        return trimmed;
    }

    private static String inferPackageHint(String url) {
        if (url == null) return "";
        String lower = url.toLowerCase(Locale.ROOT);
        if (lower.startsWith("shopee") || lower.contains("shopee.vn")) return "com.shopee.vn";
        if (lower.startsWith("lazada") || lower.contains("lazada.vn")) return "com.lazada.android";
        if (lower.startsWith("tiktok") || lower.startsWith("snssdk") || lower.contains("tiktok.com")) {
            return "com.ss.android.ugc.trill";
        }
        if (lower.startsWith("sendo") || lower.contains("sendo.vn")) return "com.sendo";
        if (lower.startsWith("tiki") || lower.contains("tiki.vn")) return "vn.tiki.app.tikiandroid";
        if (lower.startsWith("vnd.youtube") || lower.startsWith("youtube") || lower.contains("youtube.com") || lower.contains("youtu.be")) {
            return "com.google.android.youtube";
        }
        if (lower.contains("chotot.com")) return "com.chotot.vn";
        return "";
    }

    private static boolean containsAnyMarker(String url, String[] markers) {
        if (url == null || url.isEmpty()) return false;
        String lower = url.toLowerCase(Locale.ROOT);
        for (String marker : markers) {
            if (lower.contains(marker)) return true;
        }
        return false;
    }

    private void emitEventPayload(JSObject payload) {
        ViLuongBridgePlugin.emitEmbeddedBrowserEvent(payload);
    }

    private void dispatchAppTabSwipe(float dx) {
        if (!isVisible || Math.abs(dx) < 1f) return;
        JSObject payload = new JSObject();
        payload.put("event", "tab_swipe");
        payload.put("direction", dx < 0 ? "next" : "previous");
        payload.put("visible", true);
        emitEventPayload(payload);
    }

    private void emitEvent(String eventType, String url, String title, int progress, int errorCode, String description, String packageHint) {
        JSObject payload = new JSObject();
        payload.put("event", eventType);
        payload.put("url", url != null ? url : currentUrl);
        payload.put("title", title != null ? title : currentTitle);
        payload.put("progress", progress);
        payload.put("scrollY", webView != null ? webView.getScrollY() : 0);
        payload.put("canGoBack", webView != null && webView.canGoBack());
        payload.put("canGoForward", webView != null && webView.canGoForward());
        payload.put("visible", isVisible);
        if (errorCode != 0) {
            payload.put("errorCode", errorCode);
        }
        if (description != null && !description.isEmpty()) {
            payload.put("description", description);
        }
        String hint = (packageHint != null && !packageHint.isEmpty()) ? packageHint : inferPackageHint(url != null ? url : currentUrl);
        if (!hint.isEmpty()) {
            payload.put("packageHint", hint);
        }
        ViLuongBridgePlugin.emitEmbeddedBrowserEvent(payload);
        String eventUrl = url != null ? url : currentUrl;
        String eventTitle = title != null ? title : currentTitle;
        dispatchNativeShellBrowserState(eventUrl, eventTitle, progress);
        dispatchNativeShellBrowserEvent(eventType, eventUrl, eventTitle, progress, errorCode, description, hint);
    }

    private boolean isCurrentNativeShellDocument(String callbackUrl) {
        if (callbackUrl == null || callbackUrl.isEmpty()) return true;
        GeckoViewEngine gecko = geckoViewEngine;
        if (nativeShellBrowserActive && gecko != null && gecko.isOpened()) {
            String liveGeckoUrl = gecko.getCurrentUrl();
            return liveGeckoUrl == null || liveGeckoUrl.isEmpty() || callbackUrl.equals(liveGeckoUrl);
        }
        WebView activeView = webView;
        if (activeView == null) return false;
        String liveUrl;
        try {
            liveUrl = activeView.getUrl();
        } catch (Throwable ignored) {
            return false;
        }
        return liveUrl == null || liveUrl.isEmpty() || "about:blank".equals(liveUrl)
            || callbackUrl.equals(liveUrl);
    }

    private static String resolveBrowserHistoryUid() {
        try {
            Class<?> authClass = Class.forName("com.google.firebase.auth.FirebaseAuth");
            Object auth = authClass.getMethod("getInstance").invoke(null);
            Object user = authClass.getMethod("getCurrentUser").invoke(auth);
            if (user != null) {
                String uid = (String) user.getClass().getMethod("getUid").invoke(user);
                if (uid != null && !uid.trim().isEmpty()) return uid.trim();
            }
        } catch (Throwable ignored) { }
        return "device_local";
    }

    private static void persistBrowserVisit(Activity activity, String url, String title) {
        if (activity == null || url == null || url.trim().isEmpty()
            || !(url.startsWith("https://") || url.startsWith("http://"))) return;
        android.content.Context appContext = activity.getApplicationContext();
        final String safeUrl = url.trim();
        final String safeTitle = title == null ? "" : title.trim();
        BROWSER_HISTORY_EXECUTOR.execute(() -> {
            synchronized (BROWSER_HISTORY_LOCK) {
                try {
                    NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(appContext);
                    String uid = resolveBrowserHistoryUid();
                    NativeBrowserStateEntity existing = database.browserStateDao().get(uid, "visits");
                    JSONArray oldItems = new JSONArray();
                    if (existing != null) {
                        String payload = existing.payloadJson == null ? "" : existing.payloadJson;
                        if (payload.isEmpty() && existing.payloadIv != null && !existing.payloadIv.isEmpty()
                            && existing.payloadCiphertext != null && !existing.payloadCiphertext.isEmpty()) {
                            payload = NativePayloadCipher.decrypt(existing.payloadIv, existing.payloadCiphertext);
                        } else if ((existing.payloadIv == null || existing.payloadIv.isEmpty())
                            != (existing.payloadCiphertext == null || existing.payloadCiphertext.isEmpty())) {
                            return;
                        }
                        if (!payload.isEmpty()) oldItems = new JSONArray(payload);
                    }
                    long now = System.currentTimeMillis();
                    SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                    iso.setTimeZone(TimeZone.getTimeZone("UTC"));
                    String query = safeTitle.isEmpty() ? Uri.parse(safeUrl).getHost() : safeTitle;
                    JSONObject visit = new JSONObject();
                    visit.put("id", "visit-" + now);
                    visit.put("query", query == null ? safeUrl : query);
                    visit.put("source", "web");
                    visit.put("url", safeUrl);
                    visit.put("title", safeTitle.isEmpty() ? query : safeTitle);
                    visit.put("timestamp", iso.format(new Date(now)));
                    JSONArray next = new JSONArray();
                    next.put(visit);
                    for (int i = 0; i < oldItems.length() && next.length() < 500; i++) {
                        JSONObject item = oldItems.optJSONObject(i);
                        if (item != null && !safeUrl.equals(item.optString("url", ""))) next.put(item);
                    }
                    String[] encrypted = NativePayloadCipher.encryptForStore(
                        next.toString(), !database.hasEncryptedPayloadRows()
                    );
                    NativeBrowserStateEntity row = new NativeBrowserStateEntity();
                    row.uid = uid;
                    row.stateKey = "visits";
                    row.payloadJson = "";
                    row.payloadIv = encrypted[0];
                    row.payloadCiphertext = encrypted[1];
                    row.updatedAt = now;
                    database.browserStateDao().upsert(row);
                } catch (Throwable error) {
                    android.util.Log.w("ViLuongWebView", "Could not persist encrypted browser visit history.", error);
                }
            }
        });
    }

    public static void recordBrowserDownload(android.content.Context context, long downloadId, String url, String fileName, String mimeType) {
        if (context == null || downloadId <= 0) return;
        android.content.Context appContext = context.getApplicationContext();
        final String safeUrl = url == null ? "" : url;
        final String safeName = fileName == null ? "" : fileName;
        final String safeMime = mimeType == null ? "application/octet-stream" : mimeType;
        BROWSER_HISTORY_EXECUTOR.execute(() -> {
            synchronized (BROWSER_HISTORY_LOCK) {
                try {
                    NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(appContext);
                    String uid = resolveBrowserHistoryUid();
                    NativeBrowserStateEntity existing = database.browserStateDao().get(uid, "downloads");
                    JSONArray oldItems = new JSONArray();
                    if (existing != null) {
                        String payload = existing.payloadJson == null ? "" : existing.payloadJson;
                        if (payload.isEmpty() && existing.payloadIv != null && !existing.payloadIv.isEmpty()
                            && existing.payloadCiphertext != null && !existing.payloadCiphertext.isEmpty()) {
                            payload = NativePayloadCipher.decrypt(existing.payloadIv, existing.payloadCiphertext);
                        } else if ((existing.payloadIv == null || existing.payloadIv.isEmpty())
                            != (existing.payloadCiphertext == null || existing.payloadCiphertext.isEmpty())) {
                            return;
                        }
                        if (!payload.isEmpty()) oldItems = new JSONArray(payload);
                    }
                    long now = System.currentTimeMillis();
                    JSONObject record = new JSONObject();
                    record.put("downloadId", downloadId);
                    record.put("url", safeUrl);
                    record.put("fileName", safeName);
                    record.put("mediaType", safeMime);
                    record.put("startedAt", now);
                    record.put("status", "pending");
                    JSONArray next = new JSONArray();
                    next.put(record);
                    for (int i = 0; i < oldItems.length() && next.length() < 100; i++) {
                        JSONObject item = oldItems.optJSONObject(i);
                        if (item != null && item.optLong("downloadId", -1) != downloadId) next.put(item);
                    }
                    String[] encrypted = NativePayloadCipher.encryptForStore(next.toString(), !database.hasEncryptedPayloadRows());
                    NativeBrowserStateEntity row = new NativeBrowserStateEntity();
                    row.uid = uid; row.stateKey = "downloads"; row.payloadJson = "";
                    row.payloadIv = encrypted[0]; row.payloadCiphertext = encrypted[1]; row.updatedAt = now;
                    database.browserStateDao().upsert(row);
                } catch (Throwable error) {
                    android.util.Log.w("ViLuongWebView", "Could not persist native download history.", error);
                }
            }
        });
    }

    private void dispatchNativeShellBrowserEvent(String eventType, String url, String title, int progress,
                                                 int errorCode, String description, String packageHint) {
        // A queued event belongs to the navigation generation that emitted it.
        // Drop it if the user switched tabs or started another navigation first.
        final long expectedGeneration = nativeShellPageGeneration;
        mainHandler.post(() -> {
            if (expectedGeneration != nativeShellPageGeneration
                || !isCurrentNativeShellDocument(url)) return;
            NativeShellBrowserListener listener = nativeShellBrowserListener;
            if (listener == null || !nativeShellBrowserActive) return;
            try {
                listener.onBrowserEvent(eventType == null ? "" : eventType,
                    url == null ? "" : url, title == null ? "" : title,
                    Math.max(0, Math.min(100, progress)), errorCode,
                    description == null ? "" : description,
                    packageHint == null ? "" : packageHint);
            } catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "Native browser event listener failed", error);
            }
        });
    }

    private void dispatchNativeShellBrowserState(String url, String title, int progress) {
        final long expectedGeneration = nativeShellPageGeneration;
        mainHandler.post(() -> {
            if (expectedGeneration != nativeShellPageGeneration
                || !isCurrentNativeShellDocument(url)) return;
            NativeShellBrowserListener listener = nativeShellBrowserListener;
            if (listener == null || !nativeShellBrowserActive) return;
            GeckoViewEngine gecko = geckoViewEngine;
            boolean canBack = gecko != null && gecko.isOpened()
                ? gecko.canGoBack() : webView != null && webView.canGoBack();
            boolean canForward = gecko != null && gecko.isOpened()
                ? gecko.canGoForward() : webView != null && webView.canGoForward();
            try { listener.onBrowserStateChanged(url == null ? "" : url, title == null ? "" : title,
                Math.max(0, Math.min(100, progress)), canBack, canForward); }
            catch (Throwable error) { android.util.Log.w("ViLuongWebView", "Native browser state listener failed", error); }
        });
    }

    public void setNativeShellBrowserListener(NativeShellBrowserListener listener) {
        mainHandler.post(() -> {
            nativeShellBrowserListener = listener;
            if (listener != null && nativeShellBrowserActive) {
                GeckoViewEngine gecko = geckoViewEngine;
                if (gecko != null && gecko.isOpened()) {
                    publishNativeShellBrowserEngineChanged(true, "GeckoView thử nghiệm đang chạy.");
                    listener.onBrowserStateChanged(currentUrl, currentTitle, gecko.getLoadProgress(),
                        gecko.canGoBack(), gecko.canGoForward());
                } else {
                    dispatchNativeShellBrowserState(currentUrl, currentTitle, webView != null ? webView.getProgress() : 0);
                }
            }
        });
    }

    public void clearNativeShellBrowserListener(NativeShellBrowserListener listener) {
        mainHandler.post(() -> { if (nativeShellBrowserListener == listener) nativeShellBrowserListener = null; });
    }

    @SuppressLint("SetJavaScriptEnabled")
    @SuppressWarnings("deprecation")
    /**
     * Shopee still serves a small number of legacy image/resource URLs through
     * HTTP on some pages. Keep strict mixed-content blocking for every other
     * site, and use WebView's compatibility policy only while the top-level
     * document is on an official Shopee domain. SSL certificate errors remain
     * strictly cancelled in onReceivedSslError().
     */
    private boolean isShopeeHost(String rawUrl) {
        try {
            String host = Uri.parse(rawUrl).getHost();
            if (host == null) return false;
            host = host.toLowerCase(Locale.ROOT);
            return host.equals("shopee.vn")
                || host.endsWith(".shopee.vn")
                || host.equals("shopee.com")
                || host.endsWith(".shopee.com")
                || host.equals("shopeemobile.com")
                || host.endsWith(".shopeemobile.com")
                || host.equals("susercontent.com")
                || host.endsWith(".susercontent.com");
        } catch (Throwable ignored) {
            return false;
        }
    }

    /**
     * YouTube mobile may apply its muted-autoplay state after onPageFinished,
     * which leaves the "Tap to unmute" overlay visible even though WebView
     * allows media playback without a gesture. Clear that initial mute state
     * during player startup. The HTML media element uses unity gain; Android's
     * STREAM_MUSIC stream remains the device volume master (never set to 100%).
     * After the startup window, normal user mute controls are respected.
     */
    private void applyYouTubeDefaultAudio(WebView view) {
        if (view == null) return;
        final String script =
            "(function(){try{"
            + "var vlUntil=Date.now()+12000;"
            + "function vlUnmute(){"
            + "try{var p=document.getElementById('movie_player');"
            + "if(p&&typeof p.isMuted==='function'&&p.isMuted()&&typeof p.unMute==='function')p.unMute();"
            + "if(p&&typeof p.setVolume==='function')p.setVolume(100);}catch(e){}"
            + "var videos=document.querySelectorAll('video');"
            + "for(var i=0;i<videos.length;i++){var v=videos[i];if(!v)continue;"
            + "try{v.defaultMuted=false;if(v.muted)v.muted=false;if(v.volume===0)v.volume=1;"
            + "if(v.dataset.vlAudioStartupHook!=='1'){v.dataset.vlAudioStartupHook='1';"
            + "['loadedmetadata','canplay','play','playing','volumechange'].forEach(function(name){"
            + "v.addEventListener(name,function(){if(Date.now()<vlUntil){"
            + "if(this.defaultMuted)this.defaultMuted=false;if(this.muted)this.muted=false;"
            + "if(this.volume===0)this.volume=1;}},true);});}}catch(e){}}}"
            + "vlUnmute();"
            + "var vlLastMutationAt=0;var vlObserver=null;"
            + "if(!window.__vlYoutubeAudioObserver){vlObserver=new MutationObserver(function(){if(Date.now()>=vlUntil){try{vlObserver.disconnect();}catch(e){}return;}"
            + "var now=Date.now();if(now-vlLastMutationAt<450)return;vlLastMutationAt=now;vlUnmute();});window.__vlYoutubeAudioObserver=vlObserver;"
            + "if(document.documentElement)vlObserver.observe(document.documentElement,{childList:true,subtree:true});}"
            + "var vlTimer=setInterval(function(){if(Date.now()>=vlUntil){clearInterval(vlTimer);try{if(window.__vlYoutubeAudioObserver)window.__vlYoutubeAudioObserver.disconnect();}catch(e){}return;}vlUnmute();},500);"
            + "}catch(e){}})();";
        try {
            view.evaluateJavascript(script, null);
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not remove YouTube's initial muted autoplay state", error);
        }
    }

    private int fullscreenDp(Activity activity, float value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }

    private TextView createFullscreenLanguageButton(Activity activity, String label) {
        TextView button = new TextView(activity);
        button.setText(label);
        button.setTextColor(Color.WHITE);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        button.setTypeface(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD);
        button.setGravity(Gravity.CENTER);
        button.setPadding(fullscreenDp(activity, 12), fullscreenDp(activity, 8), fullscreenDp(activity, 12), fullscreenDp(activity, 8));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.argb(225, 12, 20, 40));
        bg.setCornerRadius(fullscreenDp(activity, 18));
        bg.setStroke(fullscreenDp(activity, 1), Color.argb(190, 255, 255, 255));
        button.setBackground(bg);
        button.setClickable(true);
        button.setFocusable(true);
        return button;
    }

    private void refreshFullscreenVietnameseTrackButtons(WebView source, TextView captions, TextView audio, int attempt) {
        if (source == null || fullscreenContainer == null || customView == null) return;
        String js = "(function(){try{var p=document.getElementById('movie_player');if(!p||!p.getOption)return 'false,false';"
            + "function has(k){var a=p.getOption(k,'tracklist')||[];return !!a.find(function(t){var c=String(t.languageCode||t.language_code||t.id||'').toLowerCase();var n=String(t.displayName&&t.displayName.simpleText||t.name||'').toLowerCase();return c==='vi'||c.indexOf('vi-')===0||n.indexOf('tiếng việt')>=0||n.indexOf('vietnamese')>=0;});}"
            + "return (has('captions')?'true':'false')+','+(has('audio')?'true':'false');}catch(e){return 'false,false';}})()";
        source.evaluateJavascript(js, value -> mainHandler.post(() -> {
            if (fullscreenContainer == null || customView == null) return;
            String result = value == null ? "" : value.replace(String.valueOf((char) 34), "").trim();
            String[] flags = result.split(",");
            boolean hasCaptions = flags.length > 0 && "true".equalsIgnoreCase(flags[0]);
            boolean hasAudio = flags.length > 1 && "true".equalsIgnoreCase(flags[1]);
            captions.setEnabled(hasCaptions);
            captions.setAlpha(hasCaptions ? 1f : 0.45f);
            audio.setVisibility(hasAudio ? View.VISIBLE : View.GONE);
            if (attempt < 10 && (!hasCaptions || !hasAudio)) {
                mainHandler.postDelayed(() -> refreshFullscreenVietnameseTrackButtons(source, captions, audio, attempt + 1), 650L);
            }
        }));
    }

    private void installYouTubeFullscreenLanguageControls(Activity activity, FrameLayout container) {
        if (activity == null || container == null || webView == null || !isYouTubeWatchPageUrl(currentUrl)) return;
        LinearLayout toolbar = new LinearLayout(activity);
        toolbar.setOrientation(LinearLayout.HORIZONTAL);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        TextView captions = createFullscreenLanguageButton(activity, "Phụ đề VI");
        TextView audio = createFullscreenLanguageButton(activity, "Âm thanh VI");
        TextView status = new TextView(activity);
        status.setTextColor(Color.WHITE);
        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        status.setMaxLines(1);
        status.setPadding(fullscreenDp(activity, 6), 0, fullscreenDp(activity, 6), 0);
        status.setBackgroundColor(Color.argb(150, 12, 20, 40));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, 0, fullscreenDp(activity, 6), 0);
        toolbar.addView(captions, lp);
        toolbar.addView(audio, lp);
        toolbar.addView(status, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        captions.setOnClickListener(v -> {
            WebView source = webView;
            if (source == null) return;
            String js = "(function(){try{var p=document.getElementById('movie_player');if(!p||!p.getOption||!p.setOption)return 'Không đổi được phụ đề';var a=p.getOption('captions','tracklist')||[];var vi=a.find(function(t){var c=String(t.languageCode||t.language_code||t.id||'').toLowerCase();var n=String(t.displayName&&t.displayName.simpleText||t.name||'').toLowerCase();return c==='vi'||c.indexOf('vi-')===0||n.indexOf('tiếng việt')>=0||n.indexOf('vietnamese')>=0;});if(!vi)return 'Video không có phụ đề VI';var cur=p.getOption('captions','track')||{};var active=!!String(cur.languageCode||cur.vssId||'');if(active){p.setOption('captions','track',{});return 'Đã tắt phụ đề';}p.setOption('captions','track',vi);return 'Đã bật phụ đề VI';}catch(e){return 'YouTube không cho đổi phụ đề';}})()";
            source.evaluateJavascript(js, value -> mainHandler.post(() -> status.setText(value == null ? "" : value.replace(String.valueOf((char) 34), ""))));
        });
        audio.setOnClickListener(v -> {
            WebView source = webView;
            if (source == null) return;
            String js = "(function(){try{var p=document.getElementById('movie_player');if(!p||!p.getOption||!p.setOption)return 'Không đổi được âm thanh';var a=p.getOption('audio','tracklist')||[];var vi=a.find(function(t){var c=String(t.languageCode||t.language_code||t.id||'').toLowerCase();var n=String(t.displayName&&t.displayName.simpleText||t.name||'').toLowerCase();return c==='vi'||c.indexOf('vi-')===0||n.indexOf('tiếng việt')>=0||n.indexOf('vietnamese')>=0;});if(!vi)return 'Video không có âm thanh VI';p.setOption('audio','track',vi);return 'Đã chọn âm thanh VI';}catch(e){return 'YouTube không hỗ trợ đổi âm thanh';}})()";
            source.evaluateJavascript(js, value -> mainHandler.post(() -> status.setText(value == null ? "" : value.replace(String.valueOf((char) 34), ""))));
        });
        toolbar.setElevation(fullscreenDp(activity, 24));
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START);
        int margin = fullscreenDp(activity, 12);
        params.setMargins(margin, margin, margin, 0);
        container.addView(toolbar, params);
        toolbar.bringToFront();
        refreshFullscreenVietnameseTrackButtons(webView, captions, audio, 0);
    }

    private final class YouTubeFullscreenFrameLayout extends FrameLayout {
        private final boolean youtubeWatchPage;
        private final WebView ownerWebView;
        private float startX;
        private float startY;
        private boolean tracking;
        private boolean interceptedSeek;
        YouTubeFullscreenFrameLayout(Activity context, boolean youtube, WebView owner) {
            super(context);
            youtubeWatchPage = youtube;
            ownerWebView = owner;
            setBackgroundColor(Color.BLACK);
            setClipChildren(false);
            setClipToPadding(false);
        }
        @Override public boolean onInterceptTouchEvent(MotionEvent event) {
            if (!youtubeWatchPage) return super.onInterceptTouchEvent(event);
            int action = event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                startX = event.getX(); startY = event.getY(); tracking = true; interceptedSeek = false; return false;
            }
            if (action == MotionEvent.ACTION_MOVE && tracking && !interceptedSeek) {
                float dx = event.getX() - startX; float dy = event.getY() - startY;
                float threshold = 44f * getResources().getDisplayMetrics().density;
                if (Math.abs(dx) >= threshold && Math.abs(dx) > Math.abs(dy) * 1.35f) { interceptedSeek = true; return true; }
            }
            if ((action == MotionEvent.ACTION_CANCEL || action == MotionEvent.ACTION_UP) && !interceptedSeek) tracking = false;
            return interceptedSeek;
        }
        @Override public boolean onTouchEvent(MotionEvent event) {
            if (!youtubeWatchPage || !interceptedSeek) return super.onTouchEvent(event);
            if (event.getActionMasked() == MotionEvent.ACTION_UP) {
                float dx = event.getX() - startX; float density = getResources().getDisplayMetrics().density;
                seekYouTubeBySwipe(ownerWebView, dx, density); tracking = false; interceptedSeek = false; return true;
            }
            if (event.getActionMasked() == MotionEvent.ACTION_CANCEL) { tracking = false; interceptedSeek = false; }
            return true;
        }
    }
    private static boolean isYouTubeWatchPageUrl(String rawUrl) {
        try {
            Uri parsed = Uri.parse(rawUrl == null ? "" : rawUrl);
            String host = parsed.getHost();
            String path = parsed.getPath();
            String normalizedHost = host == null ? "" : host.toLowerCase(Locale.ROOT);
            String normalizedPath = path == null ? "" : path.toLowerCase(Locale.ROOT);
            boolean youtubeHost = normalizedHost.equals("youtube.com")
                || normalizedHost.endsWith(".youtube.com")
                || normalizedHost.equals("youtu.be");
            return youtubeHost && (normalizedPath.equals("/watch")
                || normalizedPath.startsWith("/shorts/")
                || normalizedPath.startsWith("/live/"));
        } catch (Throwable ignored) {
            return false;
        }
    }

    /**
     * Seek the active YouTube HTML5 player from a deliberate horizontal swipe.
     * This is limited to actual watch/shorts/live pages; ordinary website
     * carousels and horizontal navigation retain their existing touch behavior.
     */
    private void seekYouTubeBySwipe(WebView owner, float deltaX, float density) {
        if (owner == null || Math.abs(deltaX) < 1f) return;
        final double seekSeconds = Math.max(-90d, Math.min(90d,
            (deltaX / Math.max(0.5f, density)) * 0.12d));
        final String script =
            "(function(){try{var d=" + seekSeconds + ";"
            + "var p=document.getElementById('movie_player');"
            + "if(p&&typeof p.seekBy==='function'){p.seekBy(d);return true;}"
            + "var v=document.querySelector('video');if(v&&Number.isFinite(v.duration)&&v.duration>0){"
            + "v.currentTime=Math.max(0,Math.min(v.duration,v.currentTime+d));return true;}"
            + "return false;}catch(e){return false;}})()";
        try {
            owner.evaluateJavascript(script, null);
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "YouTube swipe seek failed", error);
        }
    }

    private static boolean isYouTubeMediaUrl(String rawUrl) {
        try {
            String host = Uri.parse(rawUrl == null ? "" : rawUrl).getHost();
            String normalized = host == null ? "" : host.toLowerCase(Locale.ROOT);
            return normalized.equals("youtube.com")
                || normalized.endsWith(".youtube.com")
                || normalized.equals("youtu.be");
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void applySiteWebSettings(WebView view, String rawUrl) {
        if (view == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) return;
        try {
            WebSettings settings = view.getSettings();
            // Render at the device's natural width and enlarge readable text by 10%.
            // Built-in pinch zoom remains enabled for user adjustment.
            view.setInitialScale(DEFAULT_BROWSER_INITIAL_SCALE_PERCENT);
            settings.setTextZoom(DEFAULT_BROWSER_TEXT_ZOOM_PERCENT);
            settings.setLoadsImagesAutomatically(true);
            settings.setBlockNetworkImage(false);
            settings.setCacheMode(WebSettings.LOAD_DEFAULT);
            // Google mobile search/news and reCAPTCHA must use the device-width
            // viewport. Wide desktop layout mode can make the challenge iframe
            // wider than a phone screen and clip its right edge.
            String host = Uri.parse(rawUrl == null ? "" : rawUrl).getHost();
            String normalizedHost = host == null ? "" : host.toLowerCase(Locale.ROOT);
            boolean youtubeMediaPage = normalizedHost.equals("youtube.com")
                || normalizedHost.endsWith(".youtube.com")
                || normalizedHost.equals("youtu.be");
            // YouTube voice-launched videos should use the phone's STREAM_MUSIC
            // level by default. Other websites keep the existing tap-to-play policy.
            settings.setMediaPlaybackRequiresUserGesture(!youtubeMediaPage);
            boolean googleMobilePage = normalizedHost.equals("google.com")
                || normalizedHost.endsWith(".google.com")
                || normalizedHost.equals("google.com.vn")
                || normalizedHost.endsWith(".google.com.vn")
                || normalizedHost.equals("news.google.com");
            // Google Search/News should stay responsive on phones even when the
            // user's global desktop-site preference is enabled for other websites.
            if (googleMobilePage && defaultUserAgent != null && !defaultUserAgent.isEmpty()) {
                settings.setUserAgentString(defaultUserAgent);
            } else {
                applyDesktopUserAgent(view);
            }
            settings.setUseWideViewPort(!googleMobilePage);
            settings.setLoadWithOverviewMode(!googleMobilePage);
            settings.setMixedContentMode(
                isShopeeHost(rawUrl)
                    ? WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                    : WebSettings.MIXED_CONTENT_NEVER_ALLOW
            );
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not apply site WebView settings", error);
        }
    }

    private void applyDesktopUserAgent(WebView view) {
        if (view == null) return;
        try {
            WebSettings settings = view.getSettings();
            if (defaultUserAgent == null || defaultUserAgent.isEmpty()) {
                defaultUserAgent = settings.getUserAgentString();
            }
            if (desktopMode) {
                String desktopUa = defaultUserAgent
                    .replaceAll("Android [^;]+;[^)]*\\)", "X11; Linux x86_64)")
                    .replace(" Mobile", "");
                settings.setUserAgentString(desktopUa);
                settings.setUseWideViewPort(true);
                settings.setLoadWithOverviewMode(true);
            } else {
                settings.setUserAgentString(defaultUserAgent);
            }
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not switch desktop user agent", error);
        }
    }

    /** Execute trusted app-provided JavaScript against the active embedded WebView. */
    public void evaluatePageJavaScript(String script, Consumer<String> callback) {
        mainHandler.post(() -> {
            if (script == null || script.trim().isEmpty()) {
                if (callback != null) callback.accept("");
                return;
            }
            GeckoViewEngine gecko = geckoViewEngine;
            if (nativeShellBrowserActive && gecko != null && gecko.isOpened()) {
                gecko.evaluateJavaScript(script, value -> mainHandler.post(() -> {
                    if (geckoViewEngine == gecko && callback != null) callback.accept(value == null ? "" : value);
                }));
                return;
            }
            WebView view = webView;
            if (view == null) {
                if (callback != null) callback.accept("");
                return;
            }
            try {
                view.evaluateJavascript(script, raw -> {
                    String decoded = "";
                    try {
                        Object parsed = new JSONTokener(raw == null ? "null" : raw).nextValue();
                        if (parsed instanceof String) decoded = (String) parsed;
                        else if (parsed != null && parsed != null) decoded = String.valueOf(parsed);
                    } catch (Throwable ignored) { }
                    if (callback != null) callback.accept(decoded);
                });
            } catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "Page JavaScript execution failed", error);
                if (callback != null) callback.accept("");
            }
        });
    }

    public void getCurrentVideoUrl(Consumer<String> callback) {
        mainHandler.post(() -> {
            GeckoViewEngine gecko = geckoViewEngine;
            if (nativeShellBrowserActive && gecko != null && gecko.isOpened()) {
                gecko.evaluateJavaScript(
                    "(function(){var v=document.querySelector('video');return v?(v.currentSrc||v.src||''):'';})()",
                    value -> {
                        String safeUrl = normalizeSafeWebUrl(value);
                        if (callback != null) callback.accept(safeUrl == null ? "" : safeUrl);
                    }
                );
                return;
            }
            if (webView == null) {
                if (callback != null) callback.accept("");
                return;
            }
            try {
                webView.evaluateJavascript(
                    "(function(){var v=document.querySelector('video');return v?(v.currentSrc||v.src||''):'';})()",
                    value -> {
                        String decoded = "";
                        try {
                            Object parsed = new JSONTokener(value == null ? "null" : value).nextValue();
                            if (parsed instanceof String) decoded = (String) parsed;
                        } catch (Throwable ignored) {
                        }
                        if (callback != null) callback.accept(
                            decoded.startsWith("https://") || decoded.startsWith("http://") ? decoded : ""
                        );
                    }
                );
            } catch (Throwable error) {
                if (callback != null) callback.accept("");
            }
        });
    }

    public void downloadDirectVideoFromNativeShell(String rawUrl) {
        String safeUrl = normalizeSafeWebUrl(rawUrl);
        mainHandler.post(() -> {
            Activity activity = activityRef.get();
            if (safeUrl == null || activity == null || activity.isFinishing() || activity.isDestroyed()) {
                emitEvent("download_error", rawUrl, currentTitle, 100, -1,
                    "Địa chỉ video không hợp lệ hoặc trình duyệt đã đóng.", null);
                return;
            }
            try {
                Uri uri = Uri.parse(safeUrl);
                String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
                String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase(Locale.ROOT);
                String lowerUrl = safeUrl.toLowerCase(Locale.ROOT);
                if (host.equals("youtube.com") || host.endsWith(".youtube.com")
                    || host.equals("youtu.be") || host.endsWith(".googlevideo.com")
                    || path.endsWith(".m3u8") || path.endsWith(".mpd")
                    || path.endsWith(".m4s") || path.endsWith(".ts")
                    || lowerUrl.contains(".m3u8") || lowerUrl.contains(".mpd")
                    || lowerUrl.contains("widevine") || lowerUrl.contains("playready")
                    || lowerUrl.contains("fairplay")) {
                    emitEvent("download_error", safeUrl, currentTitle, 100, -1,
                        "Video dùng streaming phân mảnh hoặc DRM; không thể tải bằng DownloadManager.", null);
                    return;
                }
                DownloadManager manager = (DownloadManager) activity.getSystemService(Activity.DOWNLOAD_SERVICE);
                if (manager == null) throw new IllegalStateException("Android DownloadManager không khả dụng.");
                String fileName = URLUtil.guessFileName(safeUrl, null, "video/mp4");
                if (fileName == null || fileName.trim().isEmpty()) {
                    fileName = "web-video-" + System.currentTimeMillis() + ".mp4";
                }
                fileName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                if (!fileName.contains(".")) fileName += ".mp4";
                DownloadManager.Request request = new DownloadManager.Request(uri);
                request.setTitle(fileName);
                request.setDescription("Đang tải video về Download/ViLuongAI");
                request.setMimeType("video/mp4");
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setAllowedOverMetered(true);
                request.setAllowedOverRoaming(false);
                String cookie = CookieManager.getInstance().getCookie(safeUrl);
                if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
                String userAgent = webView != null ? webView.getSettings().getUserAgentString() : System.getProperty("http.agent");
                if (userAgent != null && !userAgent.isEmpty()) request.addRequestHeader("User-Agent", userAgent);
                if (currentUrl != null && !currentUrl.isEmpty()) request.addRequestHeader("Referer", currentUrl);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "ViLuongAI/" + fileName);
                long downloadId = manager.enqueue(request);
                recordBrowserDownload(activity, downloadId, safeUrl, fileName, "video/mp4");
                emitEvent("download_started", safeUrl, fileName, 100, 0,
                    "Đã đưa video vào hàng đợi tải xuống. Mã tải: " + downloadId, null);
            } catch (Throwable error) {
                emitEvent("download_error", safeUrl, currentTitle, 100, -1,
                    error.getMessage() != null ? error.getMessage() : "Không thể tải video từ trang web.", null);
            }
        });
    }

    public void setAdBlockEnabled(boolean enabled) {
        mainHandler.post(() -> {
            adBlockEnabled = enabled;
            Activity activity = activityRef.get();
            if (activity != null) {
                activity.getSharedPreferences("vl_web_settings", Activity.MODE_PRIVATE)
                    .edit().putBoolean("ad_block_enabled", enabled).apply();
                if (webView != null && currentUrl != null && !currentUrl.isEmpty()) {
                    try { webView.reload(); } catch (Throwable ignored) { }
                }
            }
        });
    }

    private static boolean isKnownAdOrTrackerHost(String rawHost) {
        if (rawHost == null || rawHost.isEmpty()) return false;
        String host = rawHost.toLowerCase(Locale.ROOT);
        String[] blockedDomains = new String[] {
            "doubleclick.net", "googlesyndication.com", "googleadservices.com",
            "adservice.google.com", "adnxs.com", "adform.net", "taboola.com",
            "outbrain.com", "criteo.com", "advertising.com", "pubmatic.com",
            "openx.net", "rubiconproject.com", "quantserve.com", "scorecardresearch.com"
        };
        for (String domain : blockedDomains) {
            if (host.equals(domain) || host.endsWith("." + domain)) return true;
        }
        return false;
    }

    public void setDesktopMode(boolean enabled) {
        mainHandler.post(() -> {
            desktopMode = enabled;
            Activity activity = activityRef.get();
            if (activity != null) {
                activity.getSharedPreferences("vl_web_settings", Activity.MODE_PRIVATE)
                    .edit().putBoolean("desktop_mode", enabled).apply();
            }
            if (webView != null) {
                applyDesktopUserAgent(webView);
                if (currentUrl != null && !currentUrl.isEmpty()) {
                    try { webView.reload(); } catch (Throwable ignored) { }
                }
            }
        });
    }

    // Keep WebView's native text selection and handles, while filtering
    // Android's external Search/Share/app actions from its selection toolbar.
    private android.view.ActionMode.Callback filterExternalTextActions(
        android.view.ActionMode.Callback original
    ) {
        return new android.view.ActionMode.Callback() {
            @Override
            public boolean onCreateActionMode(android.view.ActionMode mode, android.view.Menu menu) {
                boolean created = original.onCreateActionMode(mode, menu);
                menu.clear();
                return created;
            }

            @Override
            public boolean onPrepareActionMode(android.view.ActionMode mode, android.view.Menu menu) {
                boolean prepared = original.onPrepareActionMode(mode, menu);
                menu.clear();
                return prepared;
            }

            @Override
            public boolean onActionItemClicked(android.view.ActionMode mode, android.view.MenuItem item) {
                return original.onActionItemClicked(mode, item);
            }

            @Override
            public void onDestroyActionMode(android.view.ActionMode mode) {
                original.onDestroyActionMode(mode);
            }
        };
    }


    private boolean shouldKeepBrowserMediaInBackground() {
        // Once the foreground guard has been started by a confirmed user playback,
        // keep the same WebView alive through transient Chromium PAUSED callbacks
        // emitted while Android moves the Activity to the background.
        return browserMediaBackgroundEnabled
            && (keptForBackground
                || browserMediaPlaybackPending
                || (browserMediaActive && browserMediaPlaying)
                || WebViewMediaKeepAliveService.isOwnerActive("embedded-browser"));
    }

    public boolean isBackgroundMediaEnabled() {
        return browserMediaBackgroundEnabled;
    }

    public void setBackgroundMediaEnabled(android.content.Context context, boolean enabled) {
        mainHandler.post(() -> {
            browserMediaBackgroundEnabled = enabled;
            if (context != null) {
                try {
                    context.getApplicationContext()
                        .getSharedPreferences("vl_web_settings", android.content.Context.MODE_PRIVATE)
                        .edit().putBoolean("background_media_enabled", enabled).apply();
                } catch (Throwable error) {
                    android.util.Log.w("ViLuongWebView", "Could not persist background media preference", error);
                }
            }
            if (webView != null && webView.getSettings() != null) {
                try {
                    if (!enabled) {
                        webView.getSettings().setMediaPlaybackRequiresUserGesture(
                            !isYouTubeMediaUrl(webView.getUrl()));
                    } else if (browserMediaPlaying) {
                        // Only remove the extra gesture gate after the page has already
                        // started media from an explicit user action.
                        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
                    }
                } catch (Throwable error) {
                    android.util.Log.w("ViLuongWebView", "Could not apply background playback gesture preference", error);
                }
            }
            if (enabled && browserMediaPlaying && webView != null) {
                try {
                    android.content.Context app = webView.getContext().getApplicationContext();
                    androidx.core.content.ContextCompat.startForegroundService(
                        app, WebViewMediaKeepAliveService.startIntent(app, "embedded-browser"));
                } catch (Throwable error) {
                    android.util.Log.w("ViLuongWebView", "Could not resume background media guard", error);
                }
            }
        });
    }

    private void clearBrowserMediaSession() {
        boolean ownsMediaSession = browserMediaActive
            || browserMediaPlaybackPending
            || "browser".equals(AiForegroundService.getMediaSessionChannel());
        browserMediaSignalGeneration.incrementAndGet();
        browserMediaPlaybackPending = false;
        browserMediaActive = false;
        browserMediaPlaying = false;
        browserMediaVideo = false;
        browserMediaTitle = "";
        browserMediaArtist = "";
        browserMediaPositionMs = 0L;
        browserMediaDurationMs = 0L;
        if (ownsMediaSession) {
            AiForegroundService.clearMediaSessionState();
            WebViewMediaKeepAliveService.requestStopAfterGrace("embedded-browser");
        }
    }

    /**
     * Narrow JavaScript bridge: accepts media metadata/state only; it cannot access
     * cookies, page storage, DOM content or arbitrary browser commands.
     */
    public final class BrowserMediaJavascriptBridge {
        @JavascriptInterface
        public String getDocumentToken() {
            return browserMediaDocumentToken;
        }

        /** Browser getUserMedia lifecycle; never exposes audio samples to the app. */
        @JavascriptInterface
        public void onMicrophoneState(boolean active) {
            android.content.Context app = applicationContext;
            if (app == null && webView != null) {
                app = webView.getContext().getApplicationContext();
            }
            if (app == null) return;
            AudioCoordinator.getInstance(app).setBrowserMicrophoneCaptureActive(active);
        }

        @JavascriptInterface
        public boolean isAppInForeground() {
            return ViLuongBridgePlugin.isAppInForeground();
        }

        @JavascriptInterface
        public boolean isBackgroundMediaEnabled() {
            return browserMediaBackgroundEnabled;
        }

        @JavascriptInterface
        public void onMediaState(String rawPayload) {
            if (rawPayload == null || rawPayload.length() > 8192) return;
            final JSONObject payload;
            try {
                payload = new JSONObject(rawPayload);
            } catch (Throwable ignored) {
                return;
            }
            final String title = payload.optString("title", "").trim();
            final String artist = payload.optString("artist", "").trim();
            final String artworkUrl = payload.optString("artworkUrl", "").trim();
            final boolean active = payload.optBoolean("active", false);
            final boolean playing = payload.optBoolean("playing", false);
            final boolean video = "video".equalsIgnoreCase(payload.optString("kind", "audio"));
            final long positionMs = Math.max(0L, payload.optLong("positionMs", 0L));
            final long durationMs = Math.max(0L, payload.optLong("durationMs", 0L));
            final String reportedToken = payload.optString("token", "");
            if (reportedToken.isEmpty() || !reportedToken.equals(browserMediaDocumentToken)) return;

            // Publish the keep-alive intent synchronously on the Chromium bridge thread.
            // Do not wait for mainHandler: Activity.onPause runs on that same main thread
            // and previously could pause the WebView before this queued task ran.
            final long signalGeneration = browserMediaSignalGeneration.incrementAndGet();
            if (active && playing && !title.isEmpty() && browserMediaBackgroundEnabled) {
                browserMediaPlaybackPending = true;
                android.content.Context app = applicationContext;
                if (app != null) {
                    try {
                        androidx.core.content.ContextCompat.startForegroundService(
                            app, WebViewMediaKeepAliveService.startIntent(app, "embedded-browser"));
                        android.util.Log.i("ViLuongWebView",
                            "Media play signal received; foreground guard requested before main-thread state update");
                    } catch (Throwable error) {
                        android.util.Log.w("ViLuongWebView",
                            "Unable to start background media guard from synchronous media signal", error);
                    }
                }
            } else if (!active || title.isEmpty()) {
                // Keep the pending flag until clearBrowserMediaSession runs on main.
                // The foreground service may still be between startForegroundService()
                // and onStartCommand(); clearing here would lose the stop/ownership signal.
            } else {
                // A short grace distinguishes the Activity's transient PAUSED signal
                // from a stable pause. Activity.onPause can observe this flag meanwhile.
                mainHandler.postDelayed(() -> {
                    if (browserMediaSignalGeneration.get() == signalGeneration && !browserMediaPlaying) {
                        browserMediaPlaybackPending = false;
                        WebView current = webView;
                        try {
                            if (current != null && current.getSettings() != null) {
                                current.getSettings().setMediaPlaybackRequiresUserGesture(true);
                            }
                        } catch (Throwable error) {
                            android.util.Log.w("ViLuongWebView",
                                "Could not restore the media gesture gate after a confirmed pause", error);
                        }
                    }
                }, BROWSER_MEDIA_PAUSE_CONFIRMATION_MS);
            }

            mainHandler.post(() -> {
                WebView owner = webView;
                if (owner == null || !reportedToken.equals(browserMediaDocumentToken)) return;
                if (!active || title.isEmpty()) {
                    clearBrowserMediaSession();
                    return;
                }
                browserMediaActive = true;
                browserMediaPlaying = playing;
                if (playing && browserMediaBackgroundEnabled) browserMediaPlaybackPending = true;
                browserMediaVideo = video;
                browserMediaTitle = title;
                browserMediaArtist = artist;
                browserMediaPositionMs = positionMs;
                browserMediaDurationMs = durationMs;
                if (playing && browserMediaBackgroundEnabled) {
                    // The user has already initiated playback in this page. Allow
                    // subsequent MediaSession resume commands without another tap.
                    try {
                        if (owner.getSettings() != null) {
                            owner.getSettings().setMediaPlaybackRequiresUserGesture(false);
                        }
                    } catch (Throwable error) {
                        android.util.Log.w("ViLuongWebView", "Could not enable user-started background media resume", error);
                    }
                }

                long now = SystemClock.elapsedRealtime();
                if (now - lastBrowserMediaPublishAtMs >= 900L || !playing) {
                    lastBrowserMediaPublishAtMs = now;
                    AiForegroundService.updateBrowserMediaSessionState(
                        owner.getContext().getApplicationContext(),
                        true, playing, false, video, title, artist, positionMs, durationMs, artworkUrl
                    );
                }
                if (!playing) {
                    WebViewMediaKeepAliveService.requestStopAfterGrace("embedded-browser");
                }
            });
        }
    }

    private static final String BROWSER_MEDIA_MONITOR_SCRIPT =
            "(function(){try{if(window.__vlBrowserMediaMonitorV1)return;window.__vlBrowserMediaMonitorV1=true;" +
            "var active=null,lastSent=0,lastState='',lastMediaInteractionAt=0,explicitPauseUntil=0;" +
            "var vlMicStreams=[],vlMicActive=false;" +
            "function publishMicState(){var live=false;vlMicStreams=vlMicStreams.filter(function(s){try{return s.getTracks().some(function(t){return t.readyState==='live';});}catch(e){return false;}});live=vlMicStreams.length>0;if(live!==vlMicActive){vlMicActive=live;try{if(window.VLBrowserMedia)window.VLBrowserMedia.onMicrophoneState(live);}catch(e){}}}" +
            "try{if(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia&&!navigator.mediaDevices.__vlMicWrapped){var vlOriginalGetUserMedia=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=function(){return vlOriginalGetUserMedia.apply(navigator.mediaDevices,arguments).then(function(stream){vlMicStreams.push(stream);stream.getTracks().forEach(function(track){track.addEventListener('ended',publishMicState);var vlOriginalStop=track.stop.bind(track);track.stop=function(){try{vlOriginalStop();}finally{setTimeout(publishMicState,0);}};});publishMicState();return stream;});};navigator.mediaDevices.__vlMicWrapped=true;}}catch(e){}" +
            "window.addEventListener('pagehide',function(){vlMicStreams=[];publishMicState();});" +
            "function text(v){return String(v||'').trim().slice(0,180);}" +
            "function documentToken(){try{return window.VLBrowserMedia&&window.VLBrowserMedia.getDocumentToken()||'';}catch(e){return '';}}" +
            "function backgroundEnabled(){try{return !!(window.VLBrowserMedia&&window.VLBrowserMedia.isBackgroundMediaEnabled());}catch(e){return false;}}" +
            "function appInBackground(){try{return !!(window.VLBrowserMedia&&window.VLBrowserMedia.isAppInForeground()===false);}catch(e){return false;}}" +
            "function choose(){if(active&&!active.ended&&active.readyState>=1)return active;" +
            "var a=[].slice.call(document.querySelectorAll('video,audio'));" +
            "var p=a.filter(function(m){return !m.paused&&!m.ended;});" +
            "if(p.length){p.sort(function(x,y){return ((y.videoWidth||y.clientWidth||1)*(y.videoHeight||y.clientHeight||1))-((x.videoWidth||x.clientWidth||1)*(x.videoHeight||x.clientHeight||1));});return p[0];}" +
            "return a.length?a[a.length-1]:null;}" +
            "function isMediaControlHit(e,m){try{var t=e.target;if(t===m||(m.contains&&m.contains(t)))return true;var x=e.clientX,y=e.clientY;if(e.changedTouches&&e.changedTouches.length){x=e.changedTouches[0].clientX;y=e.changedTouches[0].clientY;}if(!Number.isFinite(x)||!Number.isFinite(y))return false;var r=m.getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;}catch(x){return false;}}" +
            "function markMediaInteraction(e){if(active&&isMediaControlHit(e,active))lastMediaInteractionAt=Date.now();}" +
            "['pointerdown','touchstart','click'].forEach(function(n){document.addEventListener(n,markMediaInteraction,true);});" +
            "document.addEventListener('keydown',function(e){if(active&&(e.key===' '||e.key==='k'||e.key==='K'))lastMediaInteractionAt=Date.now();},true);" +
            "function resumeBackgroundMedia(m,attempt){setTimeout(function(){if(!m||m!==active||m.ended||!m.paused||!backgroundEnabled())return;" +
            "var hidden=document.hidden||document.visibilityState==='hidden'||appInBackground();" +
            "if(!hidden||Date.now()<explicitPauseUntil||Date.now()-lastMediaInteractionAt<1400)return;" +
            "try{var p=m.play();if(p&&p.catch)p.catch(function(){});}catch(e){}" +
            "if(attempt<2)setTimeout(function(){resumeBackgroundMedia(m,attempt+1);},420);},360);}" +
            "function publish(force,ended){var m=choose();if(!m){if(ended&&window.VLBrowserMedia)window.VLBrowserMedia.onMediaState(JSON.stringify({active:false,playing:false,token:documentToken()}));return;}" +
            "var playing=!m.paused&&!m.ended;var meta=(navigator.mediaSession&&navigator.mediaSession.metadata)||null;" +
            "var title=text(meta&&meta.title)||text(m.getAttribute('aria-label'))||text(m.getAttribute('title'))||text(document.title)||'Media trên website';" +
            "var site=document.querySelector('meta[property=\"og:site_name\"]');" +
            "var artist=text(meta&&meta.artist)||text(site&&site.content)||location.hostname;" +
            "var art=meta&&meta.artwork&&meta.artwork.length?meta.artwork[meta.artwork.length-1].src:'';" +
            "art=text(art)||text(m.poster)||text((document.querySelector('meta[property=\\\"og:image\\\"]')||{}).content);" +
            "try{if(art)art=new URL(art,document.baseURI).href;}catch(e){art='';}" +
            "if(art&&!/^https?:\\/\\//i.test(art))art='';" +
            "var duration=Number.isFinite(m.duration)?Math.max(0,m.duration):0;var position=Number.isFinite(m.currentTime)?Math.max(0,m.currentTime):0;" +
            "var kind=m.tagName==='VIDEO'?'video':'audio';var key=[playing,kind,title,artist,art,Math.floor(position),Math.floor(duration)].join('|');" +
            "var now=Date.now();if(!force&&key===lastState&&now-lastSent<1200)return;lastState=key;lastSent=now;" +
            "try{if(window.VLBrowserMedia)window.VLBrowserMedia.onMediaState(JSON.stringify({active:true,playing:playing,kind:kind,title:title,artist:artist,artworkUrl:art,positionMs:Math.round(position*1000),durationMs:Math.round(duration*1000),token:documentToken()}));}catch(e){}}" +
            "document.addEventListener('play',function(e){if(e.target&&(e.target.tagName==='VIDEO'||e.target.tagName==='AUDIO')){active=e.target;publish(true,false);}},true);" +
            "document.addEventListener('playing',function(e){if(e.target&&(e.target.tagName==='VIDEO'||e.target.tagName==='AUDIO')){active=e.target;publish(true,false);}},true);" +
            "document.addEventListener('pause',function(e){if(e.target&&(e.target.tagName==='VIDEO'||e.target.tagName==='AUDIO')){active=e.target;if(backgroundEnabled()&&Date.now()>=explicitPauseUntil&&Date.now()-lastMediaInteractionAt>=1400)resumeBackgroundMedia(active,0);setTimeout(function(){publish(true,false);},80);}},true);" +
            "document.addEventListener('ended',function(e){if(e.target&&(e.target.tagName==='VIDEO'||e.target.tagName==='AUDIO')){active=e.target;setTimeout(function(){var p=[].slice.call(document.querySelectorAll('video,audio')).some(function(m){return !m.paused&&!m.ended;});if(!p&&window.VLBrowserMedia)window.VLBrowserMedia.onMediaState(JSON.stringify({active:false,playing:false,token:documentToken()}));else publish(true,false);},80);}},true);" +
            "['timeupdate','loadedmetadata','durationchange','seeked','waiting','stalled'].forEach(function(n){document.addEventListener(n,function(e){if(e.target===active)publish(false,false);},true);});" +
            "window.__vlBrowserMediaCommandLocal=function(action,positionMs){var m=choose();if(!m)return false;try{" +
            "if(action==='play'){explicitPauseUntil=0;var p=m.play();if(p&&p.catch)p.catch(function(){});return true;}" +
            "if(action==='pause'||action==='stop'||action==='close'){explicitPauseUntil=Date.now()+5000;m.pause();return true;}" +
            "if(action==='seek'&&Number.isFinite(m.duration)&&m.duration>0){m.currentTime=Math.max(0,Math.min(m.duration,(Number(positionMs)||0)/1000));return true;}" +
            "return false;}catch(e){return false;}};" +
            "window.addEventListener('message',function(e){var d=e.data;if(!d||d.__vlBrowserMediaCommandV1!==true)return;" +
            "try{window.__vlBrowserMediaCommandLocal(d.action,d.positionMs);for(var i=0;i<window.frames.length;i++){try{window.frames[i].postMessage(d,'*');}catch(x){}}}catch(x){}});" +
            "window.__vlBrowserMediaCommand=function(action,positionMs){var handled=window.__vlBrowserMediaCommandLocal(action,positionMs);" +
            "try{var d={__vlBrowserMediaCommandV1:true,action:action,positionMs:positionMs};for(var i=0;i<window.frames.length;i++)window.frames[i].postMessage(d,'*');}catch(e){}return handled;};" +
            "setInterval(function(){var m=choose();if(m&&!m.paused&&!m.ended){active=m;publish(false,false);}},1500);" +
            "var first=choose();if(first&&!first.paused&&!first.ended){active=first;publish(true,false);}" +
            "}catch(e){}})();";

    private void installBrowserMediaMonitor(WebView owner) {
        if (owner == null) return;
        try {
            owner.evaluateJavascript(BROWSER_MEDIA_MONITOR_SCRIPT, null);
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not install browser media monitor", error);
        }
    }

    /** Route Android transport commands to the active HTML audio/video element. */
    public void handleMediaSessionAction(String action, long positionMs) {
        if (action == null || action.trim().isEmpty()) return;
        mainHandler.post(() -> {
            WebView owner = webView;
            if (owner == null || !browserMediaActive) return;
            String safeAction = JSONObject.quote(action.trim().toLowerCase(Locale.ROOT));
            long safePosition = Math.max(0L, positionMs);
            String script = "(function(){try{if(typeof window.__vlBrowserMediaCommand==='function')"
                + "return window.__vlBrowserMediaCommand(" + safeAction + "," + safePosition + ");"
                + "return false;}catch(e){return false;}})()";
            try {
                owner.evaluateJavascript(script, null);
                if ("stop".equalsIgnoreCase(action) || "close".equalsIgnoreCase(action)) {
                    clearBrowserMediaSession();
                }
            } catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "Browser media command failed", error);
            }
        });
    }

    private WebView ensureWebView(Activity activity) {
        Activity prev = activityRef.get();
        if (webView != null && prev == activity && webView.getParent() != null) {
            return webView;
        }
        final boolean activityChanged = prev != activity;
        // Activity replacement can destroy the old WebView before Compose onDispose
        // runs. Save the active navigation stack while the old instance still exists.
        if (webView != null && nativeShellBrowserActive && !nativeShellActiveTabId.isEmpty()) {
            saveNativeShellTabStateInternal(nativeShellActiveTabId);
        }
        destroyInternal();
        if (activityChanged) {
            // The previous Activity's browser overlay bounds belong to its old view tree.
            // Never reapply those coordinates/sizes to a replacement Activity.
            nativeShellLegacyBoundsSaved = false;
            nativeShellLegacyX = 0;
            nativeShellLegacyY = 0;
            nativeShellLegacyWidth = 0;
            nativeShellLegacyHeight = 0;
            boundX = 0;
            boundY = 0;
            boundWidth = 0;
            boundHeight = 0;
        }
        activityRef = new WeakReference<>(activity);
        applicationContext = activity.getApplicationContext();

        try {
            android.content.SharedPreferences webPreferences =
                activity.getSharedPreferences("vl_web_settings", Activity.MODE_PRIVATE);
            adBlockEnabled = webPreferences.getBoolean("ad_block_enabled", true);
            desktopMode = webPreferences.getBoolean("desktop_mode", false);
            browserMediaBackgroundEnabled = webPreferences.getBoolean("background_media_enabled", true);
        } catch (Throwable ignored) {
            adBlockEnabled = true;
            desktopMode = false;
        }

        WebView wv = new WebView(activity) {
            /**
             * Chromium may suspend HTML5 media when Android reports the host window hidden.
             * While a user-started browser media session is active, keep Chromium's internal
             * window-visibility signal alive; the actual WebView can still remain INVISIBLE
             * to the user. Never apply this override after an explicit pause or when the
             * browser media keep-alive preference is disabled.
             */
            @Override
            protected void onWindowVisibilityChanged(int visibility) {
                int chromiumVisibility = shouldKeepBrowserMediaInBackground()
                    ? View.VISIBLE : visibility;
                super.onWindowVisibilityChanged(chromiumVisibility);
            }

            @Override
            public android.view.ActionMode startActionMode(android.view.ActionMode.Callback callback) {
                return super.startActionMode(filterExternalTextActions(callback));
            }

            @Override
            public android.view.ActionMode startActionMode(android.view.ActionMode.Callback callback, int type) {
                return super.startActionMode(filterExternalTextActions(callback), type);
            }

            @Override
            protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
                super.onSizeChanged(width, height, oldWidth, oldHeight);
                // Reserve a narrow left-edge strip for the in-app browser's
                // right-swipe Back gesture instead of Android exiting the app.
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    int edgeWidth = Math.max(1, Math.round(40f * getResources().getDisplayMetrics().density));
                    setSystemGestureExclusionRects(java.util.Collections.singletonList(
                        new android.graphics.Rect(0, 0, Math.min(width, edgeWidth), Math.max(0, height))
                    ));
                }
            }

            @Override
            public boolean dispatchTouchEvent(MotionEvent event) {
                final int action = event.getActionMasked();
                if (action == MotionEvent.ACTION_DOWN) {
                    tabSwipeStartX = event.getX();
                    tabSwipeStartY = event.getY();
                    tabSwipeTracking = true;
                    tabSwipeDispatched = false;
                    // Let the page receive the complete touch stream. The injected document hook
                    // records the original target when available; cross-origin iframe touches may
                    // not reach the parent document and are handled by the native fallback below.
                } else if (action == MotionEvent.ACTION_UP && tabSwipeTracking && !tabSwipeDispatched) {
                    final float dx = event.getX() - tabSwipeStartX;
                    final float dy = event.getY() - tabSwipeStartY;
                    final int width = Math.max(1, getWidth());
                    final float density = getResources().getDisplayMetrics().density;
                    final float edgeGuard = 28f * density;
                    final float edgeZone = 76f * density;
                    final boolean leftSafeRail = tabSwipeStartX >= 0f
                        && tabSwipeStartX <= edgeZone;
                    final boolean withinSafeGestureArea = tabSwipeStartX >= edgeGuard
                        && tabSwipeStartX <= width - edgeGuard;
                    final boolean deliberateVerticalSwipe = Math.abs(dy) >= 40f * density
                        && Math.abs(dy) > Math.abs(dx) * 1.2f;
                    final boolean deliberateHorizontalSwipe = Math.abs(dx) >= 96f * density
                        && Math.abs(dx) > Math.abs(dy) * 1.6f;
                    if (deliberateVerticalSwipe && !browserFullscreenMode) {
                        tabSwipeDispatched = true;
                        dispatchBrowserVerticalSwipe(dy < 0f ? "up" : "down");
                    } else if (deliberateHorizontalSwipe && browserFullscreenMode && isYouTubeWatchPageUrl(currentUrl)) {
                        // Only the explicitly fullscreen-owned browser may consume YouTube swipes.
                        seekYouTubeBySwipe(this, dx, density);
                    } else if (deliberateHorizontalSwipe && leftSafeRail && dx > 0f && !browserFullscreenMode) {
                        // Handle the true left edge before withinSafeGestureArea, because
                        // that general area intentionally excludes Android's system edge.
                        tabSwipeDispatched = true;
                        dispatchBrowserEdgeBack();
                    } else if (deliberateHorizontalSwipe && withinSafeGestureArea && !browserFullscreenMode) {
                        final String canSwitchExpression = "(function(){try{return typeof window.__vlCanSwitchTab==='function' ? window.__vlCanSwitchTab(" + dx + "," + (tabSwipeStartX / density) + "," + (tabSwipeStartY / density) + ") : false;}catch(e){return false;}})()";
                        evaluateJavascript(canSwitchExpression, value -> {
                            if (Boolean.TRUE.toString().equals(value)) {
                                tabSwipeDispatched = true;
                                dispatchAppTabSwipe(dx);
                            }
                        });
                    }
                } else if (action == MotionEvent.ACTION_CANCEL || action == MotionEvent.ACTION_POINTER_DOWN) {
                    // Multi-touch gestures belong entirely to the webpage; never convert them
                    // into an app-tab change.
                    tabSwipeTracking = false;
                    tabSwipeDispatched = false;
                }
                if (action == MotionEvent.ACTION_UP) tabSwipeTracking = false;
                // Always let WebView receive the original stream: scrolling, links, forms and taps remain native.
                return super.dispatchTouchEvent(event);
            }

            @Override
            protected void onScrollChanged(int left, int top, int oldLeft, int oldTop) {
                super.onScrollChanged(left, top, oldLeft, oldTop);
                long now = SystemClock.uptimeMillis();
                if (isVisible && now - lastScrollEventAt >= 300L) {
                    lastScrollEventAt = now;
                    emitEvent("scroll", currentUrl, currentTitle, 0, 0, null, null);
                }
            }
        };
        wv.addJavascriptInterface(new BrowserMediaJavascriptBridge(), "VLBrowserMedia");
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                // Document-start scripts run in matching child frames too, covering media
                // players embedded by third-party video/music sites and iframe providers.
                WebViewCompat.addDocumentStartJavaScript(
                    wv, BROWSER_MEDIA_MONITOR_SCRIPT, java.util.Collections.singleton("*"));
            }
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Document-start media monitor unavailable; using main-frame fallback", error);
        }
        wv.setBackgroundColor(Color.WHITE);
        wv.setVerticalScrollBarEnabled(true);
        wv.setHorizontalScrollBarEnabled(false);
        wv.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
        wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        // Expose website login fields through Android's Autofill Framework.
        // The selected system provider (for example Google Password Manager) owns
        // credential suggestions and save prompts; this app never reads or stores passwords.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            wv.setId(View.generateViewId());
            wv.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
        }
        wv.setOnLongClickListener(view -> {
            try {
                WebView.HitTestResult hit = wv.getHitTestResult();
                if (hit == null) return false;
                int type = hit.getType();
                if (type == WebView.HitTestResult.IMAGE_TYPE
                    || type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE) {
                    String imageUrl = hit.getExtra();
                    if (imageUrl != null && (imageUrl.startsWith("https://") || imageUrl.startsWith("http://"))) {
                        final String pageUrlAtPress = wv.getUrl();
                        final long generationAtPress = nativeShellPageGeneration;
                        String resolveScript = "(" + NATIVE_RESOLVE_LONG_PRESSED_IMAGE_SCRIPT + ")("
                            + JSONObject.quote(imageUrl) + ")";
                        wv.evaluateJavascript(resolveScript, raw -> {
                            if (webView != wv || generationAtPress != nativeShellPageGeneration
                                || !java.util.Objects.equals(pageUrlAtPress, wv.getUrl())) return;
                            String bestUrl = imageUrl;
                            try {
                                Object parsed = new JSONTokener(raw == null ? "null" : raw).nextValue();
                                if (parsed instanceof String) {
                                    String candidate = (String) parsed;
                                    if (candidate.startsWith("https://") || candidate.startsWith("http://")) {
                                        bestUrl = candidate;
                                    }
                                }
                            } catch (Throwable ignored) {
                            }
                            emitEvent("image_long_press", bestUrl, currentTitle, 100, 0,
                                "Đã chọn ảnh độ phân giải cao nhất trên trang web.", null);
                        });
                        return true;
                    }
                }
                // Text long-press: let WebView keep its native text-selection behavior,
                // then expose the selected text to the app's own Web search action.
                final String pageUrlAtTextPress = wv.getUrl();
                final long textGenerationAtPress = nativeShellPageGeneration;
                wv.postDelayed(() -> {
                    if (webView != wv || textGenerationAtPress != nativeShellPageGeneration
                        || !java.util.Objects.equals(pageUrlAtTextPress, wv.getUrl())) return;
                    wv.evaluateJavascript(
                        "(function(){try{return (window.getSelection&&window.getSelection().toString()||'').trim().slice(0,500)}catch(e){return ''}})()",
                        raw -> {
                            if (webView != wv || textGenerationAtPress != nativeShellPageGeneration
                                || !java.util.Objects.equals(pageUrlAtTextPress, wv.getUrl())) return;
                            String selectedText = "";
                            try {
                                Object parsed = new JSONTokener(raw == null ? "null" : raw).nextValue();
                                if (parsed instanceof String) selectedText = ((String) parsed).trim();
                            } catch (Throwable ignored) { }
                            if (selectedText.isEmpty()) return;
                            JSObject payload = new JSObject();
                            payload.put("event", "text_long_press");
                            payload.put("selectedText", selectedText);
                            payload.put("url", pageUrlAtTextPress != null ? pageUrlAtTextPress : "");
                            payload.put("title", currentTitle != null ? currentTitle : "");
                            payload.put("visible", isVisible);
                            emitEventPayload(payload);
                        }
                    );
                }, 250L);
            } catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "Image context detection failed", error);
            }
            return false;
        });

        WebSettings settings = wv.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setGeolocationEnabled(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        // Do not let an image-loading flag inherited from a previous page leave
        // product images blank when the WebView is reused for another website.
        settings.setLoadsImagesAutomatically(true);
        settings.setBlockNetworkImage(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
        // Standard mobile Chrome-compatible UA token without spoofing desktop/bot headers
        String defaultUa = settings.getUserAgentString();
        if (defaultUa != null && defaultUa.contains("; wv)")) {
            defaultUa = defaultUa.replace("; wv)", ")");
        }
        defaultUserAgent = defaultUa != null ? defaultUa : settings.getUserAgentString();
        settings.setUserAgentString(defaultUserAgent);
        applyDesktopUserAgent(wv);

        try {
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                cm.setAcceptThirdPartyCookies(wv, true);
            }
        } catch (Throwable ignored) {
        }

        wv.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                Uri downloadUri = Uri.parse(url == null ? "" : url);
                String scheme = downloadUri.getScheme() == null ? "" : downloadUri.getScheme().toLowerCase(Locale.ROOT);
                String host = downloadUri.getHost() == null ? "" : downloadUri.getHost().toLowerCase(Locale.ROOT);
                String path = downloadUri.getPath() == null ? "" : downloadUri.getPath().toLowerCase(Locale.ROOT);
                if (!("http".equals(scheme) || "https".equals(scheme)) || url.length() > 4096) {
                    emitEvent("download_error", url, currentTitle, 100, -1, "Liên kết tải không hợp lệ.", null);
                    return;
                }
                String lowerUrl = url.toLowerCase(Locale.ROOT);
                if (host.contains("youtube.com") || host.contains("youtu.be") || host.contains("googlevideo.com")
                    || path.endsWith(".m3u8") || path.endsWith(".mpd") || path.endsWith(".m4s")
                    || lowerUrl.contains("widevine") || lowerUrl.contains("playready") || lowerUrl.contains("fairplay")) {
                    emitEvent("download_error", url, currentTitle, 100, -1,
                        "Nguồn này dùng luồng streaming hoặc cơ chế bảo vệ; trình duyệt không thể tải trực tiếp.", null);
                    return;
                }
                Activity act = activityRef.get();
                if (act == null || act.isFinishing() || act.isDestroyed()) return;
                DownloadManager manager = (DownloadManager) act.getSystemService(Activity.DOWNLOAD_SERVICE);
                if (manager == null) throw new IllegalStateException("Android DownloadManager không khả dụng.");
                String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
                if (fileName == null || fileName.trim().isEmpty()) fileName = "web-download-" + System.currentTimeMillis();
                fileName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                DownloadManager.Request request = new DownloadManager.Request(downloadUri);
                request.setTitle(fileName);
                request.setDescription("Đang tải về Download/ViLuongAI");
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setAllowedOverMetered(true);
                request.setAllowedOverRoaming(false);
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
                String ua = userAgent != null && !userAgent.isEmpty() ? userAgent : wv.getSettings().getUserAgentString();
                if (ua != null && !ua.isEmpty()) request.addRequestHeader("User-Agent", ua);
                if (currentUrl != null && !currentUrl.isEmpty()) request.addRequestHeader("Referer", currentUrl);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "ViLuongAI/" + fileName);
                long downloadId = manager.enqueue(request);
                recordBrowserDownload(act, downloadId, url, fileName, mimeType);
                emitEvent("download_started", url, fileName, 100, 0,
                    "Đã đưa tệp vào hàng đợi tải xuống. Mã tải: " + downloadId, null);
            } catch (Throwable error) {
                emitEvent("download_error", url, currentTitle, 100, -1,
                    error.getMessage() != null ? error.getMessage() : "Không thể bắt đầu tải tệp.", null);
            }
        });

        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (request == null) return;
                Activity act = activityRef.get();
                try {
                    Uri origin = request.getOrigin();
                    if (!(act instanceof MainActivity) || origin == null
                        || !"https".equalsIgnoreCase(origin.getScheme()) || origin.getHost() == null) {
                        request.deny();
                        return;
                    }
                    List<String> androidPermissions = new ArrayList<>();
                    List<String> webResources = new ArrayList<>();
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                            androidPermissions.add(Manifest.permission.CAMERA);
                            webResources.add(resource);
                        } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                            androidPermissions.add(Manifest.permission.RECORD_AUDIO);
                            webResources.add(resource);
                        } else {
                            request.deny();
                            return;
                        }
                    }
                    if (webResources.isEmpty()) {
                        request.deny();
                        return;
                    }
                    String[] permissionArray = androidPermissions.stream().distinct().toArray(String[]::new);
                    String[] resourceArray = webResources.toArray(new String[0]);
                    act.runOnUiThread(() -> ((MainActivity) act).requestEmbeddedBrowserPermissions(
                        permissionArray,
                        granted -> {
                            try {
                                if (granted) request.grant(resourceArray);
                                else request.deny();
                            } catch (Throwable permissionError) {
                                android.util.Log.w("ViLuongWebView", "Website permission response failed", permissionError);
                            }
                        }
                    ));
                } catch (Throwable error) {
                    try { request.deny(); } catch (Throwable ignored) { }
                    android.util.Log.w("ViLuongWebView", "Website permission request rejected", error);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback,
                                             FileChooserParams fileChooserParams) {
                Activity act = activityRef.get();
                if (act instanceof MainActivity) {
                    return ((MainActivity) act).launchEmbeddedBrowserFileChooser(filePathCallback, fileChooserParams);
                }
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                return false;
            }

            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (view != webView) return;
                String liveUrl = view.getUrl();
                if (liveUrl == null || liveUrl.isEmpty()) return;
                emitEvent("progress", liveUrl, view.getTitle(), newProgress, 0, null, null);
            }

            @Override
            public void onReceivedTitle(WebView view, String title) {
                if (view != webView) return;
                if (title != null && !"about:blank".equalsIgnoreCase(title)) {
                    currentTitle = title;
                    emitEvent("title", view.getUrl(), title, view.getProgress(), 0, null, null);
                }
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                showCustomViewInternal(view, ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, callback);
            }

            /**
             * Chromium may supply an orientation hint through this overload, but the app's
             * fullscreen contract is always landscape. Both overloads share the same
             * lifecycle so the no-hint YouTube path cannot remain in portrait.
             */
            @Override
            public void onShowCustomView(View view, int requestedOrientation, CustomViewCallback callback) {
                showCustomViewInternal(view, requestedOrientation, callback);
            }

            @Override
            public void onHideCustomView() {
                exitCustomViewInternal();
            }
        });

        wv.setWebViewClient(new WebViewClient() {
            private boolean handleUrlNavigation(String rawUrl) {
                if (rawUrl == null || rawUrl.trim().isEmpty()) return true;
                String lower = rawUrl.trim().toLowerCase(Locale.ROOT);
                if (lower.startsWith("https://") || lower.startsWith("http://")) {
                    applySiteWebSettings(webView, rawUrl);
                    if (containsAnyMarker(rawUrl, BLOCK_OR_CAPTCHA_MARKERS)) {
                        currentUrl = rawUrl;
                        emitEvent(
                            "blocked_or_captcha",
                            rawUrl,
                            currentTitle,
                            100,
                            0,
                            "Nền tảng yêu cầu xác minh CAPTCHA hoặc kiểm tra bảo mật.",
                            inferPackageHint(rawUrl)
                        );
                    }
                    return false;
                }
                if (lower.startsWith("javascript:") || lower.startsWith("file:") || lower.startsWith("data:") || lower.startsWith("content:")) {
                    return true;
                }
                // App deep link or intent:// — never crash with ERR_UNKNOWN_URL_SCHEME; offer user-controlled prompt
                String pkgHint = inferPackageHint(rawUrl);
                if (lower.startsWith("intent://")) {
                    try {
                        Intent parsed = Intent.parseUri(rawUrl, Intent.URI_INTENT_SCHEME);
                        String fallbackUrl = parsed.getStringExtra("browser_fallback_url");
                        String parsedPkg = parsed.getPackage();
                        if (parsedPkg != null && ALLOWED_APP_PACKAGES.contains(parsedPkg)) {
                            pkgHint = parsedPkg;
                        }
                        if (fallbackUrl != null && normalizeSafeWebUrl(fallbackUrl) != null) {
                            currentUrl = fallbackUrl;
                        }
                    } catch (Exception ignored) {
                    }
                }
                emitEvent(
                    "app_link",
                    currentUrl,
                    currentTitle,
                    100,
                    0,
                    "Trang này yêu cầu chuyển sang ứng dụng chính thức để xem tiếp.",
                    pkgHint
                );
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                try {
                    if (adBlockEnabled && request != null && !request.isForMainFrame()
                        && request.getUrl() != null
                        && isKnownAdOrTrackerHost(request.getUrl().getHost())) {
                        return new WebResourceResponse(
                            "text/plain",
                            "utf-8",
                            new java.io.ByteArrayInputStream(new byte[0])
                        );
                    }
                } catch (Throwable ignored) {
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request == null || request.getUrl() == null) return true;
                return handleUrlNavigation(request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrlNavigation(url);
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                if (view != webView || url == null || "about:blank".equals(url)) return;
                if (url != null && !"about:blank".equals(url)) {
                    // A submitted search/navigation must dismiss the Android soft keyboard.
                    // The search field belongs to the website inside this native WebView,
                    // so React input blur alone cannot close its IME.
                    try {
                        Activity owner = activityRef.get();
                        if (owner != null) {
                            InputMethodManager imm = (InputMethodManager) owner.getSystemService("input_method");
                            View focused = owner.getCurrentFocus();
                            if (imm != null && focused != null) {
                                imm.hideSoftInputFromWindow(focused.getWindowToken(), 0);
                            }
                        }
                    } catch (Throwable ignored) {
                    }
                    nativeShellPageGeneration++;
                    if (browserMediaActive || browserMediaPlaybackPending) {
                        // Every top-level navigation replaces the old media document,
                        // including reloads/redirects that keep the same URL.
                        clearBrowserMediaSession();
                    }
                    browserMediaDocumentToken = java.util.UUID.randomUUID().toString();
                    currentUrl = url;
                    currentTitle = "";
                    applySiteWebSettings(view, url);
                    emitEvent("started", url, currentTitle, 10, 0, null, null);
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (view != webView || url == null || "about:blank".equals(url)) return;
                currentUrl = url;
                if (view.getTitle() != null && !view.getTitle().trim().isEmpty()) {
                    currentTitle = view.getTitle().trim();
                }
                persistBrowserVisit(activityRef.get(), url, currentTitle);
                if (containsAnyMarker(url, BLOCK_OR_CAPTCHA_MARKERS)) {
                    emitEvent(
                        "blocked_or_captcha",
                        url,
                        currentTitle,
                        100,
                        0,
                        "Trang đang yêu cầu xác minh bảo mật (CAPTCHA). Bạn có thể mở bằng ứng dụng chính thức hoặc trình duyệt ngoài.",
                        inferPackageHint(url)
                    );
                } else if (containsAnyMarker(url, LOGIN_WALL_MARKERS)) {
                    emitEvent(
                        "login_required",
                        url,
                        currentTitle,
                        100,
                        0,
                        "Nền tảng yêu cầu đăng nhập tài khoản để xem đầy đủ sản phẩm.",
                        inferPackageHint(url)
                    );
                }
                view.evaluateJavascript("(function(){if(window.__vlTabSwipeHooked)return;window.__vlTabSwipeHooked=true;window.__vlTabSwipeTarget=null;window.__vlCanSwitchTab=function(dx,x,y){var n=window.__vlTabSwipeTarget;try{if(Number.isFinite(x)&&Number.isFinite(y)){var hit=document.elementFromPoint(x,y);if(hit)n=hit;}}catch(e){}if(!n)return false;if(n.closest&&n.closest('input,textarea,select,canvas,iframe,svg,[draggable=true],[type=range],[role=slider],[role=application],[contenteditable=true],video,audio,[class*=captcha i],[id*=captcha i],[data-testid*=captcha i]'))return false;while(n&&n!==document.documentElement){var st=window.getComputedStyle(n);var sx=(st.overflowX==='auto'||st.overflowX==='scroll')&&n.scrollWidth>n.clientWidth+4;if(sx){var max=n.scrollWidth-n.clientWidth;if(dx<0&&n.scrollLeft<max-3)return false;if(dx>0&&n.scrollLeft>3)return false;}n=n.parentElement;}return true;};document.addEventListener('touchstart',function(e){window.__vlTabSwipeTarget=e.target&&e.target.nodeType===1?e.target:null;},true);document.addEventListener('touchend',function(){setTimeout(function(){window.__vlTabSwipeTarget=null;},350);},true);document.addEventListener('touchcancel',function(){window.__vlTabSwipeTarget=null;},true);})();", null);
                installBrowserMediaMonitor(view);
                if (isYouTubeMediaUrl(url)) {
                    applyYouTubeDefaultAudio(view);
                }
                // Refresh the in-memory tab snapshot after each completed navigation;
                // Activity.onSaveInstanceState later hands it to Android's state manager.
                if (nativeShellBrowserActive && !nativeShellActiveTabId.isEmpty()) {
                    saveNativeShellTabStateInternal(nativeShellActiveTabId);
                }
                emitEvent("finished", url, currentTitle, 100, 0, null, null);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (view != webView || request == null || !request.isForMainFrame()) return;
                int code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && error != null ? error.getErrorCode() : -1;
                String desc = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && error != null && error.getDescription() != null
                    ? error.getDescription().toString()
                    : "Không thể tải trang web.";
                String failingUrl = request.getUrl() != null ? request.getUrl().toString() : currentUrl;
                if (!isCurrentNativeShellDocument(failingUrl)) return;
                if (!nativeShellBrowserActive) setVisibilityInternal(false);
                emitEvent("error", failingUrl, currentTitle, 100, code, desc, inferPackageHint(failingUrl));
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
                if (view != webView || request == null || errorResponse == null) return;
                int status = errorResponse.getStatusCode();
                if (!request.isForMainFrame()) {
                    String mime = errorResponse.getMimeType();
                    if (mime != null && mime.toLowerCase(Locale.ROOT).startsWith("image/")) {
                        try {
                            String host = request.getUrl() != null ? request.getUrl().getHost() : "unknown";
                            android.util.Log.w(
                                "ViLuongWebView",
                                "Product/image resource HTTP " + status + " from " + host
                            );
                        } catch (Throwable ignored) {
                        }
                    }
                    return;
                }
                String failingUrl = request.getUrl() != null ? request.getUrl().toString() : currentUrl;
                if (!isCurrentNativeShellDocument(failingUrl)) return;
                if (status == 403 || status == 429 || status == 503) {
                    emitEvent(
                        "blocked_or_captcha",
                        failingUrl,
                        currentTitle,
                        100,
                        status,
                        "Website tạm giới hạn truy cập từ WebView (HTTP " + status + "). Hãy thử tải lại hoặc mở bằng ứng dụng chính thức.",
                        inferPackageHint(failingUrl)
                    );
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                // Strictly cancel unsafe SSL requests — never call handler.proceed()
                if (handler != null) {
                    handler.cancel();
                }
                String failingUrl = error != null && error.getUrl() != null ? error.getUrl() : currentUrl;
                if (!isCurrentNativeShellDocument(failingUrl)) return;
                if (!nativeShellBrowserActive) setVisibilityInternal(false);
                emitEvent(
                    "ssl_error",
                    failingUrl,
                    currentTitle,
                    100,
                    error != null ? error.getPrimaryError() : -200,
                    "Chứng chỉ bảo mật HTTPS của trang web không hợp lệ. Đã tự động chặn để bảo vệ an toàn.",
                    inferPackageHint(failingUrl)
                );
            }

            @Override
            public void onReceivedHttpAuthRequest(WebView view, HttpAuthHandler handler, String host, String realm) {
                if (handler != null) {
                    handler.cancel();
                }
            }
        });

        ViewGroup contentRoot = activity.findViewById(android.R.id.content);
        if (contentRoot != null) {
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                Math.max(1, boundWidth),
                Math.max(1, boundHeight)
            );
            lp.leftMargin = Math.max(0, boundX);
            lp.topMargin = Math.max(0, boundY);
            wv.setLayoutParams(lp);
            wv.setVisibility(View.GONE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                wv.setElevation(12f);
            }
            contentRoot.addView(wv);
        }

        this.webView = wv;
        return wv;
    }

    private void applyBoundsInternal(Activity activity, double x, double y,
                                     double width, double height, double pixelRatio) {
        if (webView == null) return;
        ViewGroup parent = webView.getParent() instanceof ViewGroup
            ? (ViewGroup) webView.getParent()
            : null;
        WebView appWebView = null;
        try {
            if (activity instanceof MainActivity && ((MainActivity) activity).getBridge() != null) {
                appWebView = ((MainActivity) activity).getBridge().getWebView();
            }
        } catch (Throwable ignored) {
        }
        if (parent == null || appWebView == null || width <= 0.5d || height <= 0.5d) {
            boundWidth = 0;
            boundHeight = 0;
            webView.setVisibility(shouldKeepBrowserMediaInBackground() ? View.INVISIBLE : View.GONE);
            return;
        }

        int[] webLocation = new int[2];
        int[] parentLocation = new int[2];
        appWebView.getLocationOnScreen(webLocation);
        parent.getLocationOnScreen(parentLocation);

        float scale = (float) pixelRatio;
        if (!Float.isFinite(scale) || scale < 0.5f || scale > 10f) {
            scale = activity.getResources().getDisplayMetrics().density;
        }

        // The DOMRect belongs to the Capacitor WebView's viewport, not the
        // android.R.id.content origin. Translate through screen coordinates and
        // remove the root's actual position/padding (status bar, cutout, insets).
        int requestedLeft = Math.round(
            webLocation[0] - parentLocation[0] - parent.getPaddingLeft() + (float) x * scale
        );
        int requestedTop = Math.round(
            webLocation[1] - parentLocation[1] - parent.getPaddingTop() + (float) y * scale
        );
        int requestedWidth = Math.max(1, Math.round((float) width * scale));
        int requestedHeight = Math.max(1, Math.round((float) height * scale));

        // A stale or transient DOM measurement must never let the native sibling
        // cover browser chrome or escape the app content root.
        int availableWidth = Math.max(0, parent.getWidth() - parent.getPaddingLeft() - parent.getPaddingRight());
        int availableHeight = Math.max(0, parent.getHeight() - parent.getPaddingTop() - parent.getPaddingBottom());
        if (availableWidth <= 0 || availableHeight <= 0) {
            boundWidth = 0;
            boundHeight = 0;
            webView.setVisibility(shouldKeepBrowserMediaInBackground() ? View.INVISIBLE : View.GONE);
            return;
        }
        boundX = Math.max(0, Math.min(requestedLeft, availableWidth));
        boundY = Math.max(0, Math.min(requestedTop, availableHeight));
        boundWidth = Math.max(0, Math.min(requestedWidth, availableWidth - boundX));
        boundHeight = Math.max(0, Math.min(requestedHeight, availableHeight - boundY));

        ViewGroup.LayoutParams rawLp = webView.getLayoutParams();
        if (rawLp instanceof FrameLayout.LayoutParams) {
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) rawLp;
            lp.leftMargin = boundX;
            lp.topMargin = boundY;
            lp.width = Math.max(1, boundWidth);
            lp.height = Math.max(1, boundHeight);
            webView.setLayoutParams(lp);
        }
        if (mediaFullscreenSuppressed || (nativeShellOverlaySuppressed && !nativeShellBrowserActive)) {
            webView.setVisibility(shouldKeepBrowserMediaInBackground() ? View.INVISIBLE : View.GONE);
        } else if (customView != null) {
            // HTML5 fullscreen owns the window. A late bounds sync from React must not
            // re-show the docked WebView (elevation 12) on top of the video.
            webView.setVisibility(View.GONE);
        } else if (boundWidth < 40 || boundHeight < 40) {
            webView.setVisibility(shouldKeepBrowserMediaInBackground() ? View.INVISIBLE : View.GONE);
        } else if (isVisible) {
            webView.setVisibility(View.VISIBLE);
        }
    }

    private void showCustomViewInternal(View view, int requestedOrientation,
                                        WebChromeClient.CustomViewCallback callback) {
        if (view == null) {
            if (callback != null) callback.onCustomViewHidden();
            return;
        }
        if (customView != null || fullscreenContainer != null) exitCustomViewInternal();

        Activity act = activityRef.get();
        if (act == null || act.isFinishing() || act.isDestroyed()) {
            if (callback != null) callback.onCustomViewHidden();
            return;
        }
        ViewGroup contentRoot = act.findViewById(android.R.id.content);
        if (contentRoot == null) {
            if (callback != null) callback.onCustomViewHidden();
            return;
        }

        // HTML5 video fullscreen must be landscape even when Chromium invokes the
        // one-argument callback (which carries no orientation hint). Save the Activity's
        // current request for an exact restore when fullscreen exits.
        // Apply the rotation only after the custom surface is attached below, giving
        // Chromium a stable fullscreen owner before Android changes the viewport.
        final int targetOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE;
        previousCustomViewRequestedOrientation = act.getRequestedOrientation();
        customViewRequestedOrientationSaved = true;

        customView = view;
        customViewCallback = callback;
        setUnifiedMediaFullscreenWindowState(act, true);

        // A WebChromeClient custom view can be a SurfaceView-backed video surface. Give it
        // a fresh, full-window parent and force a new measure/layout after orientation/insets
        // settle; retaining stale WebView bounds here causes black portrait or clipped
        // landscape playback on devices with non-standard display cutouts.
        if (view.getParent() instanceof ViewGroup) {
            ((ViewGroup) view.getParent()).removeView(view);
        }
        view.setVisibility(View.VISIBLE);
        view.setAlpha(1f);
        view.setTranslationX(0f);
        view.setTranslationY(0f);

        FrameLayout container = new YouTubeFullscreenFrameLayout(act, isYouTubeWatchPageUrl(currentUrl), webView);
        container.setFocusable(false);
        container.setClickable(false);
        container.setFitsSystemWindows(false);
        view.setFitsSystemWindows(false);
        FrameLayout.LayoutParams surfaceParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        );
        container.addView(view, surfaceParams);
        fullscreenContainer = container;
        installYouTubeFullscreenLanguageControls(act, container);
        // Stay above the docked browser (elevation 12) and any other sibling.
        container.setElevation(100f);

        FrameLayout.LayoutParams fullscreenParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        );
        contentRoot.addView(container, fullscreenParams);
        container.addOnLayoutChangeListener((changed, left, top, right, bottom,
                                             oldLeft, oldTop, oldRight, oldBottom) -> {
            if (customView != view || fullscreenContainer != container) return;
            ViewGroup.LayoutParams current = view.getLayoutParams();
            if (current == null
                || current.width != ViewGroup.LayoutParams.MATCH_PARENT
                || current.height != ViewGroup.LayoutParams.MATCH_PARENT) {
                view.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                ));
            }
            view.setFitsSystemWindows(false);
            view.requestLayout();
            ViewCompat.requestApplyInsets(view);
        });
        ViewCompat.requestApplyInsets(container);
        container.requestLayout();
        view.requestLayout();

        // Do not cause a configuration change for the common two-argument callback.
        // If the page explicitly requested an orientation through Chromium's
        // orientation overload, apply only that declared request after first layout.
        mainHandler.post(() -> {
            if (customView != view || fullscreenContainer != container
                || act.isFinishing() || act.isDestroyed()) return;
            try {
                if (act.getRequestedOrientation() != targetOrientation) {
                    act.setRequestedOrientation(targetOrientation);
                }
            } catch (Throwable orientationError) {
                android.util.Log.e("ViLuongWebView",
                    "Could not force landscape orientation for HTML5 video fullscreen", orientationError);
            }
            container.requestLayout();
            view.requestLayout();
        });

        if (webView != null) webView.setVisibility(View.GONE);
        emitEvent("fullscreen_enter", currentUrl, currentTitle, 100, 0, null, null);
    }

    /** Shared black fullscreen window treatment for popup and WebView custom-view paths. */
    public void setUnifiedMediaFullscreenWindowState(Activity activity, boolean active) {
        mainHandler.post(() -> {
            Activity act = activity != null ? activity : activityRef.get();
            if (active) {
                if (unifiedFullscreenStateSaved || act == null || act.isFinishing() || act.isDestroyed()) return;
                Window window = act.getWindow();
                if (window == null) return;
                View decor = window.getDecorView();
                View root = act.findViewById(android.R.id.content);
                unifiedFullscreenWindow = window;
                previousDecorBackground = decor.getBackground();
                previousContentRoot = root instanceof ViewGroup ? (ViewGroup) root : null;
                previousContentBackground = root != null ? root.getBackground() : null;
                if (root != null) {
                    previousFullscreenContentPaddingLeft = root.getPaddingLeft();
                    previousFullscreenContentPaddingTop = root.getPaddingTop();
                    previousFullscreenContentPaddingRight = root.getPaddingRight();
                    previousFullscreenContentPaddingBottom = root.getPaddingBottom();
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    previousFullscreenCutoutMode = window.getAttributes().layoutInDisplayCutoutMode;
                }
                previousStatusBarColor = window.getStatusBarColor();
                previousNavigationBarColor = window.getNavigationBarColor();
                WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(window, decor);
                WindowInsetsCompat rootInsets = ViewCompat.getRootWindowInsets(decor);
                previousSystemBarsVisible = rootInsets == null
                    || rootInsets.isVisible(WindowInsetsCompat.Type.systemBars());
                previousSystemBarsBehavior = insetsController.getSystemBarsBehavior();
                unifiedFullscreenStateSaved = true;
                // Match the proven SiLu Browser WebChromeClient fullscreen flow:
                // video custom view owns the whole window and system bars are transient.
                insetsController.setSystemBarsBehavior(
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
                insetsController.hide(WindowInsetsCompat.Type.systemBars());
                decor.setBackgroundColor(Color.BLACK);
                if (root != null) {
                    root.setBackgroundColor(Color.BLACK);
                    // The content root can retain portrait safe-area padding after the
                    // Activity rotates. Remove it for the fullscreen video surface.
                    root.setPadding(0, 0, 0, 0);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    android.view.WindowManager.LayoutParams params = window.getAttributes();
                    params.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                        ? android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                        : android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                    window.setAttributes(params);
                }
                window.setStatusBarColor(Color.BLACK);
                window.setNavigationBarColor(Color.BLACK);
                if (fullscreenContainer != null) fullscreenContainer.setBackgroundColor(Color.BLACK);
                // Orientation is requested by showCustomViewInternal only after the
                // Chromium custom surface has been attached. This method owns window/insets
                // only; it must not issue a competing orientation request.
            } else {
                if (!unifiedFullscreenStateSaved) return;
                Window window = unifiedFullscreenWindow;
                if (window != null) {
                    window.setStatusBarColor(previousStatusBarColor);
                    window.setNavigationBarColor(previousNavigationBarColor);
                    View decor = window.getDecorView();
                    WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(window, decor);
                    insetsController.setSystemBarsBehavior(previousSystemBarsBehavior);
                    if (previousSystemBarsVisible) insetsController.show(WindowInsetsCompat.Type.systemBars());
                    else insetsController.hide(WindowInsetsCompat.Type.systemBars());
                    if (previousDecorBackground != null) decor.setBackground(previousDecorBackground);
                    else decor.setBackgroundColor(Color.TRANSPARENT);
                }
                if (previousContentRoot != null) {
                    if (previousContentBackground != null) previousContentRoot.setBackground(previousContentBackground);
                    else previousContentRoot.setBackgroundColor(Color.TRANSPARENT);
                    if (previousFullscreenContentPaddingLeft >= 0) {
                        previousContentRoot.setPadding(
                            previousFullscreenContentPaddingLeft,
                            previousFullscreenContentPaddingTop,
                            previousFullscreenContentPaddingRight,
                            previousFullscreenContentPaddingBottom
                        );
                    }
                }
                if (window != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    && previousFullscreenCutoutMode >= 0) {
                    android.view.WindowManager.LayoutParams params = window.getAttributes();
                    params.layoutInDisplayCutoutMode = previousFullscreenCutoutMode;
                    window.setAttributes(params);
                }
                previousFullscreenContentPaddingLeft = -1;
                previousFullscreenContentPaddingTop = -1;
                previousFullscreenContentPaddingRight = -1;
                previousFullscreenContentPaddingBottom = -1;
                previousFullscreenCutoutMode = -1;
                // Restore the Activity's original requested orientation in exitCustomViewInternal.
                unifiedFullscreenWindow = null;
                previousDecorBackground = null;
                previousContentBackground = null;
                previousContentRoot = null;
                unifiedFullscreenStateSaved = false;
            }
        });
    }

    private void exitCustomViewInternal() {
        final boolean wasCustomViewActive = customView != null || fullscreenContainer != null;
        try {
            if (fullscreenContainer != null) {
                ViewGroup parent = (ViewGroup) fullscreenContainer.getParent();
                if (parent != null) {
                    parent.removeView(fullscreenContainer);
                }
                fullscreenContainer.removeAllViews();
                fullscreenContainer = null;
            }
        } catch (Throwable ignored) {
            fullscreenContainer = null;
        }
        try {
            if (customViewCallback != null) {
                customViewCallback.onCustomViewHidden();
            }
        } catch (Throwable ignored) {
        }
        customViewCallback = null;
        customView = null;
        if (customViewRequestedOrientationSaved) {
            Activity act = activityRef.get();
            int restoreOrientation = previousCustomViewRequestedOrientation;
            customViewRequestedOrientationSaved = false;
            previousCustomViewRequestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
            if (act != null && !act.isFinishing() && !act.isDestroyed()) {
                try {
                    act.setRequestedOrientation(restoreOrientation);
                } catch (Throwable orientationError) {
                    android.util.Log.w("ViLuongWebView", "Could not restore orientation after video fullscreen", orientationError);
                }
            }
        }
        if (webView != null) {
            if (!mediaFullscreenSuppressed
                && (!nativeShellOverlaySuppressed || nativeShellBrowserActive)
                && isVisible && boundWidth >= 40 && boundHeight >= 40) {
                webView.setVisibility(View.VISIBLE);
                webView.bringToFront();
            } else {
                webView.setVisibility(View.GONE);
            }
        }
        if (wasCustomViewActive) {
            setUnifiedMediaFullscreenWindowState(null, false);
            emitEvent("fullscreen_exit", currentUrl, currentTitle, 100, 0, null, null);
        }
    }

    private void pauseMediaInWebViewInternal() {
        if (webView == null) return;
        try {
            webView.evaluateJavascript(
                "(function(){try{" +
                    "function pauseDoc(doc){if(!doc)return;" +
                    "try{doc.querySelectorAll('video,audio').forEach(function(m){try{m.pause();}catch(e){}});}catch(e){}" +
                    "try{doc.querySelectorAll('iframe').forEach(function(frame){try{" +
                    "var src=frame.src||'';var parsed=new URL(src,doc.location.href);var host=parsed.hostname.toLowerCase();var origin=parsed.origin;" +
                    "if(host==='youtube.com'||host.endsWith('.youtube.com')||host==='youtube-nocookie.com'||host.endsWith('.youtube-nocookie.com')){" +
                    "frame.contentWindow.postMessage(JSON.stringify({event:'command',func:'pauseVideo',args:[]}),origin);" +
                    "}else if(host==='player.vimeo.com'){" +
                    "frame.contentWindow.postMessage({method:'pause'},origin);" +
                    "}else{try{if(frame.contentDocument)pauseDoc(frame.contentDocument);}catch(crossOrigin){}}" +
                    "}catch(frameError){}});}catch(e){}}pauseDoc(document);" +
                    "}catch(e){}})();",
                null
            );
        } catch (Throwable ignored) {
        }
    }

    public boolean exitFullscreenIfActive() {
        if (customView == null && fullscreenContainer == null) {
            return false;
        }
        mainHandler.post(this::exitCustomViewInternal);
        return true;
    }

    public void pauseEmbeddedMedia() {
        // The web layer must not pause the browser just because the app left the screen.
        if (browserMediaBackgroundEnabled && !ViLuongBridgePlugin.isAppInForeground()) {
            android.util.Log.i("ViLuongWebView", "Ignored pauseEmbeddedMedia while in background");
            return;
        }
        mainHandler.post(this::pauseMediaInWebViewInternal);
    }

    private void setVisibilityInternal(boolean visible) {
        isVisible = visible;
        if (webView == null) return;
        if (mediaFullscreenSuppressed || (nativeShellOverlaySuppressed && !nativeShellBrowserActive)) {
            // React may continue sending updates from the covered legacy tree.
            // Keep an active media WebView attached but invisible; otherwise hide it.
            webView.setVisibility(shouldKeepBrowserMediaInBackground() ? View.INVISIBLE : View.GONE);
            return;
        }
        if (visible && boundWidth >= 40 && boundHeight >= 40) {
            if (customView == null) {
                webView.setVisibility(View.VISIBLE);
                webView.bringToFront();
            }
        } else {
            if (shouldKeepBrowserMediaInBackground()) {
                // INVISIBLE keeps the media WebView attached while its picture is hidden.
                webView.setVisibility(View.INVISIBLE);
            } else {
                exitCustomViewInternal();
                pauseMediaInWebViewInternal();
                webView.setVisibility(View.GONE);
            }
        }
    }

    /** Enable/disable the isolated GeckoView canary only inside the parallel Native Shell browser. */
    public void setNativeShellGeckoCanaryEnabled(boolean enabled) {
        mainHandler.post(() -> setNativeShellGeckoCanaryEnabledInternal(enabled, false, ""));
    }

    public boolean isNativeShellGeckoCanaryActive() {
        GeckoViewEngine engine = geckoViewEngine;
        return engine != null && engine.isOpened();
    }

    /** Do not switch the logical tab while GeckoView is playing and would lose its live session. */
    public boolean canSwitchNativeShellTab() {
        GeckoViewEngine engine = geckoViewEngine;
        return engine == null || !engine.isOpened() || !engine.isMediaPlaying();
    }

    private void publishNativeShellBrowserEngineChanged(boolean enabled, String message) {
        NativeShellBrowserListener listener = nativeShellBrowserListener;
        if (listener != null) {
            try { listener.onBrowserEngineChanged(enabled, message == null ? "" : message); }
            catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "Browser engine status listener failed", error);
            }
        }
    }

    private boolean setNativeShellGeckoCanaryEnabledInternal(
        boolean enabled, boolean force, String reason
    ) {
        GeckoViewEngine active = geckoViewEngine;
        if (!enabled) {
            if (active == null) {
                publishNativeShellBrowserEngineChanged(false,
                    reason == null || reason.isEmpty() ? "Đang dùng WebView." : reason);
                return true;
            }
            if (!force && active.isMediaPlaying()) {
                publishNativeShellBrowserEngineChanged(true,
                    "GeckoView đang phát media. Hãy dừng phát trước khi chuyển về WebView.");
                return false;
            }
            String targetUrl = normalizeSafeWebUrl(active.getCurrentUrl());
            String targetTitle = active.getCurrentTitle();
            active.setNavigationListener(null);
            active.close();
            geckoViewEngine = null;

            WebView fallback = webView;
            FrameLayout host = nativeShellBrowserContainerRef.get();
            if (fallback != null) {
                if (host != null && fallback.getParent() != host) {
                    ViewGroup parent = fallback.getParent() instanceof ViewGroup
                        ? (ViewGroup) fallback.getParent() : null;
                    if (parent != null) parent.removeView(fallback);
                    host.addView(fallback, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    ));
                }
                fallback.setVisibility(View.VISIBLE);
                fallback.bringToFront();
                if (targetUrl != null) {
                    currentUrl = targetUrl;
                    currentTitle = targetTitle == null ? "" : targetTitle;
                    applySiteWebSettings(fallback, targetUrl);
                    if (targetUrl.equals(normalizeSafeWebUrl(fallback.getUrl()))) {
                        // Refresh the fallback document because the Gecko page may have changed
                        // while the preserved WebView surface was hidden.
                        fallback.reload();
                    } else {
                        fallback.loadUrl(targetUrl);
                    }
                } else {
                    currentUrl = normalizeSafeWebUrl(fallback.getUrl());
                    currentTitle = fallback.getTitle() == null ? "" : fallback.getTitle();
                    dispatchNativeShellBrowserState(currentUrl, currentTitle, fallback.getProgress());
                }
            }
            String message = reason == null || reason.isEmpty() ? "Đã chuyển về WebView." : reason;
            publishNativeShellBrowserEngineChanged(false, message);
            return true;
        }

        if (active != null && active.isOpened()) {
            publishNativeShellBrowserEngineChanged(true, "GeckoView đang được bật thử nghiệm.");
            return true;
        }
        Activity activity = activityRef.get();
        FrameLayout host = nativeShellBrowserContainerRef.get();
        WebView source = webView;
        if (!nativeShellBrowserActive || activity == null || activity.isFinishing()
                || activity.isDestroyed() || host == null || source == null) {
            publishNativeShellBrowserEngineChanged(false,
                "Chỉ có thể bật GeckoView khi Native Shell đang hiển thị trình duyệt.");
            return false;
        }
        if (customView != null || fullscreenContainer != null) {
            publishNativeShellBrowserEngineChanged(false,
                "Thoát video toàn màn hình trước khi thử GeckoView.");
            return false;
        }
        if (browserMediaActive || browserMediaPlaying || browserMediaPlaybackPending
                || shouldKeepBrowserMediaInBackground()) {
            publishNativeShellBrowserEngineChanged(false,
                "Đang có media hoạt động. Dừng phát trước khi đổi engine để tránh mất nhạc nền.");
            return false;
        }
        String targetUrl = normalizeSafeWebUrl(source.getUrl());
        if (targetUrl == null) targetUrl = normalizeSafeWebUrl(currentUrl);
        if (targetUrl == null) {
            publishNativeShellBrowserEngineChanged(false, "Địa chỉ hiện tại không phải HTTP/HTTPS.");
            return false;
        }
        final String initialUrl = targetUrl;
        if (!nativeShellActiveTabId.isEmpty()) {
            saveNativeShellTabStateInternal(nativeShellActiveTabId);
        }
        final GeckoViewEngine[] candidateHolder = new GeckoViewEngine[1];
        try {
            final GeckoViewEngine candidate = new GeckoViewEngine(activity);
            candidateHolder[0] = candidate;
            geckoViewEngine = candidate;
            candidate.setNavigationListener(new GeckoViewEngine.NavigationListener() {
                @Override
                public void onNavigationStateChanged(
                    String url, String title, int progress,
                    boolean canGoBack, boolean canGoForward
                ) {
                    mainHandler.post(() -> {
                        if (geckoViewEngine != candidate) return;
                        if (url != null && !url.isEmpty()) currentUrl = url;
                        if (title != null && !title.isEmpty()) currentTitle = title;
                        NativeShellBrowserListener listener = nativeShellBrowserListener;
                        if (listener != null && nativeShellBrowserActive) {
                            try {
                                listener.onBrowserStateChanged(
                                    currentUrl, currentTitle, Math.max(0, Math.min(100, progress)),
                                    canGoBack, canGoForward
                                );
                            } catch (Throwable error) {
                                android.util.Log.w("ViLuongWebView", "Gecko browser state listener failed", error);
                            }
                        }
                    });
                }

                @Override
                public void onNavigationEvent(
                    String eventType, String url, String title, int progress, String description
                ) {
                    mainHandler.post(() -> {
                        if (geckoViewEngine != candidate || !nativeShellBrowserActive) return;
                        String safeEventUrl = url == null ? "" : url;
                        String safeEventTitle = title == null ? "" : title;
                        if ("finished".equals(eventType) && safeEventUrl.startsWith("http")) {
                            Activity owner = activityRef.get();
                            persistBrowserVisit(owner, safeEventUrl, safeEventTitle);
                        }
                        NativeShellBrowserListener listener = nativeShellBrowserListener;
                        if (listener != null) {
                            try {
                                listener.onBrowserEvent(
                                    eventType == null ? "" : eventType,
                                    safeEventUrl, safeEventTitle,
                                    Math.max(0, Math.min(100, progress)),
                                    "error".equals(eventType) ? -1 : 0,
                                    description == null ? "" : description,
                                    inferPackageHint(safeEventUrl)
                                );
                            } catch (Throwable error) {
                                android.util.Log.w("ViLuongWebView", "Gecko browser event listener failed", error);
                            }
                        }
                        if ("error".equals(eventType)) {
                            setNativeShellGeckoCanaryEnabledInternal(
                                false, true, "GeckoView tải trang lỗi; đã tự quay về WebView."
                            );
                        }
                    });
                }
            });
            source.setVisibility(View.GONE);
            candidate.attachTo(host);
            candidate.loadUri(initialUrl);
            currentUrl = initialUrl;
            currentTitle = "";
            publishNativeShellBrowserEngineChanged(true,
                "GeckoView đang thử nghiệm; WebView vẫn được giữ để dự phòng. Một số tính năng web chưa đồng bộ.");
            return true;
        } catch (Throwable error) {
            geckoViewEngine = null;
            try { source.setVisibility(View.VISIBLE); source.bringToFront(); } catch (Throwable ignored) { }
            GeckoViewEngine failedCandidate = candidateHolder[0];
            if (failedCandidate != null) {
                try { failedCandidate.setNavigationListener(null); failedCandidate.close(); }
                catch (Throwable ignored) { }
            }
            publishNativeShellBrowserEngineChanged(false,
                "Không khởi tạo được GeckoView; WebView vẫn hoạt động.");
            android.util.Log.e("ViLuongWebView", "Could not start GeckoView canary", error);
            return false;
        }
    }

    /** Backward-compatible entry point for callers without a persisted active tab URL. */
    public void attachToNativeShellBrowser(Activity activity, FrameLayout container) {
        attachToNativeShellBrowser(activity, container, null, null);
    }

    /** Backward-compatible entry point for callers that only know the active URL. */
    public void attachToNativeShellBrowser(Activity activity, FrameLayout container, String fallbackUrl) {
        attachToNativeShellBrowser(activity, container, null, fallbackUrl);
    }

    /**
     * Reparents the one existing hardened WebView into the Native Shell viewport.
     * When a new Activity requires a fresh WebView, restore the selected tab's saved
     * WebBackForwardList before falling back to its persisted URL.
     */
    public void attachToNativeShellBrowser(
        Activity activity, FrameLayout container, String tabId, String fallbackUrl
    ) {
        if (activity == null || container == null) return;
        final String safeFallbackUrl = normalizeSafeWebUrl(fallbackUrl);
        final String safeTabId = tabId == null ? "" : tabId.trim();
        mainHandler.post(() -> {
            try {
                if (activity.isFinishing() || activity.isDestroyed()) return;
                Activity previousActivity = activityRef.get();
                WebView previousView = webView;
                boolean needsStateRestore = previousView == null
                    || previousActivity != activity
                    || previousView.getParent() == null;
                WebView view = ensureWebView(activity);
                if (!nativeShellLegacyBoundsSaved) {
                    nativeShellLegacyX = boundX;
                    nativeShellLegacyY = boundY;
                    nativeShellLegacyWidth = boundWidth;
                    nativeShellLegacyHeight = boundHeight;
                    nativeShellLegacyBoundsSaved = true;
                }
                ViewGroup parent = view.getParent() instanceof ViewGroup ? (ViewGroup) view.getParent() : null;
                if (parent != null) parent.removeView(view);
                nativeShellBrowserActive = true;
                if (!safeTabId.isEmpty()) nativeShellActiveTabId = safeTabId;
                boundX = 0; boundY = 0;
                boundWidth = Math.max(1, container.getWidth());
                boundHeight = Math.max(1, container.getHeight());
                container.removeAllViews();
                container.addView(view, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
                ));
                GeckoViewEngine retainedGecko = geckoViewEngine;
                nativeShellBrowserContainerRef = new WeakReference<>(container);
                isVisible = true;
                view.setVisibility(View.VISIBLE);
                boolean restored = retainedGecko != null && retainedGecko.isOpened();
                if (restored) {
                    currentUrl = retainedGecko.getCurrentUrl();
                    currentTitle = retainedGecko.getCurrentTitle();
                    view.setVisibility(View.GONE);
                    retainedGecko.attachTo(container);
                    publishNativeShellBrowserEngineChanged(true,
                        "GeckoView đang tiếp tục phiên thử nghiệm.");
                } else if (needsStateRestore && !safeTabId.isEmpty()) {
                    Bundle savedState = nativeShellTabStates.get(safeTabId);
                    if (savedState != null) {
                        try {
                            Bundle restoreBundle = new Bundle(savedState);
                            restoreBundle.setClassLoader(EmbeddedBrowserManager.class.getClassLoader());
                            WebBackForwardList restoredList = view.restoreState(restoreBundle);
                            restored = restoredList != null && restoredList.getCurrentItem() != null;
                            if (restored) {
                                currentUrl = restoredList.getCurrentItem().getUrl();
                                currentTitle = restoredList.getCurrentItem().getTitle();
                                applySiteWebSettings(view, currentUrl);
                            } else {
                                nativeShellTabStates.remove(safeTabId);
                            }
                        } catch (Throwable restoreError) {
                            nativeShellTabStates.remove(safeTabId);
                            android.util.Log.w("ViLuongWebView", "Could not restore active tab after Activity recreation", restoreError);
                        }
                    }
                }
                if (!restored && (currentUrl == null || currentUrl.isEmpty() || "about:blank".equals(currentUrl))) {
                    currentUrl = safeFallbackUrl != null ? safeFallbackUrl : "https://www.google.com/";
                    currentTitle = "";
                    applySiteWebSettings(view, currentUrl);
                    view.loadUrl(currentUrl);
                } else {
                    dispatchNativeShellBrowserState(currentUrl, currentTitle, view.getProgress());
                }
            } catch (Throwable error) {
                android.util.Log.e("ViLuongWebView", "Could not attach browser to Native Shell", error);
            }
        });
    }

    /** Backward-compatible size update for callers without an explicit host identity. */
    public void updateNativeShellBrowserSize(int width, int height) {
        mainHandler.post(() -> updateNativeShellBrowserSizeInternal(width, height));
    }

    /** Ignore delayed layout updates from an AndroidView that no longer owns the WebView. */
    public void updateNativeShellBrowserSize(FrameLayout host, int width, int height) {
        if (host == null) return;
        mainHandler.post(() -> {
            if (nativeShellBrowserContainerRef.get() != host) return;
            updateNativeShellBrowserSizeInternal(width, height);
        });
    }

    private void updateNativeShellBrowserSizeInternal(int width, int height) {
        if (!nativeShellBrowserActive || webView == null) return;
        boundX = 0; boundY = 0;
        boundWidth = Math.max(1, width);
        boundHeight = Math.max(1, height);
        ViewGroup.LayoutParams params = webView.getLayoutParams();
        if (params != null && (params.width != ViewGroup.LayoutParams.MATCH_PARENT
            || params.height != ViewGroup.LayoutParams.MATCH_PARENT)) {
            params.width = ViewGroup.LayoutParams.MATCH_PARENT;
            params.height = ViewGroup.LayoutParams.MATCH_PARENT;
            webView.setLayoutParams(params);
        }
    }

    /** Return the same WebView to MainActivity before the Compose overlay is removed. */
    public void detachFromNativeShellBrowser(Activity activity) {
        detachFromNativeShellBrowserInternal(activity, null, false);
    }

    /** Detach only when the disposing Compose screen still owns the active WebView host. */
    public void detachFromNativeShellBrowser(Activity activity, FrameLayout expectedHost) {
        if (expectedHost == null) return;
        detachFromNativeShellBrowserInternal(activity, expectedHost, true);
    }

    private void detachFromNativeShellBrowserInternal(
        Activity activity, FrameLayout expectedHost, boolean requireHostMatch
    ) {
        if (activity == null) return;
        mainHandler.post(() -> {
            try {
                if (activityRef.get() != activity || !nativeShellBrowserActive) return;
                if (requireHostMatch && nativeShellBrowserContainerRef.get() != expectedHost) return;
                // Invalidate callbacks from the outgoing host before another host can attach.
                nativeShellPageGeneration++;
                GeckoViewEngine gecko = geckoViewEngine;
                if (gecko != null && !gecko.isMediaPlaying()) {
                    setNativeShellGeckoCanaryEnabledInternal(false, true,
                        "Đã trả trình duyệt về WebView khi rời Native Shell.");
                } else if (gecko != null && gecko.isMediaPlaying()) {
                    // Keep the active Gecko session attached to the Activity while the
                    // Compose browser surface is removed, so audio is not tied to a dead host.
                    try {
                        View geckoSurface = gecko.getView();
                        ViewGroup oldGeckoParent = geckoSurface.getParent() instanceof ViewGroup
                            ? (ViewGroup) geckoSurface.getParent() : null;
                        if (oldGeckoParent != null) oldGeckoParent.removeView(geckoSurface);
                        ViewGroup activityRoot = activity.findViewById(android.R.id.content);
                        if (activityRoot != null) {
                            activityRoot.addView(geckoSurface, new FrameLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT
                            ));
                            geckoSurface.setVisibility(View.INVISIBLE);
                        }
                    } catch (Throwable retainError) {
                        android.util.Log.w("ViLuongWebView",
                            "Could not retain the active Gecko media surface during browser detach", retainError);
                    }
                }
                if (customView != null || fullscreenContainer != null) exitCustomViewInternal();
                if (!shouldKeepBrowserMediaInBackground()) pauseMediaInWebViewInternal();
                if (!nativeShellActiveTabId.isEmpty()) {
                    saveNativeShellTabStateInternal(nativeShellActiveTabId);
                }
                nativeShellBrowserActive = false;
                nativeShellBrowserContainerRef = new WeakReference<>(null);
                ViewGroup root = activity.findViewById(android.R.id.content);
                if (webView != null && root != null) {
                    ViewGroup parent = webView.getParent() instanceof ViewGroup ? (ViewGroup) webView.getParent() : null;
                    if (parent != null) parent.removeView(webView);
                    boundX = nativeShellLegacyBoundsSaved ? nativeShellLegacyX : 0;
                    boundY = nativeShellLegacyBoundsSaved ? nativeShellLegacyY : 0;
                    boundWidth = nativeShellLegacyBoundsSaved ? nativeShellLegacyWidth : 0;
                    boundHeight = nativeShellLegacyBoundsSaved ? nativeShellLegacyHeight : 0;
                    FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
                        Math.max(1, boundWidth), Math.max(1, boundHeight)
                    );
                    params.leftMargin = Math.max(0, boundX);
                    params.topMargin = Math.max(0, boundY);
                    root.addView(webView, params);
                    webView.setVisibility(shouldKeepBrowserMediaInBackground() ? View.INVISIBLE : View.GONE);
                }
                nativeShellLegacyBoundsSaved = false;
                isVisible = false;
            } catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "Could not restore browser host", error);
            }
        });
    }

    public void openFromNativeShell(String rawUrl) {
        String safeUrl = normalizeSafeWebUrl(rawUrl);
        if (safeUrl == null) return;
        mainHandler.post(() -> {
            if (!nativeShellBrowserActive || webView == null) return;
            try {
                nativeShellPageGeneration++;
                GeckoViewEngine gecko = geckoViewEngine;
                if (gecko != null && gecko.isOpened()) {
                    currentUrl = safeUrl;
                    currentTitle = "";
                    gecko.loadUri(safeUrl);
                    return;
                }
                currentUrl = safeUrl;
                applySiteWebSettings(webView, safeUrl);
                webView.loadUrl(safeUrl);
            } catch (Throwable error) {
                emitEvent("error", safeUrl, currentTitle, 100, -1,
                    "Không thể mở trang web trong trình duyệt Native.", inferPackageHint(safeUrl));
            }
        });
    }

    /**
     * Switch logical browser tabs while reusing the one hardened WebView.
     * WebView history and page state are kept in memory per tab.
     */
    public void switchNativeShellTab(String currentTabId, String targetTabId, String fallbackUrl) {
        if (targetTabId == null || targetTabId.trim().isEmpty()) return;
        String safeUrl = normalizeSafeWebUrl(fallbackUrl);
        mainHandler.post(() -> {
            if (!nativeShellBrowserActive || webView == null) return;
            try {
                GeckoViewEngine gecko = geckoViewEngine;
                boolean wasGeckoActive = gecko != null && gecko.isOpened();
                if (wasGeckoActive) {
                    if (!setNativeShellGeckoCanaryEnabledInternal(
                            false, false, "Đã chuyển lại WebView để đổi tab.")) return;
                }
                nativeShellPageGeneration++;
                // A single WebView cannot keep the outgoing document alive after a tab switch.
                clearBrowserMediaSession();
                pauseMediaInWebViewInternal();
                if (currentTabId != null && !currentTabId.trim().isEmpty()) {
                    if (wasGeckoActive) nativeShellTabStates.remove(currentTabId.trim());
                    else saveNativeShellTabStateInternal(currentTabId);
                }
                nativeShellActiveTabId = targetTabId.trim();
                String safeTargetTabId = targetTabId.trim();
                Bundle target = nativeShellTabStates.get(safeTargetTabId);
                webView.stopLoading();
                boolean restored = false;
                if (target != null) {
                    try {
                        Bundle restoreBundle = new Bundle(target);
                        restoreBundle.setClassLoader(EmbeddedBrowserManager.class.getClassLoader());
                        WebBackForwardList list = webView.restoreState(restoreBundle);
                        restored = list != null && list.getCurrentItem() != null;
                        if (restored) {
                            currentUrl = list.getCurrentItem().getUrl();
                            currentTitle = list.getCurrentItem().getTitle();
                            applySiteWebSettings(webView, currentUrl);
                        } else {
                            nativeShellTabStates.remove(safeTargetTabId);
                        }
                    } catch (Throwable restoreError) {
                        nativeShellTabStates.remove(safeTargetTabId);
                        android.util.Log.w("ViLuongWebView", "Could not restore browser tab state", restoreError);
                    }
                }
                if (!restored && safeUrl != null) {
                    currentUrl = safeUrl;
                    currentTitle = "";
                    applySiteWebSettings(webView, safeUrl);
                    webView.loadUrl(safeUrl);
                } else {
                    dispatchNativeShellBrowserState(currentUrl, currentTitle, webView.getProgress());
                }
            } catch (Throwable error) {
                android.util.Log.e("ViLuongWebView", "Could not switch Native Shell browser tab", error);
            }
        });
    }

    /**
     * Estimate a Bundle's transaction size without marshalling it to disk.
     * The framework owns serialization of Activity saved-state Bundles.
     */
    private int estimateNativeShellTabStateBytes(Bundle state) {
        if (state == null) return Integer.MAX_VALUE;
        Parcel parcel = Parcel.obtain();
        try {
            parcel.writeBundle(state);
            return parcel.dataSize();
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not estimate saved browser state size", error);
            return Integer.MAX_VALUE;
        } finally {
            parcel.recycle();
        }
    }

    private int addNativeShellTabStateToSavedBundle(
        Bundle destination, String tabId, Bundle state, int bytesAlreadyUsed
    ) {
        if (destination == null || tabId == null || state == null) return bytesAlreadyUsed;
        int size = estimateNativeShellTabStateBytes(state);
        if (size <= 0 || size > MAX_NATIVE_SHELL_SAVED_STATE_BYTES
            || bytesAlreadyUsed + size > MAX_NATIVE_SHELL_SAVED_STATE_BYTES) {
            android.util.Log.w("ViLuongWebView", "Skipped saved state for tab " + tabId
                + " to keep Activity state below the Binder size budget");
            return bytesAlreadyUsed;
        }
        try {
            Bundle copy = new Bundle(state);
            copy.setClassLoader(EmbeddedBrowserManager.class.getClassLoader());
            destination.putBundle(tabId, copy);
            return bytesAlreadyUsed + size;
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not add browser tab to Activity saved state", error);
            return bytesAlreadyUsed;
        }
    }

    /**
     * Put the in-memory WebView snapshots into Activity's normal saved-state Bundle.
     * Android, not app code, serializes this Bundle so the platform owns compatibility.
     */
    public void saveNativeShellTabStatesToBundle(Bundle outState) {
        if (outState == null) return;
        if (Looper.myLooper() != Looper.getMainLooper()) {
            android.util.Log.w("ViLuongWebView", "Browser state must be saved from the Activity main thread");
            return;
        }
        try {
            if (nativeShellBrowserActive && !nativeShellActiveTabId.isEmpty() && webView != null) {
                saveNativeShellTabStateInternal(nativeShellActiveTabId);
            }
            Bundle snapshots = new Bundle();
            int usedBytes = 0;
            String activeId = nativeShellActiveTabId == null ? "" : nativeShellActiveTabId;
            if (!activeId.isEmpty()) {
                usedBytes = addNativeShellTabStateToSavedBundle(
                    snapshots, activeId, nativeShellTabStates.get(activeId), usedBytes
                );
            }
            for (Map.Entry<String, Bundle> entry : nativeShellTabStates.entrySet()) {
                if (entry.getKey().equals(activeId)) continue;
                usedBytes = addNativeShellTabStateToSavedBundle(
                    snapshots, entry.getKey(), entry.getValue(), usedBytes
                );
            }
            outState.putBundle(NATIVE_SHELL_SAVED_STATES_KEY, snapshots);
            outState.putString(NATIVE_SHELL_ACTIVE_TAB_KEY, activeId);
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not save Native Shell browser state with Activity", error);
        }
    }

    /** Restore only the Bundles supplied by Android through Activity saved state. */
    public void restoreNativeShellTabStatesFromBundle(Bundle savedInstanceState) {
        if (savedInstanceState == null) return;
        try {
            Bundle snapshots = savedInstanceState.getBundle(NATIVE_SHELL_SAVED_STATES_KEY);
            if (snapshots != null) {
                snapshots.setClassLoader(EmbeddedBrowserManager.class.getClassLoader());
                for (String tabId : snapshots.keySet()) {
                    if (tabId == null || !tabId.matches("[A-Za-z0-9_-]{1,64}")) continue;
                    Bundle state = snapshots.getBundle(tabId);
                    if (state == null) continue;
                    state.setClassLoader(EmbeddedBrowserManager.class.getClassLoader());
                    nativeShellTabStates.put(tabId, new Bundle(state));
                }
            }
            String restoredActiveId = savedInstanceState.getString(NATIVE_SHELL_ACTIVE_TAB_KEY, "");
            if (restoredActiveId != null && restoredActiveId.matches("[A-Za-z0-9_-]{1,64}")) {
                nativeShellActiveTabId = restoredActiveId;
            }
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not restore Native Shell browser state from Activity", error);
        }
    }

    private void saveNativeShellTabStateInternal(String tabId) {
        if (tabId == null || tabId.trim().isEmpty() || webView == null) return;
        if (geckoViewEngine != null && geckoViewEngine.isOpened()) {
            // The hidden WebView is intentionally stale while the Gecko canary owns the page.
            nativeShellTabStates.remove(tabId.trim());
            return;
        }
        String safeTabId = tabId.trim();
        try {
            Bundle saved = new Bundle();
            WebBackForwardList snapshot = webView.saveState(saved);
            if (snapshot != null) nativeShellTabStates.put(safeTabId, saved);
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not save active Native Shell tab state", error);
        }
    }

    /** Save the currently visible tab before its Compose host or Activity is destroyed. */
    public void saveNativeShellTabState(String tabId) {
        if (tabId == null || tabId.trim().isEmpty()) return;
        final String safeTabId = tabId.trim();
        mainHandler.post(() -> {
            if (!nativeShellBrowserActive || webView == null) return;
            nativeShellActiveTabId = safeTabId;
            saveNativeShellTabStateInternal(safeTabId);
        });
    }

    /** Save only when the caller still owns the visible AndroidView host. */
    public void saveNativeShellTabState(String tabId, FrameLayout expectedHost) {
        if (tabId == null || tabId.trim().isEmpty() || expectedHost == null) return;
        final String safeTabId = tabId.trim();
        mainHandler.post(() -> {
            if (!nativeShellBrowserActive || webView == null
                || nativeShellBrowserContainerRef.get() != expectedHost) return;
            nativeShellActiveTabId = safeTabId;
            saveNativeShellTabStateInternal(safeTabId);
        });
    }

    public void removeNativeShellTabState(String tabId) {
        if (tabId == null || tabId.trim().isEmpty()) return;
        final String safeTabId = tabId.trim();
        mainHandler.post(() -> nativeShellTabStates.remove(safeTabId));
    }

    private static final String NATIVE_RESOLVE_LONG_PRESSED_IMAGE_SCRIPT =
        "(function(target){try{var norm=function(v){try{return new URL(v,document.baseURI).href}catch(e){return v||''}};var imgs=[].slice.call(document.images||[]);var img=imgs.find(function(i){var values=[i.currentSrc,i.src,i.getAttribute('src'),i.getAttribute('data-src'),i.getAttribute('data-original'),i.getAttribute('data-lazy-src'),i.getAttribute('data-zoom-image')];return values.some(function(v){return v&&norm(v)===norm(target)})});if(!img)return target;var c=[];var add=function(u,s){if(!u||/^data:|^blob:/i.test(u))return;var v=norm(u);if(/^https?:/i.test(v))c.push({url:v,score:Number(s)||0})};add(img.currentSrc,(img.naturalWidth||0)*(img.naturalHeight||0));add(img.src,0);['src','data-src'].forEach(function(k){add(img.getAttribute(k),0)});['data-original','data-lazy-src','data-zoom-image','data-full','data-full-src','data-large_image'].forEach(function(k){add(img.getAttribute(k),1000000000)});var sets=[img.getAttribute('srcset')||''];var p=img.closest('picture');if(p)p.querySelectorAll('source[srcset]').forEach(function(x){sets.push(x.getAttribute('srcset')||'')});sets.forEach(function(set){set.split(',').forEach(function(part){var b=part.trim().split(/\\s+/),d=b[1]||'',score=d.endsWith('w')?Math.pow(parseFloat(d),2):d.endsWith('x')?Math.pow(parseFloat(d),2)*(img.naturalWidth||1)*(img.naturalHeight||1):0;add(b[0],score)})});c.sort(function(x,y){return y.score-x.score});return c.length?c[0].url:target}catch(e){return target}})";

    private static final String NATIVE_TRANSLATE_COLLECT_SCRIPT =
        "(function(){try{if(/^vi(?:-|$)/i.test((document.documentElement.lang||'').toLowerCase()))return JSON.stringify({status:'already_vi',texts:[]});var root=document.body||document.documentElement;if(!root)return JSON.stringify({status:'no_text',texts:[]});var s=window.__vlTranslateState={nodes:[],texts:[],originals:new WeakMap(),stopped:false};var skip=/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT|SELECT|OPTION|BUTTON|CODE|PRE|KBD|SAMP|SVG|MATH|CANVAS|IFRAME|OBJECT|VIDEO|AUDIO)$/;var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),n;while((n=w.nextNode())&&s.nodes.length<120){var p=n.parentElement;if(!p||skip.test(p.tagName)||p.closest('input,textarea,select,button,script,style,pre,code,[type=password],[contenteditable=true],[translate=no],[aria-hidden=true],.notranslate,[hidden]'))continue;if(p.getClientRects&&p.getClientRects().length===0)continue;var v=n.nodeValue||'';if(v.trim().length<2||!/[A-Za-zÀ-ÿ]/.test(v))continue;s.nodes.push(n);s.texts.push(v.trim());s.originals.set(n,v)}return JSON.stringify({status:s.texts.length?'collected':'no_text',texts:s.texts})}catch(e){return JSON.stringify({status:'error',message:String(e)})}})()";

    private static final String NATIVE_TRANSLATE_APPLY_SCRIPT =
        "(function(expectedUrl,values){try{if(location.href!==expectedUrl)return JSON.stringify({status:'stale',done:0,failed:0});var s=window.__vlTranslateState;if(!s||s.stopped)return JSON.stringify({status:'missing',done:0,failed:0});var done=0,failed=0;for(var i=0;i<s.nodes.length&&i<values.length;i++){var n=s.nodes[i],original=s.originals.get(n),value=values[i];if(!n||!n.isConnected||typeof original!=='string'||n.nodeValue!==original||typeof value!=='string'||!value.trim()){failed++;continue}var lead=(original.match(/^\\s*/)||[''])[0],tail=(original.match(/\\s*$/)||[''])[0];n.nodeValue=lead+value.trim()+tail;done++}return JSON.stringify({status:done?'complete':'blocked',done:done,failed:failed,total:s.nodes.length})}catch(e){return JSON.stringify({status:'error',message:String(e)})}})";

    private static final String NATIVE_TRANSLATE_RESTORE_SCRIPT =
        "(function(expectedUrl){try{if(location.href!==expectedUrl)return 'stale';var s=window.__vlTranslateState;if(!s)return 'original';s.stopped=true;for(var i=0;i<s.nodes.length;i++){var n=s.nodes[i],o=s.originals.get(n);if(n&&n.isConnected&&typeof o==='string')n.nodeValue=o}window.__vlTranslateState=null;return 'restored'}catch(e){return 'error'}})";

    private boolean isCurrentTranslationRequest(long generation, String expectedUrl) {
        GeckoViewEngine gecko = geckoViewEngine;
        boolean geckoActive = nativeShellBrowserActive && gecko != null && gecko.isOpened();
        String liveUrl = geckoActive
            ? gecko.getCurrentUrl() : (webView != null ? webView.getUrl() : null);
        return (webView != null || geckoActive)
            && (nativeShellBrowserActive || isVisible)
            && nativeShellPageGeneration == generation
            && expectedUrl != null
            && !expectedUrl.isEmpty()
            && expectedUrl.equals(liveUrl);
    }

    /** Translate the current page, optionally requiring a URL captured by the caller. */
    public void translateNativeShellPage(Consumer<String> callback) {
        translateNativeShellPage(null, callback);
    }

    /** A stale UI request must never be redirected onto a newly navigated document. */
    public void translateNativeShellPage(String requestedUrl, Consumer<String> callback) {
        mainHandler.post(() -> {
            final WebView activeView = webView;
            final GeckoViewEngine candidateGecko = geckoViewEngine;
            final GeckoViewEngine activeGecko = nativeShellBrowserActive
                && candidateGecko != null && candidateGecko.isOpened() ? candidateGecko : null;
            final long requestGeneration = nativeShellPageGeneration;
            final String actualUrl = activeGecko != null
                ? activeGecko.getCurrentUrl() : (activeView != null ? activeView.getUrl() : null);
            if (requestedUrl != null && !requestedUrl.equals(actualUrl)) {
                if (callback != null) callback.accept("Trang đã điều hướng; đã hủy bản dịch của trang cũ.");
                return;
            }
            final String expectedUrl = requestedUrl != null ? requestedUrl : actualUrl;
            if ((activeView == null && (activeGecko == null || !activeGecko.isOpened()))
                || !(nativeShellBrowserActive || isVisible) || expectedUrl == null
                || expectedUrl.trim().isEmpty() || "about:blank".equals(expectedUrl)) {
                if (callback != null) callback.accept("Hãy mở trang web trước khi dịch.");
                return;
            }
            evaluatePageJavaScript(NATIVE_TRANSLATE_COLLECT_SCRIPT, raw -> {
                if (!isCurrentTranslationRequest(requestGeneration, expectedUrl)) {
                    if (callback != null) callback.accept("Trang đã điều hướng; đã hủy bản dịch để tránh ghi nhầm nội dung.");
                    return;
                }
                JSONObject collected;
                try { collected = new JSONObject(raw == null ? "" : raw); }
                catch (Throwable error) {
                    if (callback != null) callback.accept("Không đọc được nội dung trang để dịch.");
                    return;
                }
                String status = collected.optString("status", "");
                JSONArray texts = collected.optJSONArray("texts");
                if (!"collected".equals(status) || texts == null || texts.length() == 0) {
                    if (callback != null) callback.accept("Trang không có nội dung phù hợp để dịch hoặc đã là tiếng Việt.");
                    return;
                }
                List<String> source = new ArrayList<>();
                for (int i = 0; i < texts.length() && i < 120; i++) {
                    String value = texts.optString(i, "");
                    if (!value.trim().isEmpty()) source.add(value);
                }
                nativeShellTranslationExecutor.execute(() -> {
                    JSONArray translated = new JSONArray();
                    int translatedCount = 0;
                    int failedCount = 0;
                    for (String value : source) {
                        String result = ViLuongBridgePlugin.translateWebTextToVietnamese(value);
                        if (result == null) result = "";
                        translated.put(result);
                        if (!result.trim().isEmpty()) translatedCount++;
                        else failedCount++;
                    }
                    final int finalTranslatedCount = translatedCount;
                    final int finalFailedCount = failedCount;
                    mainHandler.post(() -> {
                        if (!isCurrentTranslationRequest(requestGeneration, expectedUrl)) {
                            if (callback != null) callback.accept("Trang đã điều hướng; đã hủy bản dịch để tránh ghi nhầm nội dung.");
                            return;
                        }
                        String applyScript = "(" + NATIVE_TRANSLATE_APPLY_SCRIPT + ")("
                            + JSONObject.quote(expectedUrl) + "," + translated.toString() + ")";
                        evaluatePageJavaScript(applyScript, appliedRaw -> {
                            if (!isCurrentTranslationRequest(requestGeneration, expectedUrl)) {
                                if (callback != null) callback.accept("Trang đã thay đổi; bản dịch cũ không được áp dụng.");
                                return;
                            }
                            try {
                                JSONObject applied = new JSONObject(appliedRaw == null ? "" : appliedRaw);
                                String applyStatus = applied.optString("status", "");
                                int done = applied.optInt("done", 0);
                                int failed = applied.optInt("failed", finalFailedCount);
                                if ("stale".equals(applyStatus)) {
                                    if (callback != null) callback.accept("Địa chỉ trang đã thay đổi; đã hủy bản dịch.");
                                } else if (callback != null) {
                                    callback.accept(done > 0
                                        ? "Đã dịch " + done + " đoạn sang tiếng Việt" + (failed > 0 ? "; " + failed + " đoạn không dịch được." : ".")
                                        : "Không thể chèn bản dịch vào trang web.");
                                }
                            } catch (Throwable error) {
                                if (callback != null) callback.accept(finalTranslatedCount > 0
                                    ? "Đã dịch nội dung nhưng trang đã thay đổi, không thể áp dụng bản dịch."
                                    : "Máy chủ dịch không trả về nội dung.");
                            }
                        });
                    });
                });
            });
        });
    }

    public void cancelNativeShellPageTranslation() {
        mainHandler.post(() -> nativeShellPageGeneration++);
    }

    public void restoreNativeShellPageTranslation(Consumer<String> callback) {
        restoreNativeShellPageTranslation(null, callback);
    }

    public void restoreNativeShellPageTranslation(String requestedUrl, Consumer<String> callback) {
        mainHandler.post(() -> {
            final long requestGeneration = nativeShellPageGeneration;
            final String actualUrl = webView != null ? webView.getUrl() : null;
            if (requestedUrl != null && !requestedUrl.equals(actualUrl)) {
                if (callback != null) callback.accept("Trang đã điều hướng; không thể khôi phục bản dịch của trang cũ.");
                return;
            }
            final String expectedUrl = requestedUrl != null ? requestedUrl : actualUrl;
            if (expectedUrl == null || expectedUrl.trim().isEmpty()) {
                if (callback != null) callback.accept("Không có bản dịch cần khôi phục.");
                return;
            }
            String script = "(" + NATIVE_TRANSLATE_RESTORE_SCRIPT + ")(" + JSONObject.quote(expectedUrl) + ")";
            evaluatePageJavaScript(script, result -> {
                if (!isCurrentTranslationRequest(requestGeneration, expectedUrl)) {
                    if (callback != null) callback.accept("Trang đã điều hướng; không áp dụng thao tác khôi phục của trang cũ.");
                    return;
                }
                if (callback != null) callback.accept("restored".equals(result)
                    ? "Đã khôi phục nội dung gốc." : "stale".equals(result)
                        ? "Địa chỉ trang đã thay đổi; chưa thể khôi phục."
                        : "Không có bản dịch cần khôi phục.");
            });
        });
    }

    public boolean openDownloadsFromNativeShell() {
        Activity activity = activityRef.get();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return false;
        try {
            Intent intent = new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS);
            activity.startActivity(intent);
            return true;
        } catch (Throwable error) {
            android.util.Log.w("ViLuongWebView", "Could not open Android downloads", error);
            return false;
        }
    }

    /** Save an image selected by long-press using the current WebView cookies and referer. */
    public void downloadImageFromNativeShell(String rawUrl) {
        String safeUrl = normalizeSafeWebUrl(rawUrl);
        mainHandler.post(() -> {
            Activity activity = activityRef.get();
            if (safeUrl == null || activity == null || activity.isFinishing() || activity.isDestroyed()) {
                emitEvent("download_error", rawUrl, currentTitle, 100, -1, "Địa chỉ ảnh không hợp lệ hoặc trình duyệt đã đóng.", null);
                return;
            }
            try {
                DownloadManager manager = (DownloadManager) activity.getSystemService(Activity.DOWNLOAD_SERVICE);
                if (manager == null) throw new IllegalStateException("Android DownloadManager không khả dụng.");
                Uri uri = Uri.parse(safeUrl);
                String fileName = URLUtil.guessFileName(safeUrl, null, "image/jpeg");
                if (fileName == null || fileName.trim().isEmpty()) {
                    fileName = "web-image-" + System.currentTimeMillis() + ".jpg";
                }
                fileName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                DownloadManager.Request request = new DownloadManager.Request(uri);
                request.setTitle(fileName);
                request.setDescription("Đang lưu ảnh vào Download/ViLuongAI");
                request.setMimeType("image/*");
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setAllowedOverMetered(true);
                request.setAllowedOverRoaming(false);
                String cookie = CookieManager.getInstance().getCookie(safeUrl);
                if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
                String userAgent = webView != null ? webView.getSettings().getUserAgentString() : System.getProperty("http.agent");
                if (userAgent != null && !userAgent.isEmpty()) request.addRequestHeader("User-Agent", userAgent);
                if (currentUrl != null && !currentUrl.isEmpty()) request.addRequestHeader("Referer", currentUrl);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "ViLuongAI/" + fileName);
                long downloadId = manager.enqueue(request);
                recordBrowserDownload(activity, downloadId, safeUrl, fileName, "image/*");
                emitEvent("download_started", safeUrl, fileName, 100, 0,
                    "Đã bắt đầu lưu ảnh. Mã tải: " + downloadId, null);
            } catch (Throwable error) {
                emitEvent("download_error", safeUrl, currentTitle, 100, -1,
                    error.getMessage() != null ? error.getMessage() : "Không thể lưu ảnh từ trang web.", null);
            }
        });
    }

    public void reloadFromNativeShell() {
        mainHandler.post(() -> {
            if (!nativeShellBrowserActive || webView == null) return;
            try {
                nativeShellPageGeneration++;
                GeckoViewEngine gecko = geckoViewEngine;
                if (gecko != null && gecko.isOpened()) gecko.reload();
                else webView.reload();
            } catch (Throwable ignored) { }
        });
    }

    public void goForwardFromNativeShell() {
        mainHandler.post(() -> {
            if (nativeShellBrowserActive && webView != null) {
                try {
                    GeckoViewEngine gecko = geckoViewEngine;
                    if (gecko != null && gecko.isOpened()) {
                        if (gecko.canGoForward()) {
                            nativeShellPageGeneration++;
                            gecko.goForward();
                        }
                    } else if (webView.canGoForward()) {
                        nativeShellPageGeneration++;
                        webView.goForward();
                    }
                } catch (Throwable ignored) { }
            }
        });
    }

    public boolean open(Activity activity, String rawUrl, double x, double y, double width, double height, double pixelRatio) {
        if (nativeShellBrowserActive) return false;
        String safeUrl = normalizeSafeWebUrl(rawUrl);
        if (activity == null || activity.isFinishing() || safeUrl == null) {
            return false;
        }
        mainHandler.post(() -> {
            try {
                if (activity.isFinishing() || activity.isDestroyed()) return;
                WebView wv = ensureWebView(activity);
                applyBoundsInternal(activity, x, y, width, height, pixelRatio);
                setVisibilityInternal(true);
                if (!safeUrl.equals(currentUrl)) {
                    currentUrl = safeUrl;
                    applySiteWebSettings(wv, safeUrl);
                    wv.loadUrl(safeUrl);
                } else {
                    emitEvent("shown", currentUrl, currentTitle, wv.getProgress(), 0, null, null);
                }
            } catch (Throwable t) {
                emitEvent("error", safeUrl, currentTitle, 100, -1, "Không thể mở trình duyệt nội bộ trên thiết bị này.", inferPackageHint(safeUrl));
            }
        });
        return true;
    }

    public void setBounds(Activity activity, double x, double y, double width, double height,
                          double pixelRatio, boolean visible) {
        mainHandler.post(() -> {
            try {
                if (nativeShellBrowserActive) return;
                applyBoundsInternal(activity, x, y, width, height, pixelRatio);
                setVisibilityInternal(visible);
            } catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "Could not apply native browser viewport bounds", error);
                if (webView != null) webView.setVisibility(shouldKeepBrowserMediaInBackground() ? View.INVISIBLE : View.GONE);
            }
        });
    }

    public void setVisible(boolean visible) {
        mainHandler.post(() -> {
            try {
                if (nativeShellBrowserActive) return;
                setVisibilityInternal(visible);
            } catch (Throwable ignored) {
            }
        });
    }

    /** True only while the embedded browser surface is the foreground content. */
    public boolean isBrowserSurfaceVisible() {
        return isVisible || nativeShellBrowserActive;
    }

    /** Hide the browser after explicit system Back confirmation, preserving its URL and history. */
    public void hideForSystemBack(Activity activity) {
        Runnable hideTask = () -> {
            try {
                GeckoViewEngine retainedGecko = geckoViewEngine;
                boolean preserveGeckoPlayback = retainedGecko != null
                    && retainedGecko.isOpened() && retainedGecko.isMediaPlaying();
                if (retainedGecko != null && !preserveGeckoPlayback) {
                    setNativeShellGeckoCanaryEnabledInternal(false, true,
                        "Đã đóng phiên GeckoView thử nghiệm.");
                    retainedGecko = null;
                }
                if (customView != null || fullscreenContainer != null) exitCustomViewInternal();
                nativeShellPageGeneration++;
                if (nativeShellBrowserActive) {
                    if (activity != null && activityRef.get() == activity && !nativeShellActiveTabId.isEmpty()) {
                        saveNativeShellTabStateInternal(nativeShellActiveTabId);
                    }
                    // Return the shared WebView from the Compose host to the Activity root.
                    // Leaving nativeShellBrowserActive=true made the browser appear visible
                    // forever and caused every later Back press to reopen this confirmation.
                    nativeShellBrowserActive = false;
                    nativeShellBrowserContainerRef = new WeakReference<>(null);
                    if (webView != null && activity != null && activityRef.get() == activity) {
                        ViewGroup root = activity.findViewById(android.R.id.content);
                        if (root != null) {
                            ViewGroup parent = webView.getParent() instanceof ViewGroup
                                ? (ViewGroup) webView.getParent() : null;
                            if (parent != null) parent.removeView(webView);
                            boundX = nativeShellLegacyBoundsSaved ? nativeShellLegacyX : 0;
                            boundY = nativeShellLegacyBoundsSaved ? nativeShellLegacyY : 0;
                            boundWidth = nativeShellLegacyBoundsSaved ? nativeShellLegacyWidth : 0;
                            boundHeight = nativeShellLegacyBoundsSaved ? nativeShellLegacyHeight : 0;
                            FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
                                Math.max(1, boundWidth), Math.max(1, boundHeight));
                            params.leftMargin = Math.max(0, boundX);
                            params.topMargin = Math.max(0, boundY);
                            root.addView(webView, params);
                        }
                    }
                    nativeShellLegacyBoundsSaved = false;
                }
                // A live Gecko media session is allowed to continue as background audio.
                // Retain its view under the Activity root, hidden from the user, so Gecko
                // keeps the active document alive. All stopped Gecko sessions are closed above.
                if (preserveGeckoPlayback && retainedGecko != null) {
                    try {
                        View geckoSurface = retainedGecko.getView();
                        ViewGroup oldParent = geckoSurface.getParent() instanceof ViewGroup
                            ? (ViewGroup) geckoSurface.getParent() : null;
                        if (oldParent != null) oldParent.removeView(geckoSurface);
                        ViewGroup root = activity != null && activityRef.get() == activity
                            ? activity.findViewById(android.R.id.content) : null;
                        if (root != null) {
                            root.addView(geckoSurface, new FrameLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT
                            ));
                            geckoSurface.setVisibility(View.INVISIBLE);
                        }
                    } catch (Throwable retainError) {
                        android.util.Log.w("ViLuongWebView",
                            "Could not retain Gecko background playback after browser Back", retainError);
                    }
                } else {
                    clearBrowserMediaSession();
                    pauseMediaInWebViewInternal();
                }
                isVisible = false;
                if (webView != null) webView.setVisibility(View.GONE);
                android.util.Log.i("ViLuongWebView", "Browser hidden after confirmed system Back");
            } catch (Throwable error) {
                isVisible = false;
                try { if (webView != null) webView.setVisibility(View.GONE); } catch (Throwable ignored) { }
                android.util.Log.w("ViLuongWebView", "Could not hide browser after system Back", error);
            }
        };
        // The confirmation callback runs on Android's main thread. Execute inline so
        // the native surface is hidden before the React close event is dispatched.
        if (Looper.myLooper() == Looper.getMainLooper()) hideTask.run();
        else mainHandler.post(hideTask);
    }

    public boolean goBackSyncState() {
        if (customView != null || fullscreenContainer != null) {
            mainHandler.post(this::exitCustomViewInternal);
            return true;
        }
        GeckoViewEngine gecko = geckoViewEngine;
        if (nativeShellBrowserActive && gecko != null && gecko.isOpened()) {
            boolean can = gecko.canGoBack();
            if (can) mainHandler.post(() -> {
                GeckoViewEngine current = geckoViewEngine;
                if (current == gecko && current.canGoBack()) {
                    nativeShellPageGeneration++;
                    current.goBack();
                }
            });
            return can;
        }
        WebView wv = this.webView;
        // The parallel Native Shell browser is attached to the same manager but
        // does not use the legacy docked-browser visibility flag.
        boolean browserVisible = isVisible || nativeShellBrowserActive;
        boolean can = wv != null && browserVisible && wv.canGoBack();
        if (can) {
            mainHandler.post(() -> {
                try {
                    if (webView != null && webView.canGoBack()) {
                        nativeShellPageGeneration++;
                        webView.goBack();
                    }
                } catch (Throwable ignored) {
                }
            });
        }
        // This method serves the visible toolbar arrow, so report actual page navigation.
        // System edge-Back is handled separately by MainActivity's confirmation dialog.
        return can;
    }

    public void goForward() {
        mainHandler.post(() -> {
            try {
                GeckoViewEngine gecko = geckoViewEngine;
                if (nativeShellBrowserActive && gecko != null && gecko.isOpened()) {
                    if (gecko.canGoForward()) {
                        nativeShellPageGeneration++;
                        gecko.goForward();
                    }
                    return;
                }
                if (webView != null && webView.canGoForward()) {
                    nativeShellPageGeneration++;
                    webView.goForward();
                }
            } catch (Throwable ignored) {
            }
        });
    }

    public void stopLoading() {
        mainHandler.post(() -> {
            try {
                GeckoViewEngine gecko = geckoViewEngine;
                if (nativeShellBrowserActive && gecko != null && gecko.isOpened()) {
                    gecko.stopLoading();
                    NativeShellBrowserListener listener = nativeShellBrowserListener;
                    if (listener != null && nativeShellBrowserActive) {
                        listener.onBrowserStateChanged(currentUrl, currentTitle, 100,
                            gecko.canGoBack(), gecko.canGoForward());
                    }
                    return;
                }
                if (webView != null) {
                    webView.stopLoading();
                    // Publish a settled state so the address-bar control returns
                    // from Stop to Reload even when WebView omits onPageFinished.
                    currentUrl = webView.getUrl() != null ? webView.getUrl() : currentUrl;
                    currentTitle = webView.getTitle() != null ? webView.getTitle() : currentTitle;
                    NativeShellBrowserListener listener = nativeShellBrowserListener;
                    if (listener != null && nativeShellBrowserActive) {
                        listener.onBrowserStateChanged(
                            currentUrl != null ? currentUrl : "",
                            currentTitle != null ? currentTitle : "",
                            100,
                            webView.canGoBack(),
                            webView.canGoForward()
                        );
                    }
                }
            } catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "Unable to stop page loading", error);
            }
        });
    }

    public void reload() {
        mainHandler.post(() -> {
            try {
                GeckoViewEngine gecko = geckoViewEngine;
                if (nativeShellBrowserActive && gecko != null && gecko.isOpened()) {
                    gecko.reload();
                    return;
                }
                if (webView != null) {
                    setVisibilityInternal(true);
                    if (currentUrl != null && !currentUrl.isEmpty() && "about:blank".equals(webView.getUrl())) {
                        webView.loadUrl(currentUrl);
                    } else {
                        webView.reload();
                    }
                }
            } catch (Throwable ignored) {
            }
        });
    }

    public void close() {
        mainHandler.post(() -> {
            try {
                if (nativeShellBrowserActive) return;
                GeckoViewEngine gecko = geckoViewEngine;
                if (gecko != null) {
                    setNativeShellGeckoCanaryEnabledInternal(false, true,
                        "Đã đóng phiên GeckoView thử nghiệm.");
                }
                exitCustomViewInternal();
                clearBrowserMediaSession();
                pauseMediaInWebViewInternal();
                setVisibilityInternal(false);
                if (webView != null) {
                    webView.stopLoading();
                    webView.loadUrl("about:blank");
                }
                currentUrl = "";
                currentTitle = "";
            } catch (Throwable ignored) {
            }
        });
    }

    public void onActivityPause() {
        onActivityPause(false);
    }

    /** Preserve active HTML5 media and fullscreen surface while Android PiP is visible. */
    public void onActivityPause(boolean preserveMediaForPictureInPicture) {
        Runnable pauseTask = () -> {
            try {
                if (nativeShellBrowserActive && !nativeShellActiveTabId.isEmpty() && webView != null) {
                    saveNativeShellTabStateInternal(nativeShellActiveTabId);
                }
                if (!preserveMediaForPictureInPicture) {
                    // Keep an open browser running even when the page's player was not
                    // detected (for example a player inside a cross-origin iframe).
                    if (webView != null && browserMediaBackgroundEnabled
                            && (isVisible || nativeShellBrowserActive)) {
                        keptForBackground = true;
                        try {
                            android.content.Context app = webView.getContext().getApplicationContext();
                            androidx.core.content.ContextCompat.startForegroundService(
                                app, WebViewMediaKeepAliveService.startIntent(app, "embedded-browser"));
                        } catch (Throwable error) {
                            android.util.Log.w("ViLuongWebView", "Could not start background guard", error);
                        }
                    }
                    if (shouldKeepBrowserMediaInBackground()) {
                        // Run after Activity.super.onPause() so this is the single lifecycle
                        // owner that restores Chromium's active media pipeline. Posting this
                        // work used to race MainActivity and caused duplicate onResume calls.
                        if (webView != null) {
                            // The user already started this media in the page. Permit
                            // Chromium's background pause recovery to resume the same
                            // element even if the initial state callback was racing us.
                            WebSettings mediaSettings = webView.getSettings();
                            if (mediaSettings != null) {
                                mediaSettings.setMediaPlaybackRequiresUserGesture(false);
                            }
                            webView.onResume();
                            android.util.Log.i("ViLuongWebView",
                                "Activity paused; browser media lifecycle retained by EmbeddedBrowserManager");
                        }
                    } else {
                        exitCustomViewInternal();
                        pauseMediaInWebViewInternal();
                        if (webView != null) webView.onPause();
                    }
                }
                // Persist Shopee/Lazada session cookies before the activity is backgrounded.
                // This flushes the existing cookie jar; it does not clear cookies or web storage.
                CookieManager cookieManager = CookieManager.getInstance();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    cookieManager.flush();
                }
            } catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "Activity pause media lifecycle handling failed safely.", error);
            }
        };
        // Activity lifecycle callbacks already run on the main thread. Execute immediately
        // there to avoid a queued pause/resume racing the next Activity transition.
        if (Looper.myLooper() == Looper.getMainLooper()) {
            pauseTask.run();
        } else {
            mainHandler.post(pauseTask);
        }
    }

    /** Release WebView cache under memory pressure without clearing cookies or navigation history. */
    public void onTrimMemory(int level) {
        mainHandler.post(() -> {
            try {
                if (webView == null) return;
                if (nativeShellBrowserActive && !nativeShellActiveTabId.isEmpty()) {
                    saveNativeShellTabStateInternal(nativeShellActiveTabId);
                }
                if (level >= android.content.ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW
                    && !isVisible && !mediaFullscreenSuppressed && !shouldKeepBrowserMediaInBackground()) {
                    // Clear only WebView's memory/disk cache; preserve cookies, DOM storage,
                    // URL, back-forward list and the encrypted Room browser history.
                    webView.clearCache(false);
                }
            } catch (Throwable error) {
                android.util.Log.w("ViLuongWebView", "WebView memory trim skipped safely.", error);
            }
        });
    }

    public void onActivityResume() {
        keptForBackground = false;
        if (!browserMediaPlaying) {
            WebViewMediaKeepAliveService.requestStopAfterGrace("embedded-browser");
        }
        mainHandler.post(() -> {
            try {
                if (webView != null) {
                    webView.onResume();
                }
            } catch (Throwable ignored) {
            }
        });
    }

    /** Backward-compatible destroy entry point for callers without an Activity owner. */
    public void destroy() {
        destroy(null);
    }

    /** Destroy only the WebView that still belongs to the Activity being torn down. */
    public void destroy(Activity expectedActivity) {
        Runnable cleanup = () -> {
            if (expectedActivity != null && activityRef.get() != expectedActivity) return;
            if (nativeShellBrowserActive && !nativeShellActiveTabId.isEmpty()) {
                saveNativeShellTabStateInternal(nativeShellActiveTabId);
            }
            destroyInternal();
        };
        // Activity.onDestroy runs on the main thread. Destroy synchronously there
        // so a queued cleanup from the old Activity cannot destroy a new Activity's
        // WebView after it has already been attached.
        if (Looper.myLooper() == Looper.getMainLooper()) cleanup.run();
        else mainHandler.post(cleanup);
    }

    private void destroyInternal() {
        try {
            GeckoViewEngine gecko = geckoViewEngine;
            if (gecko != null) {
                gecko.setNavigationListener(null);
                gecko.close();
                geckoViewEngine = null;
            }
            // No callback from the destroyed WebView may update a newly attached host.
            nativeShellPageGeneration++;
            isVisible = false;
            // A destroyed Activity cannot continue owning the Native Shell overlay.
            // Keep tab snapshots/active ID for reattachment, but release stale host flags
            // so the replacement Activity can use the legacy browser until Native Shell opens.
            nativeShellBrowserActive = false;
            nativeShellBrowserContainerRef = new WeakReference<>(null);
            nativeShellOverlaySuppressed = false;
            nativeShellWasBrowserVisible = false;
            mediaFullscreenSuppressed = false;
            clearBrowserMediaSession();
            exitCustomViewInternal();
            pauseMediaInWebViewInternal();
            currentUrl = "";
            currentTitle = "";
            if (webView != null) {
                webView.stopLoading();
                ViewGroup parent = (ViewGroup) webView.getParent();
                if (parent != null) {
                    parent.removeView(webView);
                }
                webView.destroy();
                webView = null;
            }
        } catch (Throwable ignored) {
            webView = null;
        }
    }

    public static boolean openOfficialAppOrWeb(Activity activity, String packageName, String fallbackWebUrl) {
        if (activity == null) return false;
        String safeUrl = normalizeSafeWebUrl(fallbackWebUrl);
        PackageManager pm = activity.getPackageManager();
        if (packageName != null && ALLOWED_APP_PACKAGES.contains(packageName)) {
            if (safeUrl != null) {
                try {
                    Intent targeted = new Intent(Intent.ACTION_VIEW, Uri.parse(safeUrl));
                    targeted.setPackage(packageName);
                    targeted.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (targeted.resolveActivity(pm) != null) {
                        activity.startActivity(targeted);
                        return true;
                    }
                } catch (Exception ignored) {
                }
            }
            try {
                Intent launch = pm.getLaunchIntentForPackage(packageName);
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(launch);
                    return true;
                }
            } catch (Exception ignored) {
            }
        }
        if (safeUrl != null) {
            try {
                Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(safeUrl));
                viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(viewIntent);
                return true;
            } catch (Exception ignored) {
            }
        }
        return false;
    }
}
