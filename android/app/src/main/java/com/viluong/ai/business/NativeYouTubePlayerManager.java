package com.viluong.ai.business;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Native Android WebView host for YouTube's official IFrame Player API.
 * React keeps the existing player controls and layout; this view only renders
 * the official YouTube player in the measured video rectangle.
 */
public final class NativeYouTubePlayerManager {
    public interface Listener { void onState(JSONObject state); }

    private static final Pattern VIDEO_ID = Pattern.compile("^[A-Za-z0-9_-]{11}$");
    private final Handler main = new Handler(Looper.getMainLooper());
    private PassthroughWebView webView;
    private FrameLayout parent;
    private Listener listener;
    private String activeVideoId = "";
    private boolean pageReady = false;
    // This WebView is separate from Capacitor's main WebView. Track its own
    // playback so Android Activity transitions cannot silently suspend YouTube.
    private boolean playbackActive = false;
    private boolean activityBackgrounded = false;
    // Invalidates delayed background recovery whenever playback intent or Activity
    // lifecycle changes. A user Pause must always win over a queued resume attempt.
    private int backgroundResumeGeneration = 0;

    private static final class PassthroughWebView extends WebView {
        PassthroughWebView(Activity activity) { super(activity); }
        @Override public boolean onTouchEvent(android.view.MotionEvent event) { return false; }
        @Override public boolean performClick() { return false; }
    }

    public void start(Activity activity, String videoId, boolean autoplay, int volume,
                      boolean muted, float rate, double startSeconds, Listener callback) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            throw new IllegalStateException("Activity Android không còn hoạt động.");
        }
        if (videoId == null || !VIDEO_ID.matcher(videoId).matches()) {
            throw new IllegalArgumentException("YouTube videoId không hợp lệ.");
        }
        stopInternal();
        View content = activity.findViewById(android.R.id.content);
        if (!(content instanceof FrameLayout)) throw new IllegalStateException("Không tìm thấy vùng nội dung Android.");
        parent = (FrameLayout) content;
        listener = callback;
        activeVideoId = videoId;
        pageReady = false;
        PassthroughWebView view = new PassthroughWebView(activity);
        webView = view;
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setLoadsImagesAutomatically(true);
        settings.setBlockNetworkImage(false);
        view.setWebChromeClient(new WebChromeClient());
        view.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                if (webView == view && listener != null) {
                    JSONObject event = new JSONObject();
                    try { event.put("event", "page"); event.put("videoId", activeVideoId); }
                    catch (Exception ignored) {}
                    listener.onState(event);
                }
            }
            @Override public void onReceivedError(WebView v, android.webkit.WebResourceRequest request,
                                                  android.webkit.WebResourceError error) {
                if (request != null && request.isForMainFrame() && webView == view) {
                    emitError(-1);
                }
            }
        });
        view.addJavascriptInterface(new PlayerJavascriptBridge(view), "VLYouTubeNative");
        view.setBackgroundColor(Color.TRANSPARENT);
        view.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);
        view.setClickable(false);
        view.setFocusable(false);
        view.setFocusableInTouchMode(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, true);
        parent.addView(view, new FrameLayout.LayoutParams(1, 1));
        view.setVisibility(View.INVISIBLE);
        view.loadDataWithBaseURL("https://localhost/", buildHtml(videoId, autoplay, volume, muted, rate, startSeconds),
                "text/html", "UTF-8", null);
    }

    private String buildHtml(String videoId, boolean autoplay, int volume, boolean muted,
                             float rate, double startSeconds) {
        String id = JSONObject.quote(videoId);
        String origin = JSONObject.quote("https://localhost");
        return "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no'>"
            + "<meta name='referrer' content='strict-origin-when-cross-origin'><style>"
            + "html,body,#player{width:100%;height:100%;margin:0;padding:0;overflow:hidden;background:transparent}"
            + "iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style></head><body><div id='player'></div>"
            + "<script>var vlPlayer=null,vlReady=false,vlLastState=-1;function vlEmit(e,extra){try{var o={event:e,videoId:"
            + id + ",playerState:vlLastState,playing:vlLastState===1,currentTime:0,duration:0,playbackRate:1,playbackRates:[1],qualityLevels:[],quality:'auto'};"
            + "if(vlPlayer){o.currentTime=vlPlayer.getCurrentTime()||0;o.duration=vlPlayer.getDuration()||0;o.playbackRate=vlPlayer.getPlaybackRate()||1;"
            + "o.playbackRates=vlPlayer.getAvailablePlaybackRates()||[1];o.qualityLevels=vlPlayer.getAvailableQualityLevels()||[];"
            + "o.quality=vlPlayer.getPlaybackQuality()||'auto';}if(extra)Object.assign(o,extra);"
            + "VLYouTubeNative.onPlayerEvent(JSON.stringify(o));}catch(x){}}"
            + "function onYouTubeIframeAPIReady(){vlPlayer=new YT.Player('player',{width:'100%',height:'100%',videoId:"
            + id + ",playerVars:{autoplay:" + (autoplay ? "1" : "0") + ",playsinline:1,controls:0,disablekb:1,enablejsapi:1,origin:"
            + origin + ",rel:0,modestbranding:1,iv_load_policy:3},events:{onReady:function(){vlReady=true;"
            + "vlPlayer.setVolume(" + Math.max(0, Math.min(100, volume)) + ");" + (muted ? "vlPlayer.mute();" : "vlPlayer.unMute();")
            + "vlPlayer.setPlaybackRate(" + (Float.isFinite(rate) ? Math.max(0.25f, Math.min(2f, rate)) : 1f) + ");"
            + (startSeconds > 0 ? "vlPlayer.seekTo(" + Math.max(0, startSeconds) + ",true);" : "")
            + (autoplay ? "vlPlayer.playVideo();" : "vlPlayer.pauseVideo();")
            + "vlEmit('ready');},onStateChange:function(e){vlLastState=e.data;vlEmit('state');},"
            + "onPlaybackRateChange:function(){vlEmit('rate');},onError:function(e){vlEmit('error',{errorCode:e.data});}}});}"
            + "var s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';"
            + "s.onerror=function(){vlEmit('error',{errorCode:-2});};document.head.appendChild(s);"
            + "setInterval(function(){if(vlReady)vlEmit('time');},500);</script></body></html>";
    }

    public final class PlayerJavascriptBridge {
        private final WebView owner;
        PlayerJavascriptBridge(WebView owner) { this.owner = owner; }
        @JavascriptInterface public void onPlayerEvent(String json) {
            try {
                JSONObject data = new JSONObject(json);
                main.post(() -> {
                    if (webView != owner || listener == null) return;
                    if ("ready".equals(data.optString("event"))) pageReady = true;
                    String event = data.optString("event", "");
                    boolean playing = data.optBoolean("playing", false);
                    boolean buffering = "state".equals(event)
                        && data.optInt("playerState", -1) == 3;
                    if (playing || buffering) {
                        // Buffering is still an active user-started playback session:
                        // keep the foreground lease while YouTube fetches the next segment.
                        setPlaybackActive(true);
                    } else if ("error".equals(event)
                            || ("state".equals(event) && data.optInt("playerState", -1) == 0)
                            || ("state".equals(event) && !activityBackgrounded)) {
                        // Ignore transient PAUSED callbacks during Activity backgrounding.
                        // Explicit user Pause/Stop is handled synchronously in control().
                        setPlaybackActive(false);
                    }
                    listener.onState(data);
                });
            } catch (Exception ignored) {}
        }
    }

    public void setBounds(Activity activity, double x, double y, double width, double height,
                          double pixelRatio, boolean visible) {
        main.post(() -> {
            try {
                if (webView == null || parent == null) return;
                if (!visible || width <= 0.5 || height <= 0.5) {
                    webView.setVisibility(View.GONE);
                    return;
                }
                WebView appWebView = null;
                try {
                    if (activity instanceof MainActivity && ((MainActivity) activity).getBridge() != null) {
                        appWebView = ((MainActivity) activity).getBridge().getWebView();
                    }
                } catch (Throwable ignored) {}
                if (appWebView == null) { webView.setVisibility(View.GONE); return; }
                int[] webLocation = new int[2], hostLocation = new int[2];
                appWebView.getLocationOnScreen(webLocation);
                parent.getLocationOnScreen(hostLocation);
                // x/y/width/height came from DOMRect in CSS pixels. The caller
                // supplies window.devicePixelRatio (plus visual viewport zoom),
                // which maps them directly to Android physical screen pixels.
                float scale = (float) pixelRatio;
                if (!Float.isFinite(scale) || scale < 0.5f || scale > 10f) {
                    scale = activity.getResources().getDisplayMetrics().density;
                }
                boolean fullscreen = activity instanceof MainActivity
                    && ((MainActivity) activity).isVideoFullscreenWindowActive();
                FrameLayout.LayoutParams params;
                if (fullscreen) {
                    // In fullscreen, use the Activity's real content viewport as the
                    // single geometry source. Do not derive native surface dimensions
                    // from DOMRect/VisualViewport; those can be stale during rotation.
                    params = new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT);
                } else {
                    params = new FrameLayout.LayoutParams(
                        Math.max(1, Math.round((float) width * scale)),
                        Math.max(1, Math.round((float) height * scale)));
                    // Popup mode still follows the measured React video rectangle.
                    params.leftMargin = Math.round(webLocation[0] - hostLocation[0]
                        + (float) x * scale);
                    params.topMargin = Math.round(webLocation[1] - hostLocation[1]
                        + (float) y * scale);
                }
                webView.setLayoutParams(params);
                webView.setVisibility(View.VISIBLE);
                if (fullscreen) {
                    // The YouTube WebView stays full-size behind the app WebView.
                    // A transparent React surface lets the video show through while
                    // keeping the existing React controls above it.
                    appWebView.setBackgroundColor(Color.TRANSPARENT);
                    if (appWebView.getParent() == parent) appWebView.bringToFront();
                } else {
                    webView.bringToFront();
                }
            } catch (Throwable ignored) {}
        });
    }

    private void setPlaybackActive(boolean active) {
        if (playbackActive == active) {
            if (active) ensureKeepAliveService();
            return;
        }
        playbackActive = active;
        backgroundResumeGeneration++;
        if (active) {
            ensureKeepAliveService();
        } else {
            WebViewMediaKeepAliveService.requestStopAfterGrace("native-youtube");
        }
    }

    private void ensureKeepAliveService() {
        WebView owner = webView;
        if (owner == null) return;
        try {
            Context app = owner.getContext().getApplicationContext();
            ContextCompat.startForegroundService(app, WebViewMediaKeepAliveService.startIntent(app, "native-youtube"));
            android.util.Log.i("VLWebViewMedia", "Native YouTube WebView playback keep-alive requested");
        } catch (Throwable error) {
            android.util.Log.w("VLWebViewMedia", "Could not start native YouTube WebView keep-alive", error);
        }
    }

    /**
     * Called before Activity.super.onPause() so the YouTube PAUSED callback caused
     * by Android backgrounding cannot be mistaken for an explicit user Pause.
     */
    public void onActivityPause() {
        Runnable pause = () -> {
            activityBackgrounded = true;
            final PassthroughWebView owner = webView;
            final int generation = ++backgroundResumeGeneration;
            if (playbackActive && owner != null) {
                ensureKeepAliveService();
                // Keep this user-started WebView session alive across the Activity
                // transition, then recover only if YouTube itself reports PAUSED.
                owner.onResume();
                scheduleBackgroundResume(owner, generation, 300L);
                scheduleBackgroundResume(owner, generation, 900L);
                scheduleBackgroundResume(owner, generation, 1800L);
                android.util.Log.i("VLWebViewMedia",
                    "Native YouTube WebView retained; bounded background resume armed");
            }
        };
        if (Looper.myLooper() == Looper.getMainLooper()) pause.run();
        else main.post(pause);
    }

    private void scheduleBackgroundResume(
            PassthroughWebView owner, int generation, long delayMs) {
        main.postDelayed(() -> {
            if (webView != owner || !playbackActive || !activityBackgrounded
                    || backgroundResumeGeneration != generation || !pageReady) return;
            try {
                owner.evaluateJavascript(
                    "(function(){try{if(!window.vlReady||!window.vlPlayer)return 'not-ready';"
                        + "var s=vlPlayer.getPlayerState();if(s===2){vlPlayer.playVideo();return 'resume-requested';}"
                        + "return 'state-'+s;}catch(e){return 'error';}})()",
                    value -> {
                        if (webView == owner && playbackActive && activityBackgrounded
                                && backgroundResumeGeneration == generation) {
                            android.util.Log.i("VLWebViewMedia",
                                "Native YouTube background recovery delayMs=" + delayMs
                                    + " result=" + String.valueOf(value));
                        }
                    });
            } catch (Throwable error) {
                android.util.Log.w("VLWebViewMedia",
                    "Native YouTube background recovery attempt failed", error);
            }
        }, delayMs);
    }

    /** Restore the native YouTube WebView when the app returns to the foreground. */
    public void onActivityResume() {
        Runnable resume = () -> {
            activityBackgrounded = false;
            backgroundResumeGeneration++;
            if (webView != null) webView.onResume();
            if (playbackActive) ensureKeepAliveService();
        };
        if (Looper.myLooper() == Looper.getMainLooper()) resume.run();
        else main.post(resume);
    }

    public void control(String action, double value, String quality) {
        main.post(() -> {
            if (webView == null || !pageReady) return;
            if ("pause".equalsIgnoreCase(action) || "stop".equalsIgnoreCase(action)) {
                setPlaybackActive(false);
            }
            String js;
            switch (action == null ? "" : action) {
                case "play": js = "vlPlayer.playVideo()"; break;
                case "pause": js = "vlPlayer.pauseVideo()"; break;
                case "stop": js = "vlPlayer.stopVideo()"; break;
                case "seek": js = "vlPlayer.seekTo(" + Math.max(0, value) + ",true)"; break;
                case "volume": js = "vlPlayer.setVolume(" + Math.max(0, Math.min(100, Math.round(value))) + ")"; break;
                case "mute": js = "vlPlayer.mute()"; break;
                case "unmute": js = "vlPlayer.unMute()"; break;
                case "rate": js = "vlPlayer.setPlaybackRate(" + Math.max(0.25, Math.min(2.0, value)) + ")"; break;
                case "quality": js = "vlPlayer.setPlaybackQuality(" + JSONObject.quote(quality == null ? "default" : quality) + ")"; break;
                default: return;
            }
            webView.evaluateJavascript("try{" + js + ";}catch(e){}", null);
        });
    }

    private void emitError(int code) {
        try {
            JSONObject event = new JSONObject();
            event.put("event", "error"); event.put("videoId", activeVideoId); event.put("errorCode", code);
            if (listener != null) listener.onState(event);
        } catch (Exception ignored) {}
    }

    public void stop() {
        if (Looper.myLooper() == Looper.getMainLooper()) stopInternal();
        else main.post(this::stopInternal);
    }

    private void stopInternal() {
        backgroundResumeGeneration++;
        setPlaybackActive(false);
        activityBackgrounded = false;
        PassthroughWebView old = webView;
        webView = null;
        pageReady = false;
        listener = null;
        activeVideoId = "";
        if (old != null) {
            try { old.stopLoading(); old.loadUrl("about:blank"); old.removeJavascriptInterface("VLYouTubeNative"); }
            catch (Throwable ignored) {}
            try { if (old.getParent() instanceof ViewGroup) ((ViewGroup) old.getParent()).removeView(old); }
            catch (Throwable ignored) {}
            try { old.destroy(); } catch (Throwable ignored) {}
        }
        parent = null;
    }
}
