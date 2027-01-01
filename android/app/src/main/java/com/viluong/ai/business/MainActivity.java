package com.viluong.ai.business;

import android.Manifest;
import android.app.KeyguardManager;
import android.app.role.RoleManager;
import android.content.ComponentName;
import android.provider.Settings;
import android.app.PictureInPictureParams;
import android.content.res.Configuration;
import android.app.SearchManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import androidx.activity.OnBackPressedCallback;
import android.app.AlertDialog;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import java.util.function.Consumer;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.graphics.Rect;
import android.media.AudioManager;
import android.view.KeyEvent;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.util.Rational;
import android.util.Base64;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyStore;
import java.security.MessageDigest;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.DisplayCutoutCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import java.util.List;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    public static final String EXTRA_LOCK_SCREEN_WAKE = "vl_lock_screen_wake";
    public static final String EXTRA_WAKE_WORD_DETECTED = "vl_wake_word_detected";
    public static final String EXTRA_WAKE_REMAINDER = "vl_wake_remainder";
    public static final String EXTRA_ASSISTANT_TRIGGER = "vl_assistant_trigger";
    public static final String EXTRA_SKIP_AUTO_LISTEN = "vl_skip_auto_listen";
    public static final String EXTRA_PENDING_VOICE_COMMAND = "vl_pending_voice_command";
    public static final String EXTRA_WAKE_SESSION_ID = "vl_wake_session_id";
    private static final String EXTRA_INTERNAL_WAKE_TIMESTAMP = "vl_internal_wake_ts";
    private static final String EXTRA_INTERNAL_WAKE_SIGNATURE = "vl_internal_wake_sig";
    private static final String INTERNAL_WAKE_KEY_ALIAS = "ViLuongInternalWakeHmacV1";
    private static final long INTERNAL_WAKE_AUTH_TTL_MS = 24L * 60L * 60L * 1000L;

    private static final String PREFS_SYSTEM_BARS = "viluong_system_bars";
    private static final String KEY_STATUS_BAR_COLOR = "status_bar_color";
    private static final String KEY_NAV_BAR_COLOR = "nav_bar_color";
    private static final String KEY_DARK_ICONS = "dark_icons";
    private static final String DEFAULT_STATUS_BAR_HEX = "#EDE9FE";
    private static final String DEFAULT_NAV_BAR_HEX = "#F0F9FF";

    private Float originalVideoWindowBrightness = null;
    private Boolean originalVideoKeepScreenOn = null;
    private Integer originalVideoRequestedOrientation = null;
    private boolean videoPictureInPictureRequested = false;
    private boolean videoFullscreenWindowActive = false;

    /** Read on the UI thread by the native YouTube surface layout owner. */
    public boolean isVideoFullscreenWindowActive() {
        return videoFullscreenWindowActive;
    }

    /** Includes Chromium WebView custom-view fullscreen, not only the native Media3 player. */
    private boolean isAnyVideoFullscreenActive() {
        return videoFullscreenWindowActive
            || EmbeddedBrowserManager.getInstance().isCustomViewFullscreenActive();
    }
    // Restore the device's previous cutout policy after video fullscreen exits.
    // -1 means this Activity has not acquired the fullscreen cutout override.
    private int savedVideoCutoutMode = -1;
    private int savedContentPaddingLeft = -1;
    private int savedContentPaddingTop = -1;
    private int savedContentPaddingRight = -1;
    private int savedContentPaddingBottom = -1;

    private ActivityResultLauncher<Intent> embeddedBrowserFileChooserLauncher;
    private ValueCallback<Uri[]> pendingEmbeddedBrowserFileChooser;
    private ActivityResultLauncher<String[]> embeddedBrowserPermissionLauncher;
    private Consumer<Boolean> pendingEmbeddedBrowserPermissionCallback;

    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private final Runnable pendingStartServiceRunnable = this::startForegroundServiceOnlyIfMicGranted;
    private volatile boolean startupConfigReady = false;
    private volatile boolean webUiReady = false;
    private volatile boolean startupInitStarted = false;
    private volatile boolean activityResumed = false;
    private volatile long lastServiceStartRequestAtMs = 0L;
    private volatile Intent deferredWakeIntent = null;
    private volatile WindowInsetsCompat lastWindowInsets = null;


    /** Wait for a stable native decor layout and verify landscape before fullscreen proceeds. */
    private void runAfterVideoWindowLayoutSettles(boolean requireLandscape, Consumer<Boolean> callback) {
        if (callback == null) return;
        runOnUiThread(() -> {
            final Window window = getWindow();
            final View decor = window != null ? window.getDecorView() : null;
            if (decor == null || isFinishing() || isDestroyed()) {
                callback.accept(false);
                return;
            }
            final int[] previous = { -1, -1 };
            final int[] stableFrames = { 0 };
            final long startedAt = android.os.SystemClock.uptimeMillis();
            final Runnable[] check = new Runnable[1];
            check[0] = () -> {
                if (isFinishing() || isDestroyed()) {
                    callback.accept(false);
                    return;
                }
                final int width = decor.getWidth();
                final int height = decor.getHeight();
                final boolean landscape = getResources().getConfiguration().orientation
                    == Configuration.ORIENTATION_LANDSCAPE && width > height;
                final boolean orientationReady = !requireLandscape || landscape;
                if (width > 0 && height > 0 && orientationReady
                    && width == previous[0] && height == previous[1]) {
                    stableFrames[0]++;
                } else {
                    stableFrames[0] = 0;
                }
                previous[0] = width;
                previous[1] = height;

                if (stableFrames[0] >= 3) {
                    callback.accept(true);
                } else if (android.os.SystemClock.uptimeMillis() - startedAt >= 8000L) {
                    android.util.Log.e("ViLuongMainActivity",
                        "Video window layout did not settle; landscape=" + landscape
                            + ", decor=" + width + "x" + height);
                    callback.accept(false);
                } else {
                    decor.postOnAnimation(check[0]);
                }
            };
            decor.postOnAnimation(check[0]);
        });
    }

    /** Hide system bars and suppress light/cutout gutters while video is fullscreen. */
    public void setImmersiveVideoMode(boolean enabled, Consumer<Boolean> onSettled) {
        runOnUiThread(() -> {
            try {
                videoFullscreenWindowActive = enabled;
                // These are separate native layers above the app WebView; hide them while
                // the video player owns fullscreen, then restore their prior browser state.
                EmbeddedBrowserManager.getInstance().setMediaFullscreenSuppressed(enabled);
                FloatingBubbleService.setHiddenForMediaFullscreen(enabled);
                android.util.Log.i("ViLuongMainActivity", "Video fullscreen=" + enabled
                    + ", contentInsetsPadding=" + (findViewById(android.R.id.content) != null
                        ? findViewById(android.R.id.content).getPaddingLeft() + ","
                            + findViewById(android.R.id.content).getPaddingTop() + ","
                            + findViewById(android.R.id.content).getPaddingRight() + ","
                            + findViewById(android.R.id.content).getPaddingBottom()
                        : "none"));
                android.util.Log.i("ViLuongMainActivity", "Video fullscreen=" + enabled
                    + ", contentInsetsPadding=" + (findViewById(android.R.id.content) != null
                        ? findViewById(android.R.id.content).getPaddingLeft() + ","
                            + findViewById(android.R.id.content).getPaddingTop() + ","
                            + findViewById(android.R.id.content).getPaddingRight() + ","
                            + findViewById(android.R.id.content).getPaddingBottom()
                        : "none"));
                Window window = getWindow();
                if (window == null) { if (onSettled != null) onSettled.accept(false); return; }
                View decor = window.getDecorView();
                View content = findViewById(android.R.id.content);
                if (enabled) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        WindowManager.LayoutParams params = window.getAttributes();
                        if (savedVideoCutoutMode < 0) {
                            savedVideoCutoutMode = params.layoutInDisplayCutoutMode;
                        }
                        // A landscape punch-hole/camera cutout can sit on a long edge.
                        // SHORT_EDGES does not cover that case on Android 11+.
                        params.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                            ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                            : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                        window.setAttributes(params);
                    }
                    if (content != null && savedContentPaddingLeft < 0) {
                        savedContentPaddingLeft = content.getPaddingLeft();
                        savedContentPaddingTop = content.getPaddingTop();
                        savedContentPaddingRight = content.getPaddingRight();
                        savedContentPaddingBottom = content.getPaddingBottom();
                    }
                    window.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.BLACK));
                    decor.setBackgroundColor(Color.BLACK);
                    if (content != null) {
                        content.setBackgroundColor(Color.BLACK);
                        content.setPadding(0, 0, 0, 0);
                    }
                    try {
                        View webView = getBridge() != null ? getBridge().getWebView() : null;
                        if (webView != null) webView.setBackgroundColor(Color.BLACK);
                    } catch (Throwable ignored) {}
                } else {
                    reapplySavedSystemBarAppearance();
                    if (content != null && savedContentPaddingLeft >= 0) {
                        content.setPadding(savedContentPaddingLeft, savedContentPaddingTop,
                            savedContentPaddingRight, savedContentPaddingBottom);
                    }
                    savedContentPaddingLeft = -1;
                    savedContentPaddingTop = -1;
                    savedContentPaddingRight = -1;
                    savedContentPaddingBottom = -1;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && savedVideoCutoutMode >= 0) {
                        WindowManager.LayoutParams params = window.getAttributes();
                        params.layoutInDisplayCutoutMode = savedVideoCutoutMode;
                        window.setAttributes(params);
                        savedVideoCutoutMode = -1;
                    }
                    try {
                        View webView = getBridge() != null ? getBridge().getWebView() : null;
                        if (webView != null) webView.setBackgroundColor(Color.TRANSPARENT);
                    } catch (Throwable ignored) {}
                }
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
                if (controller != null) {
                    if (enabled) {
                        controller.hide(WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.navigationBars());
                        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    } else {
                        // Restore system bars before asking Android to calculate the normal app viewport.
                        controller.show(WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.navigationBars());
                    }
                }
                if (!enabled) {
                    // Fullscreen consumes insets intentionally. Re-dispatch only after the system bars
                    // and cutout policy have been restored; guard delayed work against re-entering video.
                    final View restoreDecor = decor;
                    final View restoreContent = content;
                    Runnable restoreInsets = () -> {
                        if (isAnyVideoFullscreenActive() || isFinishing() || isDestroyed()) return;
                        if (restoreDecor != null) ViewCompat.requestApplyInsets(restoreDecor);
                        if (restoreContent != null) ViewCompat.requestApplyInsets(restoreContent);
                    };
                    uiHandler.post(restoreInsets);
                    uiHandler.postDelayed(restoreInsets, 180L);
                    uiHandler.postDelayed(restoreInsets, 420L);
                }
            } catch (Throwable error) {
                android.util.Log.e("ViLuongMainActivity", "Could not apply immersive video mode", error);
                if (onSettled != null) onSettled.accept(false);
                return;
            }
            runAfterVideoWindowLayoutSettles(false, onSettled);
        });
    }

    /** Lock landscape for fullscreen video and restore the exact Activity request afterwards. */
    public void setVideoOrientationMode(String mode, Consumer<Boolean> onSettled) {
        runOnUiThread(() -> {
            boolean landscape = "landscape".equalsIgnoreCase(mode);
            try {
                if (landscape) {
                    if (originalVideoRequestedOrientation == null) {
                        originalVideoRequestedOrientation = getRequestedOrientation();
                    }
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
                } else {
                    int restoreOrientation = originalVideoRequestedOrientation != null
                        ? originalVideoRequestedOrientation
                        : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
                    setRequestedOrientation(restoreOrientation);
                    originalVideoRequestedOrientation = null;
                }
            } catch (Throwable error) {
                android.util.Log.e("ViLuongMainActivity", "Could not request video orientation " + mode, error);
                if (onSettled != null) onSettled.accept(false);
                return;
            }
            runAfterVideoWindowLayoutSettles(landscape, onSettled);
        });
    }

    /** Keep the display awake only while the active video player requests it. */
    public void setVideoKeepScreenOn(boolean enabled) {
        runOnUiThread(() -> {
            try {
                Window window = getWindow();
                if (window == null) return;
                if (enabled) {
                    if (originalVideoKeepScreenOn == null) {
                        originalVideoKeepScreenOn = (window.getAttributes().flags
                            & WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) != 0;
                    }
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else if (originalVideoKeepScreenOn != null) {
                    if (originalVideoKeepScreenOn) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    } else {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    }
                    originalVideoKeepScreenOn = null;
                }
            } catch (Throwable error) {
                android.util.Log.w("ViLuongMainActivity", "Could not update video keep-screen-on flag", error);
            }
        });
    }

    public int getVideoScreenBrightnessPercent() {
        try {
            Window window = getWindow();
            if (window != null) {
                float value = window.getAttributes().screenBrightness;
                if (value >= 0f) return Math.max(1, Math.min(100, Math.round(value * 100f)));
            }
            int systemValue = android.provider.Settings.System.getInt(
                getContentResolver(), android.provider.Settings.System.SCREEN_BRIGHTNESS, 255
            );
            return Math.max(1, Math.min(100, Math.round(systemValue * 100f / 255f)));
        } catch (Throwable ignored) {
            return 100;
        }
    }

    public void setVideoScreenBrightnessPercent(int percent) {
        runOnUiThread(() -> {
            try {
                Window window = getWindow();
                if (window == null) return;
                WindowManager.LayoutParams params = window.getAttributes();
                if (originalVideoWindowBrightness == null) originalVideoWindowBrightness = params.screenBrightness;
                params.screenBrightness = Math.max(1, Math.min(100, percent)) / 100f;
                window.setAttributes(params);
            } catch (Throwable ignored) {
            }
        });
    }

    public void restoreVideoScreenBrightness() {
        runOnUiThread(() -> {
            try {
                Window window = getWindow();
                if (window == null || originalVideoWindowBrightness == null) return;
                WindowManager.LayoutParams params = window.getAttributes();
                params.screenBrightness = originalVideoWindowBrightness;
                window.setAttributes(params);
                originalVideoWindowBrightness = null;
            } catch (Throwable ignored) {
            }
        });
    }

    /** Enter Android's system Picture-in-Picture window for the currently visible Web video. */
    public boolean enterVideoPictureInPicture() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isFinishing() || isDestroyed()) return false;
        try {
            PictureInPictureParams params = new PictureInPictureParams.Builder()
                .setAspectRatio(new Rational(16, 9))
                .build();
            videoPictureInPictureRequested = true;
            boolean entered = enterPictureInPictureMode(params);
            if (!entered) videoPictureInPictureRequested = false;
            return entered;
        } catch (Throwable error) {
            videoPictureInPictureRequested = false;
            android.util.Log.w("ViLuongMainActivity", "Could not enter video PiP", error);
            return false;
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        videoPictureInPictureRequested = isInPictureInPictureMode;
        try {
            ViLuongBridgePlugin.emitVideoPipModeChanged(isInPictureInPictureMode);
        } catch (Throwable ignored) {
        }
    }

    public void setLockScreenOverlayActive(boolean active) {
        runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                    setShowWhenLocked(active);
                    setTurnScreenOn(active);
                } else {
                    Window w = getWindow();
                    if (w != null) {
                        if (active) {
                            w.addFlags(
                                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                            );
                        } else {
                            w.clearFlags(
                                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                            );
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        });
    }

    private int parseSafeColor(String hex, String fallbackHex) {
        try {
            if (hex != null && !hex.trim().isEmpty()) {
                return Color.parseColor(hex.trim());
            }
        } catch (Exception ignored) {
        }
        return Color.parseColor(fallbackHex);
    }

    public void applySystemBarAppearance(
        String statusBarHex,
        String navBarHex,
        boolean darkIcons,
        boolean persist
    ) {
        if (persist) {
            try {
                SharedPreferences prefs = getSharedPreferences(PREFS_SYSTEM_BARS, MODE_PRIVATE);
                prefs.edit()
                    .putString(KEY_STATUS_BAR_COLOR, statusBarHex != null ? statusBarHex : DEFAULT_STATUS_BAR_HEX)
                    .putString(KEY_NAV_BAR_COLOR, navBarHex != null ? navBarHex : DEFAULT_NAV_BAR_HEX)
                    .putBoolean(KEY_DARK_ICONS, darkIcons)
                    .apply();
            } catch (Exception ignored) {
            }
        }

        final int statusColor = parseSafeColor(statusBarHex, DEFAULT_STATUS_BAR_HEX);
        final int navColor = parseSafeColor(navBarHex, DEFAULT_NAV_BAR_HEX);

        runOnUiThread(() -> {
            try {
                Window window = getWindow();
                if (window == null) return;
                WindowCompat.setDecorFitsSystemWindows(window, false);
                window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
                window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
                window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
                window.setStatusBarColor(statusColor);
                window.setNavigationBarColor(navColor);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    window.setStatusBarContrastEnforced(false);
                    window.setNavigationBarContrastEnforced(false);
                }

                View decorView = window.getDecorView();
                GradientDrawable bgDrawable = new GradientDrawable(
                    GradientDrawable.Orientation.TOP_BOTTOM,
                    new int[] { statusColor, navColor }
                );
                decorView.setBackground(bgDrawable);

                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
                if (controller != null) {
                    controller.setAppearanceLightStatusBars(darkIcons);
                    controller.setAppearanceLightNavigationBars(darkIcons);
                }

                View contentView = findViewById(android.R.id.content);
                if (contentView != null) {
                    contentView.setBackgroundColor(Color.TRANSPARENT);
                }
            } catch (Exception ignored) {
            }
        });
    }

    private void reapplySavedSystemBarAppearance() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_SYSTEM_BARS, MODE_PRIVATE);
            String statusHex = prefs.getString(KEY_STATUS_BAR_COLOR, DEFAULT_STATUS_BAR_HEX);
            String navHex = prefs.getString(KEY_NAV_BAR_COLOR, DEFAULT_NAV_BAR_HEX);
            boolean darkIcons = prefs.getBoolean(KEY_DARK_ICONS, true);
            if (isAnyVideoFullscreenActive()) {
                Window window = getWindow();
                if (window != null) window.getDecorView().setBackgroundColor(Color.BLACK);
                View content = findViewById(android.R.id.content);
                if (content != null) {
                    content.setBackgroundColor(Color.BLACK);
                    content.setPadding(0, 0, 0, 0);
                }
                return;
            }
            applySystemBarAppearance(statusHex, navHex, darkIcons, false);
        } catch (Exception ignored) {
        }
    }

    // The web capsule overlays the measured camera cutout; no vertical offset is applied.
    private static final float PILL_OFFSET_DP = 0f;
    private static final float PILL_HEIGHT_DP = 34f;

    /**
     * Publish display-cutout and content-safe geometry in WebView CSS pixels.
     * Cutout bounds are window-relative; WebView screen coordinates are used
     * to translate them into the WebView's own viewport coordinate space.
     */
    private void publishMagicCutoutMetrics(WindowInsetsCompat insets) {
        if (insets == null || isAnyVideoFullscreenActive()) return;
        try {
            android.webkit.WebView webView =
                getBridge() != null ? getBridge().getWebView() : null;
            if (webView == null) return;

            float density = Math.max(0.1f,
                getResources().getDisplayMetrics().density);

            int[] wvLoc = new int[2];
            webView.getLocationOnScreen(wvLoc);

            Insets systemBars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars()
            );
            Insets cutoutInsets = insets.getInsets(
                WindowInsetsCompat.Type.displayCutout()
            );
            float safeTopPx = Math.max(systemBars.top, cutoutInsets.top);
            float safeTop = Math.max(0f, safeTopPx - wvLoc[1]) / density;

            int viewportWidthPx = webView.getWidth() > 0
                ? webView.getWidth()
                : getResources().getDisplayMetrics().widthPixels;
            float viewportWidth = viewportWidthPx / density;

            DisplayCutoutCompat cutout = insets.getDisplayCutout();
            Rect union = null;
            if (cutout != null) {
                List<Rect> bounds = cutout.getBoundingRects();
                if (bounds != null) {
                    for (Rect rect : bounds) {
                        if (rect == null || rect.isEmpty()) continue;
                        if (union == null) union = new Rect(rect);
                        else union.union(rect);
                    }
                }
            }

            float cutoutTop = safeTop;
            float cutoutBottom = safeTop;
            float width = 0f;
            float centerX = viewportWidth / 2f;
            float cutoutLeft = 0f;
            float cutoutRight = viewportWidth;
            float cutoutCenterY = safeTop;

            if (union != null) {
                // Translate window-relative cutout bounds into WebView-local CSS coordinates.
                cutoutLeft = (union.left - wvLoc[0]) / density;
                cutoutRight = (union.right - wvLoc[0]) / density;
                cutoutTop = (union.top - wvLoc[1]) / density;
                cutoutBottom = (union.bottom - wvLoc[1]) / density;
                width = cutoutRight - cutoutLeft;
                centerX = cutoutLeft + width / 2f;
                // Keep the vertical center fractional so odd-pixel cutouts stay exact.
                cutoutCenterY = cutoutTop + (cutoutBottom - cutoutTop) / 2f;
            }

            // Match the collapsed app capsule to the actual display-cutout bounds in pixels.
            // Keep the measured height and center (including half-pixel values) instead of a fixed 34dp.
            float cutoutHeightPx = union != null
                ? Math.max(0f, union.height())
                : PILL_HEIGHT_DP * density;
            float pillHeightPx = cutoutHeightPx;
            float pillHeight = pillHeightPx / density;

            float pillTop;
            if (union != null) {
                // Exact top/bottom match: centerY - measuredHeight / 2.
                pillTop = cutoutCenterY - pillHeight / 2f;
            } else {
                // Preserve the safe fallback on devices where Android exposes no cutout bounds.
                pillTop = cutoutCenterY + PILL_OFFSET_DP - pillHeight / 2f;
                float minPillTop = Math.max(0f, safeTop - 4f);
                float maxPillTop = safeTop + 14f;
                pillTop = Math.max(minPillTop, Math.min(maxPillTop, pillTop));
            }

            // Only a cutout intersecting the physical TOP edge may reserve vertical
            // content space. In landscape, a punch-hole/camera cutout moves to a
            // SIDE edge; its Y coordinate is not a safe-top inset. Using its
            // vertical center here creates the large blank band seen across every tab.
            boolean cutoutTouchesTopEdge = union != null
                && cutoutTop <= safeTop + 24f
                && cutoutBottom > safeTop
                && cutoutLeft < viewportWidth
                && cutoutRight > 0f;
            float contentSafeTop = cutoutTouchesTopEdge
                ? Math.max(safeTop, pillTop + pillHeight + 6f)
                : safeTop;

            String script = String.format(Locale.US,
                "(function(){var v={left:%.2f,top:%.2f,right:%.2f,bottom:%.2f,"
                    + "width:%.2f,height:%.2f,centerX:%.2f,centerY:%.2f,"
                    + "pillTop:%.2f,pillHeight:%.2f,pillHeightPx:%.2f,cutoutHeightPx:%.2f,"
                    + "safeTop:%.2f,contentSafeTop:%.2f};"
                    + "window.__MAGIC_CUTOUT__=v;"
                    + "var r=document.documentElement;if(r){"
                    + "r.style.setProperty('--cutout-top',v.top+'px');"
                    + "r.style.setProperty('--cutout-height',v.height+'px');"
                    + "r.style.setProperty('--cutout-width',v.width+'px');"
                    + "r.style.setProperty('--cutout-center-x',v.centerX+'px');"
                    + "r.style.setProperty('--cutout-center-y',v.centerY+'px');"
                    + "r.style.setProperty('--pill-top',v.pillTop+'px');"
                    + "r.style.setProperty('--pill-height',v.pillHeight+'px');"
                    + "r.style.setProperty('--safe-top',v.safeTop+'px');"
                    + "r.style.setProperty('--content-safe-top',v.contentSafeTop+'px');"
                    + "}"
                    + "try{window.dispatchEvent(new CustomEvent('magiccutoutchange',{detail:v}));}catch(e){}"
                    + "try{console.log('CUTOUT_DEBUG',JSON.stringify(v));}catch(e){}"
                    + "})();",
                cutoutLeft, cutoutTop, cutoutRight, cutoutBottom,
                width, Math.max(0f, cutoutBottom - cutoutTop),
                centerX, cutoutCenterY, pillTop, pillHeight,
                pillHeightPx, cutoutHeightPx, safeTop, contentSafeTop
            );
            webView.evaluateJavascript(script, null);
        } catch (Throwable error) {
            android.util.Log.w(
                "ViLuongMainActivity",
                "Could not publish MagicOS display cutout metrics",
                error
            );
        }
    }

    private void configureRealSystemBars() {
        try {
            Window window = getWindow();
            if (window == null) return;
            WindowCompat.setDecorFitsSystemWindows(window, false);
            reapplySavedSystemBarAppearance();
            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                contentView.setBackgroundColor(Color.TRANSPARENT);
                ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                    lastWindowInsets = windowInsets;
                    publishMagicCutoutMetrics(windowInsets);
                    if (isAnyVideoFullscreenActive()) {
                        Insets cutoutInsets = windowInsets.getInsets(
                            WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                        );
                        android.util.Log.i("ViLuongMainActivity", "Fullscreen cutout/system insets="
                            + cutoutInsets.left + "," + cutoutInsets.top + ","
                            + cutoutInsets.right + "," + cutoutInsets.bottom + " (bypassed)");
                        view.setPadding(0, 0, 0, 0);
                        view.setBackgroundColor(Color.BLACK);
                        return WindowInsetsCompat.CONSUMED;
                    }
                    Insets sysInsets = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    Insets imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                    int bottom = Math.max(sysInsets.bottom, imeInsets.bottom);
                    // In landscape, Android may report the camera/display-cutout safe area
                    // as a large left or right inset. Applying it as root padding creates a
                    // permanent blank vertical gutter across every app tab and the WebView.
                    // The exact cutout geometry is already published to the web layer above,
                    // so keep the native app viewport edge-to-edge horizontally in landscape.
                    boolean landscape = getResources().getConfiguration().orientation
                        == Configuration.ORIENTATION_LANDSCAPE;
                    int horizontalLeft = landscape ? 0 : sysInsets.left;
                    int horizontalRight = landscape ? 0 : sysInsets.right;
                    // App content receives safe-area metrics through CSS rather than native
                    // horizontal padding, preventing the entire app from shrinking in landscape.
                    view.setPadding(horizontalLeft, 0, horizontalRight, bottom);
                    return WindowInsetsCompat.CONSUMED;
                });
                ViewCompat.requestApplyInsets(contentView);
            }
        } catch (Exception ignored) {
        }
    }

    private boolean isKeyguardCurrentlyLocked() {
        try {
            KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
            return km != null && km.isKeyguardLocked();
        } catch (Exception ignored) {
            return false;
        }
    }

    /** Sign internal voice intents so other exported-component callers cannot inject commands. */
    public static void authorizeInternalWakeIntent(Intent intent) {
        if (intent == null) return;
        try {
            long timestamp = System.currentTimeMillis();
            intent.putExtra(EXTRA_INTERNAL_WAKE_TIMESTAMP, timestamp);
            String material = buildInternalWakeMaterial(intent, timestamp);
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(getOrCreateInternalWakeKey());
            byte[] signature = mac.doFinal(material.getBytes(StandardCharsets.UTF_8));
            intent.putExtra(
                EXTRA_INTERNAL_WAKE_SIGNATURE,
                Base64.encodeToString(signature, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING)
            );
        } catch (Exception error) {
            throw new IllegalStateException("Unable to authenticate internal voice intent.", error);
        }
    }

    private boolean isAuthorizedInternalWakeIntent(Intent intent) {
        if (intent == null) return false;
        try {
            long timestamp = intent.getLongExtra(EXTRA_INTERNAL_WAKE_TIMESTAMP, 0L);
            long age = System.currentTimeMillis() - timestamp;
            if (timestamp <= 0L || age < 0L || age > INTERNAL_WAKE_AUTH_TTL_MS) return false;
            String provided = intent.getStringExtra(EXTRA_INTERNAL_WAKE_SIGNATURE);
            if (provided == null || provided.isEmpty()) return false;

            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            if (!store.containsAlias(INTERNAL_WAKE_KEY_ALIAS)) return false;
            Key stored = store.getKey(INTERNAL_WAKE_KEY_ALIAS, null);
            if (!(stored instanceof SecretKey)) return false;

            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init((SecretKey) stored);
            byte[] expected = mac.doFinal(buildInternalWakeMaterial(intent, timestamp).getBytes(StandardCharsets.UTF_8));
            byte[] actual = Base64.decode(provided, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            return MessageDigest.isEqual(expected, actual);
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isDefaultAssistantForSystemIntent() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                RoleManager roles = getSystemService(RoleManager.class);
                return roles != null
                    && roles.isRoleAvailable(RoleManager.ROLE_ASSISTANT)
                    && roles.isRoleHeld(RoleManager.ROLE_ASSISTANT);
            }
            String assistant = Settings.Secure.getString(getContentResolver(), "assistant");
            ComponentName expected = new ComponentName(this, ViLuongVoiceInteractionService.class);
            return expected.flattenToString().equals(assistant);
        } catch (Exception ignored) {
            return false;
        }
    }

    private static SecretKey getOrCreateInternalWakeKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(INTERNAL_WAKE_KEY_ALIAS)) {
            Key stored = store.getKey(INTERNAL_WAKE_KEY_ALIAS, null);
            if (stored instanceof SecretKey) return (SecretKey) stored;
            throw new java.security.KeyStoreException("Internal wake authentication key is unavailable.");
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(
            INTERNAL_WAKE_KEY_ALIAS,
            KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
        )
            .setDigests(KeyProperties.DIGEST_SHA256)
            .build());
        return generator.generateKey();
    }

    private static String buildInternalWakeMaterial(Intent intent, long timestamp) {
        StringBuilder value = new StringBuilder(512);
        appendWakeAuthField(value, intent.getAction());
        appendWakeAuthField(value, intent.getStringExtra(EXTRA_PENDING_VOICE_COMMAND));
        appendWakeAuthField(value, intent.getStringExtra(EXTRA_WAKE_REMAINDER));
        appendWakeAuthField(value, intent.getStringExtra(SearchManager.QUERY));
        appendWakeAuthField(value, intent.getStringExtra(Intent.EXTRA_TEXT));
        appendWakeAuthField(value, intent.getStringExtra(EXTRA_ASSISTANT_TRIGGER));
        appendWakeAuthField(value, Long.toString(intent.getLongExtra(EXTRA_WAKE_SESSION_ID, 0L)));
        appendWakeAuthField(value, Boolean.toString(intent.getBooleanExtra(EXTRA_LOCK_SCREEN_WAKE, false)));
        appendWakeAuthField(value, Boolean.toString(intent.getBooleanExtra(EXTRA_WAKE_WORD_DETECTED, false)));
        appendWakeAuthField(value, Boolean.toString(intent.getBooleanExtra(EXTRA_SKIP_AUTO_LISTEN, false)));
        appendWakeAuthField(value, Long.toString(timestamp));
        return value.toString();
    }

    private static void appendWakeAuthField(StringBuilder target, String field) {
        if (field == null) {
            target.append("-1:");
            return;
        }
        target.append(field.length()).append(':').append(field);
    }

    private static boolean hasExternalCommandText(Intent intent) {
        if (intent == null) return false;
        String[] values = new String[] {
            intent.getStringExtra(EXTRA_PENDING_VOICE_COMMAND),
            intent.getStringExtra(EXTRA_WAKE_REMAINDER),
            intent.getStringExtra(SearchManager.QUERY),
            intent.getStringExtra(Intent.EXTRA_TEXT)
        };
        for (String value : values) {
            if (value != null && !value.trim().isEmpty()) return true;
        }
        return false;
    }

    private void handleWakeIntent(Intent intent) {
        try {
            String action = intent != null ? intent.getAction() : null;
            boolean isSystemAssistAction = Intent.ACTION_ASSIST.equals(action)
                || Intent.ACTION_VOICE_COMMAND.equals(action);
            boolean trustedInternalWake = isAuthorizedInternalWakeIntent(intent);
            if (isSystemAssistAction && !trustedInternalWake && !isDefaultAssistantForSystemIntent()) {
                android.util.Log.w("ViLuongMainActivity", "REJECTED_UNAUTHORIZED_ASSIST_ENTRY: app is not the selected Android assistant");
                return;
            }
            if (hasExternalCommandText(intent) && !trustedInternalWake) {
                // Do not pass caller-controlled text into the assistant/AI command pipeline.
                intent.removeExtra(EXTRA_PENDING_VOICE_COMMAND);
                intent.removeExtra(EXTRA_WAKE_REMAINDER);
                intent.removeExtra(SearchManager.QUERY);
                intent.removeExtra(Intent.EXTRA_TEXT);
                android.util.Log.w("ViLuongMainActivity", "REJECTED_UNTRUSTED_VOICE_INTENT: command text ignored");
            }
            if (trustedInternalWake) {
                // One-shot: a delivered internal command cannot be replayed via the same Intent.
                intent.removeExtra(EXTRA_INTERNAL_WAKE_TIMESTAMP);
                intent.removeExtra(EXTRA_INTERNAL_WAKE_SIGNATURE);
            }
            boolean hasLockWakeExtra = trustedInternalWake
                && intent != null
                && intent.getBooleanExtra(EXTRA_LOCK_SCREEN_WAKE, false);
            boolean isLocked = isKeyguardCurrentlyLocked();

            if (hasLockWakeExtra || isSystemAssistAction) {
                String triggerSource = trustedInternalWake
                    ? intent.getStringExtra(EXTRA_ASSISTANT_TRIGGER)
                    : null;
                if (triggerSource == null || triggerSource.trim().isEmpty()) {
                    if (Intent.ACTION_ASSIST.equals(action)) {
                        triggerSource = "system_assist";
                    } else if (Intent.ACTION_VOICE_COMMAND.equals(action)) {
                        triggerSource = "voice_command";
                    } else {
                        triggerSource = "wake_word";
                    }
                }

                if (isLocked && (!AiForegroundService.assistantMasterEnabled || !AiForegroundService.lockScreenAssistantEnabled)) {
                    setLockScreenOverlayActive(false);
                    ViLuongBridgePlugin.emitLockScreenWakeEvent(true, false, "", triggerSource);
                    return;
                }

                String pendingVoiceCmd = trustedInternalWake
                    ? intent.getStringExtra(EXTRA_PENDING_VOICE_COMMAND)
                    : null;
                long wakeSessionId = trustedInternalWake
                    ? intent.getLongExtra(EXTRA_WAKE_SESSION_ID, 0L)
                    : 0L;
                AudioCoordinator existingCoordinator = AudioCoordinator.getExistingInstance();
                boolean backgroundBubbleOwnsMic = existingCoordinator != null
                    && existingCoordinator.isBackgroundBubbleMicOwned();
                boolean skipAutoListen = intent.getBooleanExtra(EXTRA_SKIP_AUTO_LISTEN, false)
                    || backgroundBubbleOwnsMic;

                setLockScreenOverlayActive(isLocked);

                if (pendingVoiceCmd != null && !pendingVoiceCmd.trim().isEmpty()) {
                    ViLuongBridgePlugin.emitDeviceLockStateChanged(isLocked);
                    ViLuongBridgePlugin.emitNativeVoiceCommand(
                        wakeSessionId,
                        pendingVoiceCmd.trim(),
                        isLocked,
                        triggerSource
                    );
                    return;
                }

                // Only a Keystore-authenticated in-app/system-service intent may
                // auto-start microphone listening. An exported ACTION_ASSIST launch
                // without our signature may show the app, but cannot wake the mic.
                boolean wakeDetected = trustedInternalWake && !skipAutoListen && (
                    isSystemAssistAction
                        || intent.getBooleanExtra(EXTRA_WAKE_WORD_DETECTED, false)
                );
                String wakeRemainder = trustedInternalWake
                    ? intent.getStringExtra(EXTRA_WAKE_REMAINDER)
                    : null;
                if (trustedInternalWake && (wakeRemainder == null || wakeRemainder.trim().isEmpty())) {
                    wakeRemainder = intent.getStringExtra(SearchManager.QUERY);
                }
                if (trustedInternalWake && (wakeRemainder == null || wakeRemainder.trim().isEmpty())) {
                    wakeRemainder = intent.getStringExtra(Intent.EXTRA_TEXT);
                }

                ViLuongBridgePlugin.emitLockScreenWakeEvent(isLocked, wakeDetected, wakeRemainder, triggerSource);
                if ("quick_tile_enable_bg".equals(triggerSource) || "quick_tile_need_mic".equals(triggerSource)) {
                    QuickAssistantTileService.requestTileSync(this);
                    ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, triggerSource);
                }
            } else {
                setLockScreenOverlayActive(false);
                ViLuongBridgePlugin.emitDeviceLockStateChanged(isLocked);
            }
        } catch (Exception ignored) {
        }
    }

    /**
     * Regular launcher startup must not initialize microphone/KWS/TTS before
     * React has drawn and completed its first readiness pass. VoiceInteraction,
     * widget and boot entry points keep their independent native paths.
     */
    private void startForegroundServiceOnlyIfMicGranted() {
        try {
            if (isFinishing() || isDestroyed() || !activityResumed) return;
            if (!startupConfigReady || !webUiReady) return;

            // The lock-screen switch controls lock-screen UI only, not background wake listening.
            boolean assistantNeedsService = AiForegroundService.isBackgroundAssistantToggleActive();
            boolean notificationReaderNeedsService = NotificationReaderService.isReaderEnabled(getApplicationContext())
                && NotificationReaderService.isNotificationAccessGranted(getApplicationContext());
            boolean needService = assistantNeedsService || notificationReaderNeedsService;
            if (!needService) {
                QuickAssistantTileService.requestTileSync(this);
                ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, "activity_resume");
                return;
            }
            boolean hasMic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (!hasMic && !NotificationReaderService.isNotificationAccessGranted(this)) {
                QuickAssistantTileService.requestTileSync(this);
                ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, "activity_resume");
                return;
            }
            long now = android.os.SystemClock.elapsedRealtime();
            if (now - lastServiceStartRequestAtMs < 4000L) return;
            lastServiceStartRequestAtMs = now;
            Intent serviceIntent = new Intent(this, AiForegroundService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent);
            } else {
                startService(serviceIntent);
            }
            QuickAssistantTileService.requestTileSync(this);
            ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, "activity_resume");
        } catch (Throwable error) {
            android.util.Log.w("ViLuongMainActivity", "Deferred foreground-service startup skipped", error);
        }
    }

    /**
     * Called by React only after appReady. Heavy native configuration/Firebase work
     * is not even scheduled before this handshake.
     */
    public void onWebUiReady() {
        // If Android launched this Activity from Gallery/Files, hand the URI to
        // the same React/Media3 player after its WebView bridge becomes available.
        ViLuongBridgePlugin.storePendingLocalVideo(this, getIntent());
        runOnUiThread(() -> {
            webUiReady = true;
            startDeferredStartupInitialization();
        });
    }

    private void startDeferredStartupInitialization() {
        if (!webUiReady || startupInitStarted || isFinishing() || isDestroyed()) return;
        startupInitStarted = true;
        Thread startupThread = new Thread(() -> {
            Context appContext = getApplicationContext();
            try {
                AiForegroundService.loadConfig(appContext);
            } catch (Throwable error) {
                android.util.Log.w("ViLuongMainActivity", "Deferred service config load failed", error);
            }
            boolean firebaseReady = ensureFirebaseInitializedSafely();
            uiHandler.post(() -> {
                if (isFinishing() || isDestroyed()) return;
                startupConfigReady = true;
                android.util.Log.i("ViLuongMainActivity",
                    "Post-UI deferred FirebaseApp initialized: " + firebaseReady
                        + " (package=" + getPackageName() + ")");
                if (activityResumed) {
                    uiHandler.removeCallbacks(pendingStartServiceRunnable);
                    uiHandler.postDelayed(pendingStartServiceRunnable, 450L);
                }
                Intent pending = deferredWakeIntent != null ? deferredWakeIntent : getIntent();
                deferredWakeIntent = null;
                handleWakeIntent(pending);
            });
        }, "VL-DeferredStartupInit");
        startupThread.setDaemon(true);
        try {
            startupThread.start();
        } catch (Throwable error) {
            android.util.Log.e("ViLuongMainActivity", "Could not start deferred native initialization", error);
            startupInitStarted = false;
        }
    }

    private void registerOptionalPluginByName(String className) {
        try {
            Class<?> cls = Class.forName(className);
            registerPlugin(cls.asSubclass(Plugin.class));
            android.util.Log.i("ViLuongMainActivity", "Registered optional Capacitor plugin: " + className);
        } catch (Throwable error) {
            android.util.Log.e(
                "ViLuongMainActivity",
                "Could not register optional Capacitor plugin: " + className,
                error
            );
        }
    }

    private boolean ensureFirebaseInitializedSafely() {
        try {
            Context appContext = getApplicationContext();
            if (appContext == null) return false;
            Class<?> firebaseAppCls = Class.forName("com.google.firebase.FirebaseApp");
            Object apps = firebaseAppCls.getMethod("getApps", android.content.Context.class).invoke(null, appContext);
            if (apps instanceof java.util.List && !((java.util.List<?>) apps).isEmpty()) {
                return true;
            }
            Object initialized = firebaseAppCls
                .getMethod("initializeApp", android.content.Context.class)
                .invoke(null, appContext);
            if (initialized != null) {
                return true;
            }
            SharedPreferences capPrefs = appContext.getSharedPreferences("CapacitorStorage", MODE_PRIVATE);
            String rawWebCfg = capPrefs.getString("vl_firebase_web_config_v1", null);
            String apiKey = "";
            String appId = "";
            String projectId = "";
            if (rawWebCfg != null && !rawWebCfg.trim().isEmpty()) {
                try {
                    org.json.JSONObject obj = new org.json.JSONObject(rawWebCfg);
                    apiKey = obj.optString("apiKey", "").trim();
                    appId = obj.optString("appId", "").trim();
                    projectId = obj.optString("projectId", "").trim();
                } catch (Exception ignored) {
                }
            }
            if (apiKey.isEmpty()) apiKey = appContext.getString(R.string.vl_fallback_firebase_api_key);
            if (appId.isEmpty()) appId = appContext.getString(R.string.vl_fallback_firebase_app_id);
            if (projectId.isEmpty()) projectId = appContext.getString(R.string.vl_fallback_firebase_project_id);
            if (!apiKey.isEmpty() && !appId.isEmpty() && !projectId.isEmpty()) {
                Class<?> builderCls = Class.forName("com.google.firebase.FirebaseOptions$Builder");
                Object builder = builderCls.getDeclaredConstructor().newInstance();
                builderCls.getMethod("setApiKey", String.class).invoke(builder, apiKey);
                builderCls.getMethod("setApplicationId", String.class).invoke(builder, appId);
                builderCls.getMethod("setProjectId", String.class).invoke(builder, projectId);
                Object opts = builderCls.getMethod("build").invoke(builder);
                Class<?> optsCls = Class.forName("com.google.firebase.FirebaseOptions");
                Object optInit = firebaseAppCls
                    .getMethod("initializeApp", android.content.Context.class, optsCls)
                    .invoke(null, appContext, opts);
                return optInit != null;
            }
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Capacitor requires native plugins to be registered before BridgeActivity creates the bridge.
        // Keep this registration lightweight; Firebase and persisted service configuration are deferred.
        try {
            registerPlugin(ViLuongBridgePlugin.class);
            registerPlugin(NativeDataMigrationPlugin.class);
            registerPlugin(NativeDatabaseBackupPlugin.class);
            registerPlugin(NativeGoogleDrivePlugin.class);
            registerOptionalPluginByName("com.capacitorjs.plugins.filesystem.FilesystemPlugin");
            registerOptionalPluginByName("io.capawesome.capacitorjs.plugins.firebase.authentication.FirebaseAuthenticationPlugin");
        } catch (Throwable error) {
            android.util.Log.w("ViLuongMainActivity", "Plugin registration warning", error);
        }

        // Capture any pre-existing native DB before BridgeActivity can initialize Room.
        NativeDatabaseBackupPlugin.captureBeforeRoomOpen(this);

        // Move raw notification text out of the mixed, backup-eligible reader settings file
        // before the WebView/Bridge starts. Failure keeps the legacy data intact for retry.
        NotificationReaderService.migrateLegacyRecentNotificationPrefs(getApplicationContext());

        super.onCreate(savedInstanceState);
        installBrowserBackConfirmation();
        try {
            EmbeddedBrowserManager.getInstance().restoreNativeShellTabStatesFromBundle(savedInstanceState);
        } catch (Throwable error) {
            android.util.Log.w("ViLuongMainActivity", "Could not restore Native Shell tab state", error);
        }

        embeddedBrowserFileChooserLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                ValueCallback<Uri[]> callback = pendingEmbeddedBrowserFileChooser;
                pendingEmbeddedBrowserFileChooser = null;
                if (callback == null) return;
                Uri[] selected = result.getResultCode() == android.app.Activity.RESULT_OK
                    ? WebChromeClient.FileChooserParams.parseResult(result.getResultCode(), result.getData())
                    : null;
                try { callback.onReceiveValue(selected); } catch (Throwable ignored) { }
            }
        );

        embeddedBrowserPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            result -> {
                Consumer<Boolean> callback = pendingEmbeddedBrowserPermissionCallback;
                pendingEmbeddedBrowserPermissionCallback = null;
                boolean granted = result != null && !result.isEmpty();
                if (granted) {
                    for (Boolean value : result.values()) {
                        if (!Boolean.TRUE.equals(value)) { granted = false; break; }
                    }
                }
                if (callback != null) {
                    try { callback.accept(granted); } catch (Throwable ignored) { }
                }
            }
        );

        try {
            setVolumeControlStream(AudioManager.STREAM_MUSIC);
        } catch (Throwable error) {
            android.util.Log.w("ViLuongMainActivity", "Could not route hardware volume keys to STREAM_MUSIC", error);
        }
        try {
            configurePreferredRefreshRate();
            configureRealSystemBars();
        } catch (Throwable error) {
            android.util.Log.w("ViLuongMainActivity", "Window setup warning", error);
        }

        // Heavy persisted configuration, Firebase reflection and service startup are
        // scheduled by startDeferredStartupInitialization() only after React appReady.
    }

    /**
     * Prefer a high refresh rate for gesture/transition smoothness without forcing
     * a display mode or resolution. Android/MagicOS may ignore this hint; in that
     * case the system-selected refresh rate remains in control.
     */
    private void configurePreferredRefreshRate() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        try {
            Window window = getWindow();
            if (window == null) return;
            android.view.Display display = getWindowManager().getDefaultDisplay();
            if (display == null) return;

            float maxSupported = 0f;
            android.view.Display.Mode[] modes = display.getSupportedModes();
            if (modes != null) {
                for (android.view.Display.Mode mode : modes) {
                    float rate = mode.getRefreshRate();
                    if (rate > maxSupported && rate <= 120.5f) {
                        maxSupported = rate;
                    }
                }
            }
            if (maxSupported <= 0f) {
                maxSupported = Math.min(120f, display.getRefreshRate());
            }

            WindowManager.LayoutParams attributes = window.getAttributes();
            attributes.preferredRefreshRate = maxSupported;
            window.setAttributes(attributes);
            android.util.Log.i(
                "ViLuongMainActivity",
                "Preferred refresh rate requested: " + maxSupported
                    + " Hz (system may apply its own MagicOS policy)"
            );
        } catch (Throwable error) {
            android.util.Log.w(
                "ViLuongMainActivity",
                "Could not request preferred refresh rate; using system default",
                error
            );
        }
    }

    @Override
    public void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        try {
            EmbeddedBrowserManager.getInstance().saveNativeShellTabStatesToBundle(outState);
        } catch (Throwable error) {
            android.util.Log.w("ViLuongMainActivity", "Could not save Native Shell tab state", error);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // MainActivity handles orientation changes itself (Manifest configChanges).
        // Re-dispatch insets after Android has resized the decor/WebView so CSS
        // receives the new top/side cutout geometry instead of stale portrait data.
        Runnable refreshViewportInsets = () -> {
            if (isFinishing() || isDestroyed() || isAnyVideoFullscreenActive()) return;
            View content = findViewById(android.R.id.content);
            if (content != null) ViewCompat.requestApplyInsets(content);
            WindowInsetsCompat latest = content != null
                ? ViewCompat.getRootWindowInsets(content)
                : null;
            if (latest != null) publishMagicCutoutMetrics(latest);
        };
        uiHandler.post(refreshViewportInsets);
        uiHandler.postDelayed(refreshViewportInsets, 180L);
        uiHandler.postDelayed(refreshViewportInsets, 420L);
    }

    @Override
    public void onResume() {
        super.onResume();
        activityResumed = true;
        // Publish foreground state immediately so a delayed YouTube PAUSED callback
        // cannot mistake a just-resumed Activity for a screen-off transition.
        ViLuongBridgePlugin.setAppInForeground(true);
        ViLuongBridgePlugin.onHostActivityResume();
        // Refresh the notification-reader tile after returning from system Settings.
        NotificationReaderTileService.requestTileSync(getApplicationContext());
        try {
            configurePreferredRefreshRate();
        } catch (Exception e) {
            android.util.Log.d("ViLuongMainActivity", "Refresh-rate preference unavailable: " + e.getMessage());
        }
        reapplySavedSystemBarAppearance();
        Runnable republishCutout = () -> {
            WindowInsetsCompat latest = lastWindowInsets;
            View content = findViewById(android.R.id.content);
            if (latest == null && content != null) latest = ViewCompat.getRootWindowInsets(content);
            publishMagicCutoutMetrics(latest);
        };
        // Re-apply after the WebView document has attached its JavaScript runtime.
        uiHandler.postDelayed(republishCutout, 420L);
        uiHandler.postDelayed(republishCutout, 1200L);
        uiHandler.postDelayed(republishCutout, 2400L);
        boolean lockedNow = isKeyguardCurrentlyLocked();
        if (!lockedNow) {
            setLockScreenOverlayActive(false);
        }
        ViLuongBridgePlugin.emitDeviceLockStateChanged(lockedNow);
        ViLuongBridgePlugin.emitPermissionsMayHaveChanged();
        if (!lockedNow) {
            // A YouTube command received while keyguard was active is resumed from this
            // foreground Activity, avoiding a background startActivity that OEMs may drop.
            uiHandler.postDelayed(() -> ViLuongBridgePlugin.launchPendingYouTubeMediaIfUnlocked(this), 300L);
        }
        AudioCoordinator existingCoordinator = AudioCoordinator.getExistingInstance();
        if (existingCoordinator != null) {
            existingCoordinator.setAppInForeground(true);
        }
        try {
            uiHandler.postDelayed(() -> {
                if (isFinishing() || isDestroyed()) return;
                try {
                    NotificationReaderService.ensureRebindIfPermitted(getApplicationContext());
                    NotificationReaderTileService.requestTileSync(getApplicationContext());
                } catch (Throwable error) {
                    android.util.Log.w("ViLuongMainActivity", "Deferred notification listener rebind skipped", error);
                }
            }, 900L);
            uiHandler.removeCallbacks(pendingStartServiceRunnable);
            if (startupConfigReady && webUiReady) {
                uiHandler.postDelayed(pendingStartServiceRunnable, 450L);
            }
        } catch (Exception ignored) {
        }
        // Keep the normal autoplay gesture gate closed unless a user-started
        // YouTube session is still active across the Activity transition.
        applyMainWebViewMediaGesturePolicy(
            ViLuongBridgePlugin.isMainWebViewMediaPlaybackActive());
        try {
            EmbeddedBrowserManager.getInstance().onActivityResume();
        } catch (Exception ignored) {
        }
    }

    private void applyMainWebViewMediaGesturePolicy(boolean allowBackgroundResume) {
        try {
            android.webkit.WebView appWebView =
                getBridge() != null ? getBridge().getWebView() : null;
            if (appWebView != null && appWebView.getSettings() != null) {
                appWebView.getSettings().setMediaPlaybackRequiresUserGesture(!allowBackgroundResume);
            }
        } catch (Throwable error) {
            android.util.Log.w("VLWebViewMedia",
                "Could not update main Capacitor WebView media gesture policy", error);
        }
    }

    @Override
    public void onPause() {
        activityResumed = false;
        uiHandler.removeCallbacks(pendingStartServiceRunnable);
        // Publish the native lifecycle transition before WebView/YouTube can emit
        // a transient PAUSED event. The JS media bridge uses this as the source
        // of truth instead of racing document.hidden during screen-off/Home.
        ViLuongBridgePlugin.setAppInForeground(false);
        // Mark the dedicated native YouTube WebView as backgrounded BEFORE
        // Activity.super.onPause() can deliver Chromium's transient PAUSED event.
        // Otherwise that callback can release the keep-alive lease before the
        // native player has recorded the Activity transition.
        ViLuongBridgePlugin.onHostActivityPause();
        super.onPause();

        // TabWeb's YouTube iframe runs in Capacitor's MAIN WebView, not the
        // separate WebView owned by EmbeddedBrowserManager. Reassert the resumed
        // state only for that same main WebView while its YouTube session is active;
        // never use the embedded-browser WebView as a substitute for the player.
        if (ViLuongBridgePlugin.isMainWebViewMediaPlaybackActive()
                && !isFinishing() && !isDestroyed()) {
            try {
                android.webkit.WebView appWebView =
                    getBridge() != null ? getBridge().getWebView() : null;
                if (appWebView != null) {
                    // The Play gesture occurred in the foreground. Permit only this
                    // active session to continue when Android suspends the Activity.
                    applyMainWebViewMediaGesturePolicy(true);
                    appWebView.onResume();
                    android.util.Log.i("VLWebViewMedia",
                        "Activity paused; active YouTube iframe keeps the main Capacitor WebView resumed");
                }
            } catch (Throwable error) {
                android.util.Log.w("VLWebViewMedia",
                    "Could not keep the main Capacitor WebView resumed for YouTube playback", error);
            }
        }

        // EmbeddedBrowserManager owns a different WebView used by the embedded browser surface.
        // Invoke it after super.onPause() so its keep-playing decision is applied
        // after Capacitor has delivered the Activity pause to Chromium.
        try {
            EmbeddedBrowserManager.getInstance().onActivityPause(isInPictureInPictureMode());
        } catch (Exception error) {
            android.util.Log.w("VLWebViewMedia", "Could not hand off Activity pause to browser lifecycle owner", error);
        }
        AudioCoordinator existingCoordinator = AudioCoordinator.getExistingInstance();
        if (existingCoordinator != null) {
            existingCoordinator.setAppInForeground(false);
        }
    }

    /** Launch Android's system document/photo picker for a website file input. */
    public boolean launchEmbeddedBrowserFileChooser(
        ValueCallback<Uri[]> callback,
        WebChromeClient.FileChooserParams params
    ) {
        if (callback == null) return false;
        try {
            if (embeddedBrowserFileChooserLauncher == null || isFinishing() || isDestroyed()) {
                callback.onReceiveValue(null);
                return false;
            }
            ValueCallback<Uri[]> previous = pendingEmbeddedBrowserFileChooser;
            pendingEmbeddedBrowserFileChooser = callback;
            if (previous != null) previous.onReceiveValue(null);
            Intent intent = params != null
                ? params.createIntent()
                : new Intent(Intent.ACTION_GET_CONTENT).setType("*/*");
            embeddedBrowserFileChooserLauncher.launch(intent);
            return true;
        } catch (Throwable error) {
            pendingEmbeddedBrowserFileChooser = null;
            try { callback.onReceiveValue(null); } catch (Throwable ignored) { }
            android.util.Log.w("ViLuongMainActivity", "Could not open website file picker", error);
            return false;
        }
    }

    /** Request only the camera/microphone permissions explicitly requested by an HTTPS page. */
    public void requestEmbeddedBrowserPermissions(String[] permissions, Consumer<Boolean> callback) {
        if (permissions == null || permissions.length == 0 || embeddedBrowserPermissionLauncher == null
            || isFinishing() || isDestroyed()) {
            if (callback != null) callback.accept(false);
            return;
        }
        try {
            boolean allGranted = true;
            for (String permission : permissions) {
                if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
                    allGranted = false;
                    break;
                }
            }
            if (allGranted) {
                if (callback != null) callback.accept(true);
                return;
            }
            Consumer<Boolean> previous = pendingEmbeddedBrowserPermissionCallback;
            pendingEmbeddedBrowserPermissionCallback = callback;
            if (previous != null) previous.accept(false);
            embeddedBrowserPermissionLauncher.launch(permissions);
        } catch (Throwable error) {
            pendingEmbeddedBrowserPermissionCallback = null;
            if (callback != null) callback.accept(false);
            android.util.Log.w("ViLuongMainActivity", "Could not request website permissions", error);
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        try {
            EmbeddedBrowserManager.getInstance().onTrimMemory(level);
        } catch (Throwable error) {
            android.util.Log.w("ViLuongMainActivity", "Embedded browser memory trim failed safely.", error);
        }
    }

    @Override
    public void onDestroy() {
        ValueCallback<Uri[]> pendingFileCallback = pendingEmbeddedBrowserFileChooser;
        pendingEmbeddedBrowserFileChooser = null;
        Consumer<Boolean> pendingPermissionCallback = pendingEmbeddedBrowserPermissionCallback;
        pendingEmbeddedBrowserPermissionCallback = null;
        if (pendingPermissionCallback != null) {
            try { pendingPermissionCallback.accept(false); } catch (Throwable ignored) { }
        }
        if (pendingFileCallback != null) {
            try { pendingFileCallback.onReceiveValue(null); } catch (Throwable ignored) { }
        }
        activityResumed = false;
        uiHandler.removeCallbacksAndMessages(null);
        AudioCoordinator existingCoordinator = AudioCoordinator.getExistingInstance();
        if (existingCoordinator != null) {
            existingCoordinator.onMainActivityDestroy();
        }
        try {
            EmbeddedBrowserManager.getInstance().destroy(this);
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        boolean handled = super.onKeyDown(keyCode, event);
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
            uiHandler.postDelayed(() -> {
                try { ViLuongBridgePlugin.emitSystemMediaVolumeChanged(this); }
                catch (Throwable error) {
                    android.util.Log.w("ViLuongMainActivity", "Không đọc được STREAM_MUSIC khi nhấn phím âm lượng.", error);
                }
            }, 120L);
        }
        return handled;
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        boolean handled = super.onKeyUp(keyCode, event);
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
            uiHandler.postDelayed(() -> {
                try { ViLuongBridgePlugin.emitSystemMediaVolumeChanged(this); }
                catch (Throwable error) {
                    android.util.Log.w("ViLuongMainActivity", "Không đọc được STREAM_MUSIC sau phím âm lượng.", error);
                }
            }, 120L);
        }
        return handled;
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            reapplySavedSystemBarAppearance();
            if (!isKeyguardCurrentlyLocked()) {
                // Some OEM lock-screen dismissals return focus without a fresh onResume.
                // Pending preference is cleared before launch, so this is safe alongside onResume.
                uiHandler.postDelayed(() -> ViLuongBridgePlugin.launchPendingYouTubeMediaIfUnlocked(this), 300L);
            }
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String action = intent != null ? intent.getAction() : null;
        if (Intent.ACTION_VIEW.equals(action) || Intent.ACTION_SEND.equals(action)
                || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ViLuongBridgePlugin.storePendingLocalVideo(this, intent);
            return;
        }
        if (startupConfigReady) {
            handleWakeIntent(intent);
        } else {
            deferredWakeIntent = intent;
        }
    }

    private void installBrowserBackConfirmation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                EmbeddedBrowserManager browser = EmbeddedBrowserManager.getInstance();
                try {
                    if (browser.exitFullscreenIfActive()) return;
                    if (browser.isBrowserSurfaceVisible()) {
                        new AlertDialog.Builder(MainActivity.this)
                            .setTitle("Đóng trình duyệt?")
                            .setMessage("Bạn có muốn đóng trình duyệt và quay lại tab Web không?")
                            .setNegativeButton("Ở lại", (dialog, which) -> dialog.dismiss())
                            .setPositiveButton("Đóng trình duyệt", (dialog, which) -> {
                                browser.hideForSystemBack(MainActivity.this);
                                try {
                                    android.webkit.WebView appWebView = getBridge() != null ? getBridge().getWebView() : null;
                                    if (appWebView != null) {
                                        appWebView.evaluateJavascript(
                                            "window.dispatchEvent(new CustomEvent('vl-native-web-close-request'));",
                                            null
                                        );
                                    }
                                } catch (Throwable dispatchError) {
                                    android.util.Log.w("ViLuongMainActivity", "Could not notify Web tab after browser close", dispatchError);
                                }
                            })
                            .setCancelable(true)
                            .show();
                        return;
                    }
                } catch (Throwable error) {
                    android.util.Log.w("ViLuongMainActivity", "Could not handle browser Back", error);
                }
                setEnabled(false);
                try {
                    getOnBackPressedDispatcher().onBackPressed();
                } finally {
                    setEnabled(true);
                }
            }
        });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        super.onBackPressed();
    }
}
