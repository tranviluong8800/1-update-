package com.viluong.ai.business;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import org.json.JSONObject;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.MediaSession;
import org.mozilla.geckoview.GeckoView;
import org.mozilla.geckoview.WebExtension;

import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;

/**
 * Isolated GeckoView adapter for staged browser-engine evaluation.
 *
 * Existing WebView remains the production browser until full parity checks pass.
 * This adapter reports validated HTTP(S) media candidates and bridges supported
 * browser transport controls to the existing Android MediaSession. It does not
 * create a native audio/video player or a second Android MediaSession.
 */
public final class GeckoViewEngine {
    private static final String TAG = "VLGeckoView";
    private static final String MEDIA_EXTENSION_URI =
        "resource://android/assets/viluong_media_bridge/";
    private static final String MEDIA_EXTENSION_ID = "media-bridge@viluong.business";
    private static final String MEDIA_NATIVE_APP = "viluong.media";

    private static volatile GeckoRuntime sharedRuntime;
    private static volatile GeckoViewEngine activeEngine;

    public static final class MediaCandidate {
        public final String mediaType;
        public final String url;
        public final String mimeType;
        public final String title;
        public final String pageUrl;

        MediaCandidate(String mediaType, String url, String mimeType, String title, String pageUrl) {
            this.mediaType = mediaType;
            this.url = url;
            this.mimeType = mimeType;
            this.title = title;
            this.pageUrl = pageUrl;
        }
    }

    private final Context appContext;
    private volatile String mediaTitle = "Media từ trình duyệt";
    private volatile String mediaArtist = "Vĩ Lương BUSINESS";
    private volatile boolean mediaPlaying;
    private volatile long mediaPositionMs;
    private volatile long mediaDurationMs;
    private final GeckoSession session;
    private final GeckoView view;
    private volatile Consumer<MediaCandidate> mediaCandidateListener;
    private volatile MediaSession activeMediaSession;
    private volatile long supportedMediaFeatures = MediaSession.Feature.NONE;
    // Gecko may report supported actions just before onActivated. Keep the
    // feature snapshot associated with its MediaSession so Capsule buttons
    // are not lost because of delegate callback ordering.
    private volatile MediaSession featuresForSession;
    private volatile long latestMediaFeatures = MediaSession.Feature.NONE;
    private volatile WebExtension.Port pagePort;
    private volatile boolean youtubeHasNext;
    private volatile boolean youtubeHasPrevious;
    private volatile boolean opened;
    private volatile NavigationListener navigationListener;
    private volatile String currentUrl = "";
    private volatile String currentPageTitle = "";
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicInteger nextEvaluationId = new AtomicInteger(1);
    private final ConcurrentHashMap<Integer, Consumer<String>> pendingEvaluations = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Integer, String> pendingEvaluationScripts = new ConcurrentHashMap<>();
    private volatile int loadProgress;
    private volatile boolean canGoBack;
    private volatile boolean canGoForward;
    private boolean mediaDetectorInstallRequested;

    /** Receives navigation state needed by the existing browser address bar and history UI. */
    public interface NavigationListener {
        void onNavigationStateChanged(
            String url, String title, int progress, boolean canGoBack, boolean canGoForward
        );

        default void onNavigationEvent(
            String eventType, String url, String title, int progress, String description
        ) { }
    }

    public GeckoViewEngine(Context context) {
        appContext = context.getApplicationContext();
        activeEngine = this;
        synchronized (GeckoViewEngine.class) {
            if (sharedRuntime == null) {
                sharedRuntime = GeckoRuntime.create(appContext);
            }
        }
        session = new GeckoSession();
        session.setNavigationDelegate(new GeckoSession.NavigationDelegate() {
            @Override
            public void onLocationChange(
                GeckoSession source,
                String url,
                List<GeckoSession.PermissionDelegate.ContentPermission> permissions,
                Boolean hasUserGesture
            ) {
                if (source != session) return;
                if (isHttpUrl(url)) currentUrl = url;
                loadProgress = Math.max(loadProgress, 5);
                publishNavigationState(null, null);
            }

            @Override
            public void onCanGoBack(GeckoSession source, boolean value) {
                if (source != session) return;
                canGoBack = value;
                publishNavigationState(null, null);
            }

            @Override
            public void onCanGoForward(GeckoSession source, boolean value) {
                if (source != session) return;
                canGoForward = value;
                publishNavigationState(null, null);
            }
        });
        session.setProgressDelegate(new GeckoSession.ProgressDelegate() {
            @Override
            public void onPageStart(GeckoSession source, String url) {
                if (source != session) return;
                if (isHttpUrl(url)) currentUrl = url;
                currentPageTitle = "";
                loadProgress = 0;
                publishNavigationState("started", null);
            }

            @Override
            public void onProgressChange(GeckoSession source, int progress) {
                if (source != session) return;
                loadProgress = Math.max(0, Math.min(100, progress));
                publishNavigationState(null, null);
            }

            @Override
            public void onPageStop(GeckoSession source, boolean success) {
                if (source != session) return;
                loadProgress = 100;
                publishNavigationState(success ? "finished" : "error",
                    success ? null : "GeckoView không tải được trang này.");
            }
        });
        session.setContentDelegate(new GeckoSession.ContentDelegate() {
            @Override
            public void onTitleChange(GeckoSession source, String title) {
                if (source != session) return;
                if (title != null && !title.trim().isEmpty()) {
                    currentPageTitle = title.trim();
                    mediaTitle = currentPageTitle;
                }
                publishNavigationState(null, null);
            }
        });
        session.setMediaSessionDelegate(new MediaSession.Delegate() {
            @Override
            public void onActivated(GeckoSession source, MediaSession mediaSession) {
                activeMediaSession = mediaSession;
                // Apply an early feature callback if Gecko delivered it before activation.
                supportedMediaFeatures = featuresForSession == mediaSession
                    ? latestMediaFeatures : MediaSession.Feature.NONE;
                publishBrowserMediaState(true);
                Log.i(TAG, "Web MediaSession activated; cachedFeatures="
                    + (featuresForSession == mediaSession));
            }

            @Override
            public void onDeactivated(GeckoSession source, MediaSession mediaSession) {
                if (activeMediaSession == mediaSession) {
                    activeMediaSession = null;
                    supportedMediaFeatures = MediaSession.Feature.NONE;
                    mediaPlaying = false;
                    AiForegroundService.clearMediaSessionState(appContext);
                }
                if (featuresForSession == mediaSession) {
                    featuresForSession = null;
                    latestMediaFeatures = MediaSession.Feature.NONE;
                }
                Log.i(TAG, "Web MediaSession deactivated");
            }

            @Override
            public void onFeatures(GeckoSession source, MediaSession mediaSession, long features) {
                // Save every session's snapshot first. Do not discard a valid
                // callback merely because onActivated has not arrived yet.
                featuresForSession = mediaSession;
                latestMediaFeatures = features;
                if (activeMediaSession == mediaSession) {
                    supportedMediaFeatures = features;
                    publishBrowserMediaState(true);
                }
                Log.i(TAG, "Web MediaSession features: next="
                    + hasFeature(features, MediaSession.Feature.NEXT_TRACK)
                    + " previous=" + hasFeature(features, MediaSession.Feature.PREVIOUS_TRACK)
                    + " play=" + hasFeature(features, MediaSession.Feature.PLAY)
                    + " pause=" + hasFeature(features, MediaSession.Feature.PAUSE));
            }

            @Override
            public void onMetadata(GeckoSession source, MediaSession mediaSession, MediaSession.Metadata meta) {
                if (activeMediaSession != mediaSession || meta == null) return;
                if (meta.title != null && !meta.title.trim().isEmpty()) mediaTitle = meta.title.trim();
                if (meta.artist != null && !meta.artist.trim().isEmpty()) mediaArtist = meta.artist.trim();
                publishBrowserMediaState(true);
            }

            @Override
            public void onPlay(GeckoSession source, MediaSession mediaSession) {
                if (activeMediaSession != mediaSession) return;
                mediaPlaying = true;
                // Match GeckoTest's playback hint while retaining the app's single
                // AiForegroundService MediaSession owner.
                source.setPriorityHint(GeckoSession.PRIORITY_HIGH);
                publishBrowserMediaState(true);
            }

            @Override
            public void onPause(GeckoSession source, MediaSession mediaSession) {
                if (activeMediaSession != mediaSession) return;
                mediaPlaying = false;
                publishBrowserMediaState(true);
            }

            @Override
            public void onStop(GeckoSession source, MediaSession mediaSession) {
                if (activeMediaSession != mediaSession) return;
                mediaPlaying = false;
                publishBrowserMediaState(false);
            }

            @Override
            public void onPositionState(GeckoSession source, MediaSession mediaSession, MediaSession.PositionState state) {
                if (activeMediaSession != mediaSession || state == null) return;
                mediaPositionMs = Math.max(0L, Math.round(state.position * 1000.0));
                mediaDurationMs = Math.max(0L, Math.round(state.duration * 1000.0));
                publishBrowserMediaState(true);
            }
        });
        view = new GeckoView(context);
        view.setSession(session);
    }

    public void setMediaCandidateListener(Consumer<MediaCandidate> listener) {
        mediaCandidateListener = listener;
    }

    public void setNavigationListener(NavigationListener listener) {
        navigationListener = listener;
        if (listener != null) {
            listener.onNavigationStateChanged(
                currentUrl, currentPageTitle, loadProgress, canGoBack, canGoForward
            );
        }
    }

    private void publishNavigationState(String eventType, String description) {
        NavigationListener listener = navigationListener;
        if (listener == null) return;
        listener.onNavigationStateChanged(
            currentUrl, currentPageTitle, loadProgress, canGoBack, canGoForward
        );
        if (eventType != null) {
            listener.onNavigationEvent(
                eventType, currentUrl, currentPageTitle, loadProgress,
                description == null ? "" : description
            );
        }
    }

    /** Attach this isolated browser surface to a caller-owned container. */
    public void attachTo(FrameLayout container) {
        if (view.getParent() instanceof ViewGroup) {
            ((ViewGroup) view.getParent()).removeView(view);
        }
        if (view.getParent() == null) {
            container.addView(view, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
        }
        if (!opened) {
            session.open(sharedRuntime);
            opened = true;
            if (!mediaDetectorInstallRequested) {
                mediaDetectorInstallRequested = true;
                installMediaDetector();
            }
        }
    }

    /**
     * Install a bundled, privileged WebExtension and connect its messages to this
     * session. It reports media candidates and YouTube playlist capabilities, and
     * receives guarded next/previous commands for the active YouTube page.
     */
    private void installMediaDetector() {
        sharedRuntime.getWebExtensionController()
            .ensureBuiltIn(MEDIA_EXTENSION_URI, MEDIA_EXTENSION_ID)
            .accept(extension -> {
                session.getWebExtensionController().setMessageDelegate(
                    extension,
                    new WebExtension.MessageDelegate() {
                        @Override
                        public GeckoResult<Object> onMessage(
                            String nativeApp,
                            Object message,
                            WebExtension.MessageSender sender
                        ) {
                            if (!MEDIA_NATIVE_APP.equals(nativeApp)
                                    || !(message instanceof JSONObject)) return null;
                            JSONObject json = (JSONObject) message;
                            String messageType = json.optString("type", "");
                            if ("vlYoutubeCapabilities".equals(messageType)) {
                                if (sender == null || !sender.isTopLevel()
                                        || sender.session != session || !isYouTubeUrl(sender.url)) {
                                    return null;
                                }
                                youtubeHasNext = json.optBoolean("hasNext", false);
                                youtubeHasPrevious = json.optBoolean("hasPrevious", false);
                                publishBrowserMediaState(activeMediaSession != null
                                    && activeMediaSession.isActive());
                                Log.i(TAG, "YouTube playlist controls: next=" + youtubeHasNext
                                    + " previous=" + youtubeHasPrevious);
                                return null;
                            }
                            if (!"vlMediaCandidate".equals(messageType)) return null;

                            String mediaType = json.optString("mediaType", "").trim();
                            String url = json.optString("url", "").trim();
                            if (!("audio".equals(mediaType) || "video".equals(mediaType))
                                    || !isHttpUrl(url)) return null;

                            Consumer<MediaCandidate> listener = mediaCandidateListener;
                            if (listener != null) {
                                MediaCandidate candidate = new MediaCandidate(
                                    mediaType,
                                    url,
                                    json.optString("mimeType", ""),
                                    json.optString("title", ""),
                                    json.optString("pageUrl", "")
                                );
                                listener.accept(candidate);
                            }
                            return null;
                        }

                        @Override
                        public void onConnect(WebExtension.Port port) {
                            if (port == null || !MEDIA_NATIVE_APP.equals(port.name)
                                    || port.sender == null || !port.sender.isTopLevel()
                                    || port.sender.session != session || !isHttpUrl(port.sender.url)) {
                                if (port != null) port.disconnect();
                                return;
                            }
                            WebExtension.Port previous = pagePort;
                            if (previous != null && previous != port) previous.disconnect();
                            pagePort = port;
                            youtubeHasNext = false;
                            youtubeHasPrevious = false;
                            port.setDelegate(new WebExtension.PortDelegate() {
                                @Override
                                public void onPortMessage(Object message, WebExtension.Port sourcePort) {
                                    if (pagePort != sourcePort || !(message instanceof JSONObject)) return;
                                    JSONObject response = (JSONObject) message;
                                    if (!"vlEvaluateResult".equals(response.optString("type", ""))) return;
                                    int requestId = response.optInt("requestId", -1);
                                    Consumer<String> callback = pendingEvaluations.remove(requestId);
                                    if (callback == null) return;
                                    try {
                                        callback.accept(response.optString("value", ""));
                                    } catch (Throwable callbackError) {
                                        Log.w(TAG, "JavaScript result callback failed", callbackError);
                                    }
                                }

                                @Override
                                public void onDisconnect(WebExtension.Port disconnectedPort) {
                                    if (pagePort == disconnectedPort) {
                                        pagePort = null;
                                        youtubeHasNext = false;
                                        youtubeHasPrevious = false;
                                        pendingEvaluationScripts.clear();
                                        for (Integer requestId : pendingEvaluations.keySet()) {
                                            Consumer<String> callback = pendingEvaluations.remove(requestId);
                                            if (callback != null) {
                                                try { callback.accept(""); } catch (Throwable ignored) { }
                                            }
                                        }
                                        if (activeMediaSession != null && activeMediaSession.isActive()) {
                                            publishBrowserMediaState(true);
                                        }
                                    }
                                }
                            });
                            for (Integer requestId : pendingEvaluationScripts.keySet()) {
                                sendPendingEvaluation(port, requestId);
                            }
                            Log.i(TAG, "Gecko page native bridge connected: " + port.sender.url);
                        }
                    },
                    MEDIA_NATIVE_APP
                );
                Log.i(TAG, "Built-in media detector connected to GeckoSession");
            }, error -> Log.e(TAG, "Could not install Gecko media detector", error));
    }

    private static boolean isHttpUrl(String value) {
        return value != null
            && (value.startsWith("https://") || value.startsWith("http://"));
    }

    private static boolean isYouTubeUrl(String value) {
        if (!isHttpUrl(value)) return false;
        try {
            String host = Uri.parse(value).getHost();
            return host != null && (host.equalsIgnoreCase("youtube.com")
                || host.toLowerCase(java.util.Locale.ROOT).endsWith(".youtube.com"));
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean sendYouTubeTrackAction(String action) {
        WebExtension.Port port = pagePort;
        if (port == null || !("next".equals(action) ? youtubeHasNext : youtubeHasPrevious)) {
            return false;
        }
        try {
            JSONObject command = new JSONObject();
            command.put("type", "vlYoutubeTrackAction");
            command.put("action", "next".equals(action) ? "next" : "previous");
            port.postMessage(command);
            return true;
        } catch (Exception error) {
            Log.w(TAG, "Could not send YouTube track command: " + action, error);
            return false;
        }
    }

    /** Load only a caller-validated HTTP(S) URL. */
    public void loadUri(String url) {
        if (!opened || !isHttpUrl(url)) return;
        currentUrl = url;
        currentPageTitle = "";
        loadProgress = 0;
        // Publish the immediate URL/progress state. ProgressDelegate emits the
        // single authoritative "started" event when Gecko begins loading.
        publishNavigationState(null, null);
        session.loadUri(url);
    }

    /** Execute trusted app-owned script in the top-level Gecko content-script context. */
    public void evaluateJavaScript(String script, Consumer<String> callback) {
        if (!opened || script == null || script.trim().isEmpty() || script.length() > 120000) {
            if (callback != null) callback.accept("");
            return;
        }
        int allocatedId = nextEvaluationId.getAndIncrement();
        if (allocatedId <= 0) {
            nextEvaluationId.set(1);
            allocatedId = nextEvaluationId.getAndIncrement();
        }
        final int requestId = allocatedId;
        if (callback != null) pendingEvaluations.put(requestId, callback);
        // The page's content script may connect after Gecko finishes installing the
        // built-in extension. Keep the request briefly instead of losing the first
        // translation/reader-state query during page startup.
        pendingEvaluationScripts.put(requestId, script);
        WebExtension.Port port = pagePort;
        if (port != null) sendPendingEvaluation(port, requestId);
        mainHandler.postDelayed(() -> {
            pendingEvaluationScripts.remove(requestId);
            Consumer<String> timedOut = pendingEvaluations.remove(requestId);
            if (timedOut != null) {
                try { timedOut.accept(""); } catch (Throwable ignored) { }
            }
        }, 6500L);
    }

    private void sendPendingEvaluation(WebExtension.Port port, int requestId) {
        if (port == null || port != pagePort) return;
        String script = pendingEvaluationScripts.remove(requestId);
        if (script == null) return;
        try {
            JSONObject request = new JSONObject();
            request.put("type", "vlEvaluateJavaScript");
            request.put("requestId", requestId);
            request.put("script", script);
            port.postMessage(request);
        } catch (Throwable error) {
            Consumer<String> failed = pendingEvaluations.remove(requestId);
            if (failed != null) {
                try { failed.accept(""); } catch (Throwable ignored) { }
            }
            Log.w(TAG, "Could not send JavaScript evaluation to Gecko page", error);
        }
    }

    public void goBack() {
        if (opened && canGoBack) session.goBack();
    }

    public void goForward() {
        if (opened && canGoForward) session.goForward();
    }

    public void stopLoading() {
        if (opened) session.stop();
    }

    public void reload() {
        if (opened && isHttpUrl(currentUrl)) session.reload();
    }

    public boolean canGoBack() {
        return opened && canGoBack;
    }

    public boolean canGoForward() {
        return opened && canGoForward;
    }

    public String getCurrentUrl() {
        return currentUrl;
    }

    public String getCurrentTitle() {
        return currentPageTitle;
    }

    public boolean isMediaPlaying() {
        return mediaPlaying;
    }

    public int getLoadProgress() {
        return loadProgress;
    }

    public boolean isOpened() {
        return opened;
    }

    public GeckoView getView() {
        return view;
    }

    private void publishBrowserMediaState(boolean active) {
        AiForegroundService.updateBrowserMediaSessionState(
            appContext, active, mediaPlaying, false, false,
            mediaTitle, mediaArtist, mediaPositionMs, mediaDurationMs,
            supportsNextTrack() || youtubeHasNext,
            supportsPreviousTrack() || youtubeHasPrevious
        );
    }

    /** Route the existing Android/HONOR media-session controls to GeckoView when it owns playback. */
    public static boolean handleMediaSessionAction(String action, long positionMs) {
        GeckoViewEngine engine = activeEngine;
        if (engine == null || engine.activeMediaSession == null || !engine.activeMediaSession.isActive()) return false;
        String command = action == null ? "" : action.trim().toLowerCase(java.util.Locale.ROOT);
        // Once GeckoView owns the active browser MediaSession, consume its transport
        // commands here. Never leak an unsupported Gecko action to a stale WebView session.
        switch (command) {
            case "next":
                if (engine.supportsNextTrack()) {
                    engine.activeMediaSession.nextTrack();
                } else {
                    engine.sendYouTubeTrackAction("next");
                }
                return true;
            case "prev":
            case "previous":
                if (engine.supportsPreviousTrack()) {
                    engine.activeMediaSession.previousTrack();
                } else {
                    engine.sendYouTubeTrackAction("previous");
                }
                return true;
            case "play": engine.activeMediaSession.play(); return true;
            case "pause": engine.activeMediaSession.pause(); return true;
            case "seek":
                if (hasFeature(engine.supportedMediaFeatures, MediaSession.Feature.SEEK_TO)) {
                    engine.activeMediaSession.seekTo(Math.max(0L, positionMs) / 1000.0, false);
                }
                return true;
            case "close": engine.activeMediaSession.stop(); return true;
            default: return false;
        }
    }

    /** Close only this Gecko session; the shared runtime is retained for reuse. */
    public void close() {
        if (view.getParent() instanceof ViewGroup) {
            ((ViewGroup) view.getParent()).removeView(view);
        }
        if (opened) {
            session.close();
            opened = false;
        }
        activeMediaSession = null;
        supportedMediaFeatures = MediaSession.Feature.NONE;
        featuresForSession = null;
        latestMediaFeatures = MediaSession.Feature.NONE;
        mediaPlaying = false;
        loadProgress = 0;
        canGoBack = false;
        canGoForward = false;
        navigationListener = null;
        pendingEvaluationScripts.clear();
        for (Integer requestId : pendingEvaluations.keySet()) {
            Consumer<String> callback = pendingEvaluations.remove(requestId);
            if (callback != null) { try { callback.accept(""); } catch (Throwable ignored) { } }
        }
        WebExtension.Port port = pagePort;
        pagePort = null;
        youtubeHasNext = false;
        youtubeHasPrevious = false;
        if (port != null) {
            try { port.disconnect(); } catch (Throwable ignored) { }
        }
        if (activeEngine == this) {
            activeEngine = null;
            AiForegroundService.clearMediaSessionState(appContext);
        }
    }

    /** True only when the active website explicitly advertises next-track support. */
    public boolean supportsNextTrack() {
        return activeMediaSession != null
            && hasFeature(supportedMediaFeatures, MediaSession.Feature.NEXT_TRACK);
    }

    /** True only when the active website explicitly advertises previous-track support. */
    public boolean supportsPreviousTrack() {
        return activeMediaSession != null
            && hasFeature(supportedMediaFeatures, MediaSession.Feature.PREVIOUS_TRACK);
    }

    /** Route a next-track request to the active web MediaSession when supported. */
    public boolean nextTrack() {
        MediaSession current = activeMediaSession;
        if (current == null || !supportsNextTrack() || !current.isActive()) return false;
        current.nextTrack();
        return true;
    }

    /** Route a previous-track request to the active web MediaSession when supported. */
    public boolean previousTrack() {
        MediaSession current = activeMediaSession;
        if (current == null || !supportsPreviousTrack() || !current.isActive()) return false;
        current.previousTrack();
        return true;
    }

    private static boolean hasFeature(long features, long feature) {
        return (features & feature) == feature;
    }

    public GeckoSession getSessionForMediaEvaluation() {
        return session;
    }
}
