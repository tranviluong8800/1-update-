package com.viluong.ai.business;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.app.SearchManager;
import android.app.role.RoleManager;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.graphics.Color;
import android.content.ContentResolver;
import android.content.ContentProviderOperation;
import android.content.ContentValues;
import android.content.Context;
import android.content.ClipData;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.LauncherActivityInfo;
import android.content.pm.LauncherApps;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioManager;
import android.hardware.camera2.CameraManager;
import android.net.Uri;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiManager;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.UserHandle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.ContactsContract;
import android.provider.CalendarContract;
import android.provider.AlarmClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.provider.Telephony;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.speech.SpeechRecognizer;
import android.util.Base64;
import android.util.Log;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.View;
import android.view.TextureView;
import android.view.LayoutInflater;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.media3.ui.PlayerView;
import androidx.work.WorkInfo;
import androidx.work.WorkManager;

import com.google.common.util.concurrent.ListenableFuture;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.KeyStoreException;
import java.text.Normalizer;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "ViLuongBridge",
    permissions = {
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        ),
        @Permission(
            alias = "microphone",
            strings = {
                Manifest.permission.RECORD_AUDIO
            }
        ),
        @Permission(
            alias = "camera",
            strings = {
                Manifest.permission.CAMERA
            }
        ),
        @Permission(
            alias = "postNotifications",
            strings = {
                "android.permission.POST_NOTIFICATIONS"
            }
        ),
        @Permission(
            alias = "contactsSms",
            strings = {
                Manifest.permission.READ_CONTACTS
            }
        ),
        @Permission(
            alias = "contactsWrite",
            strings = {
                Manifest.permission.READ_CONTACTS,
                Manifest.permission.WRITE_CONTACTS
            }
        )
    }
)
public class ViLuongBridgePlugin extends Plugin {
    private static final String TAG = "ViLuongBridgePlugin";
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final String PENDING_MEDIA_PREFS = "vl_pending_media_unlock";
    private static final String PENDING_MEDIA_QUERY = "query";
    private static final String PENDING_MEDIA_VIDEO_ID = "video_id";
    private static final String PENDING_MEDIA_URL = "fallback_url";
    // Keep deferred playback useful after a short lock-screen delay without retaining
    // private search text indefinitely in app preferences.
    private static final long PENDING_MEDIA_TTL_MS = 24L * 60L * 60L * 1000L;
    private static final ExecutorService BT_PRINT_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean offlineKwsTestStopRequested = new AtomicBoolean(false);
    private static final ExecutorService BG_IO_EXECUTOR = Executors.newFixedThreadPool(2);
    private static volatile ViLuongBridgePlugin activeInstance;
    // Preserve Android media-button commands received while Capacitor's WebView bridge is absent.
    private static final ConcurrentLinkedQueue<JSObject> pendingMediaSessionActions = new ConcurrentLinkedQueue<>();
    private static final int MAX_PENDING_MEDIA_ACTIONS = 32;
    private static volatile boolean appInForeground = false;
    // True only while the YouTube iframe in Capacitor's MAIN WebView is meant to keep playing.
    private static volatile boolean mainWebViewMediaPlaybackActive = false;
    private static volatile Boolean pendingLockScreenWake = null;
    private static volatile boolean pendingLockScreenWakeDetected = false;
    private static volatile String pendingLockScreenRemainder = null;
    private static volatile String pendingLockScreenTrigger = null;
    private static volatile long pendingVoiceSessionId = 0L;
    private static volatile String pendingVoiceCommand = null;
    private static volatile boolean pendingVoiceLocked = false;
    private static volatile String pendingVoiceTrigger = null;
    private static final String PAYMENT_ALERT_ACTION_PREFS = "vl_payment_alert_action_queue";
    private static final String KEY_PENDING_PAYMENT_ALERT_ACTION = "pending_action_json";
    private final AtomicLong speechSessionSeq = new AtomicLong(0L);
    private volatile boolean isSpeechActive = false;

    // Native music and direct video are separate MediaSessionService/ExoPlayer owners.
    // The XML-configured PlayerView attaches only to NativeVideoPlaybackService.
    private static final int VIDEO_SURFACE_NONE = 0;
    private static final int VIDEO_SURFACE_MEDIA3 = 1;
    private static final int VIDEO_SURFACE_YOUTUBE = 2;
    private FrameLayout nativeVideoSurfaceHost;
    private PlayerView nativeVideoSurfaceView;
    private MediaController nativeVideoSurfaceController;
    private ListenableFuture<MediaController> nativeVideoSurfaceControllerFuture;
    // A single owner and monotonic request generation prevent two native video
    // overlays from becoming visible together or an old layout callback
    // restoring a surface after its player has already been replaced.
    private volatile int nativeVideoSurfaceOwner = VIDEO_SURFACE_NONE;
    // Bounds updates and actual player-owner changes are sequenced separately:
    // resizing the same player must not invalidate its still-pending start call.
    // Layout requests and player ownership have separate monotonic versions.
    // A resize must never invalidate a pending start/stop request.
    private volatile long nativeVideoSurfaceLayoutGeneration = -1L;
    private volatile long nativeVideoSurfaceOwnerGeneration = -1L;
    private volatile double nativeYouTubeBoundsX = 0.0;
    private volatile double nativeYouTubeBoundsY = 0.0;
    private volatile double nativeYouTubeBoundsWidth = 0.0;
    private volatile double nativeYouTubeBoundsHeight = 0.0;
    private volatile double nativeYouTubeBoundsPixelRatio = 1.0;
    private volatile boolean nativeYouTubeBoundsVisible = false;
    private volatile double nativeMedia3BoundsX = 0.0;
    private volatile double nativeMedia3BoundsY = 0.0;
    private volatile double nativeMedia3BoundsWidth = 0.0;
    private volatile double nativeMedia3BoundsHeight = 0.0;
    private volatile double nativeMedia3BoundsPixelRatio = 1.0;
    private volatile boolean nativeMedia3BoundsVisible = false;

    /** Layout updates are never allowed to claim, release, or stop a player owner. */
    private boolean acceptNativeVideoSurfaceRequest(long generation, int requestedOwner, boolean visible) {
        if (generation >= 0L) {
            if (generation < nativeVideoSurfaceLayoutGeneration) return false;
            if (generation > nativeVideoSurfaceLayoutGeneration) nativeVideoSurfaceLayoutGeneration = generation;
        }
        return true;
    }

    private void stopNativeYouTubeSurfaceForMedia3() {
        NativeYouTubePlayerManager youtube = nativeYouTubePlayerManager;
        nativeYouTubePlayerManager = null;
        if (youtube != null) youtube.stop();
        nativeYouTubeBoundsVisible = false;
        nativeYouTubeBoundsWidth = 0.0;
        nativeYouTubeBoundsHeight = 0.0;
        if (nativeVideoSurfaceOwner == VIDEO_SURFACE_YOUTUBE) {
            nativeVideoSurfaceOwner = VIDEO_SURFACE_NONE;
        }
    }

    public static void setAppInForeground(boolean foreground) {
        appInForeground = foreground;
    }

    public static boolean isMainWebViewMediaPlaybackActive() {
        return mainWebViewMediaPlaybackActive;
    }

    /** Forward Activity lifecycle only to the separate native YouTube WebView owner. */
    public static void onHostActivityPause() {
        ViLuongBridgePlugin inst = activeInstance;
        if (inst == null) return;
        NativeYouTubePlayerManager manager = inst.nativeYouTubePlayerManager;
        if (manager != null) manager.onActivityPause();
    }

    public static void onHostActivityResume() {
        ViLuongBridgePlugin inst = activeInstance;
        if (inst == null) return;
        NativeYouTubePlayerManager manager = inst.nativeYouTubePlayerManager;
        if (manager != null) manager.onActivityResume();
    }

    /**
     * A user-started YouTube session may be resumed by Chromium after Android
     * backgrounds the Activity. Restore the normal autoplay gesture gate when
     * that session is explicitly paused or ended.
     */
    private void applyMainWebViewMediaGesturePolicy(
            boolean allowBackgroundResume,
            java.util.function.Consumer<Boolean> onApplied) {
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            if (onApplied != null) onApplied.accept(false);
            return;
        }
        Runnable apply = () -> {
            boolean applied = false;
            try {
                android.webkit.WebView mainWebView =
                    getBridge() != null ? getBridge().getWebView() : null;
                if (mainWebView != null && mainWebView.getSettings() != null) {
                    mainWebView.getSettings().setMediaPlaybackRequiresUserGesture(!allowBackgroundResume);
                    applied = true;
                    Log.i("VLWebViewMedia", "Main WebView media gesture gate "
                        + (allowBackgroundResume ? "opened for user-started background playback" : "restored after pause"));
                } else {
                    Log.w("VLWebViewMedia", "Main WebView unavailable while applying media gesture policy");
                }
            } catch (Throwable error) {
                Log.w("VLWebViewMedia", "Could not update main WebView media gesture policy", error);
            } finally {
                // The JS Play request waits for this callback; it must never race
                // ahead of WebView's actual mediaPlaybackRequiresUserGesture setting.
                if (onApplied != null) onApplied.accept(applied);
            }
        };
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) apply.run();
        else activity.runOnUiThread(apply);
    }

    private static ViLuongBridgePlugin getLiveBridgeInstance() {
        ViLuongBridgePlugin inst = activeInstance;
        if (inst == null) return null;
        try {
            if (inst.getBridge() == null || inst.getBridge().getWebView() == null) {
                return null;
            }
            Activity act = inst.getActivity();
            if (act != null && act.isDestroyed()) {
                return null;
            }
            return inst;
        } catch (Throwable ignored) {
            return null;
        }
    }

    public static boolean isWebViewBridgeAlive() {
        return getLiveBridgeInstance() != null;
    }

    public static boolean isAppInForeground() {
        return appInForeground && getLiveBridgeInstance() != null;
    }
    private static final String LOCAL_VIDEO_PREFS = "vl_pending_local_video";
    private static final String LOCAL_VIDEO_URI = "uri";
    private static final String LOCAL_VIDEO_TITLE = "title";
    private static final String LOCAL_VIDEO_MIME = "mimeType";

    /** Persist an Android Gallery/Files URI until the Web player can consume it. */
    public static void storePendingLocalVideo(Context context, Intent incoming) {
        if (context == null || incoming == null) return;
        String action = incoming.getAction();
        if (!Intent.ACTION_VIEW.equals(action) && !Intent.ACTION_SEND.equals(action)
                && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        Uri uri = incoming.getData();
        if (uri == null && (Intent.ACTION_SEND.equals(action)
                || Intent.ACTION_SEND_MULTIPLE.equals(action))) {
            try {
                if (Build.VERSION.SDK_INT >= 33) {
                    if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                        ArrayList<Uri> streams = incoming.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class);
                        if (streams != null && !streams.isEmpty()) uri = streams.get(0);
                    } else {
                        uri = incoming.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
                    }
                } else {
                    //noinspection deprecation
                    if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                        ArrayList<Uri> streams = incoming.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                        if (streams != null && !streams.isEmpty()) uri = streams.get(0);
                    } else {
                        //noinspection deprecation
                        uri = (Uri) incoming.getParcelableExtra(Intent.EXTRA_STREAM);
                    }
                }
            } catch (Throwable error) {
                Log.w(TAG, "Could not extract a pending local video stream URI", error);
            }
        }
        if (uri == null && incoming.getClipData() != null && incoming.getClipData().getItemCount() > 0) {
            uri = incoming.getClipData().getItemAt(0).getUri();
        }
        if (uri == null) return;
        String scheme = uri.getScheme();
        if (!("content".equalsIgnoreCase(scheme) || "file".equalsIgnoreCase(scheme))) return;
        int grantFlags = incoming.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
        if ((incoming.getFlags() & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0
                && grantFlags != 0 && "content".equalsIgnoreCase(scheme)) {
            try { context.getContentResolver().takePersistableUriPermission(uri, grantFlags); }
            catch (Throwable ignored) { }
        }
        String mime = incoming.getType();
        if (mime == null || mime.trim().isEmpty()) {
            try { mime = context.getContentResolver().getType(uri); } catch (Throwable ignored) { }
        }
        String title = uri.getLastPathSegment();
        if (title == null || title.trim().isEmpty()) title = "Video từ bộ nhớ máy";
        SharedPreferences prefs = context.getSharedPreferences(LOCAL_VIDEO_PREFS, Context.MODE_PRIVATE);
        prefs.edit().putString(LOCAL_VIDEO_URI, uri.toString())
                .putString(LOCAL_VIDEO_TITLE, title)
                .putString(LOCAL_VIDEO_MIME, mime == null ? "video/*" : mime)
                .apply();
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            JSObject data = new JSObject();
            data.put("uri", uri.toString());
            data.put("title", title);
            data.put("mimeType", mime == null ? "video/*" : mime);
            try { inst.notifyListeners("incomingLocalVideo", data, true); }
            catch (Throwable error) { Log.w(TAG, "Could not publish incoming local video", error); }
        }
    }


    @Override
    public void load() {
        super.load();
        // Allow HTML5/YouTube iframe media playback to start from the app's
        // explicit playback command instead of being blocked by WebView's
        // default extra gesture gate. User controls and app audio arbitration
        // still govern when playback is requested.
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null && webView.getSettings() != null) {
                webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
            }
        } catch (Throwable error) {
            Log.w(TAG, "Could not configure WebView media playback gesture policy", error);
        }
        activeInstance = this;
        AiForegroundService.loadConfig(getContext());
        flushPendingMediaSessionActions();
        flushPendingMachinePaymentAlertAction();
        if (pendingVoiceCommand != null && !pendingVoiceCommand.trim().isEmpty()) {
            long sid = pendingVoiceSessionId;
            String cmd = pendingVoiceCommand;
            boolean locked = pendingVoiceLocked;
            String trig = pendingVoiceTrigger;
            pendingVoiceSessionId = 0L;
            pendingVoiceCommand = null;
            pendingVoiceLocked = false;
            pendingVoiceTrigger = null;
            emitNativeVoiceCommand(sid, cmd, locked, trig);
        }
        if (pendingLockScreenWake != null) {
            boolean locked = pendingLockScreenWake;
            boolean wakeDetected = pendingLockScreenWakeDetected;
            String rem = pendingLockScreenRemainder;
            String trig = pendingLockScreenTrigger;
            pendingLockScreenWake = null;
            pendingLockScreenWakeDetected = false;
            pendingLockScreenRemainder = null;
            pendingLockScreenTrigger = null;
            emitLockScreenWakeEvent(locked, wakeDetected, rem, trig);
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        try {
            // Reconcile the in-app volume slider with STREAM_MUSIC after returning
            // from another app or changing volume while Vĩ Lương was backgrounded.
            emitSystemMediaVolumeChanged(getContext());
            QuickAssistantTileService.requestTileSync(getContext());
            NotificationReaderTileService.requestTileSync(getContext());
            AiForegroundService.reconcileBackgroundService(getContext(), "plugin_resume");
            emitAssistantBackgroundStateChanged(getContext(), "plugin_resume");
            emitQuickSettingsFeatureStateChanged(getContext(), "plugin_resume");
            flushPendingMachinePaymentAlertAction();
        } catch (Throwable ignored) {
        }
    }

    @Override
    protected void handleOnDestroy() {
        releaseNativeVideoSurface();
        if (activeInstance == this) {
            activeInstance = null;
            appInForeground = false;
        }
        super.handleOnDestroy();
    }

    public static void emitNotificationEvent(String pkg, String appName, String sender, String message) {
        emitNotificationEvent("", 0, System.currentTimeMillis(), pkg, appName, sender, message, "", false);
    }

    public static void emitNotificationEvent(
        String uniqueKey,
        int notifId,
        long postTime,
        String pkg,
        String appName,
        String sender,
        String message,
        String logLine,
        boolean spokenByNative
    ) {
        emitNotificationEvent(uniqueKey, notifId, postTime, pkg, appName, sender, message, logLine, spokenByNative, "0");
    }

    public static void emitNotificationEvent(
        String uniqueKey,
        int notifId,
        long postTime,
        String pkg,
        String appName,
        String sender,
        String message,
        String logLine,
        boolean spokenByNative,
        String profileId
    ) {
        emitNotificationEvent(uniqueKey, notifId, postTime, pkg, appName, sender,
                message, logLine, spokenByNative, profileId, false);
    }

    public static void emitNotificationEvent(
        String uniqueKey,
        int notifId,
        long postTime,
        String pkg,
        String appName,
        String sender,
        String message,
        String logLine,
        boolean spokenByNative,
        String profileId,
        boolean assistantWorkOverlayShown
    ) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                JSObject data = new JSObject();
                data.put("uniqueKey", uniqueKey);
                data.put("notifId", notifId);
                data.put("postTime", postTime);
                data.put("profileId", profileId != null ? profileId : "0");
                data.put("packageName", pkg);
                data.put("appName", appName);
                data.put("sender", sender);
                data.put("message", message);
                data.put("logLine", logLine);
                data.put("spokenByNative", spokenByNative);
                data.put("assistantWorkOverlayShown", assistantWorkOverlayShown);
                inst.notifyListeners("nativeNotification", data, true);
            } catch (Throwable ignored) {
            }
        }
    }

    public static boolean emitNativeVoiceCommand(
        long sessionId,
        String text,
        boolean isLocked,
        String triggerSource
    ) {
        if (text == null || text.trim().isEmpty()) return false;
        String clean = text.trim();
        String trig = (triggerSource != null && !triggerSource.trim().isEmpty()) ? triggerSource.trim() : "floating_bubble";
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null && !isLocked && !"native_shell".equals(trig)) {
            try {
                String uid = inst.getBrowserStorageUid();
                Activity activity = inst.getActivity();
                boolean nativeCandidate = uid != null && !uid.trim().isEmpty()
                    && !"device_local".equals(uid)
                    && activity != null && !activity.isFinishing() && !activity.isDestroyed()
                    && (NativeOfflineMathSolver.solve(clean) != null
                        || NativeMachineCatalog.answer(clean) != null
                        || NativeAssistantQueryMatcher.classify(clean) != null
                        || NativeAssistantQueryMatcher.isKnowledgeQuestion(clean));
                if (nativeCandidate) {
                    // Keep the existing wake-session acknowledgement and bubble UI alive,
                    // but tell the Web assistant not to execute this command a second time.
                    boolean uiNotified = dispatchNativeVoiceCommandToWeb(
                        sessionId, clean, isLocked, trig, true
                    );
                    if (uiNotified) {
                        boolean accepted = NativeAssistantLocalQueryEngine.tryHandle(
                            activity.getApplicationContext(), uid.trim(), clean, reply -> {
                                boolean published = reply != null && !reply.trim().isEmpty()
                                    && emitNativeAssistantLocalReply(clean, reply, sessionId);
                                if (!published) {
                                    dispatchNativeVoiceCommandToWeb(sessionId, clean, isLocked, trig, false);
                                }
                                return kotlin.Unit.INSTANCE;
                            }
                        );
                        if (accepted) return true;
                    }
                }
            } catch (Throwable error) {
                Log.w(TAG, "Native assistant routing failed; preserving the existing Web assistant route", error);
            }
        }
        return dispatchNativeVoiceCommandToWeb(sessionId, clean, isLocked, trig);
    }

    private static boolean dispatchNativeVoiceCommandToWeb(
        long sessionId,
        String clean,
        boolean isLocked,
        String trig
    ) {
        return dispatchNativeVoiceCommandToWeb(sessionId, clean, isLocked, trig, false);
    }

    private static boolean dispatchNativeVoiceCommandToWeb(
        long sessionId,
        String clean,
        boolean isLocked,
        String trig,
        boolean nativeProcessing
    ) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                JSObject data = new JSObject();
                data.put("sessionId", sessionId);
                data.put("text", clean);
                data.put("isLocked", isLocked);
                data.put("trigger", trig);
                data.put("nativeProcessing", nativeProcessing);
                inst.notifyListeners("nativeVoiceCommand", data, true);
                return true;
            } catch (Throwable ignored) {
            }
        }
        pendingVoiceSessionId = sessionId;
        pendingVoiceCommand = clean;
        pendingVoiceLocked = isLocked;
        pendingVoiceTrigger = trig;
        return false;
    }

    /** Publishes a read-only answer produced by the Native Room assistant engine. */
    public static boolean emitNativeAssistantLocalReply(String userText, String replyText) {
        return emitNativeAssistantLocalReply(userText, replyText, 0L);
    }

    public static boolean emitNativeAssistantLocalReply(String userText, String replyText, long sessionId) {
        if (userText == null || userText.trim().isEmpty() || replyText == null || replyText.trim().isEmpty()) return false;
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst == null) return false;
        try {
            JSObject data = new JSObject();
            data.put("userText", userText.trim());
            data.put("replyText", replyText.trim());
            data.put("source", "native_assistant");
            data.put("sessionId", sessionId);
            inst.notifyListeners("nativeAssistantLocalReply", data, true);
            return true;
        } catch (Throwable error) {
            Log.w(TAG, "Could not publish Native Room assistant reply", error);
            return false;
        }
    }

    public static void emitMachinePaymentAlertAction(
            Context context, String action, String notificationId, String profileId,
            String packageName, String appName, String sender, String message, boolean bankSource
    ) {
        if (context == null) return;
        try {
            JSObject data = new JSObject();
            data.put("action", action == null ? "skip" : action);
            data.put("notificationId", notificationId == null ? "" : notificationId);
            data.put("profileId", profileId == null ? "0" : profileId);
            data.put("packageName", packageName == null ? "" : packageName);
            data.put("appName", appName == null ? "" : appName);
            data.put("sender", sender == null ? "" : sender);
            data.put("message", message == null ? "" : message);
            data.put("bankSource", bankSource);
            ViLuongBridgePlugin inst = getLiveBridgeInstance();
            if (inst != null) {
                inst.notifyListeners("machinePaymentAlertAction", data, true);
            } else {
                context.getSharedPreferences(PAYMENT_ALERT_ACTION_PREFS, Context.MODE_PRIVATE)
                        .edit().putString(KEY_PENDING_PAYMENT_ALERT_ACTION, data.toString()).apply();
            }
            if ("create".equals(action)) {
                Intent open = new Intent(context, MainActivity.class);
                open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                context.startActivity(open);
            }
        } catch (Throwable error) {
            Log.e(TAG, "Could not dispatch native machine payment alert action", error);
        }
    }

    private void flushPendingMachinePaymentAlertAction() {
        try {
            String raw = getContext().getSharedPreferences(
                    PAYMENT_ALERT_ACTION_PREFS, Context.MODE_PRIVATE
            ).getString(KEY_PENDING_PAYMENT_ALERT_ACTION, "");
            if (raw == null || raw.trim().isEmpty()) return;
            JSObject data = new JSObject(raw);
            notifyListeners("machinePaymentAlertAction", data, true);
            getContext().getSharedPreferences(
                    PAYMENT_ALERT_ACTION_PREFS, Context.MODE_PRIVATE
            ).edit().remove(KEY_PENDING_PAYMENT_ALERT_ACTION).apply();
        } catch (Throwable error) {
            Log.w(TAG, "Pending machine payment action could not be restored", error);
        }
    }

    public static void emitFloatingBubbleState(long sessionId, String state, String text) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                JSObject data = new JSObject();
                data.put("sessionId", sessionId);
                data.put("state", state != null ? state : "idle");
                data.put("text", text != null ? text : "");
                inst.notifyListeners("floatingBubbleState", data);
            } catch (Throwable ignored) {
            }
        }
    }

    public static void emitNativeTtsState(boolean speaking, String channel, String token, String text) {
        emitNativeTtsState(speaking, channel, token, text, false, "");
    }

    public static void emitNativeTtsState(
        boolean speaking,
        String channel,
        String token,
        String text,
        boolean failed,
        String error
    ) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                JSObject data = new JSObject();
                data.put("speaking", speaking);
                data.put("channel", channel != null ? channel : "assistant");
                data.put("token", token != null ? token : "");
                data.put("text", text != null ? text : "");
                if (failed) {
                    data.put("failed", true);
                }
                if (error != null && !error.trim().isEmpty()) {
                    data.put("error", error.trim());
                }
                inst.notifyListeners("nativeTtsState", data);
            } catch (Throwable ignored) {
            }
        }
    }

    public static void emitSystemMediaVolumeChanged(Context context) {
        if (context == null) return;
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst == null) return;
        try {
            AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) return;
            int max = Math.max(1, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
            int current = audio.getStreamVolume(AudioManager.STREAM_MUSIC);
            JSObject data = new JSObject();
            data.put("value", Math.round(current * 100f / max));
            data.put("index", current);
            data.put("max", max);
            data.put("stream", "STREAM_MUSIC");
            data.put("timestamp", System.currentTimeMillis());
            inst.notifyListeners("systemMediaVolumeChanged", data, true);
        } catch (Throwable error) {
            Log.w(TAG, "Could not emit STREAM_MUSIC volume change", error);
        }
    }

    public static void emitPermissionsMayHaveChanged() {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                inst.notifyListeners("permissionsMayHaveChanged", new JSObject());
            } catch (Throwable ignored) {
            }
        }
    }

    public static void emitLockScreenWakeEvent(boolean isLocked) {
        emitLockScreenWakeEvent(isLocked, false, null, null);
    }

    public static void emitLockScreenWakeEvent(boolean isLocked, boolean wakeWordDetected, String remainder) {
        emitLockScreenWakeEvent(isLocked, wakeWordDetected, remainder, null);
    }

    public static void emitLockScreenWakeEvent(
        boolean isLocked,
        boolean wakeWordDetected,
        String remainder,
        String triggerSource
    ) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            pendingLockScreenWake = null;
            pendingLockScreenWakeDetected = false;
            pendingLockScreenRemainder = null;
            pendingLockScreenTrigger = null;
            try {
                JSObject data = new JSObject();
                data.put("isLocked", isLocked);
                data.put("locked", isLocked);
                data.put("wakeWordDetected", wakeWordDetected);
                data.put("remainder", remainder != null ? remainder : "");
                data.put("trigger", triggerSource != null ? triggerSource : "wake_word");
                inst.notifyListeners("lockScreenWake", data, isLocked || wakeWordDetected);
            } catch (Throwable ignored) {
            }
        } else {
            pendingLockScreenWake = (isLocked || wakeWordDetected) ? isLocked : null;
            pendingLockScreenWakeDetected = wakeWordDetected;
            pendingLockScreenRemainder = remainder;
            pendingLockScreenTrigger = triggerSource;
        }
    }

    public static void emitDeviceLockStateChanged(boolean isLocked) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                JSObject data = new JSObject();
                data.put("isLocked", isLocked);
                data.put("locked", isLocked);
                inst.notifyListeners("deviceLockState", data, isLocked);
            } catch (Throwable ignored) {
            }
        }
    }

    public static void emitAmbientDbLevel(double db, boolean isLocked) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                JSObject data = new JSObject();
                data.put("db", db);
                data.put("isLocked", isLocked);
                inst.notifyListeners("ambientNoiseDb", data);
            } catch (Throwable ignored) {
            }
        }
    }

    public static void emitPocketStateChanged(boolean enabled, boolean inPocket) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                JSObject data = new JSObject();
                data.put("enabled", enabled);
                data.put("inPocket", inPocket);
                data.put("timestamp", System.currentTimeMillis());
                inst.notifyListeners("pocketStateChanged", data);
            } catch (Throwable ignored) {
            }
        }
    }

    public static void emitMediaSessionAction(String action) {
        emitMediaSessionAction(action, -1L);
    }

    private static JSObject buildMediaSessionAction(String action, long positionMs) {
        JSObject data = new JSObject();
        data.put("action", action.trim());
        data.put("channel", AiForegroundService.getMediaSessionChannel());
        if (positionMs >= 0L) data.put("positionMs", positionMs);
        data.put("timestamp", System.currentTimeMillis());
        return data;
    }

    private static void flushPendingMediaSessionActions() {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst == null) return;
        JSObject pending;
        while ((pending = pendingMediaSessionActions.poll()) != null) {
            try {
                // Retain until the JS listener consumes it after bridge restoration.
                inst.notifyListeners("mediaSessionAction", pending, true);
            } catch (Throwable error) {
                pendingMediaSessionActions.offer(pending);
                break;
            }
        }
    }

    public static void emitMediaSessionAction(String action, long positionMs) {
        if (action == null || action.trim().isEmpty()) return;
        if ("browser".equals(AiForegroundService.getMediaSessionChannel())) {
            // Prefer the active GeckoView web MediaSession when GeckoView owns browser playback.
            // Otherwise preserve the existing production WebView transport path.
            if (!GeckoViewEngine.handleMediaSessionAction(action, positionMs)) {
                EmbeddedBrowserManager.getInstance().handleMediaSessionAction(action, positionMs);
            }
            return;
        }
        JSObject data = buildMediaSessionAction(action, positionMs);
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst == null) {
            // Keep a bounded FIFO so lock-screen presses are not silently lost
            // while the Activity/WebView is being recreated in the background.
            while (pendingMediaSessionActions.size() >= MAX_PENDING_MEDIA_ACTIONS) {
                pendingMediaSessionActions.poll();
            }
            pendingMediaSessionActions.offer(data);
            return;
        }
        try {
            // Retain transport commands until the WebView JS listener is ready.
            inst.notifyListeners("mediaSessionAction", data, true);
        } catch (Throwable error) {
            pendingMediaSessionActions.offer(data);
        }
    }

    /** Publishes the one Media3 playback owner to the WebView. */
    public static void emitNativeMediaState(JSONObject payload) {
        if (payload == null) return;
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst == null) return;
        try {
            JSObject data = JSObject.fromJSONObject(payload);
            inst.notifyListeners("nativeMediaState", data, true);
            if ("music".equalsIgnoreCase(payload.optString("channel", "music"))) {
                inst.notifyListeners("nativeMusicState", data, true);
            }
        } catch (Throwable error) {
            Log.w(TAG, "Unable to emit unified Media3 state", error);
        }
    }

    /** Backwards-compatible state event for older music UI callers. */
    public static void emitNativeMusicState(JSONObject payload) {
        if (payload == null) return;
        try {
            if (!payload.has("channel")) payload.put("channel", "music");
        } catch (Throwable ignored) {}
        emitNativeMediaState(payload);
    }

    public static void emitAssistantBackgroundStateChanged(Context context, String reason) {
        if (context == null) return;
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                JSONObject status = AiForegroundService.getBackgroundAssistantStatusJson(context);
                JSObject data = JSObject.fromJSONObject(status);
                data.put("reason", (reason != null && !reason.trim().isEmpty()) ? reason.trim() : "state_changed");
                data.put("timestamp", System.currentTimeMillis());
                inst.notifyListeners("assistantBackgroundStateChanged", data, true);
            } catch (Throwable ignored) {
            }
        }
    }

    public static void emitQuickSettingsFeatureStateChanged(Context context, String reason) {
        if (context == null) return;
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst == null) return;
        try {
            AiForegroundService.loadConfig(context);
            JSObject data = new JSObject();
            data.put("assistantEnabled", AiForegroundService.isBackgroundAssistantToggleActive());
            data.put("notificationReaderEnabled", NotificationReaderService.isReaderEnabled(context));
            data.put("notificationAccessGranted", NotificationReaderService.isNotificationAccessGranted(context));
            data.put("reason", reason != null ? reason : "state_changed");
            data.put("timestamp", System.currentTimeMillis());
            inst.notifyListeners("quickSettingsFeatureStateChanged", data, true);
        } catch (Throwable ignored) { }
    }

    @PluginMethod
    public void consumePendingLocalVideo(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(LOCAL_VIDEO_PREFS, Context.MODE_PRIVATE);
        String uri = prefs.getString(LOCAL_VIDEO_URI, "");
        String title = prefs.getString(LOCAL_VIDEO_TITLE, "Video từ bộ nhớ máy");
        String mimeType = prefs.getString(LOCAL_VIDEO_MIME, "video/*");
        prefs.edit().remove(LOCAL_VIDEO_URI).remove(LOCAL_VIDEO_TITLE).remove(LOCAL_VIDEO_MIME).apply();
        JSObject result = new JSObject();
        result.put("available", uri != null && !uri.trim().isEmpty());
        result.put("uri", uri == null ? "" : uri);
        result.put("title", title == null ? "Video từ bộ nhớ máy" : title);
        result.put("mimeType", mimeType == null ? "video/*" : mimeType);
        call.resolve(result);
    }

    @PluginMethod
    public void consumePendingNativeShellTab(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences("vl_native_shell_navigation", Context.MODE_PRIVATE);
            String tab = prefs.getString("pending_tab", "");
            if (tab == null) tab = "";
            if (!tab.isEmpty()) prefs.edit().remove("pending_tab").commit();
            JSObject result = new JSObject();
            result.put("tab", tab);
            call.resolve(result);
        } catch (Throwable error) {
            call.reject("Không đọc được yêu cầu chuyển màn hình Native Shell: " + error.getMessage());
        }
    }

    @PluginMethod
    public void openNativeShell(PluginCall call) {
        String uid = call.getString("uid");
        if (uid == null || uid.trim().isEmpty()) { call.reject("Không thể mở Native Shell khi chưa có UID Firebase đang đăng nhập."); return; }
        String authenticatedUid = null;
        try {
            Class<?> authClass = Class.forName("com.google.firebase.auth.FirebaseAuth");
            Object auth = authClass.getMethod("getInstance").invoke(null);
            Object user = authClass.getMethod("getCurrentUser").invoke(auth);
            if (user != null) authenticatedUid = (String) user.getClass().getMethod("getUid").invoke(user);
        } catch (Throwable error) { Log.w(TAG, "Could not verify Firebase user for Native Shell", error); }
        if (authenticatedUid == null || authenticatedUid.trim().isEmpty() || !uid.trim().equals(authenticatedUid.trim())) {
            call.reject("UID không khớp phiên Firebase đang đăng nhập. Native Shell không được mở."); return;
        }
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) { call.reject("Màn hình ứng dụng hiện tại không còn hoạt động."); return; }
        try {
            if (activity instanceof MainActivity) {
                // Mount Compose over the current Capacitor Activity. The existing
                // bridge, WebView, cookies and EmbeddedBrowserManager stay alive.
                NativeShellOverlayHost.show((MainActivity) activity, uid.trim());
            } else {
                Intent intent = new Intent(activity, NativeShellActivity.class);
                intent.putExtra(NativeShellActivity.EXTRA_FIREBASE_UID, uid.trim());
                activity.startActivity(intent);
            }
            JSObject result = new JSObject(); result.put("opened", true); call.resolve(result);
        } catch (Throwable error) { Log.e(TAG, "Could not open Native Shell", error); call.reject("Không mở được Native Shell: " + error.getMessage()); }
    }

    @PluginMethod
    public void notifyWebUiReady(PluginCall call) {
        boolean ready = false;
        try {
            Activity activity = getActivity();
            if (activity instanceof MainActivity && !activity.isFinishing() && !activity.isDestroyed()) {
                ((MainActivity) activity).onWebUiReady();
                ready = true;
            }
        } catch (Throwable error) {
            Log.w(TAG, "Could not signal Web UI readiness to MainActivity", error);
        }
        JSObject ret = new JSObject();
        ret.put("ready", ready);
        call.resolve(ret);
    }

    @PluginMethod
    public void setMonitoredPackages(PluginCall call) {
        JSArray arr = call.getArray("packages");
        Set<String> pkgs = new HashSet<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String p = arr.optString(i, "");
                if (!p.trim().isEmpty()) {
                    pkgs.add(p.trim());
                }
            }
        }
        NotificationReaderService.saveMonitoredPackages(getContext(), pkgs);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("count", pkgs.size());
        call.resolve(ret);
    }

    private boolean isNotifListenerEnabledInternal() {
        String flat = Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
        ComponentName cn = new ComponentName(getContext(), NotificationReaderService.class);
        return flat != null && flat.contains(cn.flattenToString());
    }

    private boolean isBatteryIgnoredInternal() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    private boolean isOverlayGrantedInternal() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(getContext());
    }

    private boolean isLocationGrantedInternal() {
        return getContext().checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || getContext().checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    // The settings permission card only covers contact lookup.
    // Calls and SMS use Android's dialer/composer; direct-call/direct-SMS methods
    // still check their own permissions at the point of use.
    private boolean isContactsAndSmsGrantedInternal() {
        return getContext().checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isPostNotificationsGrantedInternal() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return getContext().checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isLocationPermanentlyDeniedInternal() {
        if (isLocationGrantedInternal()) return false;
        Activity activity = getActivity();
        if (activity == null) return false;
        SharedPreferences prefs = getContext().getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE);
        boolean askedBefore = prefs.getBoolean("gps_permission_requested", false);
        if (!askedBefore) return false;
        return !ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.ACCESS_FINE_LOCATION)
            && !ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.ACCESS_COARSE_LOCATION);
    }

    @PluginMethod
    public void getPermissionStatuses(PluginCall call) {
        boolean notifListener = false;
        boolean postNotif = true;
        boolean mic = false;
        boolean battery = false;
        boolean overlay = false;
        boolean gps = false;
        boolean gpsPermanentlyDenied = false;
        boolean contactsSms = false;
        try {
            notifListener = isNotifListenerEnabledInternal();
            postNotif = isPostNotificationsGrantedInternal();
            mic = getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            battery = isBatteryIgnoredInternal();
            overlay = isOverlayGrantedInternal();
            gps = isLocationGrantedInternal();
            gpsPermanentlyDenied = !gps && isLocationPermanentlyDeniedInternal();
            contactsSms = isContactsAndSmsGrantedInternal();
        } catch (Exception ignored) {
        }

        JSObject ret = new JSObject();
        ret.put("notifications", notifListener && postNotif);
        ret.put("notificationListener", notifListener);
        ret.put("postNotifications", postNotif);
        ret.put("microphone", mic);
        ret.put("background247", battery);
        ret.put("batteryUnrestricted", battery);
        ret.put("lockScreen", overlay);
        ret.put("overlay", overlay);
        ret.put("gps", gps);
        ret.put("gpsPermanentlyDenied", gpsPermanentlyDenied);
        ret.put("installedApps", true);
        ret.put("contactsAndSms", contactsSms);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPostNotificationsPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && !isPostNotificationsGrantedInternal()) {
            requestPermissionForAlias("postNotifications", call, "postNotificationsPermissionCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", isPostNotificationsGrantedInternal());
        call.resolve(ret);
    }

    @PermissionCallback
    private void postNotificationsPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", isPostNotificationsGrantedInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestLocationPermission(PluginCall call) {
        if (isLocationGrantedInternal()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            ret.put("permanentlyDenied", false);
            call.resolve(ret);
            return;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean("gps_permission_requested", true).apply();
        if (isLocationPermanentlyDeniedInternal()) {
            JSObject ret = new JSObject();
            ret.put("granted", false);
            ret.put("permanentlyDenied", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("location", call, "onlyLocationPermissionCallback");
    }

    @PermissionCallback
    private void onlyLocationPermissionCallback(PluginCall call) {
        boolean granted = isLocationGrantedInternal();
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("permanentlyDenied", !granted && isLocationPermanentlyDeniedInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        boolean opened = false;
        try {
            Intent intent = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception ignored) {
            opened = false;
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestContactsAndSmsPermissions(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !isContactsAndSmsGrantedInternal()) {
            requestPermissionForAlias("contactsSms", call, "contactsSmsPermissionCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", isContactsAndSmsGrantedInternal());
        call.resolve(ret);
    }

    @PermissionCallback
    private void contactsSmsPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", isContactsAndSmsGrantedInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationAccess(PluginCall call) {
        boolean opened = false;
        Activity activity = getActivity();
        if (activity != null && Build.VERSION.SDK_INT >= 33 && !isPostNotificationsGrantedInternal()) {
            try {
                activity.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1092);
            } catch (Exception ignored) {
            }
        }
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception ignored) {
            opened = false;
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        ret.put("granted", isNotifListenerEnabledInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void isNotificationAccessEnabled(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("enabled", isNotifListenerEnabledInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        boolean usedFallback = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(ctx)) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            } catch (Exception ignored) {
                try {
                    Intent fallback = new Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + ctx.getPackageName())
                    );
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(fallback);
                    opened = true;
                    usedFallback = true;
                } catch (Exception ignored2) {
                    opened = false;
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        ret.put("usedFallback", usedFallback);
        ret.put("granted", isOverlayGrantedInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void isOverlayPermissionGranted(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", isOverlayGrantedInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void isBatteryOptimizationIgnored(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ignored", isBatteryIgnoredInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void isMicrophoneGranted(PluginCall call) {
        boolean granted = getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        boolean granted = getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        if (!granted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        boolean granted = getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        if (granted) {
            AiForegroundService.refreshAfterPermissionGrant(getContext());
        }
        emitPermissionsMayHaveChanged();
        QuickAssistantTileService.requestTileSync(getContext());
        emitAssistantBackgroundStateChanged(getContext(), granted ? "mic_permission_granted" : "mic_permission_denied");
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void isDeviceLocked(PluginCall call) {
        KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        boolean locked = km != null && km.isKeyguardLocked();
        JSObject ret = new JSObject();
        ret.put("locked", locked);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestBiometricUnlockForOrders(PluginCall call) {
        Activity activity = getActivity();
        KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        if (activity != null && km != null && km.isKeyguardLocked() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            km.requestDismissKeyguard(activity, new KeyguardManager.KeyguardDismissCallback() {
                @Override
                public void onDismissSucceeded() {
                    JSObject ret = new JSObject();
                    ret.put("unlocked", true);
                    call.resolve(ret);
                }

                @Override
                public void onDismissCancelled() {
                    JSObject ret = new JSObject();
                    ret.put("unlocked", false);
                    call.resolve(ret);
                }

                @Override
                public void onDismissError() {
                    JSObject ret = new JSObject();
                    ret.put("unlocked", false);
                    call.resolve(ret);
                }
            });
            return;
        }
        JSObject ret = new JSObject();
        ret.put("unlocked", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setLockScreenAssistantConfig(PluginCall call) {
        AiForegroundService.loadConfig(getContext());
        boolean assistantEnabled = call.getData().has("assistantEnabled")
            ? Boolean.TRUE.equals(call.getBoolean("assistantEnabled", true))
            : AiForegroundService.assistantMasterEnabled;
        boolean lockEnabled = call.getData().has("lockScreenEnabled")
            ? Boolean.TRUE.equals(call.getBoolean("lockScreenEnabled", true))
            : call.getBoolean("enabled", AiForegroundService.lockScreenAssistantEnabled);
        boolean wakeMicEnabled = call.getData().has("wakeMicEnabled")
            ? Boolean.TRUE.equals(call.getBoolean("wakeMicEnabled", true))
            : AiForegroundService.wakeWordMasterEnabled;
        boolean micPaused = call.getData().has("micPaused")
            ? Boolean.TRUE.equals(call.getBoolean("micPaused", false))
            : AiForegroundService.micManuallyPaused;
        boolean tingSoundEnabled = call.getData().has("tingSoundEnabled")
            ? Boolean.TRUE.equals(call.getBoolean("tingSoundEnabled", true))
            : AiForegroundService.tingSoundEnabled;
        boolean pocketDetectionEnabled = call.getData().has("pocketDetectionEnabled")
            ? Boolean.TRUE.equals(call.getBoolean("pocketDetectionEnabled", false))
            : AiForegroundService.pocketDetectionEnabled;

        int sensitivity = call.getInt("sensitivityBoost", AiForegroundService.sensitivityBoostPercent);
        int noiseDb = call.getInt("minNoiseDb", AiForegroundService.minNoiseDb);
        int timeoutMs = call.getInt("silenceTimeoutMs", (int) AiForegroundService.bubbleSilenceTimeoutMs);
        String customWakeWord = call.getString("customWakeWord", null);

        AiForegroundService.saveFullConfig(
            getContext(),
            assistantEnabled,
            lockEnabled,
            wakeMicEnabled,
            micPaused,
            tingSoundEnabled,
            pocketDetectionEnabled,
            sensitivity,
            noiseDb,
            timeoutMs,
            customWakeWord
        );

        if (AiForegroundService.isWakeWordListeningActive()
            && !FloatingBubbleService.isSessionActive()
            && !isSpeechActive
            && getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            AiForegroundService.refreshAfterPermissionGrant(getContext());
        } else {
            AiForegroundService.syncWakePauseFromSavedState();
        }
        AiForegroundService.reconcileBackgroundService(getContext(), "assistant_config_updated");
        QuickAssistantTileService.requestTileSync(getContext());
        NotificationReaderTileService.requestTileSync(getContext());
        emitAssistantBackgroundStateChanged(getContext(), "config_updated");
        emitQuickSettingsFeatureStateChanged(getContext(), "config_updated");

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("assistantEnabled", AiForegroundService.assistantMasterEnabled);
        ret.put("lockScreenEnabled", AiForegroundService.lockScreenAssistantEnabled);
        ret.put("wakeMicEnabled", AiForegroundService.wakeWordMasterEnabled);
        ret.put("micPaused", AiForegroundService.micManuallyPaused);
        ret.put("tingSoundEnabled", AiForegroundService.tingSoundEnabled);
        ret.put("pocketDetectionEnabled", AiForegroundService.pocketDetectionEnabled);
        ret.put("inPocketPaused", AiForegroundService.inPocketPaused);
        ret.put("silenceTimeoutMs", AiForegroundService.bubbleSilenceTimeoutMs);
        ret.put("customWakeWord", AiForegroundService.customWakeWord);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAssistantRuntimeConfig(PluginCall call) {
        AiForegroundService.loadConfig(getContext());
        JSObject ret = new JSObject();
        ret.put("assistantEnabled", AiForegroundService.assistantMasterEnabled);
        ret.put("lockScreenEnabled", AiForegroundService.lockScreenAssistantEnabled);
        ret.put("wakeMicEnabled", AiForegroundService.wakeWordMasterEnabled);
        ret.put("micPaused", AiForegroundService.micManuallyPaused);
        ret.put("tingSoundEnabled", AiForegroundService.tingSoundEnabled);
        ret.put("pocketDetectionEnabled", AiForegroundService.pocketDetectionEnabled);
        ret.put("inPocketPaused", AiForegroundService.inPocketPaused);
        ret.put("proximitySupported", AiForegroundService.isProximitySensorAvailable(getContext()));
        ret.put("sensitivityBoost", AiForegroundService.sensitivityBoostPercent);
        ret.put("minNoiseDb", AiForegroundService.minNoiseDb);
        ret.put("silenceTimeoutMs", AiForegroundService.bubbleSilenceTimeoutMs);
        ret.put("customWakeWord", AiForegroundService.customWakeWord);
        ret.put("serviceRunning", AiForegroundService.isServiceRunning());
        call.resolve(ret);
    }

    @PluginMethod
    public void isProximitySensorSupported(PluginCall call) {
        boolean supported = AiForegroundService.isProximitySensorAvailable(getContext());
        JSObject ret = new JSObject();
        ret.put("supported", supported);
        ret.put("enabled", AiForegroundService.pocketDetectionEnabled);
        ret.put("inPocket", AiForegroundService.inPocketPaused);
        call.resolve(ret);
    }

    @PluginMethod
    public void setPocketDetectionConfig(PluginCall call) {
        boolean supported = AiForegroundService.isProximitySensorAvailable(getContext());
        boolean enabled = call.getBoolean("enabled", false);
        if (!supported) {
            AiForegroundService.setPocketDetectionEnabled(getContext(), false);
            JSObject ret = new JSObject();
            ret.put("supported", false);
            ret.put("enabled", false);
            ret.put("inPocket", false);
            ret.put("message", "Thiết bị không có cảm biến tiệm cận (Proximity Sensor).");
            call.resolve(ret);
            return;
        }
        AiForegroundService.setPocketDetectionEnabled(getContext(), enabled);
        JSObject ret = new JSObject();
        ret.put("supported", true);
        ret.put("enabled", AiForegroundService.pocketDetectionEnabled);
        ret.put("inPocket", AiForegroundService.inPocketPaused);
        call.resolve(ret);
    }

    @PluginMethod
    public void getPocketDetectionState(PluginCall call) {
        AiForegroundService.loadConfig(getContext());
        JSObject ret = new JSObject();
        ret.put("supported", AiForegroundService.isProximitySensorAvailable(getContext()));
        ret.put("enabled", AiForegroundService.pocketDetectionEnabled);
        ret.put("inPocket", AiForegroundService.inPocketPaused);
        call.resolve(ret);
    }

    @PluginMethod
    public void getBrowserBackgroundMediaEnabled(PluginCall call) {
        boolean enabled = getContext()
            .getSharedPreferences("vl_web_settings", Context.MODE_PRIVATE)
            .getBoolean("background_media_enabled", true);
        JSObject result = new JSObject();
        result.put("ok", true);
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void setBrowserBackgroundMediaEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        EmbeddedBrowserManager.getInstance().setBackgroundMediaEnabled(getContext(), enabled);
        JSObject result = new JSObject();
        result.put("ok", true);
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void getAppLifecycleState(PluginCall call) {
        JSObject result = new JSObject();
        result.put("appInForeground", appInForeground && getLiveBridgeInstance() != null);
        result.put("backgroundPlaybackServiceActive", WebViewMediaKeepAliveService.isOwnerActive("main-webview"));
        call.resolve(result);
    }

    @PluginMethod
    public void setWebViewMediaPlaybackActive(PluginCall call) {
        boolean playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        // Publish synchronously so MainActivity.onPause can see the intended session
        // even if Android pauses the Activity before the UI-thread callback runs.
        mainWebViewMediaPlaybackActive = playing;
        applyMainWebViewMediaGesturePolicy(playing, gesturePolicyApplied -> {
            if (playing && !gesturePolicyApplied) {
                mainWebViewMediaPlaybackActive = false;
                call.reject("Không mở được quyền phát media trên WebView chính.");
                return;
            }
            try {
                if (playing) {
                    android.content.Context context = getContext().getApplicationContext();
                    androidx.core.content.ContextCompat.startForegroundService(
                        context, WebViewMediaKeepAliveService.startIntent(context, "main-webview"));
                    Log.i("VLWebViewMedia", "bridge applied media gesture policy and requested foreground keep-alive");
                } else {
                    // Keep the service alive briefly: WebView.onPause() can emit a
                    // transient YouTube PAUSED event while Android backgrounds the Activity.
                    WebViewMediaKeepAliveService.requestStopAfterGrace("main-webview");
                }
                JSObject result = new JSObject();
                result.put("ok", true);
                result.put("active", playing);
                result.put("gesturePolicyApplied", gesturePolicyApplied);
                call.resolve(result);
            } catch (Throwable error) {
                if (playing) mainWebViewMediaPlaybackActive = false;
                Log.e("VLWebViewMedia", "Could not update WebView media keep-alive", error);
                call.reject("Không thể duy trì phát media nền: " + String.valueOf(error.getMessage()));
            }
        });
    }

    private NativeYouTubePlayerManager nativeYouTubePlayerManager;

    @PluginMethod
    public void startNativeYouTubePlayer(PluginCall call) {
        Activity activity = getActivity();
        String videoId = call.getString("videoId", "").trim();
        boolean autoplay = call.getBoolean("autoplay", true);
        int volume = Math.max(0, Math.min(100, call.getInt("volume", 100)));
        boolean muted = call.getBoolean("muted", false);
        Double playbackRate = call.getDouble("playbackRate", 1.0);
        float rate = playbackRate == null ? 1.0f : playbackRate.floatValue();
        double startSeconds = Math.max(0, call.getDouble("startSeconds", 0.0));
        final long generation = call.getData().optLong("generation", -1L);
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            call.reject("Activity Android không còn hoạt động."); return;
        }
        activity.runOnUiThread(() -> {
            try {
                if (generation >= 0L && generation < nativeVideoSurfaceOwnerGeneration) {
                    JSObject stale = new JSObject(); stale.put("ok", false); stale.put("stale", true);
                    stale.put("error", "Phiên video YouTube đã được thay thế."); call.resolve(stale); return;
                }
                if (generation > nativeVideoSurfaceOwnerGeneration) nativeVideoSurfaceOwnerGeneration = generation;
                // YouTube runs in its own WebView rather than the shared Media3
                // ExoPlayer. Stop the old Media3 queue first so an invisible
                // direct-video surface cannot keep audio playing underneath it.
                Intent stopPreviousMedia = new Intent(getContext(), NativeVideoPlaybackService.class);
                stopPreviousMedia.putExtra("control", "stop");
                stopPreviousMedia.putExtra("byUser", false);
                getContext().startService(stopPreviousMedia);
                nativeVideoSurfaceOwner = VIDEO_SURFACE_YOUTUBE;
                if (nativeVideoSurfaceView != null) nativeVideoSurfaceView.setVisibility(View.GONE);
                if (nativeYouTubePlayerManager == null) nativeYouTubePlayerManager = new NativeYouTubePlayerManager();
                NativeYouTubePlayerManager activeManager = nativeYouTubePlayerManager;
                activeManager.start(activity, videoId, autoplay, volume, muted, rate, startSeconds,
                    state -> {
                        JSObject payload = new JSObject();
                        payload.put("event", state.optString("event", ""));
                        payload.put("videoId", state.optString("videoId", ""));
                        payload.put("playerState", state.optInt("playerState", -1));
                        payload.put("playing", state.optBoolean("playing", false));
                        payload.put("currentTime", state.optDouble("currentTime", 0.0));
                        payload.put("duration", state.optDouble("duration", 0.0));
                        payload.put("playbackRate", state.optDouble("playbackRate", 1.0));
                        payload.put("playbackRates", state.optJSONArray("playbackRates"));
                        payload.put("qualityLevels", state.optJSONArray("qualityLevels"));
                        payload.put("quality", state.optString("quality", "auto"));
                        payload.put("errorCode", state.optInt("errorCode", 0));
                        notifyListeners("nativeYouTubeState", payload);
                    });
                // TabWeb may measure its video rectangle before this asynchronous
                // Native WebView exists. Apply the latest pending bounds immediately
                // after creation so the player cannot remain a hidden 1x1 WebView.
                if (nativeYouTubeBoundsVisible
                        && nativeVideoSurfaceOwner == VIDEO_SURFACE_YOUTUBE) {
                    activeManager.setBounds(activity,
                        nativeYouTubeBoundsX, nativeYouTubeBoundsY,
                        nativeYouTubeBoundsWidth, nativeYouTubeBoundsHeight,
                        nativeYouTubeBoundsPixelRatio, true);
                }
                JSObject result = new JSObject();
                result.put("ok", true); result.put("player", "YouTube IFrame API"); result.put("surface", "Native Android WebView");
                call.resolve(result);
            } catch (Throwable error) {
                JSObject result = new JSObject(); result.put("ok", false);
                result.put("error", error.getMessage() == null ? "Không khởi chạy được YouTube Native WebView." : error.getMessage());
                call.resolve(result);
            }
        });
    }

    @PluginMethod
    public void controlNativeYouTubePlayer(PluginCall call) {
        String action = call.getString("action", "");
        double value = call.getDouble("value", 0.0);
        String quality = call.getString("quality", "default");
        NativeYouTubePlayerManager manager = nativeYouTubePlayerManager;
        if (manager != null) manager.control(action, value, quality);
        JSObject result = new JSObject(); result.put("ok", manager != null);
        call.resolve(result);
    }

    @PluginMethod
    public void updateNativeYouTubeSurfaceBounds(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            JSObject result = new JSObject(); result.put("ok", false); result.put("error", "Activity Android không còn hoạt động."); call.resolve(result); return;
        }
        final long generation = call.getData().optLong("generation", -1L);
        final double x = call.getDouble("x", 0.0);
        final double y = call.getDouble("y", 0.0);
        final double width = call.getDouble("width", 0.0);
        final double height = call.getDouble("height", 0.0);
        final double pixelRatio = call.getDouble("pixelRatio",
            (double) activity.getResources().getDisplayMetrics().density);
        final boolean visible = call.getBoolean("visible", false);
        activity.runOnUiThread(() -> {
            JSObject result = new JSObject();
            if (!acceptNativeVideoSurfaceRequest(generation, VIDEO_SURFACE_YOUTUBE,
                visible && width > 0.5 && height > 0.5)) {
                result.put("ok", true);
                result.put("stale", true);
                result.put("visible", false);
                call.resolve(result);
                return;
            }
            final boolean requestedVisible = visible && width > 0.5 && height > 0.5;
            final boolean show = requestedVisible
                && nativeVideoSurfaceOwner == VIDEO_SURFACE_YOUTUBE;
            nativeYouTubeBoundsX = x;
            nativeYouTubeBoundsY = y;
            nativeYouTubeBoundsWidth = width;
            nativeYouTubeBoundsHeight = height;
            nativeYouTubeBoundsPixelRatio = pixelRatio;
            nativeYouTubeBoundsVisible = requestedVisible;
            NativeYouTubePlayerManager manager = nativeYouTubePlayerManager;
            if (manager == null) {
                // Accept and cache a valid layout request while the player WebView
                // is still being created. startNativeYouTubePlayer applies it later.
                result.put("ok", true);
                result.put("pending", requestedVisible);
                result.put("visible", false);
                call.resolve(result);
                return;
            }
            manager.setBounds(activity, x, y, width, height, pixelRatio, show);
            result.put("ok", true);
            result.put("visible", show);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void stopNativeYouTubePlayer(PluginCall call) {
        Activity activity = getActivity();
        final long generation = call.getData().optLong("generation", -1L);
        Runnable stop = () -> {
            if (generation >= 0L && generation < nativeVideoSurfaceOwnerGeneration) {
                JSObject stale = new JSObject(); stale.put("ok", true); stale.put("stale", true); call.resolve(stale); return;
            }
            if (generation > nativeVideoSurfaceOwnerGeneration) nativeVideoSurfaceOwnerGeneration = generation;
            NativeYouTubePlayerManager manager = nativeYouTubePlayerManager;
            nativeYouTubePlayerManager = null;
            if (manager != null) manager.stop();
            if (nativeVideoSurfaceOwner == VIDEO_SURFACE_YOUTUBE) {
                nativeVideoSurfaceOwner = VIDEO_SURFACE_NONE;
            }
            nativeYouTubeBoundsVisible = false;
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        };
        if (activity != null) activity.runOnUiThread(stop);
        else stop.run();
    }

    @PluginMethod
    public void openNativeVideoPlayer(PluginCall call) {
        String rawUri = call.getString("url", "").trim();
        String requestedTitle = call.getString("title", "Video");
        String artist = call.getString("artist", "Vĩ Lương Business");
        String requestedMime = call.getString("mimeType", "");
        Activity activity = getActivity();
        final long generation = call.getData().optLong("generation", -1L);
        final Uri sourceUri;
        try {
            sourceUri = Uri.parse(rawUri);
            String scheme = sourceUri.getScheme();
            if (rawUri.isEmpty() || !("https".equalsIgnoreCase(scheme)
                    || "http".equalsIgnoreCase(scheme)
                    || "content".equalsIgnoreCase(scheme)
                    || "file".equalsIgnoreCase(scheme))) {
                call.reject("Video cần URL HTTP/HTTPS hoặc URI content://, file:// hợp lệ.");
                return;
            }
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
                call.reject("Màn hình ứng dụng không còn hoạt động.");
                return;
            }
        } catch (Throwable error) {
            call.reject("Đường dẫn video không hợp lệ.");
            return;
        }

        // A content:// grant belongs to the receiving app. Resolve/copy it off the
        // UI thread before starting MediaSessionService, then pass only an app-private
        // file:// URI to the ExoPlayer owner. This is the same bridge used by SAF.
        new Thread(() -> {
            try {
                LocalVideoSourceResolver.ResolvedSource resolved = LocalVideoSourceResolver.resolve(
                    getContext().getApplicationContext(), sourceUri, requestedTitle, requestedMime);
                activity.runOnUiThread(() -> {
                    try {
                        if (activity.isFinishing() || activity.isDestroyed()) {
                            call.reject("Màn hình ứng dụng đã đóng trước khi mở video.");
                            return;
                        }
                        if (generation >= 0L && generation < nativeVideoSurfaceOwnerGeneration) {
                            JSObject stale = new JSObject();
                            stale.put("ok", false);
                            stale.put("stale", true);
                            stale.put("error", "Phiên Media3 đã được thay thế.");
                            call.resolve(stale);
                            return;
                        }
                        if (generation > nativeVideoSurfaceOwnerGeneration) {
                            nativeVideoSurfaceOwnerGeneration = generation;
                        }

                        nativeVideoSurfaceOwner = VIDEO_SURFACE_MEDIA3;
                        stopNativeYouTubeSurfaceForMedia3();
                        if (nativeVideoSurfaceView != null) nativeVideoSurfaceView.setVisibility(View.GONE);

                        Context context = getContext();
                        Intent serviceIntent = new Intent(context, NativeVideoPlaybackService.class);
                        serviceIntent.setAction(NativeVideoPlaybackService.ACTION_START_VIDEO);
                        serviceIntent.putExtra("uri", resolved.uri.toString());
                        serviceIntent.putExtra("url", resolved.uri.toString());
                        serviceIntent.putExtra("title", resolved.title);
                        serviceIntent.putExtra("artist", artist);
                        serviceIntent.putExtra("mimeType", resolved.mimeType);
                        serviceIntent.putExtra("sourceStaged", resolved.copiedToCache);
                        serviceIntent.setData(resolved.uri);

                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            context.startForegroundService(serviceIntent);
                        } else {
                            context.startService(serviceIntent);
                        }
                        if (nativeMedia3BoundsVisible) applyNativeVideoSurfaceBounds(activity);

                        JSObject result = new JSObject();
                        result.put("ok", true);
                        result.put("player", "Media3");
                        result.put("surface", "React");
                        result.put("sourceStaged", resolved.copiedToCache);
                        result.put("sourceBytes", resolved.sizeBytes);
                        result.put("sourceUri", resolved.uri.toString());
                        call.resolve(result);
                    } catch (Throwable error) {
                        JSObject result = new JSObject();
                        result.put("ok", false);
                        result.put("error", error.getMessage() == null
                            ? "Không mở được trình phát video native." : error.getMessage());
                        call.resolve(result);
                    }
                });
            } catch (Throwable error) {
                String message = error.getMessage();
                activity.runOnUiThread(() -> {
                    JSObject result = new JSObject();
                    result.put("ok", false);
                    result.put("error", message == null || message.trim().isEmpty()
                        ? "Không đọc được video từ bộ nhớ điện thoại." : message);
                    call.resolve(result);
                });
            }
        }, "VLMedia3UriResolver").start();
    }

    @PluginMethod
    public void pickLocalVideoFromStorage(PluginCall call) {
        try {
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            picker.addCategory(Intent.CATEGORY_OPENABLE);
            // Some OEM file providers incorrectly report local movies as
            // application/octet-stream. Request both MIME families through SAF.
            picker.setType("*/*");
            picker.putExtra(Intent.EXTRA_MIME_TYPES,
                new String[]{"video/*", "application/octet-stream"});
            picker.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            startActivityForResult(call, picker, "localVideoDocumentPicked");
        } catch (ActivityNotFoundException error) {
            JSObject result = new JSObject();
            result.put("opened", false);
            result.put("error", "Thiết bị không có trình chọn tệp để mở video.");
            call.resolve(result);
        } catch (Throwable error) {
            JSObject result = new JSObject();
            result.put("opened", false);
            result.put("error", error.getMessage() == null
                ? "Không mở được bộ chọn video trong bộ nhớ máy." : error.getMessage());
            call.resolve(result);
        }
    }

    @ActivityCallback
    private void localVideoDocumentPicked(PluginCall call, ActivityResult activityResult) {
        if (call == null) return;
        JSObject result = new JSObject();
        result.put("opened", false);
        Intent returned = activityResult == null ? null : activityResult.getData();
        if (activityResult == null || activityResult.getResultCode() != Activity.RESULT_OK
                || returned == null) {
            result.put("cancelled", true);
            call.resolve(result);
            return;
        }

        Uri selectedUri = returned.getData();
        if (selectedUri == null && returned.getClipData() != null
                && returned.getClipData().getItemCount() > 0) {
            selectedUri = returned.getClipData().getItemAt(0).getUri();
        }
        if (selectedUri == null) {
            result.put("error", "Bộ chọn tệp không trả về URI video.");
            call.resolve(result);
            return;
        }

        String scheme = selectedUri.getScheme();
        if (!"content".equalsIgnoreCase(scheme) && !"file".equalsIgnoreCase(scheme)) {
            result.put("error", "Bộ chọn trả về đường dẫn video không hợp lệ.");
            call.resolve(result);
            return;
        }

        try {
            int readFlags = returned.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
            if ("content".equalsIgnoreCase(scheme) && readFlags != 0
                    && (returned.getFlags() & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0) {
                try {
                    getContext().getContentResolver().takePersistableUriPermission(
                        selectedUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (SecurityException persistError) {
                    // A temporary read grant is sufficient for the immediate playback.
                    Log.w(TAG, "Selected video grant is temporary; continuing with activity grant.", persistError);
                }
            }

            String mimeType = returned.getType();
            if (mimeType == null || mimeType.trim().isEmpty()
                    || "application/octet-stream".equalsIgnoreCase(mimeType.trim())) {
                try {
                    mimeType = getContext().getContentResolver().getType(selectedUri);
                } catch (Throwable mimeError) {
                    Log.w(TAG, "Selected video provider did not disclose MIME type.", mimeError);
                }
            }
            if (mimeType == null || mimeType.trim().isEmpty()
                    || "application/octet-stream".equalsIgnoreCase(mimeType.trim())) {
                mimeType = "video/*";
            }

            String title = selectedUri.getLastPathSegment();
            // Display-name metadata is optional. Some cloud/OEM providers support
            // openInputStream() but throw from query(); still allow playback.
            try (Cursor cursor = getContext().getContentResolver().query(
                    selectedUri, new String[]{android.provider.OpenableColumns.DISPLAY_NAME},
                    null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int nameIndex = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                    if (nameIndex >= 0) {
                        String displayName = cursor.getString(nameIndex);
                        if (displayName != null && !displayName.trim().isEmpty()) title = displayName.trim();
                    }
                }
            } catch (Throwable nameError) {
                Log.w(TAG, "Selected video provider did not disclose display name.", nameError);
            }

            Activity activity = getActivity();
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
                result.put("error", "Màn hình ứng dụng đã đóng trước khi mở video.");
                call.resolve(result);
                return;
            }
            Intent playerIntent = new Intent(activity, NativeVideoPlayerActivity.class);
            playerIntent.setAction(Intent.ACTION_VIEW);
            playerIntent.setDataAndType(selectedUri,
                mimeType == null || mimeType.trim().isEmpty() ? "video/*" : mimeType.trim());
            playerIntent.setClipData(ClipData.newRawUri(
                title == null || title.trim().isEmpty() ? "video" : title, selectedUri));
            playerIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            playerIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            activity.startActivity(playerIntent);

            result.put("opened", true);
            result.put("title", title == null ? "Video" : title);
            result.put("mimeType", mimeType == null ? "" : mimeType);
            call.resolve(result);
        } catch (SecurityException error) {
            result.put("error", "Android không cấp quyền đọc video đã chọn. Hãy chọn lại tệp.");
            call.resolve(result);
        } catch (Throwable error) {
            result.put("error", error.getMessage() == null
                ? "Không chuyển được video đã chọn sang trình phát." : error.getMessage());
            call.resolve(result);
        }
    }

    @PluginMethod
    public void updateNativeVideoSurfaceBounds(PluginCall call) {
        final double x = call.getDouble("x", 0.0);
        final double y = call.getDouble("y", 0.0);
        final double width = call.getDouble("width", 0.0);
        final double height = call.getDouble("height", 0.0);
        final boolean visible = call.getBoolean("visible", false);
        final long generation = call.getData().optLong("generation", -1L);
        Activity activity = getActivity();
        final double pixelRatio = activity == null ? 1.0 : call.getDouble("pixelRatio",
            (double) activity.getResources().getDisplayMetrics().density);
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("error", "Màn hình ứng dụng không còn hoạt động.");
            call.resolve(result);
            return;
        }
        activity.runOnUiThread(() -> {
            JSObject result = new JSObject();
            final boolean show = visible && width > 0.5 && height > 0.5;
            try {
                if (!acceptNativeVideoSurfaceRequest(generation, VIDEO_SURFACE_MEDIA3, show)) {
                    result.put("ok", true);
                    result.put("stale", true);
                    result.put("visible", false);
                    call.resolve(result);
                    return;
                }
                nativeMedia3BoundsX = x;
                nativeMedia3BoundsY = y;
                nativeMedia3BoundsWidth = width;
                nativeMedia3BoundsHeight = height;
                nativeMedia3BoundsPixelRatio = pixelRatio;
                nativeMedia3BoundsVisible = show;
                if (!show || nativeVideoSurfaceOwner != VIDEO_SURFACE_MEDIA3) {
                    if (nativeVideoSurfaceView != null) nativeVideoSurfaceView.setVisibility(View.GONE);
                    result.put("ok", true);
                    result.put("pending", show);
                    result.put("visible", false);
                    call.resolve(result);
                    return;
                }
                applyNativeVideoSurfaceBounds(activity);
                result.put("ok", true);
                result.put("visible", true);
                call.resolve(result);
            } catch (Throwable error) {
                result.put("ok", false);
                result.put("error", error.getMessage() == null ? "Không gắn được bề mặt video Media3." : error.getMessage());
                call.resolve(result);
            }
        });
    }

    private void applyNativeVideoSurfaceBounds(Activity activity) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()
                || nativeVideoSurfaceOwner != VIDEO_SURFACE_MEDIA3 || !nativeMedia3BoundsVisible) {
            return;
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        View content = activity.findViewById(android.R.id.content);
        if (webView == null || !(content instanceof FrameLayout)) {
            throw new IllegalStateException("Không tìm thấy vùng hiển thị WebView để gắn Media3.");
        }
        FrameLayout host = (FrameLayout) content;
        ensureNativeVideoSurface(activity, host);
        // Never expose the native PlayerView's black shutter while its MediaController
        // connection is still pending. The connection listener reapplies the latest
        // accepted bounds as soon as the controller is attached.
        if (nativeVideoSurfaceView == null || nativeVideoSurfaceController == null
                || nativeVideoSurfaceView.getPlayer() != nativeVideoSurfaceController) {
            if (nativeVideoSurfaceView != null) nativeVideoSurfaceView.setVisibility(View.GONE);
            return;
        }
        int[] webLocation = new int[2];
        int[] hostLocation = new int[2];
        webView.getLocationOnScreen(webLocation);
        host.getLocationOnScreen(hostLocation);
        float scale = (float) nativeMedia3BoundsPixelRatio;
        if (!Float.isFinite(scale) || scale < 0.5f || scale > 10f) {
            scale = activity.getResources().getDisplayMetrics().density;
        }
        // getLocationOnScreen(webLocation) already includes the content host's
        // padding offset. Subtracting host padding again shifts the native
        // surface away from the WebView viewport (visible as a black edge after
        // landscape/inset changes on devices such as HONOR).
        int left = Math.round(webLocation[0] - hostLocation[0]
            + (float) nativeMedia3BoundsX * scale);
        int top = Math.round(webLocation[1] - hostLocation[1]
            + (float) nativeMedia3BoundsY * scale);
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
            Math.max(1, Math.round((float) nativeMedia3BoundsWidth * scale)),
            Math.max(1, Math.round((float) nativeMedia3BoundsHeight * scale))
        );
        params.leftMargin = left;
        params.topMargin = top;
        nativeVideoSurfaceView.setLayoutParams(params);
        nativeVideoSurfaceView.setVisibility(View.VISIBLE);
        nativeVideoSurfaceView.bringToFront();
    }

    private void ensureNativeVideoSurface(Activity activity, FrameLayout host) {
        if (nativeVideoSurfaceView != null && nativeVideoSurfaceView.getParent() == host) {
            // Reuse a healthy surface or leave an in-flight connection alone.
            // If the previous MediaController connection completed exceptionally
            // (or was cancelled), rebuild it instead of merely showing a PlayerView
            // that has no Player attached.
            if (nativeVideoSurfaceController != null) {
                // NativeVideoPlayerActivity temporarily owns the same MediaSession
                // during system PiP. Reattach the MainActivity surface after PiP exits.
                if (nativeVideoSurfaceView.getPlayer() != nativeVideoSurfaceController) {
                    nativeVideoSurfaceView.setPlayer(nativeVideoSurfaceController);
                }
                return;
            }
            ListenableFuture<MediaController> pending = nativeVideoSurfaceControllerFuture;
            if (pending != null && !pending.isDone() && !pending.isCancelled()) return;
            if (pending != null && !pending.isCancelled()) {
                try {
                    MediaController recoveredController = pending.get();
                    if (recoveredController != null) {
                        nativeVideoSurfaceController = recoveredController;
                        nativeVideoSurfaceView.setPlayer(recoveredController);
                        return;
                    }
                } catch (Throwable connectionFailed) {
                    Log.w(TAG, "Previous Media3 surface connection failed; retrying", connectionFailed);
                }
            }
        }
        releaseNativeVideoSurface();
        PlayerView surface = (PlayerView) LayoutInflater.from(activity)
            .inflate(R.layout.vl_native_media3_surface, host, false);
        surface.setUseController(false);
        surface.setClickable(false);
        surface.setFocusable(false);
        surface.setFocusableInTouchMode(false);
        nativeVideoSurfaceHost = host;
        nativeVideoSurfaceView = surface;
        host.addView(surface, new FrameLayout.LayoutParams(1, 1));
        surface.setVisibility(View.INVISIBLE);

        SessionToken token = new SessionToken(activity,
            new ComponentName(activity, NativeVideoPlaybackService.class));
        ListenableFuture<MediaController> future =
            new MediaController.Builder(activity, token).buildAsync();
        nativeVideoSurfaceControllerFuture = future;
        future.addListener(() -> {
            if (nativeVideoSurfaceView != surface || future.isCancelled()) {
                MediaController.releaseFuture(future);
                return;
            }
            try {
                MediaController controller = future.get();
                if (nativeVideoSurfaceView == surface) {
                    nativeVideoSurfaceController = controller;
                    surface.setPlayer(controller);
                    Activity currentActivity = getActivity();
                    if (currentActivity != null && !currentActivity.isFinishing()
                            && !currentActivity.isDestroyed()
                            && nativeVideoSurfaceOwner == VIDEO_SURFACE_MEDIA3
                            && nativeMedia3BoundsVisible) {
                        applyNativeVideoSurfaceBounds(currentActivity);
                    }
                } else {
                    MediaController.releaseFuture(future);
                }
            } catch (Throwable error) {
                Log.e(TAG, "Media3 React video surface session connection failed", error);
                if (nativeVideoSurfaceView == surface) surface.setVisibility(View.GONE);
            }
        }, ContextCompat.getMainExecutor(activity));
    }

    private void releaseNativeVideoSurface() {
        PlayerView surface = nativeVideoSurfaceView;
        nativeVideoSurfaceView = null;
        if (nativeVideoSurfaceOwner == VIDEO_SURFACE_MEDIA3) nativeVideoSurfaceOwner = VIDEO_SURFACE_NONE;
        nativeVideoSurfaceHost = null;
        MediaController controller = nativeVideoSurfaceController;
        nativeVideoSurfaceController = null;
        if (surface != null) {
            try { surface.setPlayer(null); } catch (Throwable ignored) {}
            try {
                if (surface.getParent() instanceof ViewGroup) {
                    ((ViewGroup) surface.getParent()).removeView(surface);
                }
            } catch (Throwable ignored) {}
        }
        ListenableFuture<MediaController> future = nativeVideoSurfaceControllerFuture;
        nativeVideoSurfaceControllerFuture = null;
        if (future != null) {
            try { MediaController.releaseFuture(future); } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void startNativeMusicPlayback(PluginCall call) {
        String tracksJson = call.getString("tracksJson", "[]");
        int startIndex = call.getInt("startIndex", 0);
        double volume = call.getDouble("volume", 100.0);
        try {
            Intent intent = new Intent(getContext(), NativeMusicPlaybackService.class);
            intent.setAction("vl.music.START");
            intent.putExtra("tracksJson", tracksJson);
            intent.putExtra("startIndex", startIndex);
            intent.putExtra("volume", (float) volume);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) getContext().startForegroundService(intent);
            else getContext().startService(intent);
            JSObject ret = new JSObject(); ret.put("ok", true); ret.put("service", "NativeMusicPlaybackService"); call.resolve(ret);
        } catch (Throwable error) {
            JSObject ret = new JSObject(); ret.put("ok", false); ret.put("error", error.getMessage()); call.resolve(ret);
        }
    }

    @PluginMethod
    public void controlNativeMusicPlayback(PluginCall call) {
        String action = call.getString("action", "pause");
        Log.w("VLMedia3Bridge", "MEDIA3_DIAG bridge_control action=" + action
            + " byUser=" + Boolean.TRUE.equals(call.getBoolean("byUser", false))
            + " positionMs=" + call.getLong("positionMs", 0L));
        Intent intent = new Intent(getContext(), NativeMusicPlaybackService.class);
        intent.putExtra("control", action);
        intent.putExtra("positionMs", call.getLong("positionMs", 0L));
        intent.putExtra("byUser", Boolean.TRUE.equals(call.getBoolean("byUser", false)));
        Double volumeValue = call.getDouble("volume", 100.0);
        intent.putExtra("volume", volumeValue != null ? volumeValue.floatValue() : 100.0f);
        try {
            if (!NativeMusicPlaybackService.isServiceRunning()) {
                SharedPreferences prefs = getContext().getSharedPreferences("vl_native_music_state", Context.MODE_PRIVATE);
                SharedPreferences.Editor edit = prefs.edit();
                if ("pause".equalsIgnoreCase(action)) {
                    edit.putBoolean("wants_play", false).putBoolean("is_playing", false);
                    if (Boolean.TRUE.equals(call.getBoolean("byUser", false))) edit.putBoolean("user_paused", true);
                } else if ("volume".equalsIgnoreCase(action)) {
                    edit.putFloat("volume", volumeValue != null ? volumeValue.floatValue() : 100.0f);
                } else if ("seek".equalsIgnoreCase(action)) {
                    edit.putLong("position_ms", Math.max(0L, call.getLong("positionMs", 0L)));
                } else if ("stop".equalsIgnoreCase(action)) {
                    edit.clear().putBoolean("explicitly_stopped", true)
                        .putBoolean("wants_play", false).putBoolean("is_playing", false)
                        .putBoolean("user_paused", false).putString("channel", "music");
                } else {
                    JSObject ret = new JSObject(); ret.put("ok", false);
                    ret.put("error", "Native Music service chưa có phiên phát đang hoạt động.");
                    call.resolve(ret); return;
                }
                edit.apply();
                JSObject ret = new JSObject(); ret.put("ok", true); ret.put("deferred", true);
                call.resolve(ret); return;
            }
            // The existing MediaSessionService is already foreground. Deliver
            // controls without requesting another foreground-service promotion.
            getContext().startService(intent);
            JSObject ret = new JSObject(); ret.put("ok", true); call.resolve(ret);
        } catch (Throwable error) {
            JSObject ret = new JSObject(); ret.put("ok", false); ret.put("error", error.getMessage()); call.resolve(ret);
        }
    }

    @PluginMethod
    public void controlNativeVideoPlayback(PluginCall call) {
        String action = call.getString("action", "pause");
        Log.w("VLVideoMedia3Bridge", "MEDIA3_DIAG video_bridge_control action=" + action
            + " byUser=" + Boolean.TRUE.equals(call.getBoolean("byUser", false))
            + " positionMs=" + call.getLong("positionMs", 0L));
        Intent intent = new Intent(getContext(), NativeVideoPlaybackService.class);
        intent.putExtra("control", action);
        intent.putExtra("positionMs", call.getLong("positionMs", 0L));
        intent.putExtra("byUser", Boolean.TRUE.equals(call.getBoolean("byUser", false)));
        Double volumeValue = call.getDouble("volume", 100.0);
        intent.putExtra("volume", volumeValue != null ? volumeValue.floatValue() : 100.0f);
        try {
            if (!NativeVideoPlaybackService.isServiceRunning()) {
                SharedPreferences prefs = getContext().getSharedPreferences("vl_native_video_state", Context.MODE_PRIVATE);
                SharedPreferences.Editor edit = prefs.edit();
                if ("pause".equalsIgnoreCase(action)) {
                    edit.putBoolean("wants_play", false).putBoolean("is_playing", false);
                    if (Boolean.TRUE.equals(call.getBoolean("byUser", false))) edit.putBoolean("user_paused", true);
                } else if ("volume".equalsIgnoreCase(action)) {
                    edit.putFloat("volume", volumeValue != null ? volumeValue.floatValue() : 100.0f);
                } else if ("seek".equalsIgnoreCase(action)) {
                    edit.putLong("position_ms", Math.max(0L, call.getLong("positionMs", 0L)));
                } else if ("stop".equalsIgnoreCase(action)) {
                    edit.clear().putBoolean("explicitly_stopped", true)
                        .putBoolean("wants_play", false).putBoolean("is_playing", false)
                        .putBoolean("user_paused", false).putString("channel", "video");
                } else {
                    JSObject ret = new JSObject(); ret.put("ok", false);
                    ret.put("error", "Native Video service chưa có phiên phát đang hoạt động.");
                    call.resolve(ret); return;
                }
                edit.apply();
                JSObject ret = new JSObject(); ret.put("ok", true); ret.put("deferred", true);
                call.resolve(ret); return;
            }
            getContext().startService(intent);
            JSObject ret = new JSObject(); ret.put("ok", true); call.resolve(ret);
        } catch (Throwable error) {
            JSObject ret = new JSObject(); ret.put("ok", false); ret.put("error", error.getMessage()); call.resolve(ret);
        }
    }

    @PluginMethod
    public void getNativeVideoPlaybackState(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            SharedPreferences prefs = getContext().getSharedPreferences("vl_native_video_state", Context.MODE_PRIVATE);
            String queueJson = prefs.getString("queue_json", "[]");
            JSONArray queue = new JSONArray(queueJson);
            int index = Math.max(0, Math.min(Math.max(0, queue.length() - 1), prefs.getInt("track_index", 0)));
            JSONObject track = queue.optJSONObject(index);
            boolean active = track != null;
            ret.put("channel", "video");
            ret.put("active", active);
            ret.put("trackId", active ? track.optString("id", "") : "");
            ret.put("title", active ? track.optString("title", "") : "");
            ret.put("artist", active ? track.optString("artist", "") : "");
            ret.put("audioPreviewUrl", active
                ? track.optString("fullTrackAudioUrl", track.optString("audioPreviewUrl", "")) : "");
            ret.put("playing", active && prefs.getBoolean("is_playing", false));
            ret.put("wantsPlay", active && prefs.getBoolean("wants_play", false));
            ret.put("userPaused", prefs.getBoolean("user_paused", false));
            ret.put("explicitlyStopped", prefs.getBoolean("explicitly_stopped", false));
            ret.put("stoppedTrackId", prefs.getString("stopped_track_id", ""));
            ret.put("positionMs", Math.max(0L, prefs.getLong("position_ms", 0L)));
            ret.put("index", index);
            ret.put("queueJson", queueJson);
            ret.put("volume", prefs.getFloat("volume", 100f));
            int playbackState = prefs.getInt("playback_state", 0);
            ret.put("playbackState", playbackState);
            ret.put("playbackStateName", prefs.getString("playback_state_name", "IDLE"));
            ret.put("loading", active && playbackState == 2);
            ret.put("durationMs", Math.max(0L, prefs.getLong("duration_ms", 0L)));
            ret.put("error", prefs.getString("last_error", ""));
        } catch (Throwable error) {
            ret.put("active", false);
            ret.put("error", "Không đọc được trạng thái video: " + error.getMessage());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getNativeMusicPlaybackState(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            SharedPreferences prefs = getContext().getSharedPreferences("vl_native_music_state", Context.MODE_PRIVATE);
            String queueJson = prefs.getString("queue_json", "[]");
            JSONArray queue = new JSONArray(queueJson);
            int index = Math.max(0, Math.min(Math.max(0, queue.length() - 1), prefs.getInt("track_index", 0)));
            JSONObject track = queue.optJSONObject(index);
            String channel = prefs.getString("channel", "music");
            boolean active = track != null;
            ret.put("channel", channel);
            ret.put("active", active);
            // "active" means a persisted queue item exists; it does not prove the
            // MediaSessionService process is alive. JS must not reuse a stale queue
            // after Android has destroyed the foreground service.
            ret.put("serviceRunning", NativeMusicPlaybackService.isServiceRunning());
            ret.put("trackId", active ? track.optString("id", "") : "");
            ret.put("title", active ? track.optString("title", "") : "");
            ret.put("artist", active ? track.optString("artist", "") : "");
            ret.put("audioPreviewUrl", active
                ? track.optString("fullTrackAudioUrl", track.optString("audioPreviewUrl", "")) : "");
            ret.put("playing", active && prefs.getBoolean("is_playing", false));
            ret.put("wantsPlay", active && prefs.getBoolean("wants_play", false));
            ret.put("userPaused", prefs.getBoolean("user_paused", false));
            ret.put("explicitlyStopped", prefs.getBoolean("explicitly_stopped", false));
            ret.put("stoppedTrackId", prefs.getString("stopped_track_id", ""));
            ret.put("positionMs", Math.max(0L, prefs.getLong("position_ms", 0L)));
            ret.put("index", index);
            ret.put("queueJson", queueJson);
            ret.put("volume", prefs.getFloat("volume", 1f));
            int playbackState = prefs.getInt("playback_state", 0);
            ret.put("playbackState", playbackState);
            ret.put("playbackStateName", prefs.getString("playback_state_name", "IDLE"));
            ret.put("loading", active && playbackState == 2);
            ret.put("durationMs", Math.max(0L, prefs.getLong("duration_ms", 0L)));
            ret.put("error", prefs.getString("last_error", ""));
        } catch (Throwable error) {
            ret.put("active", false);
            ret.put("error", "Không đọc được trạng thái nhạc nền: " + error.getMessage());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void showAppLiveUpdateNotice(PluginCall call) {
        String title = call.getString("title", "VĨ LƯƠNG BUSINESS");
        String message = call.getString("message", "");
        String severity = call.getString("severity", "info");
        long durationMs = call.getLong("durationMs", 8000L);
        boolean posted = AppNoticeLiveUpdate.show(getContext(), title, message, severity, durationMs);
        JSObject ret = new JSObject();
        ret.put("posted", posted);
        ret.put("supported", Build.VERSION.SDK_INT >= 36);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelAppLiveUpdateNotice(PluginCall call) {
        AppNoticeLiveUpdate.cancel(getContext());
        JSObject ret = new JSObject();
        ret.put("cancelled", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateMediaSession(PluginCall call) {
        String title = call.getString("title", "");
        String artist = call.getString("artist", "");
        String artworkUrl = call.getString("artworkUrl", "");
        boolean playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        boolean buffering = Boolean.TRUE.equals(call.getBoolean("loading", false));
        boolean video = "video".equalsIgnoreCase(call.getString("channel", "music"));
        boolean active = call.getData().has("active")
            ? Boolean.TRUE.equals(call.getBoolean("active", false))
            : (!title.trim().isEmpty() || playing);
        long positionMs = call.getLong("positionMs", 0L);
        long durationMs = call.getLong("durationMs", 0L);
        boolean hasNext = Boolean.TRUE.equals(call.getBoolean("hasNext", false));
        boolean hasPrevious = Boolean.TRUE.equals(call.getBoolean("hasPrevious", false));
        AiForegroundService.updateMediaSessionState(getContext(), active, playing, buffering, video, title, artist, positionMs, durationMs, hasNext, hasPrevious, artworkUrl);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearMediaSession(PluginCall call) {
        AiForegroundService.clearMediaSessionState(getContext());
        JSObject ret = new JSObject();
        ret.put("cleared", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void showLockScreenOverlay(PluginCall call) {
        boolean visible = call.getBoolean("visible", true);
        Activity activity = getActivity();

        if (!visible) {
            pendingLockScreenWake = null;
            pendingLockScreenWakeDetected = false;
            pendingLockScreenRemainder = null;
            AiForegroundService.hideOverlayBubble(getContext());
            emitLockScreenWakeEvent(false, false, null);
            if (activity instanceof MainActivity) {
                ((MainActivity) activity).setLockScreenOverlayActive(false);
            }
            if (activity != null) {
                KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
                if (km != null && km.isKeyguardLocked()) {
                    activity.runOnUiThread(() -> activity.moveTaskToBack(true));
                }
            }
            JSObject ret = new JSObject();
            ret.put("shown", false);
            call.resolve(ret);
            return;
        }

        if (AiForegroundService.lockScreenAssistantEnabled) {
            AiForegroundService.setWakeListenerPaused(true);
            AiForegroundService.showOverlayBubble(getContext());
            if (activity instanceof MainActivity) {
                ((MainActivity) activity).setLockScreenOverlayActive(true);
            }
            Intent wakeIntent = new Intent(getContext(), MainActivity.class);
            wakeIntent.putExtra(MainActivity.EXTRA_LOCK_SCREEN_WAKE, true);
            wakeIntent.putExtra(MainActivity.EXTRA_WAKE_WORD_DETECTED, true);
            wakeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            getContext().startActivity(wakeIntent);
        }
        JSObject ret = new JSObject();
        ret.put("shown", AiForegroundService.lockScreenAssistantEnabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void showFloatingBubble(PluginCall call) {
        boolean visible = call.getBoolean("visible", false);
        Context ctx = getContext();
        if (!visible) {
            FloatingBubbleService.dismissSession(ctx, 0L);
            JSObject ret = new JSObject();
            ret.put("shown", false);
            ret.put("overlayGranted", isOverlayGrantedInternal());
            call.resolve(ret);
            return;
        }
        if (!FloatingBubbleService.canDrawOverlaySafely(ctx)) {
            JSObject ret = new JSObject();
            ret.put("shown", false);
            ret.put("overlayGranted", false);
            ret.put("permissionRequired", true);
            call.resolve(ret);
            return;
        }
        KeyguardManager km = (KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
        boolean locked = km != null && km.isKeyguardLocked();
        String trigger = call.getString("trigger", "manual_trigger");
        String remainder = call.getString("remainder", "");
        long sessionId = FloatingBubbleService.startWakeSession(ctx, remainder, locked, trigger);
        JSObject ret = new JSObject();
        ret.put("shown", sessionId > 0L);
        ret.put("sessionId", sessionId);
        ret.put("overlayGranted", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void acknowledgeNativeVoiceCommand(PluginCall call) {
        Long sidObj = call.getLong("sessionId");
        long sid = sidObj != null ? sidObj : 0L;
        FloatingBubbleService.acknowledgeJsCommand(sid);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateFloatingBubbleState(PluginCall call) {
        Long sidObj = call.getLong("sessionId");
        long sid = sidObj != null ? sidObj : 0L;
        String state = call.getString("state", "idle");
        String text = call.getString("text", "");
        FloatingBubbleService.updateStateFromJs(sid, state, text);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void dismissFloatingBubble(PluginCall call) {
        Long sidObj = call.getLong("sessionId");
        long sid = sidObj != null ? sidObj : 0L;
        FloatingBubbleService.dismissSession(getContext(), sid);
        JSObject ret = new JSObject();
        ret.put("dismissed", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getFloatingBubbleState(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("visible", FloatingBubbleService.isOverlayVisible());
        ret.put("active", FloatingBubbleService.isSessionActive());
        ret.put("sessionId", FloatingBubbleService.getCurrentSessionId());
        ret.put("state", FloatingBubbleService.getCurrentState().name().toLowerCase(Locale.ROOT));
        ret.put("text", FloatingBubbleService.getCurrentCaption());
        ret.put("overlayGranted", isOverlayGrantedInternal());
        ret.put("serviceRunning", AiForegroundService.isServiceRunning());
        ret.put("micFgsActive", AiForegroundService.isMicForegroundTypeActive());
        call.resolve(ret);
    }

    private static final String APP_ICON_CACHE_PREFS = "vl_app_icon_png_cache_v1";
    private static final String APP_ICON_CACHE_INDEX = "__keys";
    private static final int MAX_CACHED_APP_ICONS = 180;

    private static String profileKey(int profileId, String packageName) {
        return String.valueOf(profileId) + ":" + (packageName == null ? "" : packageName.trim());
    }

    private static int resolveProfileId(UserHandle profile, int fallback) {
        if (profile == null) return fallback;
        try {
            Matcher matcher = Pattern.compile("UserHandle\\{(-?\\d+)\\}").matcher(String.valueOf(profile));
            if (matcher.find()) return Math.max(0, Integer.parseInt(matcher.group(1)));
        } catch (Throwable ignored) {
        }
        return fallback;
    }

    private String drawableToSmallPngBase64(Drawable drawable) {
        if (drawable == null) return "";
        Bitmap bitmap = null;
        Bitmap sourceBitmap = null;
        try {
            final int size = 36;
            if (drawable instanceof BitmapDrawable && ((BitmapDrawable) drawable).getBitmap() != null) {
                sourceBitmap = ((BitmapDrawable) drawable).getBitmap();
                bitmap = Bitmap.createScaledBitmap(sourceBitmap, size, size, true);
            } else {
                bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bitmap);
                drawable.setBounds(0, 0, size, size);
                drawable.draw(canvas);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, baos);
            byte[] bytes = baos.toByteArray();
            if (bytes.length == 0) return "";
            return "data:image/png;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
        } catch (Throwable ignored) {
            return "";
        } finally {
            // Never recycle the PackageManager/LauncherApps bitmap itself.
            if (bitmap != null && bitmap != sourceBitmap && !bitmap.isRecycled()) {
                try { bitmap.recycle(); } catch (Throwable ignored) {}
            }
        }
    }

    private String extractProfiledAppIconBase64(
            Context context,
            PackageManager pm,
            ApplicationInfo appInfo,
            LauncherActivityInfo launcherActivity,
            String profileId
    ) {
        if (context == null || pm == null || appInfo == null || appInfo.packageName == null) return "";
        String pkg = appInfo.packageName;
        long lastUpdateTime = 0L;
        try {
            lastUpdateTime = pm.getPackageInfo(pkg, 0).lastUpdateTime;
        } catch (Throwable ignored) {
        }
        String versionTag = String.valueOf(Math.max(0L, lastUpdateTime));
        String cacheKey = "png_" + String.valueOf(profileId) + "_" + Integer.toHexString(pkg.hashCode()) + "_" + versionTag;
        SharedPreferences cache = context.getSharedPreferences(APP_ICON_CACHE_PREFS, Context.MODE_PRIVATE);
        String cached = cache.getString(cacheKey, "");
        if (cached != null && cached.startsWith("data:image/png;base64,")) return cached;

        Drawable drawable = null;
        try {
            // LauncherActivityInfo returns the icon for the specific Android user/profile,
            // including the system badge used to distinguish a work/clone profile.
            if (launcherActivity != null) drawable = launcherActivity.getBadgedIcon(0);
        } catch (Throwable ignored) {
        }
        if (drawable == null) {
            try { drawable = pm.getApplicationIcon(appInfo); } catch (Throwable ignored) {}
        }
        if (drawable == null) {
            try {
                Intent launch = pm.getLaunchIntentForPackage(pkg);
                if (launch != null && launch.getComponent() != null) drawable = pm.getActivityIcon(launch.getComponent());
            } catch (Throwable ignored) {
            }
        }

        String encoded = drawableToSmallPngBase64(drawable);
        if (!encoded.isEmpty()) {
            try {
                Set<String> keys = new HashSet<>(cache.getStringSet(APP_ICON_CACHE_INDEX, new HashSet<>()));
                if (!keys.contains(cacheKey) && keys.size() >= MAX_CACHED_APP_ICONS) {
                    String oldest = keys.iterator().next();
                    keys.remove(oldest);
                    cache.edit().remove(oldest).apply();
                }
                keys.add(cacheKey);
                cache.edit().putString(cacheKey, encoded).putStringSet(APP_ICON_CACHE_INDEX, keys).apply();
            } catch (Throwable ignored) {
            }
        }
        return encoded;
    }

    private String extractAppIconBase64(PackageManager pm, ApplicationInfo appInfo) {
        return extractProfiledAppIconBase64(getContext(), pm, appInfo, null, "0");
    }

    private boolean isRelevantCommunicationOrFinancePackage(String pkgLower) {
        return pkgLower.contains("zalo")
            || pkgLower.contains("facebook.orca")
            || pkgLower.contains("facebook.mlite")
            || pkgLower.contains("messenger")
            || pkgLower.contains("telegram")
            || pkgLower.contains("viber")
            || pkgLower.contains("whatsapp")
            || pkgLower.contains("vcb")
            || pkgLower.contains("vietcombank")
            || pkgLower.contains("mbmobile")
            || pkgLower.contains("techcombank")
            || pkgLower.contains("momo")
            || pkgLower.contains("zalopay")
            || pkgLower.contains("viettelpay")
            || pkgLower.contains("vtpay")
            || pkgLower.contains("vnptpay")
            || pkgLower.contains("bidv")
            || pkgLower.contains("acb")
            || pkgLower.contains("tpb")
            || pkgLower.contains("gprsandroid")
            || pkgLower.contains("vietinbank")
            || pkgLower.contains("sacombank")
            || pkgLower.contains("agribank")
            || pkgLower.contains("myvib")
            || pkgLower.contains("vpbank")
            || pkgLower.contains("hdbank")
            || pkgLower.contains("seabank")
            || pkgLower.contains("ocb.omni")
            || pkgLower.contains("smartbank")
            || pkgLower.contains("shb.mobile")
            || pkgLower.contains("cake.app")
            || pkgLower.contains("timo")
            || pkgLower.contains("eximbank")
            || pkgLower.contains("vnpay")
            || pkgLower.contains("ewallet")
            || pkgLower.contains("mms")
            || pkgLower.contains("messaging")
            || pkgLower.contains("dialer")
            || pkgLower.contains("incallui")
            || pkgLower.contains("telecom")
            // Delivery / transport apps selected by default
            || pkgLower.contains("grab")
            || pkgLower.contains("ahamove")
            || pkgLower.contains("ghn")
            || pkgLower.contains("ghtk")
            || pkgLower.contains("viettelpost")
            || pkgLower.contains("jtexpress")
            || pkgLower.contains("ninjavan")
            || pkgLower.contains("shopeefood")
            || pkgLower.contains("grabfood")
            || pkgLower.contains("beapp")
            // Weather, calendar and alarm apps selected by default
            || pkgLower.contains("weather")
            || pkgLower.contains("accuweather")
            || pkgLower.contains("calendar")
            || pkgLower.contains("deskclock")
            || pkgLower.contains("alarmclock")
            || pkgLower.contains("clock")
            || pkgLower.contains("gojek")
            || pkgLower.contains("greensm")
            || pkgLower.contains("gsm.customer");
    }

    private String detectAppCategory(String pkgLower, boolean isSystem) {
        if (pkgLower.contains("vcb")
            || pkgLower.contains("vietcombank")
            || pkgLower.contains("mbmobile")
            || pkgLower.contains("techcombank")
            || pkgLower.contains("momo")
            || pkgLower.contains("bidv")
            || pkgLower.contains("acb")
            || pkgLower.contains("tpb")
            || pkgLower.contains("vietinbank")
            || pkgLower.contains("sacombank")
            || pkgLower.contains("agribank")
            || pkgLower.contains("vpbank")
            || pkgLower.contains("myvib")
            || pkgLower.contains("hdbank")
            || pkgLower.contains("seabank")
            || pkgLower.contains("ocb")
            || pkgLower.contains("smartbank")
            || pkgLower.contains("shb")
            || pkgLower.contains("cake")
            || pkgLower.contains("timo")
            || pkgLower.contains("eximbank")
            || pkgLower.contains("viettelpay")
            || pkgLower.contains("vtpay")
            || pkgLower.contains("vnptpay")
            || pkgLower.contains("vnpay")
            || pkgLower.contains("ewallet")
            || pkgLower.contains("bank")
            || pkgLower.contains("zalopay")) {
            return "bank";
        }
        if (pkgLower.contains("grab")
            || pkgLower.contains("ahamove")
            || pkgLower.contains("ghn")
            || pkgLower.contains("ghtk")
            || pkgLower.contains("viettelpost")
            || pkgLower.contains("jtexpress")
            || pkgLower.contains("ninjavan")
            || pkgLower.contains("shopeefood")
            || pkgLower.contains("grabfood")
            || pkgLower.contains("beapp")) {
            return "delivery";
        }
        if (pkgLower.contains("weather") || pkgLower.contains("accuweather")) {
            return "weather";
        }
        if (pkgLower.contains("calendar")) {
            return "calendar";
        }
        if (pkgLower.contains("deskclock") || pkgLower.contains("alarmclock") || pkgLower.contains("clock")) {
            return "alarm";
        }
        if (pkgLower.contains("zalo")
            || pkgLower.contains("facebook")
            || pkgLower.contains("orca")
            || pkgLower.contains("messenger")
            || pkgLower.contains("telegram")
            || pkgLower.contains("whatsapp")
            || pkgLower.contains("viber")
            || pkgLower.contains("wechat")
            || pkgLower.contains("weixin")
            || pkgLower.contains("tencent.mm")
            || pkgLower.contains("instagram")
            || pkgLower.contains("threads")
            || pkgLower.contains("line")
            || pkgLower.contains("signal")
            || pkgLower.contains("discord")
            || pkgLower.contains("skype")
            || pkgLower.contains("kakao")
            || pkgLower.contains("snapchat")
            || pkgLower.contains("imo")) {
            return "social";
        }
        return isSystem ? "system" : "business";
    }

    @PluginMethod
    public void getInstalledApps(PluginCall call) {
        BG_IO_EXECUTOR.execute(() -> {
            JSArray appsArray = new JSArray();
            int accessibleProfileCount = 1;
            String profileScanNote = "";
            try {
                Context ctx = getContext();
                if (ctx == null) {
                    JSObject emptyRet = new JSObject();
                    emptyRet.put("apps", appsArray);
                    call.resolve(emptyRet);
                    return;
                }
                PackageManager pm = ctx.getPackageManager();
                String selfPkg = ctx.getPackageName();
                // Android UIDs allocate 100,000 IDs per user/profile. Avoid hidden
                // UserHandle.getIdentifier() APIs so this compiles against public SDK stubs.
                int currentProfileId = Math.max(0, android.os.Process.myUid() / 100000);

                SharedPreferences prefs = ctx.getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE);
                boolean hasSavedSelection = prefs.contains(NotificationReaderService.KEY_MONITORED_PACKAGES);
                Set<String> savedMonitored = hasSavedSelection
                    ? new HashSet<>(prefs.getStringSet(NotificationReaderService.KEY_MONITORED_PACKAGES, new HashSet<>()))
                    : new HashSet<>();
                Set<String> scannedBefore = new HashSet<>(prefs.getStringSet("vl_scanned_package_names", new HashSet<>()));

                String defaultSmsPkg = "";
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                        String defSms = Telephony.Sms.getDefaultSmsPackage(ctx);
                        if (defSms != null) defaultSmsPkg = defSms;
                    }
                } catch (Exception ignored) {
                }

                Set<String> launchablePkgs = new HashSet<>();
                try {
                    Intent launcherIntent = new Intent(Intent.ACTION_MAIN);
                    launcherIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                    List<ResolveInfo> resolvedLaunchers = pm.queryIntentActivities(launcherIntent, 0);
                    if (resolvedLaunchers != null) {
                        for (ResolveInfo ri : resolvedLaunchers) {
                            if (ri != null && ri.activityInfo != null && ri.activityInfo.packageName != null) {
                                launchablePkgs.add(ri.activityInfo.packageName);
                            }
                        }
                    }
                } catch (Exception ignored) {
                }

                // Keep package visibility scoped by AndroidManifest.xml <queries>:
                // MAIN/LAUNCHER exposes apps the user can launch, while explicit package
                // entries cover supported messaging, media, maps, banks and system dialers.
                // Without QUERY_ALL_PACKAGES, PackageManager filters this list to those
                // visible packages; LauncherApps below separately handles accessible profiles.
                List<ApplicationInfo> allPackages = pm.getInstalledApplications(PackageManager.GET_META_DATA);
                Map<String, ApplicationInfo> appsByProfileKey = new HashMap<>();
                Map<String, Integer> profileIdByKey = new HashMap<>();
                Map<String, LauncherActivityInfo> launcherActivityByKey = new HashMap<>();
                Map<String, UserHandle> userHandleByKey = new HashMap<>();

                for (ApplicationInfo appInfo : allPackages) {
                    if (appInfo == null || appInfo.packageName == null) continue;
                    String pkg = appInfo.packageName;
                    if (pkg.equals(selfPkg)) continue;
                    boolean isSystem = (appInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
                    boolean isUpdatedSystem = (appInfo.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0;
                    boolean isUserApp = !isSystem || isUpdatedSystem;
                    boolean isLaunchable = launchablePkgs.contains(pkg);
                    String lower = pkg.toLowerCase(Locale.ROOT);
                    boolean isKeySystemComm = pkg.equals(defaultSmsPkg)
                        || lower.equals("com.android.mms")
                        || lower.equals("com.google.android.apps.messaging")
                        || lower.equals("com.samsung.android.messaging")
                        || lower.equals("com.android.incallui")
                        || lower.equals("com.google.android.dialer")
                        || lower.equals("com.android.dialer");

                    if (isUserApp || isLaunchable || isKeySystemComm) {
                        String key = profileKey(currentProfileId, pkg);
                        appsByProfileKey.put(key, appInfo);
                        profileIdByKey.put(key, currentProfileId);
                    }
                }

                // Enumerate each accessible Android user independently. Do not key by packageName:
                // Android clone/work profiles can legitimately expose the same package more than once.
                try {
                    LauncherApps launcherApps = (LauncherApps) ctx.getSystemService(Context.LAUNCHER_APPS_SERVICE);
                    if (launcherApps != null) {
                        List<UserHandle> profiles = launcherApps.getProfiles();
                        if (profiles != null) {
                            accessibleProfileCount = profiles.size();
                            for (UserHandle profile : profiles) {
                                final int profileId = resolveProfileId(profile, currentProfileId);
                                try {
                                    List<LauncherActivityInfo> profileActivities = launcherApps.getActivityList(null, profile);
                                    if (profileActivities == null) continue;
                                    for (LauncherActivityInfo activity : profileActivities) {
                                        ApplicationInfo profileApp = activity.getApplicationInfo();
                                        if (profileApp == null || profileApp.packageName == null || profileApp.packageName.equals(selfPkg)) continue;
                                        String key = profileKey(profileId, profileApp.packageName);
                                        if (!appsByProfileKey.containsKey(key)) {
                                            appsByProfileKey.put(key, profileApp);
                                            profileIdByKey.put(key, profileId);
                                        }
                                        if (!launcherActivityByKey.containsKey(key)) {
                                            launcherActivityByKey.put(key, activity);
                                            userHandleByKey.put(key, profile);
                                        }
                                    }
                                } catch (SecurityException profileDenied) {
                                    profileScanNote = "Android/MagicOS đã giới hạn truy cập một hồ sơ ứng dụng; bản kép trong hồ sơ đó có thể không xuất hiện.";
                                } catch (Throwable profileError) {
                                    profileScanNote = "Không đọc được đầy đủ danh sách ứng dụng của một hồ sơ Android.";
                                }
                            }
                        }
                    } else {
                        profileScanNote = "Thiết bị không cung cấp LauncherApps; chỉ quét được hồ sơ ứng dụng hiện tại.";
                    }
                } catch (SecurityException profileDenied) {
                    profileScanNote = "Android/MagicOS không cấp quyền liệt kê hồ sơ ứng dụng khác; không thể xác nhận đã quét mọi ứng dụng kép.";
                } catch (Throwable profileError) {
                    profileScanNote = "Không thể liệt kê hồ sơ ứng dụng bổ sung; kết quả chỉ gồm ứng dụng PackageManager hiện tại.";
                }

                Set<String> scannedNow = new HashSet<>(scannedBefore);
                scannedNow.addAll(appsByProfileKey.keySet());
                prefs.edit().putStringSet("vl_scanned_package_names", scannedNow).apply();

                int duplicatePackageCount = 0;
                Map<String, Integer> packageProfileCounts = new HashMap<>();
                for (String key : appsByProfileKey.keySet()) {
                    int split = key.indexOf(':');
                    String pkg = split >= 0 ? key.substring(split + 1) : key;
                    packageProfileCounts.put(pkg, packageProfileCounts.getOrDefault(pkg, 0) + 1);
                }
                for (Integer count : packageProfileCounts.values()) {
                    if (count != null && count > 1) duplicatePackageCount++;
                }
                if (profileScanNote.isEmpty()) {
                    profileScanNote = "Đã quét " + appsByProfileKey.size() + " mục trong " + accessibleProfileCount
                        + " hồ sơ Android có thể truy cập. Có " + duplicatePackageCount
                        + " package xuất hiện ở nhiều hồ sơ; MagicOS có thể vẫn ẩn một số bản kép.";
                }

                List<String> sortedKeys = new ArrayList<>(appsByProfileKey.keySet());
                Collections.sort(sortedKeys, (keyA, keyB) -> {
                    ApplicationInfo appA = appsByProfileKey.get(keyA);
                    ApplicationInfo appB = appsByProfileKey.get(keyB);
                    String labelA = keyA;
                    String labelB = keyB;
                    try {
                        LauncherActivityInfo launcherA = launcherActivityByKey.get(keyA);
                        CharSequence rawA = launcherA != null ? launcherA.getLabel() : pm.getApplicationLabel(appA);
                        if (rawA != null) labelA = rawA.toString();
                    } catch (Throwable ignored) {
                    }
                    try {
                        LauncherActivityInfo launcherB = launcherActivityByKey.get(keyB);
                        CharSequence rawB = launcherB != null ? launcherB.getLabel() : pm.getApplicationLabel(appB);
                        if (rawB != null) labelB = rawB.toString();
                    } catch (Throwable ignored) {
                    }
                    int byName = labelA.compareToIgnoreCase(labelB);
                    return byName != 0 ? byName : keyA.compareTo(keyB);
                });

                for (String appKey : sortedKeys) {
                    try {
                        ApplicationInfo appInfo = appsByProfileKey.get(appKey);
                        if (appInfo == null || appInfo.packageName == null) continue;
                        String pkg = appInfo.packageName;
                        String lower = pkg.toLowerCase(Locale.ROOT);
                        int profileId = profileIdByKey.getOrDefault(appKey, currentProfileId);
                        boolean isSystem = (appInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
                        LauncherActivityInfo launcherActivity = launcherActivityByKey.get(appKey);
                        CharSequence rawLabel = launcherActivity != null
                            ? launcherActivity.getLabel()
                            : pm.getApplicationLabel(appInfo);
                        String label = rawLabel != null ? rawLabel.toString().trim() : pkg;
                        if (label.isEmpty()) label = pkg;

                        boolean isPriorityComm = isRelevantCommunicationOrFinancePackage(lower);
                        boolean isNewlyDiscovered = !scannedBefore.contains(appKey) && !scannedBefore.contains(pkg);
                        boolean selected = hasSavedSelection
                            ? (savedMonitored.contains(appKey) || savedMonitored.contains(pkg) || (isNewlyDiscovered && isPriorityComm))
                            : isPriorityComm;
                        int packageProfiles = packageProfileCounts.getOrDefault(pkg, 1);
                        boolean isClone = packageProfiles > 1 && profileId != currentProfileId;
                        String profileLabel = profileId == currentProfileId
                            ? (packageProfiles > 1 ? "Bản gốc • Hồ sơ chính" : "Hồ sơ chính")
                            : (packageProfiles > 1 ? "Bản kép • Hồ sơ " + profileId : "Hồ sơ " + profileId);

                        JSObject obj = new JSObject();
                        obj.put("profileId", String.valueOf(profileId));
                        obj.put("profileLabel", profileLabel);
                        obj.put("isClone", isClone);
                        obj.put("packageName", pkg);
                        obj.put("name", label);
                        obj.put("isSystem", isSystem);
                        obj.put("installed", true);
                        obj.put("selected", selected);
                        obj.put("category", detectAppCategory(lower, isSystem));
                        String iconBase64 = extractProfiledAppIconBase64(ctx, pm, appInfo, launcherActivity, String.valueOf(profileId));
                        if (!iconBase64.isEmpty()) obj.put("iconBase64", iconBase64);
                        appsArray.put(obj);
                    } catch (Throwable ignored) {
                    }
                }
                currentProfileId = Math.max(0, currentProfileId);
            } catch (Throwable scanError) {
                profileScanNote = "Quét ứng dụng Android thất bại: " + (scanError.getMessage() == null ? scanError.getClass().getSimpleName() : scanError.getMessage());
            }

            JSObject ret = new JSObject();
            ret.put("apps", appsArray);
            ret.put("profileCount", accessibleProfileCount);
            ret.put("currentProfileId", String.valueOf(Math.max(0, android.os.Process.myUid() / 100000)));
            ret.put("profileScanNote", profileScanNote);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getInstalledAppInfo(PluginCall call) {
        final String packageName = call.getString("packageName", "").trim();
        final String requestedProfileId = call.getString("profileId", "");
        if (packageName.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("found", false);
            ret.put("error", "Thiếu package ứng dụng.");
            call.resolve(ret);
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            int currentProfileId = Math.max(0, android.os.Process.myUid() / 100000);
            int profileId = currentProfileId;
            try {
                if (requestedProfileId != null && !requestedProfileId.isEmpty() && !"current".equals(requestedProfileId)) {
                    profileId = Math.max(0, Integer.parseInt(requestedProfileId));
                }
            } catch (Exception ignored) {
            }
            ApplicationInfo appInfo = null;
            LauncherActivityInfo launcherActivity = null;
            if (profileId == currentProfileId) {
                try {
                    appInfo = pm.getApplicationInfo(packageName, PackageManager.GET_META_DATA);
                } catch (Throwable ignored) {
                }
            } else {
                try {
                    LauncherApps launcherApps = (LauncherApps) ctx.getSystemService(Context.LAUNCHER_APPS_SERVICE);
                    if (launcherApps != null) {
                        List<UserHandle> profiles = launcherApps.getProfiles();
                        if (profiles != null) {
                            for (UserHandle profile : profiles) {
                                if (resolveProfileId(profile, currentProfileId) != profileId) continue;
                                // LauncherApps can resolve installed apps in a profile even when
                                // that package has no launcher activity in the profile.
                                try {
                                    appInfo = launcherApps.getApplicationInfo(
                                        packageName,
                                        PackageManager.GET_META_DATA,
                                        profile
                                    );
                                } catch (Throwable ignored) {
                                }
                                try {
                                    List<LauncherActivityInfo> activities = launcherApps.getActivityList(packageName, profile);
                                    if (activities != null && !activities.isEmpty()) {
                                        launcherActivity = activities.get(0);
                                        if (appInfo == null) appInfo = launcherActivity.getApplicationInfo();
                                    }
                                } catch (Throwable ignored) {
                                }
                                break;
                            }
                        }
                    }
                } catch (Throwable ignored) {
                }
            }

            // If MagicOS hides the clone profile from LauncherApps, a recent
            // NotificationListener event still provides its exact profile/package.
            // Only use the current-profile icon as a best-effort label in that case.
            if (appInfo == null && profileId == currentProfileId) {
                try { appInfo = pm.getApplicationInfo(packageName, PackageManager.GET_META_DATA); } catch (Throwable ignored) {}
            }
            boolean foundInRequestedProfile = appInfo != null;
            JSObject ret = new JSObject();
            ret.put("profileId", String.valueOf(profileId));
            ret.put("profileLabel", profileId == currentProfileId ? "Hồ sơ chính" : "Hồ sơ " + profileId);
            ret.put("packageName", packageName);
            ret.put("installed", foundInRequestedProfile);
            ret.put("found", foundInRequestedProfile);
            if (appInfo != null) {
                boolean isSystem = (appInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
                String name = packageName;
                try {
                    CharSequence raw = launcherActivity != null ? launcherActivity.getLabel() : pm.getApplicationLabel(appInfo);
                    if (raw != null && raw.length() > 0) name = raw.toString();
                } catch (Throwable ignored) {
                }
                ret.put("name", name);
                ret.put("isSystem", isSystem);
                ret.put("category", detectAppCategory(packageName.toLowerCase(Locale.ROOT), isSystem));
                String icon = extractProfiledAppIconBase64(ctx, pm, appInfo, launcherActivity, String.valueOf(profileId));
                if (!icon.isEmpty()) ret.put("iconBase64", icon);
            } else {
                ret.put("name", packageName);
                ret.put("isSystem", false);
                ret.put("category", detectAppCategory(packageName.toLowerCase(Locale.ROOT), false));
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    @SuppressLint("BatteryLife")
    public void requestIgnoreBatteryOptimization(PluginCall call) {
        Context ctx = getContext();
        boolean alreadyIgnored = isBatteryIgnoredInternal();
        boolean opened = false;
        boolean usedFallback = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !alreadyIgnored) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            } catch (Exception ignored) {
                try {
                    Intent listIntent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    listIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(listIntent);
                    opened = true;
                    usedFallback = true;
                } catch (Exception ignored2) {
                    try {
                        Intent details = new Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + ctx.getPackageName())
                        );
                        details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(details);
                        opened = true;
                        usedFallback = true;
                    } catch (Exception ignored3) {
                        opened = false;
                    }
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("requested", opened || alreadyIgnored);
        ret.put("opened", opened);
        ret.put("ignored", isBatteryIgnoredInternal());
        ret.put("usedFallback", usedFallback);
        call.resolve(ret);
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        String target = "battery_optimization_settings";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent listIntent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                listIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(listIntent);
                opened = true;
            } catch (Exception ignored) {
                opened = false;
            }
        }
        if (!opened) {
            target = "app_details";
            try {
                Intent details = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(details);
                opened = true;
            } catch (Exception ignored) {
                opened = false;
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        ret.put("target", target);
        ret.put("ignored", isBatteryIgnoredInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void setFlashlight(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            && getContext().checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermissionCallback");
            return;
        }
        resolveFlashlightCall(call);
    }

    @PermissionCallback
    private void cameraPermissionCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            && getContext().checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            JSObject denied = new JSObject();
            denied.put("ok", false);
            denied.put("enabled", false);
            denied.put("permissionRequired", true);
            denied.put("error", "Chưa được cấp quyền Camera nên chưa thể bật đèn pin.");
            call.resolve(denied);
            return;
        }
        resolveFlashlightCall(call);
    }

    private void resolveFlashlightCall(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        String error = setFlashlightDirect(getContext(), enabled);
        JSObject ret = new JSObject();
        ret.put("ok", error == null);
        ret.put("enabled", error == null && enabled);
        if ("CAMERA_PERMISSION_REQUIRED".equals(error)) ret.put("permissionRequired", true);
        if (error != null) ret.put("error", "CAMERA_PERMISSION_REQUIRED".equals(error)
            ? "Cần cấp quyền Camera để điều khiển đèn pin, sau đó ra lệnh lại." : error);
        call.resolve(ret);
    }

    private static String setFlashlightDirect(Context context, boolean enabled) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && context.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                return "CAMERA_PERMISSION_REQUIRED";
            }
            CameraManager manager = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
            String[] ids = manager != null ? manager.getCameraIdList() : new String[0];
            String torchCameraId = null;
            if (manager != null) {
                for (String id : ids) {
                    android.hardware.camera2.CameraCharacteristics c = manager.getCameraCharacteristics(id);
                    Boolean hasFlash = c.get(android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE);
                    Integer facing = c.get(android.hardware.camera2.CameraCharacteristics.LENS_FACING);
                    if (Boolean.TRUE.equals(hasFlash) && (facing == null || facing == android.hardware.camera2.CameraCharacteristics.LENS_FACING_BACK)) {
                        torchCameraId = id;
                        break;
                    }
                }
            }
            if (manager == null || torchCameraId == null) return "Thiết bị không có đèn flash điều khiển được.";
            manager.setTorchMode(torchCameraId, enabled);
            return null;
        } catch (Exception e) {
            return e.getMessage() != null ? e.getMessage() : "Không điều khiển được đèn pin.";
        }
    }

    @PluginMethod
    public void setRingerMode(PluginCall call) {
        String mode = call.getString("mode", "normal");
        String error = setRingerModeDirect(getContext(), mode);
        boolean permissionRequired = "RINGER_POLICY_PERMISSION_REQUIRED".equals(error);
        JSObject ret = new JSObject();
        ret.put("ok", error == null);
        if (error == null) ret.put("mode", mode);
        if (permissionRequired) ret.put("permissionRequired", true);
        if (error != null) ret.put("error", permissionRequired
            ? "Cần cấp quyền Không làm phiền cho Vĩ Lương Business." : error);
        call.resolve(ret);
    }

    private static String setRingerModeDirect(Context context, String mode) {
        try {
            AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            NotificationManager notifications = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (audio == null) return "Không truy cập được bộ điều khiển âm thanh.";
            int target = "silent".equals(mode) ? AudioManager.RINGER_MODE_SILENT
                : "vibrate".equals(mode) ? AudioManager.RINGER_MODE_VIBRATE : AudioManager.RINGER_MODE_NORMAL;
            if (target != AudioManager.RINGER_MODE_NORMAL && Build.VERSION.SDK_INT >= 23
                && notifications != null && !notifications.isNotificationPolicyAccessGranted()) {
                return "RINGER_POLICY_PERMISSION_REQUIRED";
            }
            audio.setRingerMode(target);
            return null;
        } catch (Exception e) {
            return e.getMessage() != null ? e.getMessage() : "Không đổi được chế độ chuông.";
        }
    }

    /**
     * Last-resort native route for basic torch/ringer commands when the WebView
     * is not available to receive a voice transcript. Returns null when the
     * command is not one of these exact, unambiguous controls.
     */
    public static String tryExecuteNativeLockSafeDeviceCommand(Context context, String rawCommand) {
        if (context == null || rawCommand == null) return null;
        String norm = Normalizer.normalize(rawCommand, Normalizer.Form.NFD)
            .replaceAll("[\\p{InCombiningDiacriticalMarks}]", "")
            .replace('đ', 'd').replace('Đ', 'D')
            .toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
        norm = norm.replaceFirst("^(?:ok tro ly|hey vi luong|vi luong)\\s+", "");

        boolean flashlightOn = norm.matches("^(?:hay\\s+)?(?:bat|mo) den pin(?: len)?$") || norm.equals("bat den flash");
        boolean flashlightOff = norm.matches("^(?:hay\\s+)?(?:tat|ngung) den pin$") || norm.equals("tat den flash");
        if (flashlightOn || flashlightOff) {
            String error = setFlashlightDirect(context, flashlightOn);
            if (error == null) return flashlightOn ? "Đã bật đèn pin." : "Đã tắt đèn pin.";
            if ("CAMERA_PERMISSION_REQUIRED".equals(error)) return "Cần mở khóa điện thoại và cấp quyền Camera cho Vĩ Lương Business một lần để điều khiển đèn pin.";
            return "Không điều khiển được đèn pin: " + error;
        }

        String ringerMode = null;
        if (norm.matches("^(?:hay\\s+)?(?:tat chuong|im lang|che do im lang|khong lam phien)$")) ringerMode = "silent";
        else if (norm.matches("^(?:hay\\s+)?(?:bat rung|che do rung|chuyen sang rung)$")) ringerMode = "vibrate";
        else if (norm.matches("^(?:hay\\s+)?(?:bat chuong|mo chuong|che do binh thuong)$")) ringerMode = "normal";
        if (ringerMode != null) {
            String error = setRingerModeDirect(context, ringerMode);
            if (error == null) return "silent".equals(ringerMode) ? "Đã chuyển sang im lặng."
                : "vibrate".equals(ringerMode) ? "Đã chuyển sang chế độ rung." : "Đã bật chuông bình thường.";
            if ("RINGER_POLICY_PERMISSION_REQUIRED".equals(error)) return "Cần mở khóa điện thoại và cấp quyền Không làm phiền cho Vĩ Lương Business trước khi đổi sang im lặng hoặc rung.";
            return "Không đổi được chế độ chuông: " + error;
        }
        return null;
    }

    @PluginMethod
    public void requestRingerPolicyAccess(PluginCall call) {
        boolean opened = false;
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception ignored) { }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    /** Opens a focused Android settings screen. OEMs may hide individual panels,
     * so every action falls back to the general Settings screen. */
    @PluginMethod
    public void openSystemSettings(PluginCall call) {
        String screen = call.getString("screen", "general");
        Intent intent;
        switch (screen) {
            case "wifi":
                intent = Build.VERSION.SDK_INT >= 29
                    ? new Intent(Settings.Panel.ACTION_WIFI)
                    : new Intent(Settings.ACTION_WIFI_SETTINGS);
                break;
            case "bluetooth": intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS); break;
            case "mobile_data": intent = new Intent(Settings.ACTION_DATA_ROAMING_SETTINGS); break;
            case "hotspot": intent = new Intent("android.settings.TETHER_SETTINGS"); break;
            case "airplane": intent = new Intent(Settings.ACTION_AIRPLANE_MODE_SETTINGS); break;
            case "nfc": intent = new Intent(Settings.ACTION_NFC_SETTINGS); break;
            case "location": intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS); break;
            case "battery_saver": intent = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS); break;
            case "dnd": intent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS); break;
            case "display":
            case "auto_rotate":
            case "always_on_display":
            case "night_mode":
            case "auto_brightness": intent = new Intent(Settings.ACTION_DISPLAY_SETTINGS); break;
            case "sound": intent = new Intent(Settings.ACTION_SOUND_SETTINGS); break;
            case "battery": intent = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS); break;
            case "apps": intent = new Intent(Settings.ACTION_APPLICATION_SETTINGS); break;
            case "google_accounts": intent = new Intent(Settings.ACTION_SYNC_SETTINGS); break;
            case "system_update": intent = new Intent("android.settings.SYSTEM_UPDATE_SETTINGS"); break;
            case "general":
            default: intent = new Intent(Settings.ACTION_SETTINGS); break;
        }

        boolean opened = false;
        String error = null;
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception firstError) {
            error = firstError.getMessage();
            try {
                Intent fallback = new Intent(Settings.ACTION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                opened = true;
            } catch (Exception fallbackError) {
                error = fallbackError.getMessage() != null ? fallbackError.getMessage() : error;
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        if (error != null) ret.put("error", error);
        call.resolve(ret);
    }

    @PluginMethod
    public void getSystemVolume(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) throw new IllegalStateException("AudioManager không khả dụng.");
            String streamName = call.getString("stream", "media");
            int stream;
            switch (streamName) {
                case "ring": stream = AudioManager.STREAM_RING; break;
                case "notification": stream = AudioManager.STREAM_NOTIFICATION; break;
                case "alarm": stream = AudioManager.STREAM_ALARM; break;
                case "call": stream = AudioManager.STREAM_VOICE_CALL; break;
                case "media":
                default: stream = AudioManager.STREAM_MUSIC; break;
            }
            int max = Math.max(1, audio.getStreamMaxVolume(stream));
            int current = audio.getStreamVolume(stream);
            ret.put("ok", true);
            ret.put("value", Math.round(current * 100f / max));
            ret.put("index", current);
            ret.put("max", max);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "Không đọc được âm lượng hệ thống.");
        }
        call.resolve(ret);
    }

    /** Set a hardware stream volume in percent without changing app TTS/media state. */
    @PluginMethod
    public void setSystemVolume(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) throw new IllegalStateException("AudioManager không khả dụng.");
            String streamName = call.getString("stream", "media");
            int stream;
            switch (streamName) {
                case "ring": stream = AudioManager.STREAM_RING; break;
                case "notification": stream = AudioManager.STREAM_NOTIFICATION; break;
                case "alarm": stream = AudioManager.STREAM_ALARM; break;
                case "call": stream = AudioManager.STREAM_VOICE_CALL; break;
                case "media":
                default: stream = AudioManager.STREAM_MUSIC; break;
            }
            int max = Math.max(1, audio.getStreamMaxVolume(stream));
            int requested = call.getInt("value", 50);
            int target = Math.max(0, Math.min(max, Math.round(max * Math.max(0, Math.min(100, requested)) / 100f)));
            audio.setStreamVolume(stream, target, 0);
            int actual = audio.getStreamVolume(stream);
            ret.put("ok", true);
            ret.put("value", Math.round(actual * 100f / max));
            ret.put("index", actual);
            ret.put("max", max);
            if (stream == AudioManager.STREAM_MUSIC) {
                emitSystemMediaVolumeChanged(getContext());
            }
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "Không đổi được âm lượng hệ thống.");
        }
        call.resolve(ret);
    }

    /** Opens the Android calendar event editor with all event fields prefilled; user confirms saving. */
    @PluginMethod
    public void openCalendarEvent(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            String title = call.getString("title", "Sự kiện mới");
            long startAt = call.getLong("startAt", 0L);
            long endAt = call.getLong("endAt", 0L);
            if (title == null || title.trim().isEmpty()) throw new IllegalArgumentException("Thiếu tên sự kiện.");
            if (startAt <= System.currentTimeMillis() - 60000L || endAt <= startAt) throw new IllegalArgumentException("Thời gian sự kiện không hợp lệ hoặc đã qua.");
            Intent intent = new Intent(Intent.ACTION_INSERT).setData(CalendarContract.Events.CONTENT_URI);
            intent.putExtra(CalendarContract.Events.TITLE, title.trim());
            intent.putExtra(CalendarContract.Events.DESCRIPTION, call.getString("description", "Tạo từ Trợ lý Vĩ Lương Business"));
            intent.putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, startAt);
            intent.putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endAt);
            intent.putExtra(CalendarContract.Events.ALL_DAY, call.getBoolean("allDay", false));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("opened", true);
            ret.put("requiresUserSave", true);
        } catch (Exception e) {
            ret.put("opened", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "Không mở được ứng dụng Lịch.");
        }
        call.resolve(ret);
    }
    /** Delegates alarms/timers to the user's configured Clock app. */
    @PluginMethod
    public void setDeviceAlarm(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            int hour = call.getInt("hour", -1);
            int minute = call.getInt("minute", 0);
            if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
                throw new IllegalArgumentException("Giờ hoặc phút báo thức không hợp lệ.");
            }
            String message = call.getString("message", "Vĩ Lương Business");
            int dayOffset = call.getInt("dayOffset", 0);
            Intent intent = new Intent(AlarmClock.ACTION_SET_ALARM);
            intent.putExtra(AlarmClock.EXTRA_HOUR, hour);
            intent.putExtra(AlarmClock.EXTRA_MINUTES, minute);
            String alarmMessage = message;
            if (dayOffset == 1) {
                // Calendar/DateFormat use the device timezone, including DST rules.
                Calendar tomorrow = Calendar.getInstance();
                tomorrow.add(Calendar.DAY_OF_YEAR, 1);
                String localDate = new SimpleDateFormat("dd/MM/yyyy", Locale.getDefault()).format(tomorrow.getTime());
                alarmMessage = "Ngày mai " + localDate + " - " + message;
            }
            intent.putExtra(AlarmClock.EXTRA_MESSAGE, alarmMessage);
            // A one-off calendar date cannot be expressed by ACTION_SET_ALARM.
            // For "tomorrow", show Clock UI so the user can confirm the date rather
            // than silently creating a same-day alarm when the requested time is future.
            intent.putExtra(AlarmClock.EXTRA_SKIP_UI, false);
            int weekday = call.getInt("weekday", 0);
            if (weekday >= 1 && weekday <= 7) {
                ArrayList<Integer> days = new ArrayList<>();
                days.add(weekday);
                intent.putIntegerArrayListExtra(AlarmClock.EXTRA_DAYS, days);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("ok", true);
            ret.put("requested", true);
            ret.put("dayOffset", dayOffset);
            ret.put("dateSpecificSupported", false);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("requested", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "Không mở được ứng dụng Đồng hồ để đặt báo thức.");
            try {
                Intent fallback = new Intent(AlarmClock.ACTION_SHOW_ALARMS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                ret.put("fallbackOpened", true);
            } catch (Exception fallbackError) {
                ret.put("fallbackOpened", false);
            }
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void setDeviceTimer(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            int seconds = call.getInt("seconds", 0);
            if (seconds < 1 || seconds > 86400) {
                throw new IllegalArgumentException("Hẹn giờ phải từ 1 giây đến 24 giờ.");
            }
            Intent intent = new Intent(AlarmClock.ACTION_SET_TIMER);
            intent.putExtra(AlarmClock.EXTRA_LENGTH, seconds);
            intent.putExtra(AlarmClock.EXTRA_MESSAGE, call.getString("message", "Vĩ Lương Business"));
            intent.putExtra(AlarmClock.EXTRA_SKIP_UI, true);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("ok", true);
            ret.put("requested", true);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("requested", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "Không mở được Đồng hồ để hẹn giờ.");
            try {
                Intent fallback = new Intent(AlarmClock.ACTION_SHOW_TIMERS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                ret.put("fallbackOpened", true);
            } catch (Exception ignored) { ret.put("fallbackOpened", false); }
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openClockScreen(PluginCall call) {
        String screen = call.getString("screen", "alarms");
        boolean opened = false;
        try {
            Intent intent;
            if ("timers".equals(screen)) {
                intent = new Intent(AlarmClock.ACTION_SHOW_TIMERS);
            } else if ("stopwatch".equals(screen)) {
                intent = new Intent("android.intent.action.SHOW_STOPWATCH");
            } else {
                intent = new Intent(AlarmClock.ACTION_SHOW_ALARMS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception e) {
            try {
                Intent fallback = getContext().getPackageManager().getLaunchIntentForPackage("com.google.android.deskclock");
                if (fallback != null) {
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(fallback);
                    opened = true;
                }
            } catch (Exception ignored) { }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void getWifiStatus(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi == null) throw new IllegalStateException("Wi-Fi service không khả dụng.");
            int state = wifi.getWifiState();
            ret.put("supported", true);
            ret.put("enabled", state == WifiManager.WIFI_STATE_ENABLED || state == WifiManager.WIFI_STATE_ENABLING);
            ret.put("state", state);
        } catch (Exception e) {
            ret.put("supported", false);
            ret.put("enabled", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "Không đọc được trạng thái Wi-Fi.");
        }
        call.resolve(ret);
    }

    /**
     * Returns Android's validated active Internet state.
     * Network transport alone (Wi-Fi/5G connected) is not proof of Internet access.
     */
    @PluginMethod
    public void getInternetConnectivity(PluginCall call) {
        JSObject ret = new JSObject();
        boolean hasActiveNetwork = false;
        boolean hasInternetCapability = false;
        boolean validated = false;
        boolean wifi = false;
        boolean cellular = false;
        try {
            ConnectivityManager manager = (ConnectivityManager) getContext()
                .getSystemService(Context.CONNECTIVITY_SERVICE);
            android.net.Network active = manager != null ? manager.getActiveNetwork() : null;
            if (manager != null && active != null) {
                hasActiveNetwork = true;
                NetworkCapabilities caps = manager.getNetworkCapabilities(active);
                if (caps != null) {
                    hasInternetCapability = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
                    validated = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
                    wifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
                    cellular = caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR);
                }
            }
            ret.put("supported", true);
            ret.put("hasActiveNetwork", hasActiveNetwork);
            ret.put("hasInternetCapability", hasInternetCapability);
            ret.put("validated", validated);
            ret.put("wifi", wifi);
            ret.put("cellular", cellular);
            ret.put("connected", validated);
        } catch (Throwable e) {
            ret.put("supported", false);
            ret.put("hasActiveNetwork", hasActiveNetwork);
            ret.put("hasInternetCapability", hasInternetCapability);
            ret.put("validated", false);
            ret.put("wifi", wifi);
            ret.put("cellular", cellular);
            ret.put("connected", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "Không đọc được trạng thái Internet Android.");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openHomeScreen(PluginCall call) {
        boolean opened = false;
        String error = null;
        try {
            Intent intent = new Intent(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_HOME);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception e) {
            error = e.getMessage();
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        if (error != null) ret.put("error", error);
        call.resolve(ret);
    }

    @PluginMethod
    public void openWifiPanel(PluginCall call) {
        boolean opened = false;
        try {
            Intent intent = Build.VERSION.SDK_INT >= 29
                ? new Intent(Settings.Panel.ACTION_WIFI)
                : new Intent(Settings.ACTION_WIFI_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_WIFI_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                opened = true;
            } catch (Exception ignored) { }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void openBluetoothSettings(PluginCall call) {
        boolean opened = false;
        String error = null;
        try {
            Intent intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception firstError) {
            error = firstError.getMessage();
            try {
                Intent fallback = new Intent(Settings.ACTION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                opened = true;
            } catch (Exception fallbackError) {
                error = fallbackError.getMessage() != null ? fallbackError.getMessage() : error;
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        if (error != null) ret.put("error", error);
        call.resolve(ret);
    }

    @PluginMethod
    public void openSmsComposer(PluginCall call) {
        String phone = call.getString("phone", "");
        String message = call.getString("message", "");
        JSObject ret = new JSObject();
        try {
            Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(phone)));
            intent.putExtra("sms_body", message);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("opened", true);
        } catch (Exception e) {
            ret.put("opened", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "Không mở được trình soạn SMS.");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openAppByPackage(PluginCall call) {
        String pkg = call.getString("packageName", "");
        PackageManager pm = getContext().getPackageManager();
        Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
        boolean opened = false;
        String error = null;
        if (launchIntent != null) {
            try {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(launchIntent);
                opened = true;
            } catch (Exception e) {
                error = e.getMessage() != null ? e.getMessage() : "Android chặn mở ứng dụng lúc này.";
            }
        } else {
            error = "Không tìm thấy ứng dụng đã cài đặt.";
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        if (error != null) ret.put("error", error);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAppByName(PluginCall call) {
        String requested = call.getString("appName", "").trim().toLowerCase(Locale.ROOT);
        String normalizedRequested = Normalizer.normalize(requested, Normalizer.Form.NFD)
            .replaceAll("[\\p{InCombiningDiacriticalMarks}]", "").trim();
        if (normalizedRequested.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", "Thiếu tên ứng dụng cần mở.");
            call.resolve(ret);
            return;
        }
        boolean opened = false;
        String matchedPackage = "";
        String error = null;
        try {
            PackageManager pm = getContext().getPackageManager();
            // Launcher visibility is provided by the MAIN/LAUNCHER <queries> intent;
            // keep name lookup limited to launchable/explicitly queried packages.
            List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
            ApplicationInfo best = null;
            int bestScore = 0;
            for (ApplicationInfo app : apps) {
                if (app.packageName.equals(getContext().getPackageName())) continue;
                CharSequence labelCs = pm.getApplicationLabel(app);
                String label = labelCs != null ? labelCs.toString().toLowerCase(Locale.ROOT) : "";
                String normalizedLabel = Normalizer.normalize(label, Normalizer.Form.NFD)
                    .replaceAll("[\\p{InCombiningDiacriticalMarks}]", "").trim();
                if (normalizedLabel.isEmpty()) continue;
                int score = normalizedLabel.equals(normalizedRequested) ? 3
                    : normalizedLabel.contains(normalizedRequested) || normalizedRequested.contains(normalizedLabel) ? 1 : 0;
                if (score > bestScore && pm.getLaunchIntentForPackage(app.packageName) != null) {
                    best = app;
                    bestScore = score;
                }
            }
            if (best != null) {
                Intent launch = pm.getLaunchIntentForPackage(best.packageName);
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(launch);
                opened = true;
                matchedPackage = best.packageName;
            } else {
                error = "Không tìm thấy ứng dụng có tên phù hợp trong máy.";
            }
        } catch (Exception e) {
            error = e.getMessage() != null ? e.getMessage() : "Android không cho phép mở ứng dụng lúc này.";
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        ret.put("packageName", matchedPackage);
        if (error != null) ret.put("error", error);
        call.resolve(ret);
    }

    @PluginMethod
    public void openZaloChat(PluginCall call) {
        String rawPhone = call.getString("phone", "");
        String phone = rawPhone == null ? "" : rawPhone.replaceAll("[^0-9]", "");
        if (phone.startsWith("84") && phone.length() == 11) {
            phone = "0" + phone.substring(2);
        }
        if (phone.length() != 10 || !phone.startsWith("0")) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", "Số điện thoại Zalo không hợp lệ.");
            call.resolve(ret);
            return;
        }

        try {
            // Ưu tiên deep link của Zalo để mở thẳng cuộc trò chuyện theo số.
            Uri conversationUri = Uri.parse("zalo://conversation?phone=" + phone);
            Intent conversationIntent = new Intent(Intent.ACTION_VIEW, conversationUri);
            conversationIntent.setPackage("com.zing.zalo");
            conversationIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            conversationIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (conversationIntent.resolveActivity(getContext().getPackageManager()) != null) {
                getContext().startActivity(conversationIntent);
                JSObject ret = new JSObject();
                ret.put("opened", true);
                ret.put("target", "zalo");
                call.resolve(ret);
                return;
            }

            // Một số phiên bản Zalo chỉ nhận universal link; vẫn giới hạn
            // đích đến đúng package Zalo, tuyệt đối không mở trình duyệt/App Market.
            Uri profileUri = Uri.parse("https://zalo.me/" + phone);
            Intent profileIntent = new Intent(Intent.ACTION_VIEW, profileUri);
            profileIntent.setPackage("com.zing.zalo");
            profileIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            profileIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (profileIntent.resolveActivity(getContext().getPackageManager()) != null) {
                getContext().startActivity(profileIntent);
                JSObject ret = new JSObject();
                ret.put("opened", true);
                ret.put("target", "zalo");
                call.resolve(ret);
                return;
            }

            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", "Zalo chưa cài hoặc phiên bản Zalo không hỗ trợ mở hồ sơ theo số điện thoại.");
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "Android không mở được hồ sơ Zalo.");
            call.resolve(ret);
        }
    }

    public static class ContactLookupResult {
        public final boolean found;
        public final String name;
        public final String phone;
        public final boolean hasPermission;

        public ContactLookupResult(boolean found, String name, String phone, boolean hasPermission) {
            this.found = found;
            this.name = name != null ? name : "";
            this.phone = phone != null ? phone : "";
            this.hasPermission = hasPermission;
        }
    }

    private static String normalizeLookupText(String input) {
        if (input == null) return "";
        String decomposed = Normalizer.normalize(input, Normalizer.Form.NFD)
            .replaceAll("[\\p{InCombiningDiacriticalMarks}]", "")
            .replace('đ', 'd')
            .replace('Đ', 'D')
            .toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9\\s]", " ")
            .replaceAll("\\s+", " ")
            .trim();
        return decomposed;
    }

    private static String stripVietnameseHonorifics(String normalized) {
        if (normalized == null || normalized.isEmpty()) return "";
        return normalized
            .replaceFirst("^(?:ong\\s+chu|chu\\s+ong|anh|chi|em|chu|co|bac|ong|ba|di|cau|mo|thay|ban|khach|so)\\s+", "")
            .trim();
    }

    private static String extractDirectPhoneDigits(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        String digits = trimmed.replaceAll("[^\\d+]", "");
        String onlyDigits = digits.replaceAll("[^\\d]", "");
        if (onlyDigits.length() >= 8 && onlyDigits.length() <= 13) {
            return digits;
        }
        return "";
    }

    public static ContactLookupResult findBestContactPhone(Context ctx, String rawQuery, String fallbackPhone) {
        if (ctx == null) return new ContactLookupResult(false, rawQuery, "", false);
        String query = rawQuery != null ? rawQuery.trim() : "";
        boolean hasContactsPerm = ctx.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED;
        // Name-based requests never trust AI/customer-cache fallback numbers.
        String directPhone = extractDirectPhoneDigits(query);
        if (!directPhone.isEmpty()) return new ContactLookupResult(true, directPhone, directPhone, hasContactsPerm);
        if (query.isEmpty() || !hasContactsPerm) return new ContactLookupResult(false, query, "", hasContactsPerm);
        String normQuery = normalizeLookupText(query);
        String strippedQuery = stripVietnameseHonorifics(normQuery);
        if (normQuery.isEmpty()) return new ContactLookupResult(false, query, "", true);
        String matchedName = "";
        String matchedPhone = "";
        boolean ambiguous = false;
        Cursor cursor = null;
        try {
            cursor = ctx.getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER}, null, null, null);
            if (cursor != null) {
                while (cursor.moveToNext()) {
                    String displayName = cursor.getString(0);
                    String rawPhone = cursor.getString(1);
                    if (displayName == null || rawPhone == null) continue;
                    String normalizedPhone = rawPhone.trim();
                    if (normalizedPhone.replaceAll("[^\\d]", "").length() < 6) continue;
                    String normalizedName = normalizeLookupText(displayName);
                    String strippedName = stripVietnameseHonorifics(normalizedName);
                    boolean exactNameMatch = normalizedName.equals(normQuery) || (!strippedQuery.isEmpty() && (normalizedName.equals(strippedQuery) || strippedName.equals(strippedQuery)));
                    if (!exactNameMatch) continue;
                    if (matchedPhone.isEmpty()) { matchedName = displayName.trim(); matchedPhone = normalizedPhone; }
                    else if (!matchedPhone.replaceAll("[^\\d]", "").equals(normalizedPhone.replaceAll("[^\\d]", ""))) { ambiguous = true; break; }
                }
            }
        } catch (Exception ignored) {
            return new ContactLookupResult(false, query, "", hasContactsPerm);
        } finally {
            if (cursor != null) try { cursor.close(); } catch (Exception ignored) {}
        }
        boolean found = !ambiguous && !matchedPhone.isEmpty();
        return new ContactLookupResult(found, found ? matchedName : query, found ? matchedPhone : "", true);
    }
    public static boolean dialPhoneNumberInternal(Context ctx, String phone) {
        if (ctx == null || phone == null || phone.trim().isEmpty()) return false;
        String cleanDial = phone.trim().replaceAll("[^\\d+*#]", "");
        if (cleanDial.isEmpty()) return false;
        try {
            // Always hand control to the system dialer. Never place a call
            // directly, even when CALL_PHONE was granted for another workflow.
            Intent intent = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + cleanDial));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            try {
                Intent dialIntent = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + cleanDial));
                dialIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(dialIntent);
                return true;
            } catch (Exception ignored2) {
                return false;
            }
        }
    }

    /**
     * Opens Android's own contact picker. ACTION_PICK grants temporary access
     * to the selected phone row, so the app does not need broad READ_CONTACTS
     * permission merely to let the user choose one contact.
     */
    @PluginMethod
    public void pickDeviceContact(PluginCall call) {
        try {
            // If broad read access was already granted, detect an empty phone
            // book early. Otherwise keep the permission-free system picker path.
            if (getContext().checkSelfPermission(Manifest.permission.READ_CONTACTS)
                == PackageManager.PERMISSION_GRANTED) {
                Cursor countCursor = null;
                try {
                    countCursor = getContext().getContentResolver().query(
                        ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                        new String[]{ContactsContract.CommonDataKinds.Phone._ID},
                        null, null, null
                    );
                    if (countCursor == null || countCursor.getCount() == 0) {
                        JSObject empty = new JSObject();
                        empty.put("selected", false);
                        empty.put("empty", true);
                        call.resolve(empty);
                        return;
                    }
                } finally {
                    if (countCursor != null) {
                        try { countCursor.close(); } catch (Exception ignored) {}
                    }
                }
            }
            Intent intent = new Intent(
                Intent.ACTION_PICK,
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI
            );
            startActivityForResult(call, intent, "deviceContactPickerResult");
        } catch (ActivityNotFoundException error) {
            JSObject ret = new JSObject();
            ret.put("selected", false);
            ret.put("error", "Thiết bị không có ứng dụng Danh bạ để chọn liên hệ.");
            call.resolve(ret);
        } catch (Exception error) {
            JSObject ret = new JSObject();
            ret.put("selected", false);
            ret.put("error", "Không mở được Danh bạ thiết bị.");
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void deviceContactPickerResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("selected", false);
        if (result == null || result.getResultCode() != Activity.RESULT_OK
            || result.getData() == null || result.getData().getData() == null) {
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        Cursor cursor = null;
        try {
            Uri selectedPhoneUri = result.getData().getData();
            cursor = getContext().getContentResolver().query(
                selectedPhoneUri,
                new String[]{
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                null,
                null,
                null
            );
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                String phone = cursor.getString(1);
                if (phone != null && !phone.trim().isEmpty()) {
                    ret.put("selected", true);
                    ret.put("name", name != null ? name.trim() : "");
                    ret.put("phone", phone.trim());
                } else {
                    ret.put("error", "Liên hệ này chưa có số điện thoại.");
                }
            } else {
                ret.put("error", "Không đọc được thông tin liên hệ đã chọn.");
            }
        } catch (SecurityException error) {
            ret.put("error", "Danh bạ từ chối quyền truy cập liên hệ đã chọn.");
        } catch (Exception error) {
            ret.put("error", "Không đọc được thông tin liên hệ đã chọn.");
        } finally {
            if (cursor != null) {
                try { cursor.close(); } catch (Exception ignored) {}
            }
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void requestWriteContactsPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            && (getContext().checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED
                || getContext().checkSelfPermission(Manifest.permission.WRITE_CONTACTS) != PackageManager.PERMISSION_GRANTED)) {
            requestPermissionForAlias("contactsWrite", call, "writeContactsPermissionCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", getContext().checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
            && getContext().checkSelfPermission(Manifest.permission.WRITE_CONTACTS) == PackageManager.PERMISSION_GRANTED);
        call.resolve(ret);
    }

    @PermissionCallback
    private void writeContactsPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getContext().checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
            && getContext().checkSelfPermission(Manifest.permission.WRITE_CONTACTS) == PackageManager.PERMISSION_GRANTED);
        call.resolve(ret);
    }

    private static String normalizeContactPhoneForMatch(String raw) {
        if (raw == null) return "";
        String digits = raw.replaceAll("[^0-9]", "");
        if (digits.startsWith("0084")) digits = "0" + digits.substring(4);
        else if (digits.startsWith("84") && digits.length() >= 10) digits = "0" + digits.substring(2);
        return digits;
    }

    @PluginMethod
    public void syncCustomerToPhoneContacts(PluginCall call) {
        final String name = call.getString("name", "").trim();
        final String phone = call.getString("phone", "").trim();
        final String address = call.getString("address", "").trim();
        if (name.isEmpty() || phone.replaceAll("[^0-9]", "").length() < 8) {
            JSObject ret = new JSObject();
            ret.put("created", false);
            ret.put("invalid", true);
            ret.put("message", "Thiếu tên hoặc số điện thoại hợp lệ.");
            call.resolve(ret);
            return;
        }
        Context ctx = getContext();
        if (ctx.checkSelfPermission(Manifest.permission.WRITE_CONTACTS) != PackageManager.PERMISSION_GRANTED
            || ctx.checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("created", false);
            ret.put("permissionRequired", true);
            call.resolve(ret);
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            String wanted = normalizeContactPhoneForMatch(phone);
            Cursor cursor = null;
            try {
                cursor = ctx.getContentResolver().query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[] {
                        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                        ContactsContract.CommonDataKinds.Phone.NUMBER
                    },
                    null,
                    null,
                    null
                );
                if (cursor != null) {
                    while (cursor.moveToNext()) {
                        String existingPhone = normalizeContactPhoneForMatch(
                            cursor.getString(cursor.getColumnIndexOrThrow(ContactsContract.CommonDataKinds.Phone.NUMBER))
                        );
                        if (!wanted.isEmpty() && (
                            wanted.equals(existingPhone)
                            || (wanted.length() >= 9 && existingPhone.length() >= 9
                                && wanted.substring(wanted.length() - 9).equals(existingPhone.substring(existingPhone.length() - 9)))
                        )) {
                            JSObject ret = new JSObject();
                            ret.put("created", false);
                            ret.put("alreadyExists", true);
                            ret.put("contactName", cursor.getString(cursor.getColumnIndexOrThrow(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)));
                            ret.put("phone", phone);
                            call.resolve(ret);
                            return;
                        }
                    }
                }

                ArrayList<ContentProviderOperation> ops = new ArrayList<>();
                ops.add(ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
                    .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, null)
                    .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, null)
                    .build());
                ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                    .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                    .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
                    .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, name)
                    .build());
                ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                    .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                    .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
                    .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, phone)
                    .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE)
                    .build());
                if (!address.isEmpty()) {
                    ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredPostal.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.StructuredPostal.FORMATTED_ADDRESS, address)
                        .withValue(ContactsContract.CommonDataKinds.StructuredPostal.TYPE, ContactsContract.CommonDataKinds.StructuredPostal.TYPE_HOME)
                        .build());
                }
                ctx.getContentResolver().applyBatch(ContactsContract.AUTHORITY, ops);
                JSObject ret = new JSObject();
                ret.put("created", true);
                ret.put("name", name);
                ret.put("phone", phone);
                call.resolve(ret);
            } catch (Exception error) {
                JSObject ret = new JSObject();
                ret.put("created", false);
                ret.put("error", error.getMessage() != null ? error.getMessage() : "Không thể lưu liên hệ.");
                call.resolve(ret);
            } finally {
                if (cursor != null) try { cursor.close(); } catch (Exception ignored) {}
            }
        });
    }

    @PluginMethod
    public void lookupContactPhone(PluginCall call) {
        final String query = call.getString("query", "");
        final String fallbackPhone = call.getString("fallbackPhone", "");
        BG_IO_EXECUTOR.execute(() -> {
            ContactLookupResult result = findBestContactPhone(getContext(), query, fallbackPhone);
            JSObject ret = new JSObject();
            ret.put("found", result.found);
            ret.put("name", result.name);
            ret.put("phone", result.phone);
            ret.put("hasPermission", result.hasPermission);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void findAndCallContact(PluginCall call) {
        final String query = call.getString("query", "");
        final String fallbackPhone = call.getString("fallbackPhone", "");
        BG_IO_EXECUTOR.execute(() -> {
            Context ctx = getContext();
            ContactLookupResult result = findBestContactPhone(ctx, query, fallbackPhone);
            boolean called = result.found && dialPhoneNumberInternal(ctx, result.phone);
            JSObject ret = new JSObject();
            ret.put("called", called);
            ret.put("found", result.found);
            ret.put("name", result.name);
            ret.put("phone", result.phone);
            ret.put("hasPermission", result.hasPermission);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void sendSms(PluginCall call) {
        String phone = call.getString("phone", "").trim();
        String message = call.getString("message", "");
        JSObject ret = new JSObject();
        if (phone.isEmpty()) {
            ret.put("sent", false);
            ret.put("composerOpened", false);
            ret.put("error", "Thiếu số điện thoại nhận SMS.");
            call.resolve(ret);
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(phone)));
            intent.putExtra("sms_body", message);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            // Opening the editor is not equivalent to sending; the user must tap Send.
            ret.put("sent", false);
            ret.put("composerOpened", true);
        } catch (Exception error) {
            ret.put("sent", false);
            ret.put("composerOpened", false);
            ret.put("error", error.getMessage() != null ? error.getMessage() : "Không mở được trình soạn SMS.");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void startWakeWordService(PluginCall call) {
        boolean ok = AiForegroundService.setBackgroundAssistantEnabled(getContext(), true, "start_wake_word_service");
        try {
            JSObject ret = JSObject.fromJSONObject(AiForegroundService.getBackgroundAssistantStatusJson(getContext()));
            ret.put("active", ok && AiForegroundService.isBackgroundAssistantToggleActive());
            ret.put("ok", ok);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("active", ok);
            ret.put("ok", ok);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void stopWakeWordService(PluginCall call) {
        AiForegroundService.setBackgroundAssistantEnabled(getContext(), false, "stop_wake_word_service");
        try {
            JSObject ret = JSObject.fromJSONObject(AiForegroundService.getBackgroundAssistantStatusJson(getContext()));
            ret.put("active", false);
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("active", false);
            ret.put("ok", true);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void getBackgroundAssistantStatus(PluginCall call) {
        try {
            JSONObject status = AiForegroundService.getBackgroundAssistantStatusJson(getContext());
            call.resolve(JSObject.fromJSONObject(status));
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("enabled", AiForegroundService.isBackgroundAssistantToggleActive());
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void setBackgroundAssistantEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        String reason = call.getString("reason", "js_toggle");
        boolean ok = AiForegroundService.setBackgroundAssistantEnabled(getContext(), enabled, reason);
        try {
            JSObject ret = JSObject.fromJSONObject(AiForegroundService.getBackgroundAssistantStatusJson(getContext()));
            ret.put("ok", ok);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            ret.put("enabled", AiForegroundService.isBackgroundAssistantToggleActive());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void setNotificationReaderEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        NotificationReaderService.setReaderEnabled(getContext(), enabled, "app_notification_reader_toggle");
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("enabled", NotificationReaderService.isReaderEnabled(getContext()));
        ret.put("assistantEnabled", AiForegroundService.isBackgroundAssistantToggleActive());
        call.resolve(ret);
    }

    @PluginMethod
    public void getQuickSettingsFeatureStates(PluginCall call) {
        AiForegroundService.loadConfig(getContext());
        JSObject ret = new JSObject();
        ret.put("assistantEnabled", AiForegroundService.isBackgroundAssistantToggleActive());
        ret.put("notificationReaderEnabled", NotificationReaderService.isReaderEnabled(getContext()));
        ret.put("notificationAccessGranted", NotificationReaderService.isNotificationAccessGranted(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void setProactiveNotificationConfig(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        boolean voiceEnabled = call.getBoolean("voiceEnabled", true);
        boolean quietEnabled = call.getBoolean("quietHoursEnabled", false);
        int quietStart = call.getInt("quietStartHour", 22);
        int quietEnd = call.getInt("quietEndHour", 7);
        boolean bankTransferEnabled = call.getBoolean("bankTransferEnabled", true);
        boolean depositDebtEnabled = call.getBoolean("depositDebtEnabled", true);
        boolean missedCallEnabled = call.getBoolean("missedCallEnabled", true);
        boolean unansweredMessageEnabled = call.getBoolean("unansweredMessageEnabled", true);
        boolean unansweredMessageReminderEnabled = call.getBoolean("unansweredMessageReminderEnabled", true);
        boolean repeatUnansweredMessageReminderEnabled = call.getBoolean("repeatUnansweredMessageReminderEnabled", false);
        boolean respectDeviceDnd = call.getBoolean("respectDeviceDoNotDisturb", false);
        String messagePackagesCsv = call.getString("messagePackagesCsv", "com.zing.zalo,com.facebook.orca,com.facebook.mlite,com.google.android.apps.messaging");
        NotificationReaderService.setProactiveAssistantEnabled(getContext(), enabled, voiceEnabled, quietEnabled, quietStart, quietEnd);
        NotificationReaderService.setProactiveAssistantGroupsEnabled(getContext(), bankTransferEnabled, depositDebtEnabled, missedCallEnabled, unansweredMessageEnabled, messagePackagesCsv);
        NotificationReaderService.setUnansweredMessageReminderConfig(getContext(), unansweredMessageReminderEnabled, repeatUnansweredMessageReminderEnabled);
        getContext().getSharedPreferences(NotificationReaderService.PREFS_NAME, android.content.Context.MODE_PRIVATE)
                .edit().putBoolean(NotificationReaderService.KEY_RESPECT_DEVICE_DND, respectDeviceDnd).apply();
        JSObject result = new JSObject(); result.put("ok", true); result.put("enabled", enabled); result.put("voiceEnabled", voiceEnabled); result.put("quietHoursEnabled", quietEnabled); result.put("bankTransferEnabled", bankTransferEnabled); result.put("depositDebtEnabled", depositDebtEnabled); result.put("missedCallEnabled", missedCallEnabled); result.put("unansweredMessageEnabled", unansweredMessageEnabled); result.put("unansweredMessageReminderEnabled", unansweredMessageReminderEnabled); result.put("repeatUnansweredMessageReminderEnabled", repeatUnansweredMessageReminderEnabled); call.resolve(result);
    }

    @PluginMethod
    public void cancelUnansweredMessageReminder(PluginCall call) {
        String notificationKey = call.getString("notificationKey", "");
        NotificationReaderService.cancelUnansweredMessageReminder(getContext(), notificationKey);
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
    }

    @PluginMethod
    public void stopOfflineKwsTest(PluginCall call) {
        offlineKwsTestStopRequested.set(true);
        JSObject result = new JSObject(); result.put("ok", true); result.put("stopping", true); call.resolve(result);
    }

    @PluginMethod
    public void testOfflineKws(PluginCall call) {
        // This compatibility endpoint is intentionally passive. Diagnostics/history must
        // never open AudioRecord, initialize Vosk, or compete with the one background mic owner.
        JSObject result = new JSObject();
        try {
            JSONObject snapshot = AdaptiveVoiceDiagnosticProbe.collectSnapshotJson(getContext());
            result.put("ok", true);
            result.put("detected", false);
            result.put("audioReceived", false);
            result.put("peakDb", 0);
            result.put("transcript", "");
            result.put("code", "PASSIVE_DIAGNOSTICS_ONLY");
            result.put("message", "Chẩn đoán chỉ đọc trạng thái hiện có; không mở micro hoặc khởi tạo KWS để tránh tranh chấp AudioRecord.");
            result.put("detail", snapshot.optString("activeEngineReason", "Không có snapshot trạng thái."));
            result.put("audioRecordHealthy", snapshot.optBoolean("audioRecordHealthy", false));
            result.put("audioRecordDisabled", snapshot.optBoolean("audioRecordDisabled", false));
            result.put("audioRecordError", snapshot.optString("audioRecordError", ""));
        } catch (Throwable error) {
            result.put("ok", false);
            result.put("detected", false);
            result.put("code", "PASSIVE_SNAPSHOT_ERROR");
            result.put("message", "Không đọc được trạng thái chẩn đoán an toàn: "
                + (error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName()));
        }
        call.resolve(result);
    }

    @PluginMethod
    public void getCommunicationFeatureDiagnostics(PluginCall call) {
        // Read-only snapshot: this method must not initialize TTS, start a worker,
        // open AudioRecord, or acquire the microphone.
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            Context context = getContext().getApplicationContext();
            try {
                SharedPreferences prefs = context.getSharedPreferences(
                    NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE
                );
                result.put("timestampMs", System.currentTimeMillis());
                result.put("notificationAccessGranted",
                    NotificationReaderService.isNotificationAccessGranted(context));
                result.put("notificationListenerConnected",
                    NotificationReaderService.isListenerConnected());
                result.put("notificationReaderEnabled",
                    NotificationReaderService.isReaderEnabled(context));
                result.put("notificationTtsEnabled",
                    prefs.getBoolean(NotificationReaderService.KEY_TTS_ENABLED, true));
                result.put("notificationReadMode",
                    prefs.getString(NotificationReaderService.KEY_READ_MODE, "selected"));
                result.put("notificationTtsInitialized", NotificationTtsQueue.isInitialized());
                result.put("notificationTtsInitializing", NotificationTtsQueue.isInitializing());
                result.put("notificationTtsSpeaking", NotificationTtsQueue.isSpeaking());
                result.put("notificationTtsQueueSize", NotificationTtsQueue.getQueueSize());
                result.put("unansweredReminderEnabled",
                    prefs.getBoolean(NotificationReaderService.KEY_UNANSWERED_MESSAGE_REMINDER_ENABLED, true));
                result.put("proactiveAssistantEnabled",
                    prefs.getBoolean(NotificationReaderService.KEY_PROACTIVE_ASSISTANT_ENABLED, true));
                result.put("unansweredMessageEnabled",
                    prefs.getBoolean(NotificationReaderService.KEY_PROACTIVE_UNANSWERED_MESSAGE_ENABLED, true));
                result.put("repeatReminderEnabled",
                    prefs.getBoolean(NotificationReaderService.KEY_REPEAT_UNANSWERED_MESSAGE_REMINDER_ENABLED, false));
                result.put("respectDeviceDnd",
                    prefs.getBoolean(NotificationReaderService.KEY_RESPECT_DEVICE_DND, false));
                result.put("microphonePermissionGranted",
                    context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED);

                AudioCoordinator coordinator = AudioCoordinator.getExistingInstance();
                result.put("audioCoordinatorCreated", coordinator != null);
                result.put("assistantMicMode", coordinator != null ? coordinator.getMicMode().name() : "NOT_INITIALIZED");
                JSArray recentMicEvents = new JSArray();
                if (coordinator != null) {
                    for (String event : coordinator.getRecentMicDiagnostics()) {
                        recentMicEvents.put(event);
                    }
                }
                result.put("recentMicEvents", recentMicEvents);
                result.put("assistantCommandMicBusy", coordinator != null && coordinator.isCommandMicBusy());
                result.put("assistantSpeechActive", coordinator != null && coordinator.isAssistantSpeechActive());
                result.put("assistantNativeTtsReady", coordinator != null && coordinator.isTtsReady());
                result.put("assistantTtsError", coordinator != null ? coordinator.getLastTtsError() : "");

                JSONArray workStates = new JSONArray();
                try {
                    List<WorkInfo> infos = WorkManager.getInstance(context)
                        .getWorkInfosByTag(UnansweredMessageReminderWorker.WORK_TAG)
                        .get(3, TimeUnit.SECONDS);
                    for (WorkInfo info : infos) {
                        JSONObject item = new JSONObject();
                        item.put("id", info.getId().toString());
                        item.put("state", info.getState().name());
                        item.put("attempt", info.getRunAttemptCount());
                        workStates.put(item);
                    }
                } catch (Throwable workError) {
                    result.put("workManagerQueryError",
                        workError.getMessage() != null ? workError.getMessage() : workError.getClass().getSimpleName());
                }
                result.put("unansweredReminderWork", workStates);

                try {
                    JSONObject voice = AdaptiveVoiceDiagnosticProbe.collectSnapshotJson(context);
                    result.put("voiceDiagnostics", JSObject.fromJSONObject(voice));
                } catch (Throwable voiceError) {
                    result.put("voiceDiagnosticsError",
                        voiceError.getMessage() != null ? voiceError.getMessage() : voiceError.getClass().getSimpleName());
                }
                result.put("ok", true);
            } catch (Throwable error) {
                try {
                    result.put("ok", false);
                    result.put("error", error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName());
                } catch (Throwable ignored) {}
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void getAdaptiveVoiceDiagnostics(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            JSONObject snapshot = AdaptiveVoiceDiagnosticProbe.collectSnapshotJson(getContext());
            call.resolve(JSObject.fromJSONObject(snapshot));
        } catch (Throwable fatal) {
            // This read path must never propagate a ROM/audio-engine failure into the WebView.
            try {
                ret.put("error", fatal.getMessage() != null ? fatal.getMessage() : fatal.getClass().getSimpleName());
                ret.put("activeEngineMode", AdaptiveVoiceDiagnosticProbe.MODE_PAUSED);
                ret.put("activeEngineReason", "Snapshot không khả dụng; AudioRecord/KWS không được gọi lại.");
                ret.put("audioRecordHealthy", false);
                ret.put("audioRecordDisabled", true);
                ret.put("offlineKwsAvailable", false);
            } catch (Throwable ignored) {}
            try { call.resolve(ret); } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void getBluetoothStatus(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
            if (adapter == null) {
                ret.put("supported", false);
                ret.put("enabled", false);
                ret.put("permissionGranted", false);
                call.resolve(ret);
                return;
            }
            boolean connectGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                || getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
            boolean scanGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                || getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED;
            boolean locationGranted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                || getContext().checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || getContext().checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean permGranted = connectGranted && scanGranted && locationGranted;
            boolean enabled = false;
            try {
                enabled = adapter.isEnabled();
            } catch (SecurityException se) {
                permGranted = false;
            }
            ret.put("supported", true);
            ret.put("enabled", enabled);
            ret.put("permissionGranted", permGranted);
            ret.put("requiresConnectPermission", Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !permGranted);
        } catch (Exception e) {
            ret.put("supported", false);
            ret.put("enabled", false);
            ret.put("permissionGranted", false);
            ret.put("error", e.getMessage());
        }
        call.resolve(ret);
    }

    @PluginMethod
    @SuppressLint("MissingPermission")
    public void requestEnableBluetooth(PluginCall call) {
        try {
            BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
            if (adapter == null) {
                JSObject ret = new JSObject();
                ret.put("supported", false);
                ret.put("enabled", false);
                ret.put("requested", false);
                ret.put("error", "Thiết bị không hỗ trợ Bluetooth.");
                call.resolve(ret);
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                && (getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
                    || getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) != PackageManager.PERMISSION_GRANTED)) {
                Activity activity = getActivity();
                if (activity != null) {
                    ActivityCompat.requestPermissions(
                        activity,
                        new String[] { Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN },
                        4102
                    );
                }
                JSObject ret = new JSObject();
                ret.put("supported", true);
                ret.put("enabled", false);
                ret.put("requested", false);
                ret.put("permissionRequired", true);
                ret.put("error", "Vui lòng cấp quyền Thiết bị ở gần (Bluetooth) rồi thử lại.");
                call.resolve(ret);
                return;
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                && getContext().checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && getContext().checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                Activity activity = getActivity();
                if (activity != null) {
                    ActivityCompat.requestPermissions(
                        activity,
                        new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION },
                        4103
                    );
                }
                JSObject ret = new JSObject();
                ret.put("supported", true);
                ret.put("enabled", false);
                ret.put("requested", false);
                ret.put("permissionRequired", true);
                ret.put("error", "Vui lòng cấp quyền Vị trí để Android tìm thiết bị Bluetooth ở gần.");
                call.resolve(ret);
                return;
            }
            if (adapter.isEnabled()) {
                JSObject ret = new JSObject();
                ret.put("supported", true);
                ret.put("enabled", true);
                ret.put("requested", false);
                call.resolve(ret);
                return;
            }
            Intent enableIntent = new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE);
            startActivityForResult(call, enableIntent, "bluetoothEnableResult");
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("supported", true);
            ret.put("enabled", false);
            ret.put("requested", false);
            ret.put("error", "Không mở được hộp thoại bật Bluetooth: " + e.getMessage());
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void bluetoothEnableResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        boolean enabled = false;
        try {
            BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
            enabled = adapter != null && adapter.isEnabled();
        } catch (Exception ignored) {
            enabled = result != null && result.getResultCode() == Activity.RESULT_OK;
        }
        boolean cancelled = result != null && result.getResultCode() == Activity.RESULT_CANCELED && !enabled;
        JSObject ret = new JSObject();
        ret.put("supported", true);
        ret.put("enabled", enabled);
        ret.put("requested", true);
        ret.put("cancelled", cancelled);
        call.resolve(ret);
    }

    @PluginMethod
    public void getFirebaseAuthDiagnostics(PluginCall call) {
        JSObject ret = new JSObject();
        Context ctx = getContext();
        String pkg = ctx.getPackageName();
        ret.put("applicationId", pkg);
        boolean pluginClassPresent = false;
        try {
            Class.forName("io.capawesome.capacitorjs.plugins.firebase.authentication.FirebaseAuthenticationPlugin");
            pluginClassPresent = true;
        } catch (Throwable ignored) {
        }
        boolean pluginRegisteredInBridge = false;
        try {
            pluginRegisteredInBridge = getBridge() != null && getBridge().getPlugin("FirebaseAuthentication") != null;
        } catch (Throwable ignored) {
        }
        int googleAppIdRes = ctx.getResources().getIdentifier("google_app_id", "string", pkg);
        int webClientIdRes = ctx.getResources().getIdentifier("default_web_client_id", "string", pkg);
        int projectIdRes = ctx.getResources().getIdentifier("project_id", "string", pkg);
        String androidProjectId = projectIdRes != 0 ? ctx.getString(projectIdRes) : "";
        boolean firebaseInitialized = false;
        try {
            Class<?> firebaseAppCls = Class.forName("com.google.firebase.FirebaseApp");
            Object apps = firebaseAppCls.getMethod("getApps", Context.class).invoke(null, ctx);
            if (apps instanceof List && !((List<?>) apps).isEmpty()) {
                firebaseInitialized = true;
                if (androidProjectId == null || androidProjectId.trim().isEmpty()) {
                    Object defaultApp = ((List<?>) apps).get(0);
                    Object opts = defaultApp.getClass().getMethod("getOptions").invoke(defaultApp);
                    Object pid = opts.getClass().getMethod("getProjectId").invoke(opts);
                    if (pid != null) {
                        androidProjectId = String.valueOf(pid);
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        ret.put("pluginClassPresent", pluginClassPresent);
        ret.put("pluginRegisteredInBridge", pluginRegisteredInBridge);
        ret.put("googleServicesConfigured", googleAppIdRes != 0);
        ret.put("defaultWebClientIdPresent", webClientIdRes != 0);
        ret.put("firebaseAppInitialized", firebaseInitialized);
        ret.put("androidProjectId", androidProjectId != null ? androidProjectId : "");

        // Report Google Play services availability without making it a build-time dependency.
        // This helps distinguish device/GMS readiness failures (for example API_NOT_CONNECTED)
        // from Firebase JSON, OAuth client, or Capacitor plugin configuration problems.
        try {
            Class<?> gmsUtil = Class.forName("com.google.android.gms.common.GoogleApiAvailability");
            Object availability = gmsUtil.getMethod("getInstance").invoke(null);
            int gmsStatus = (Integer) gmsUtil
                .getMethod("isGooglePlayServicesAvailable", Context.class)
                .invoke(availability, ctx);
            ret.put("googlePlayServicesStatus", gmsStatus);
            try {
                String statusText = (String) gmsUtil.getMethod("getErrorString", int.class).invoke(null, gmsStatus);
                ret.put("googlePlayServicesStatusText", statusText != null ? statusText : "");
            } catch (Throwable ignored) {
                ret.put("googlePlayServicesStatusText", "");
            }
            try {
                boolean resolvable = (Boolean) gmsUtil
                    .getMethod("isUserResolvableError", int.class)
                    .invoke(availability, gmsStatus);
                ret.put("googlePlayServicesResolvable", resolvable);
            } catch (Throwable ignored) {
                ret.put("googlePlayServicesResolvable", false);
            }
        } catch (Throwable gmsUnavailable) {
            ret.put("googlePlayServicesStatus", -1);
            ret.put("googlePlayServicesStatusText", "Google Play services availability API is unavailable");
            ret.put("googlePlayServicesResolvable", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    @SuppressLint("MissingPermission")
    public void scanBluetoothPrinters(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        final JSArray empty = new JSArray();
        if (adapter == null) {
            JSObject ret = new JSObject();
            ret.put("supported", false);
            ret.put("enabled", false);
            ret.put("devices", empty);
            ret.put("error", "Thiết bị không hỗ trợ Bluetooth.");
            call.resolve(ret);
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            boolean connect = context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
            boolean scan = context.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED;
            if (!connect || !scan) {
                JSObject ret = new JSObject();
                ret.put("supported", true);
                ret.put("enabled", false);
                ret.put("devices", empty);
                ret.put("permissionDenied", true);
                ret.put("error", "Cần cấp quyền Thiết bị ở gần (Bluetooth: Quét và Kết nối) để tìm máy in.");
                call.resolve(ret);
                return;
            }
        } else if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("supported", true);
            ret.put("devices", empty);
            ret.put("permissionDenied", true);
            ret.put("error", "Android cần quyền Vị trí khi quét thiết bị Bluetooth trên phiên bản này.");
            call.resolve(ret);
            return;
        }
        try {
            if (!adapter.isEnabled()) {
                JSObject ret = new JSObject();
                ret.put("supported", true);
                ret.put("enabled", false);
                ret.put("devices", empty);
                ret.put("error", "Bluetooth đang tắt. Hãy bật Bluetooth rồi quét lại.");
                call.resolve(ret);
                return;
            }
            final Map<String, JSONObject> discovered = new java.util.LinkedHashMap<>();
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded != null) {
                for (BluetoothDevice device : bonded) {
                    String address = device.getAddress();
                    if (address == null || address.trim().isEmpty()) continue;
                    JSONObject item = new JSONObject();
                    item.put("name", device.getName() != null ? device.getName() : "Máy in Bluetooth");
                    item.put("address", address);
                    item.put("paired", true);
                    discovered.put(address, item);
                }
            }
            // Cancel any previous discovery before registering this request's receiver;
            // otherwise the old ACTION_DISCOVERY_FINISHED can prematurely finish this scan.
            try { if (adapter.isDiscovering()) adapter.cancelDiscovery(); }
            catch (Throwable error) { Log.w(TAG, "Could not cancel previous Bluetooth discovery", error); }
            final Handler handler = new Handler(Looper.getMainLooper());
            final AtomicBoolean completed = new AtomicBoolean(false);
            final AtomicBoolean discoveryStarted = new AtomicBoolean(false);
            // Use a holder because the receiver callback needs its own reference for cleanup.
            final BroadcastReceiver[] receiverRef = new BroadcastReceiver[1];
            receiverRef[0] = new BroadcastReceiver() {
                @Override public void onReceive(Context ignored, Intent intent) {
                    if (intent == null) return;
                    String action = intent.getAction();
                    if (BluetoothDevice.ACTION_FOUND.equals(action)) {
                        BluetoothDevice device;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice.class);
                        } else {
                            device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                        }
                        if (device == null) return;
                        try {
                            String address = device.getAddress();
                            if (address == null || address.trim().isEmpty()) return;
                            JSONObject item = discovered.get(address);
                            if (item == null) item = new JSONObject();
                            item.put("name", device.getName() != null ? device.getName() : "Thiết bị Bluetooth");
                            item.put("address", address);
                            item.put("paired", device.getBondState() == BluetoothDevice.BOND_BONDED);
                            discovered.put(address, item);
                        } catch (Throwable error) {
                            Log.w(TAG, "Could not read discovered Bluetooth device", error);
                        }
                    } else if (BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(action)) {
                        // Ignore a delayed finish broadcast from the scan we cancelled before registration.
                        if (discoveryStarted.get() && !adapter.isDiscovering()) {
                            finishBluetoothPrinterScan(context, adapter, receiverRef[0], handler, completed, discovered, call, null);
                        }
                    }
                }
            };
            IntentFilter filter = new IntentFilter();
            filter.addAction(BluetoothDevice.ACTION_FOUND);
            filter.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.registerReceiver(receiverRef[0], filter, Context.RECEIVER_EXPORTED);
            } else {
                context.registerReceiver(receiverRef[0], filter);
            }
            handler.postDelayed(() -> finishBluetoothPrinterScan(
                context, adapter, receiverRef[0], handler, completed, discovered, call,
                "Hết thời gian quét Bluetooth; đã trả về các thiết bị tìm được."
            ), 16000L);
            try {
                boolean started = adapter.startDiscovery();
                if (started) {
                    discoveryStarted.set(true);
                } else {
                    finishBluetoothPrinterScan(context, adapter, receiverRef[0], handler, completed, discovered, call,
                        "Android không khởi động được quá trình quét Bluetooth.");
                }
            } catch (Throwable error) {
                finishBluetoothPrinterScan(context, adapter, receiverRef[0], handler, completed, discovered, call,
                    "Không thể quét Bluetooth: " + (error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName()));
            }
        } catch (SecurityException error) {
            JSObject ret = new JSObject();
            ret.put("supported", true);
            ret.put("devices", empty);
            ret.put("permissionDenied", true);
            ret.put("error", "Android từ chối quyền quét Bluetooth: " + error.getMessage());
            call.resolve(ret);
        } catch (Throwable error) {
            JSObject ret = new JSObject();
            ret.put("supported", true);
            ret.put("devices", empty);
            ret.put("error", "Lỗi quét máy in Bluetooth: " + (error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName()));
            call.resolve(ret);
        }
    }

    private void finishBluetoothPrinterScan(
            Context context,
            BluetoothAdapter adapter,
            BroadcastReceiver receiver,
            Handler handler,
            AtomicBoolean completed,
            Map<String, JSONObject> discovered,
            PluginCall call,
            String scanError) {
        if (!completed.compareAndSet(false, true)) return;
        handler.removeCallbacksAndMessages(null);
        try { context.unregisterReceiver(receiver); } catch (Throwable ignored) {}
        try { if (adapter.isDiscovering()) adapter.cancelDiscovery(); } catch (Throwable ignored) {}
        JSArray devices = new JSArray();
        for (JSONObject item : discovered.values()) {
            try {
                JSObject device = new JSObject();
                device.put("name", item.optString("name", "Máy in Bluetooth"));
                device.put("address", item.optString("address", ""));
                device.put("paired", item.optBoolean("paired", false));
                devices.put(device);
            } catch (Throwable ignored) {}
        }
        JSObject ret = new JSObject();
        ret.put("supported", true);
        ret.put("enabled", true);
        ret.put("discoveryCompleted", scanError == null);
        ret.put("devices", devices);
        if (scanError != null) ret.put("error", scanError);
        call.resolve(ret);
    }

    @PluginMethod
    @SuppressLint("MissingPermission")
    public void printEscPos(PluginCall call) {
        String address = call.getString("address", "");
        String text = call.getString("text", "");
        String escPosBase64 = call.getString("escPosBase64", "");
        if (address.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("printed", false);
            call.resolve(ret);
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("printed", false);
            ret.put("permissionDenied", true);
            call.resolve(ret);
            return;
        }
        BT_PRINT_EXECUTOR.execute(() -> {
            boolean printed = false;
            BluetoothSocket socket = null;
            try {
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                if (adapter != null) {
                    BluetoothDevice device = adapter.getRemoteDevice(address.trim());
                    socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                    socket.connect();
                    OutputStream os = socket.getOutputStream();
                    byte[] payload = escPosBase64 != null && !escPosBase64.isEmpty()
                        ? Base64.decode(escPosBase64, Base64.DEFAULT)
                        : (text + "\n\n\n").getBytes(StandardCharsets.UTF_8);
                    os.write(payload);
                    os.flush();
                    printed = true;
                }
            } catch (Exception ignored) {
                printed = false;
            } finally {
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (Exception ignored) {
                    }
                }
            }
            JSObject ret = new JSObject();
            ret.put("printed", printed);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void scanWifiPrinters(PluginCall call) {
        BG_IO_EXECUTOR.execute(() -> {
            NsdManager nsdManager = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
            if (nsdManager == null) {
                JSObject ret = new JSObject();
                ret.put("supported", false);
                ret.put("printers", new JSArray());
                ret.put("error", "Thiết bị không hỗ trợ dịch vụ quét máy in Wi-Fi (NsdManager).");
                call.resolve(ret);
                return;
            }

            final CopyOnWriteArrayList<JSObject> found = new CopyOnWriteArrayList<>();
            final Set<String> dedupe = Collections.synchronizedSet(new HashSet<>());
            final String[] serviceTypes = new String[]{"_pdl-datastream._tcp.", "_printer._tcp.", "_ipp._tcp."};
            final List<NsdManager.DiscoveryListener> listeners = new ArrayList<>();

            for (final String svcType : serviceTypes) {
                try {
                    NsdManager.DiscoveryListener listener = new NsdManager.DiscoveryListener() {
                        @Override
                        public void onDiscoveryStarted(String regType) {}

                        @Override
                        public void onServiceFound(NsdServiceInfo serviceInfo) {
                            try {
                                nsdManager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                                    @Override
                                    public void onResolveFailed(NsdServiceInfo info, int errorCode) {}

                                    @Override
                                    public void onServiceResolved(NsdServiceInfo info) {
                                        InetAddress host = info.getHost();
                                        if (host == null) return;
                                        String ip = host.getHostAddress();
                                        int port = info.getPort() > 0 ? info.getPort() : 9100;
                                        String key = ip + ":" + port;
                                        if (dedupe.add(key)) {
                                            JSObject obj = new JSObject();
                                            obj.put("name", info.getServiceName() != null ? info.getServiceName() : "Wi-Fi Printer");
                                            obj.put("ip", ip);
                                            obj.put("port", port);
                                            obj.put("serviceType", svcType);
                                            found.add(obj);
                                        }
                                    }
                                });
                            } catch (Exception ignored) {
                            }
                        }

                        @Override
                        public void onServiceLost(NsdServiceInfo serviceInfo) {}

                        @Override
                        public void onDiscoveryStopped(String serviceType) {}

                        @Override
                        public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                            try {
                                nsdManager.stopServiceDiscovery(this);
                            } catch (Exception ignored) {
                            }
                        }

                        @Override
                        public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
                    };
                    nsdManager.discoverServices(svcType, NsdManager.PROTOCOL_DNS_SD, listener);
                    listeners.add(listener);
                } catch (Exception ignored) {
                }
            }

            try {
                Thread.sleep(3200L);
            } catch (InterruptedException ignored) {
            }

            for (NsdManager.DiscoveryListener listener : listeners) {
                try {
                    nsdManager.stopServiceDiscovery(listener);
                } catch (Exception ignored) {
                }
            }

            JSArray arr = new JSArray();
            for (JSObject item : found) {
                arr.put(item);
            }
            JSObject ret = new JSObject();
            ret.put("supported", true);
            ret.put("printers", arr);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void testWifiPrinter(PluginCall call) {
        String ip = call.getString("ip", "").trim();
        int port = call.getInt("port", 9100);
        if (ip.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("reachable", false);
            ret.put("error", "Thiếu địa chỉ IP máy in Wi-Fi.");
            call.resolve(ret);
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            long start = System.currentTimeMillis();
            boolean reachable = false;
            String err = "";
            Socket socket = null;
            try {
                socket = new Socket();
                socket.connect(new InetSocketAddress(ip, port), 3000);
                reachable = socket.isConnected();
            } catch (Exception e) {
                err = e.getMessage() != null ? e.getMessage() : "Không kết nối được tới máy in.";
            } finally {
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (Exception ignored) {
                    }
                }
            }
            JSObject ret = new JSObject();
            ret.put("reachable", reachable);
            ret.put("latencyMs", System.currentTimeMillis() - start);
            if (!err.isEmpty()) ret.put("error", err);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void printOverWifi(PluginCall call) {
        String ip = call.getString("ip", "").trim();
        int port = call.getInt("port", 9100);
        String escPosBase64 = call.getString("escPosBase64", "");
        String text = call.getString("text", "");
        int copies = Math.max(1, Math.min(10, call.getInt("copies", 1)));

        if (ip.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("printed", false);
            ret.put("error", "Chưa nhập địa chỉ IP máy in Wi-Fi.");
            call.resolve(ret);
            return;
        }

        BT_PRINT_EXECUTOR.execute(() -> {
            boolean printed = false;
            String err = "";
            Socket socket = null;
            try {
                byte[] payload;
                if (escPosBase64 != null && !escPosBase64.isEmpty()) {
                    payload = Base64.decode(escPosBase64, Base64.DEFAULT);
                } else {
                    payload = (text + "\n\n\n").getBytes(StandardCharsets.UTF_8);
                }
                socket = new Socket();
                socket.connect(new InetSocketAddress(ip, port), 4500);
                OutputStream os = socket.getOutputStream();
                for (int i = 0; i < copies; i++) {
                    os.write(payload);
                }
                os.flush();
                printed = true;
            } catch (Exception e) {
                err = e.getMessage() != null ? e.getMessage() : "Lỗi gửi dữ liệu tới máy in Wi-Fi.";
                printed = false;
            } finally {
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (Exception ignored) {
                    }
                }
            }
            JSObject ret = new JSObject();
            ret.put("printed", printed);
            if (!err.isEmpty()) ret.put("error", err);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void printWithAndroidPrintManager(PluginCall call) {
        final String title = call.getString("title", "In_Vi_Luong_AI");
        final String html = call.getString("html", "");
        final String imageBase64 = call.getString("imageBase64", "");
        final String paperSize = call.getString("paperSize", "A4");
        final String orientation = call.getString("orientation", "portrait");

        final Activity activity = getActivity();
        if (activity == null) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("error", "Không tìm thấy Activity hiện tại để mở trình in Android.");
            call.resolve(ret);
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                final WebView printWebView = new WebView(activity);
                printWebView.getSettings().setAllowFileAccess(false);
                printWebView.getSettings().setJavaScriptEnabled(false);

                String targetHtml;
                if (html != null && !html.trim().isEmpty()) {
                    targetHtml = html;
                } else if (imageBase64 != null && !imageBase64.trim().isEmpty()) {
                    String src = imageBase64.startsWith("data:")
                        ? imageBase64
                        : ("data:image/png;base64," + imageBase64);
                    targetHtml = "<!DOCTYPE html><html><head><meta charset='utf-8'/>"
                        + "<style>@page{margin:8mm;}body{margin:0;text-align:center;}img{max-width:100%;height:auto;}</style>"
                        + "</head><body><img src='" + src + "'/></body></html>";
                } else {
                    JSObject ret = new JSObject();
                    ret.put("started", false);
                    ret.put("error", "Không có nội dung HTML hoặc ảnh để in.");
                    call.resolve(ret);
                    return;
                }

                printWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        PrintManager pm = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                        if (pm == null) {
                            JSObject ret = new JSObject();
                            ret.put("started", false);
                            ret.put("error", "Thiết bị không hỗ trợ Android PrintManager.");
                            call.resolve(ret);
                            return;
                        }
                        PrintAttributes.MediaSize mediaSize = PrintAttributes.MediaSize.ISO_A4;
                        boolean thermalPaper = "58mm".equalsIgnoreCase(paperSize)
                            || "80mm".equalsIgnoreCase(paperSize);
                        if ("A5".equalsIgnoreCase(paperSize)) {
                            mediaSize = PrintAttributes.MediaSize.ISO_A5;
                        } else if ("58mm".equalsIgnoreCase(paperSize)) {
                            // Android PrintAttributes dimensions use thousandths of an inch.
                            // Keep the roll width instead of incorrectly mapping it to A6.
                            mediaSize = new PrintAttributes.MediaSize("VILUONG_THERMAL_58", "58 mm", 2283, 11811);
                        } else if ("80mm".equalsIgnoreCase(paperSize)) {
                            mediaSize = new PrintAttributes.MediaSize("VILUONG_THERMAL_80", "80 mm", 3150, 11811);
                        }
                        if (!thermalPaper) {
                            if ("landscape".equalsIgnoreCase(orientation)) {
                                mediaSize = mediaSize.asLandscape();
                            } else {
                                mediaSize = mediaSize.asPortrait();
                            }
                        }
                        PrintAttributes attrs = new PrintAttributes.Builder()
                            .setMediaSize(mediaSize)
                            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                            .build();
                        pm.print(title, view.createPrintDocumentAdapter(title), attrs);
                        JSObject ret = new JSObject();
                        ret.put("started", true);
                        call.resolve(ret);
                    }
                });
                printWebView.loadDataWithBaseURL(null, targetHtml, "text/html", "UTF-8", null);
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("started", false);
                ret.put("error", e.getMessage() != null ? e.getMessage() : "Lỗi khởi chạy Android PrintManager.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void getBrowserDownloadHistory(PluginCall call) {
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            JSONArray output = new JSONArray();
            try {
                NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(getContext());
                NativeBrowserStateEntity row = database.browserStateDao().get(getBrowserStorageUid(), "downloads");
                if (row != null) {
                    String payload = row.payloadJson == null ? "" : row.payloadJson;
                    if (payload.isEmpty() && row.payloadIv != null && !row.payloadIv.isEmpty()
                        && row.payloadCiphertext != null && !row.payloadCiphertext.isEmpty()) {
                        payload = NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
                    }
                    JSONArray stored = payload.isEmpty() ? new JSONArray() : new JSONArray(payload);
                    DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
                    for (int i = 0; i < stored.length(); i++) {
                        JSONObject item = stored.optJSONObject(i);
                        if (item == null) continue;
                        long id = item.optLong("downloadId", -1);
                        if (manager != null && id > 0) {
                            try (Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(id))) {
                                if (cursor != null && cursor.moveToFirst()) {
                                    int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                                    int reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                                    long total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                                    long downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                                    String state = status == DownloadManager.STATUS_SUCCESSFUL ? "completed"
                                        : status == DownloadManager.STATUS_FAILED ? "failed"
                                        : status == DownloadManager.STATUS_PAUSED ? "paused"
                                        : status == DownloadManager.STATUS_RUNNING ? "running" : "pending";
                                    item.put("status", state);
                                    item.put("reason", reason);
                                    item.put("totalBytes", total);
                                    item.put("downloadedBytes", downloaded);
                                    item.put("progress", total > 0 ? Math.max(0, Math.min(100, Math.round(downloaded * 100f / total))) : 0);
                                    String localUri = cursor.getString(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI));
                                    item.put("localUri", localUri == null ? "" : localUri);
                                } else {
                                    item.put("status", "missing");
                                }
                            } catch (Throwable ignored) {
                                item.put("status", "unknown");
                            }
                        }
                        output.put(item);
                    }
                }
                result.put("ok", true);
                result.put("itemsJson", output.toString());
            } catch (Throwable error) {
                result.put("ok", false);
                result.put("itemsJson", "[]");
                result.put("error", error.getMessage() == null ? "Không đọc được lịch sử tải xuống." : error.getMessage());
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void sendMediaUrlToExternalDownloader(PluginCall call) {
        String rawUrl = call.getString("url", "").trim();
        String mediaType = call.getString("mediaType", "video").trim().toLowerCase(Locale.ROOT);
        JSObject ret = new JSObject();
        try {
            Uri parsed = Uri.parse(rawUrl);
            String scheme = parsed.getScheme() == null ? "" : parsed.getScheme().toLowerCase(Locale.ROOT);
            String host = parsed.getHost() == null ? "" : parsed.getHost().toLowerCase(Locale.ROOT);
            if (rawUrl.isEmpty() || rawUrl.length() > 4096
                || !("https".equals(scheme) || "http".equals(scheme)) || host.isEmpty()
                || !("audio".equals(mediaType) || "video".equals(mediaType))) {
                ret.put("opened", false);
                ret.put("error", "Liên kết hoặc loại tải không hợp lệ.");
                call.resolve(ret);
                return;
            }
            boolean youtubeHost = host.equals("youtube.com") || host.endsWith(".youtube.com")
                || host.equals("youtu.be") || host.endsWith(".youtu.be")
                || host.equals("googlevideo.com") || host.endsWith(".googlevideo.com");
            if (youtubeHost) {
                ret.put("opened", false);
                ret.put("error", "Với YouTube, hãy phát hoặc tải ngoại tuyến bằng ứng dụng YouTube chính thức. Ứng dụng không trích xuất luồng tải YouTube.");
                call.resolve(ret);
                return;
            }

            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType("text/*");
            shareIntent.putExtra(Intent.EXTRA_TEXT, rawUrl);
            shareIntent.putExtra("TYPE", mediaType);
            shareIntent.putExtra("BACKGROUND", false);

            // Prefer the official YTDLnis package. If it is absent, let Android
            // offer compatible downloader apps without breaking the browser.
            Intent ytdlnisIntent = new Intent(shareIntent);
            ytdlnisIntent.setPackage("com.deniscerri.ytdl");
            try {
                getActivity().startActivity(ytdlnisIntent);
                ret.put("opened", true);
                ret.put("target", "ytdlnis");
            } catch (ActivityNotFoundException missingYtdlnis) {
                getActivity().startActivity(Intent.createChooser(shareIntent, "Chọn ứng dụng tải video/nhạc"));
                ret.put("opened", true);
                ret.put("target", "chooser");
            }
        } catch (Exception error) {
            ret.put("opened", false);
            ret.put("error", error.getMessage() == null
                ? "Không mở được ứng dụng tải ngoài." : error.getMessage());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadDirectMediaUrl(PluginCall call) {
        String rawUrl = call.getString("url", "").trim();
        String requestedName = call.getString("fileName", "media-download").trim();
        String mediaType = call.getString("mediaType", "media").trim().toLowerCase(java.util.Locale.ROOT);
        String referer = call.getString("referer", "").trim();
        boolean imageDownload = "image".equals(mediaType);
        JSObject ret = new JSObject();
        try {
            Uri uri = Uri.parse(rawUrl);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(java.util.Locale.ROOT);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(java.util.Locale.ROOT);
            String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase(java.util.Locale.ROOT);
            if (!("https".equals(scheme) || "http".equals(scheme)) || rawUrl.length() > 4096) {
                ret.put("started", false); ret.put("error", "URL tải không hợp lệ hoặc không an toàn."); call.resolve(ret); return;
            }
            String lowerUrl = rawUrl.toLowerCase(java.util.Locale.ROOT);
            if (host.contains("youtube.com") || host.contains("youtu.be") || host.contains("googlevideo.com")
                || path.endsWith(".m3u8") || path.endsWith(".mpd") || path.endsWith(".ism") || path.endsWith(".m4s")
                || lowerUrl.contains("widevine") || lowerUrl.contains("playready") || lowerUrl.contains("fairplay")
                || lowerUrl.contains("drm") || lowerUrl.contains("/license")) {
                ret.put("started", false); ret.put("error", "Nguồn là nền tảng/luồng phát được bảo vệ hoặc streaming phân mảnh; ứng dụng không tải hay ghép luồng này."); call.resolve(ret); return;
            }
            boolean directMedia = path.matches(".*\\.(mp4|webm|mov|mp3|m4a|aac|wav|ogg|jpg|jpeg|png|webp|gif|avif)$");
            if (!directMedia && !imageDownload) {
                ret.put("started", false); ret.put("error", "Chỉ hỗ trợ URL tệp media trực tiếp (video/nhạc/hình ảnh)."); call.resolve(ret); return;
            }
            Context context = getContext();
            DownloadManager manager = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) throw new IllegalStateException("Android DownloadManager không khả dụng.");
            DownloadManager.Request request = new DownloadManager.Request(uri);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            String cookie = CookieManager.getInstance().getCookie(rawUrl);
            if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
            String userAgent = System.getProperty("http.agent");
            if (userAgent != null && !userAgent.isEmpty()) request.addRequestHeader("User-Agent", userAgent);
            String safeReferer = referer;
            if (!safeReferer.matches("(?i)^https?://[^\\s]+$")) safeReferer = uri.getScheme() + "://" + uri.getAuthority() + "/";
            request.addRequestHeader("Referer", safeReferer);
            String safeName = requestedName.replaceAll("[^A-Za-z0-9._-]", "_");
            if (safeName.isEmpty()) safeName = imageDownload ? "web-image-" + System.currentTimeMillis() + ".jpg" : "media-download";
            if (imageDownload) {
                String lowerName = safeName.toLowerCase(java.util.Locale.ROOT);
                String imageMime = lowerName.endsWith(".png") ? "image/png" : lowerName.endsWith(".webp") ? "image/webp" : lowerName.endsWith(".gif") ? "image/gif" : lowerName.endsWith(".avif") ? "image/avif" : lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg") ? "image/jpeg" : "image/*";
                request.setMimeType(imageMime);
            }
            request.setTitle(safeName);
            request.setDescription("Đang tải media về thư mục Download/ViLuongAI");
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "ViLuongAI/" + safeName);
            long downloadId = manager.enqueue(request);
            EmbeddedBrowserManager.recordBrowserDownload(getContext(), downloadId, rawUrl, safeName, mediaType);
            ret.put("started", true); ret.put("downloadId", downloadId); ret.put("fileName", safeName);
            call.resolve(ret);
        } catch (Exception error) {
            ret.put("started", false); ret.put("error", error.getMessage() != null ? error.getMessage() : "Không thể bắt đầu tải media.");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void setEmbeddedBrowserAdBlockEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        try {
            getContext().getSharedPreferences("vl_web_settings", Context.MODE_PRIVATE)
                .edit().putBoolean("ad_block_enabled", enabled).apply();
        } catch (Throwable ignored) {
        }
        EmbeddedBrowserManager.getInstance().setAdBlockEnabled(enabled);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    /**
     * Export the logcat entries Android makes visible to this app.
     * Ordinary third-party apps cannot read unrestricted system logs without
     * the privileged READ_LOGS permission; this method does not request it.
     */
    @PluginMethod
    public void exportLogcatToFile(PluginCall call) {
        BG_IO_EXECUTOR.execute(() -> {
            JSObject ret = new JSObject();
            Process logProcess = null;
            try {
                StringBuilder logText = new StringBuilder(256 * 1024);
                logText.append("=== VĨ LƯƠNG BUSINESS LOGCAT ===\n")
                    .append("Thời gian xuất: ")
                    .append(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new java.util.Date()))
                    .append("\nPackage: ").append(getContext().getPackageName())
                    .append("\nThiết bị: ").append(Build.MANUFACTURER).append(" ").append(Build.MODEL)
                    .append("\nAndroid: ").append(Build.VERSION.RELEASE).append(" (SDK ").append(Build.VERSION.SDK_INT).append(")")
                    .append("\nGiới hạn: Android chỉ cung cấp các dòng log mà ứng dụng bên thứ ba được phép đọc; file không bảo đảm chứa log hệ thống riêng tư của ứng dụng khác.")
                    .append("\n\n");

                logProcess = new ProcessBuilder("logcat", "-d", "-v", "threadtime", "-t", "4000")
                    .redirectErrorStream(true)
                    .start();
                int lineCount = 0;
                int charLimit = 8 * 1024 * 1024;
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(logProcess.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        if (logText.length() >= charLimit) {
                            logText.append("\n[Đã dừng ghi vì đạt giới hạn dung lượng 8 MB.]\n");
                            break;
                        }
                        logText.append(line).append('\n');
                        lineCount++;
                    }
                }
                int exitCode = logProcess.waitFor();
                if (lineCount == 0) {
                    logText.append("[Không đọc được dòng logcat nào. Android/OEM có thể đã giới hạn quyền đọc log của ứng dụng.]\n");
                }
                if (exitCode != 0) {
                    logText.append("\n[logcat kết thúc với mã ").append(exitCode).append("]\n");
                }

                String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new java.util.Date());
                String fileName = "VILUONG_LOGCAT_" + stamp + ".txt";
                Uri savedUri = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/VILUONG_BUSINESS_LOGS");
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    savedUri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (savedUri == null) throw new IllegalStateException("Không tạo được tệp trong thư mục Tải xuống.");
                    try (OutputStream output = getContext().getContentResolver().openOutputStream(savedUri, "w")) {
                        if (output == null) throw new IllegalStateException("Không mở được tệp để ghi logcat.");
                        output.write(logText.toString().getBytes(StandardCharsets.UTF_8));
                        output.flush();
                    }
                    ContentValues ready = new ContentValues();
                    ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    getContext().getContentResolver().update(savedUri, ready, null, null);
                    ret.put("path", "Download/VILUONG_BUSINESS_LOGS/" + fileName);
                } else {
                    File downloads = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (downloads == null) throw new IllegalStateException("Bộ nhớ ngoài của ứng dụng không khả dụng.");
                    File folder = new File(downloads, "VILUONG_BUSINESS_LOGS");
                    if (!folder.exists() && !folder.mkdirs()) throw new IllegalStateException("Không tạo được thư mục lưu logcat.");
                    File target = new File(folder, fileName);
                    try (OutputStream output = new FileOutputStream(target)) {
                        output.write(logText.toString().getBytes(StandardCharsets.UTF_8));
                        output.flush();
                    }
                    ret.put("path", target.getAbsolutePath());
                }
                ret.put("saved", true);
                ret.put("fileName", fileName);
                ret.put("lineCount", lineCount);
                ret.put("bytes", logText.toString().getBytes(StandardCharsets.UTF_8).length);
            } catch (Throwable error) {
                ret.put("saved", false);
                ret.put("error", error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName());
                Log.e(TAG, "Không thể xuất file logcat", error);
            } finally {
                if (logProcess != null) {
                    try { logProcess.destroy(); } catch (Throwable ignored) {}
                }
            }
            try { call.resolve(ret); } catch (Throwable ignored) {}
        });
    }

    @PluginMethod
    public void shareDiagnosticText(PluginCall call) {
        JSObject ret = new JSObject();
        String reportText = call.getString("text", "");
        String title = call.getString("title", "Chia sẻ báo cáo Vĩ Lương");
        if (reportText == null || reportText.trim().isEmpty()) {
            ret.put("shared", false);
            ret.put("error", "Nội dung báo cáo trống.");
            call.resolve(ret);
            return;
        }
        try {
            String appVersion = "unknown";
            try {
                appVersion = getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0).versionName;
            } catch (Exception ignored) {}
            String deviceInfo = "\\n\\n=== THÔNG TIN THIẾT BỊ ==="
                + "\\nThiết bị: " + Build.MANUFACTURER + " " + Build.MODEL
                + "\\nAndroid: " + Build.VERSION.RELEASE + " (SDK " + Build.VERSION.SDK_INT + ")"
                + "\\nPhiên bản app: " + appVersion;
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("text/plain");
            sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
            sendIntent.putExtra(Intent.EXTRA_TEXT, reportText + deviceInfo);
            Intent chooser = Intent.createChooser(sendIntent, "Chia sẻ báo cáo qua ứng dụng");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            ret.put("shared", true);
        } catch (Exception error) {
            ret.put("shared", false);
            ret.put("error", error.getMessage() != null ? error.getMessage() : "Không mở được bảng chia sẻ Android.");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openWebDownloads(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Intent intent = new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("opened", true);
        } catch (Exception error) {
            ret.put("opened", false);
            ret.put("error", error.getMessage() != null ? error.getMessage() : "Không mở được trình quản lý tải xuống Android.");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void saveBinaryFileToDevice(PluginCall call) {
        final String fileName = call.getString("fileName", "viluong_export_" + System.currentTimeMillis() + ".png");
        final String base64 = call.getString("base64", "");
        final String mimeType = call.getString("mimeType", "application/octet-stream");
        final String collection = call.getString("collection", "downloads");
        if (base64 == null || base64.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            ret.put("error", "Dữ liệu tệp trống.");
            call.resolve(ret);
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            Uri insertedUri = null;
            try {
                String cleanBase64 = base64.contains(",") ? base64.substring(base64.indexOf(",") + 1) : base64;
                byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
                Context ctx = getContext();
                String savedPath = "";

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    Uri collectionUri;
                    if ("images".equalsIgnoreCase(collection)) {
                        values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
                        values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
                        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/ViLuongBusiness");
                        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                        collectionUri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    } else {
                        values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                        values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/ViLuongAI");
                        collectionUri = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    }
                    Uri uri = ctx.getContentResolver().insert(collectionUri, values);
                    insertedUri = uri;
                    if (uri != null) {
                        try (OutputStream os = ctx.getContentResolver().openOutputStream(uri)) {
                            if (os == null) throw new IllegalStateException("Không mở được tệp đích để ghi.");
                            os.write(bytes);
                            os.flush();
                        }
                        if ("images".equalsIgnoreCase(collection)) {
                            ContentValues ready = new ContentValues();
                            ready.put(MediaStore.Images.Media.IS_PENDING, 0);
                            ctx.getContentResolver().update(uri, ready, null, null);
                            savedPath = "Pictures/ViLuongBusiness/" + fileName;
                        } else {
                            savedPath = "Download/ViLuongAI/" + fileName;
                        }
                    }
                }
                if (savedPath.isEmpty()) {
                    File dir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "ViLuongAI");
                    if (!dir.exists()) dir.mkdirs();
                    File outFile = new File(dir, fileName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    savedPath = outFile.getAbsolutePath();
                }

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("path", savedPath);
                call.resolve(ret);
            } catch (Exception e) {
                if (insertedUri != null) {
                    try { getContext().getContentResolver().delete(insertedUri, null, null); } catch (Exception ignored) {}
                }
                JSObject ret = new JSObject();
                ret.put("saved", false);
                ret.put("error", e.getMessage() != null ? e.getMessage() : "Không thể lưu tệp vào bộ nhớ máy.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void openAppNotificationDetails(PluginCall call) {
        try {
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            } else {
                intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void getCurrentGpsLocation(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "locationPermissionCallback");
            return;
        }
        resolveNativeLocation(call);
    }

    @PermissionCallback
    private void locationPermissionCallback(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) {
            resolveNativeLocation(call);
        } else {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("permissionDenied", true);
            ret.put("message", "Chưa cấp quyền Vị trí (GPS) trong cài đặt ứng dụng.");
            call.resolve(ret);
        }
    }

    @SuppressLint("MissingPermission")
    private void resolveNativeLocation(PluginCall call) {
        try {
            LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("message", "Không tìm thấy dịch vụ định vị trên máy.");
                call.resolve(ret);
                return;
            }

            Location best = null;
            for (String provider : new String[]{LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER, LocationManager.GPS_PROVIDER}) {
                try {
                    if (lm.isProviderEnabled(provider)) {
                        Location loc = lm.getLastKnownLocation(provider);
                        if (loc != null && (best == null || loc.getTime() > best.getTime())) {
                            best = loc;
                        }
                    }
                } catch (Exception ignored) {
                }
            }

            if (best != null && (System.currentTimeMillis() - best.getTime()) < 180000L) {
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("lat", best.getLatitude());
                ret.put("lon", best.getLongitude());
                ret.put("accuracy", best.getAccuracy());
                call.resolve(ret);
                return;
            }

            final boolean[] settled = new boolean[]{false};
            final Handler handler = new Handler(Looper.getMainLooper());
            final Location fallbackLoc = best;
            final LocationListener listener = new LocationListener() {
                @Override
                public void onLocationChanged(Location location) {
                    if (settled[0]) return;
                    settled[0] = true;
                    try {
                        lm.removeUpdates(this);
                    } catch (Exception ignored) {
                    }
                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    ret.put("lat", location.getLatitude());
                    ret.put("lon", location.getLongitude());
                    ret.put("accuracy", location.getAccuracy());
                    call.resolve(ret);
                }

                @Override
                public void onStatusChanged(String provider, int status, Bundle extras) {}

                @Override
                public void onProviderEnabled(String provider) {}

                @Override
                public void onProviderDisabled(String provider) {}
            };

            // Prefer Wi-Fi / cellular network positioning first; GPS is a fallback.
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 0, 0, listener, Looper.getMainLooper());
            }
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 0, 0, listener, Looper.getMainLooper());
            }

            handler.postDelayed(() -> {
                if (settled[0]) return;
                settled[0] = true;
                try {
                    lm.removeUpdates(listener);
                } catch (Exception ignored) {
                }
                JSObject ret = new JSObject();
                if (fallbackLoc != null) {
                    ret.put("ok", true);
                    ret.put("lat", fallbackLoc.getLatitude());
                    ret.put("lon", fallbackLoc.getLongitude());
                    ret.put("accuracy", fallbackLoc.getAccuracy());
                } else {
                    ret.put("ok", false);
                    ret.put("message", "GPS chưa bắt được tín hiệu, anh kiểm tra Vị trí/Location đang bật nhé.");
                }
                call.resolve(ret);
            }, 6000);
        } catch (Exception ex) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("message", "Không thể đọc tọa độ GPS trên thiết bị.");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void isGpsEnabled(PluginCall call) {
        boolean enabled = false;
        try {
            LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            if (lm != null) {
                enabled = lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                    || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            }
        } catch (Exception ignored) {
        }
        JSObject ret = new JSObject();
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void openLocationSettings(PluginCall call) {
        boolean opened = false;
        try {
            Intent intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception ignored) {
            opened = false;
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void openGoogleMapsDirections(PluginCall call) {
        Double originLat = call.getDouble("originLat");
        Double originLon = call.getDouble("originLon");
        String originQuery = call.getString("originQuery", "");
        Double destLat = call.getDouble("destLat");
        Double destLon = call.getDouble("destLon");
        String destQuery = call.getString("destQuery", "");
        String travelMode = call.getString("travelMode", "driving");
        String explicitUrl = call.getString("url", "");

        String urlMode = "driving";
        if ("bike".equals(travelMode) || "bicycling".equals(travelMode)) {
            urlMode = "bicycling";
        } else if ("foot".equals(travelMode) || "walking".equals(travelMode)) {
            urlMode = "walking";
        }

        String dirUrlStr = (explicitUrl != null && explicitUrl.startsWith("https://"))
            ? explicitUrl
            : null;
        if (dirUrlStr == null) {
            String target = (destLat != null && destLon != null)
                ? (destLat + "," + destLon)
                : Uri.encode(destQuery != null ? destQuery : "");
            String originPart = "";
            if (originLat != null && originLon != null) {
                originPart = "&origin=" + originLat + "," + originLon;
            } else if (originQuery != null && !originQuery.trim().isEmpty()) {
                originPart = "&origin=" + Uri.encode(originQuery.trim());
            }
            dirUrlStr = "https://www.google.com/maps/dir/?api=1"
                + originPart
                + "&destination=" + target
                + "&travelmode=" + urlMode;
        }

        boolean opened = false;
        Uri dirUri = Uri.parse(dirUrlStr);
        PackageManager pm = getContext().getPackageManager();
        try {
            Intent mapIntent = new Intent(Intent.ACTION_VIEW, dirUri);
            mapIntent.setPackage("com.google.android.apps.maps");
            mapIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (mapIntent.resolveActivity(pm) != null) {
                getContext().startActivity(mapIntent);
                opened = true;
            }
        } catch (Exception ignored) {
            opened = false;
        }

        if (!opened) {
            try {
                Intent viewIntent = new Intent(Intent.ACTION_VIEW, dirUri);
                viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (viewIntent.resolveActivity(pm) != null) {
                    getContext().startActivity(viewIntent);
                    opened = true;
                }
            } catch (Exception ignored) {
                opened = false;
            }
        }

        JSObject ret = new JSObject();
        ret.put("opened", opened);
        ret.put("url", dirUrlStr);
        call.resolve(ret);
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String rawUrl = call.getString("url", "").trim();
        boolean opened = false;
        if (rawUrl.startsWith("https://")) {
            try {
                Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(rawUrl));
                browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(browserIntent);
                opened = true;
            } catch (Exception ignored) {
                opened = false;
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    private void emitSpeechStateEvent(
        String stage,
        long sessionId,
        int code,
        String text,
        String message
    ) {
        emitSpeechStateEvent(stage, sessionId, code, text, message, false);
    }

    private void emitSpeechStateEvent(
        String stage,
        long sessionId,
        int code,
        String text,
        String message,
        boolean unavailable
    ) {
        try {
            JSObject data = new JSObject();
            data.put("stage", stage);
            data.put("sessionId", sessionId);
            data.put("timestamp", System.currentTimeMillis());
            data.put("code", code);
            if (unavailable) {
                data.put("unavailable", true);
            }
            if (text != null) {
                data.put("text", text);
            }
            if (message != null && !message.isEmpty()) {
                data.put("message", message);
            }
            notifyListeners("nativeSpeechState", data);
        } catch (Throwable ignored) {
        }
    }

    @PluginMethod
    public void startNativeSpeechRecognition(PluginCall call) {
        if (getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            emitSpeechStateEvent("permission", speechSessionSeq.get(), 0, "", "Đang xin quyền micro");
            requestPermissionForAlias("microphone", call, "speechMicPermissionCallback");
            return;
        }
        startNativeSpeechInternal(call);
    }

    @PermissionCallback
    private void speechMicPermissionCallback(PluginCall call) {
        boolean granted = getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        emitPermissionsMayHaveChanged();
        emitSpeechStateEvent(
            "permission",
            speechSessionSeq.get(),
            granted ? 0 : SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS,
            "",
            granted ? "Đã cấp quyền micro" : "Người dùng từ chối quyền micro"
        );
        if (granted) {
            AiForegroundService.refreshAfterPermissionGrant(getContext());
            QuickAssistantTileService.requestTileSync(getContext());
            emitAssistantBackgroundStateChanged(getContext(), "speech_mic_permission_granted");
            startNativeSpeechInternal(call);
        } else {
            QuickAssistantTileService.requestTileSync(getContext());
            emitAssistantBackgroundStateChanged(getContext(), "speech_mic_permission_denied");
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("permissionDenied", true);
            ret.put("errorMessage", "Ứng dụng chưa được cấp quyền sử dụng Micro.");
            call.resolve(ret);
        }
    }

    private void startNativeSpeechInternal(PluginCall call) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            String unavailableMsg = "Thiết bị chưa cài hoặc chưa bật dịch vụ nhận diện giọng nói Google/Hệ thống.";
            long failedSid = speechSessionSeq.incrementAndGet();
            emitSpeechStateEvent("error", failedSid, SpeechRecognizer.ERROR_CLIENT, "", unavailableMsg, true);
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("unavailable", true);
            ret.put("sessionId", failedSid);
            ret.put("errorMessage", unavailableMsg);
            call.resolve(ret);
            return;
        }

        final long bridgeSid = speechSessionSeq.incrementAndGet();
        emitSpeechStateEvent("mic_started", bridgeSid, 0, "", "Đang mở Micro nhận diện giọng nói");
        AiForegroundService.setWakeListenerPaused(true);
        AudioCoordinator.getInstance(getContext()).startCommandRecognition(new AudioCoordinator.CommandSpeechCallback() {
            private String lastPartialText = "";
            private boolean finalOrErrorEmitted = false;

            private boolean isStaleSession() {
                return finalOrErrorEmitted || speechSessionSeq.get() != bridgeSid;
            }

            @Override
            public void onReady() {
                if (isStaleSession()) return;
                isSpeechActive = true;
                emitSpeechStateEvent("started", bridgeSid, 0, "", "Micro sẵn sàng lắng nghe");
            }

            @Override
            public void onAudioReceived() {
                if (isStaleSession()) return;
                emitSpeechStateEvent("audio_received", bridgeSid, 0, "", "Đã nhận tín hiệu âm thanh micro");
            }

            @Override
            public void onPartial(String text) {
                if (isStaleSession()) return;
                String safeText = text != null ? text : "";
                if (!safeText.trim().isEmpty()) {
                    lastPartialText = safeText.trim();
                }
                JSObject data = new JSObject();
                data.put("sessionId", bridgeSid);
                data.put("text", safeText);
                data.put("isFinal", false);
                data.put("timestamp", System.currentTimeMillis());
                notifyListeners("nativeSpeechResult", data);
                emitSpeechStateEvent("partial", bridgeSid, 0, safeText, "");
            }

            @Override
            public void onResult(String text) {
                if (isStaleSession()) return;
                finalOrErrorEmitted = true;
                isSpeechActive = false;
                AiForegroundService.syncWakePauseFromSavedState();
                String safeText = (text != null && !text.trim().isEmpty()) ? text.trim() : lastPartialText;
                JSObject data = new JSObject();
                data.put("sessionId", bridgeSid);
                data.put("text", safeText);
                data.put("isFinal", true);
                data.put("timestamp", System.currentTimeMillis());
                notifyListeners("nativeSpeechResult", data);
                emitSpeechStateEvent("final", bridgeSid, 0, safeText, "");
                JSObject endEvent = new JSObject();
                endEvent.put("sessionId", bridgeSid);
                endEvent.put("timestamp", System.currentTimeMillis());
                notifyListeners("nativeSpeechEnd", endEvent);
            }

            @Override
            public void onError(int errorCode) {
                if (isStaleSession()) return;
                boolean hasPartial = !lastPartialText.isEmpty();
                if (hasPartial && (errorCode == SpeechRecognizer.ERROR_NO_MATCH || errorCode == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)) {
                    onResult(lastPartialText);
                    return;
                }
                finalOrErrorEmitted = true;
                isSpeechActive = false;
                AiForegroundService.syncWakePauseFromSavedState();
                JSObject err = new JSObject();
                err.put("sessionId", bridgeSid);
                err.put("code", errorCode);
                err.put("timestamp", System.currentTimeMillis());
                notifyListeners("nativeSpeechError", err);
                emitSpeechStateEvent("error", bridgeSid, errorCode, "", "SpeechRecognizer error code " + errorCode);
            }

            @Override
            public void onEnded() {
                if (speechSessionSeq.get() == bridgeSid && !finalOrErrorEmitted) {
                    isSpeechActive = false;
                    AiForegroundService.syncWakePauseFromSavedState();
                    JSObject endEvent = new JSObject();
                    endEvent.put("sessionId", bridgeSid);
                    endEvent.put("timestamp", System.currentTimeMillis());
                    notifyListeners("nativeSpeechEnd", endEvent);
                }
            }
        }, bridgeSid);

        isSpeechActive = true;
        JSObject ret = new JSObject();
        ret.put("started", true);
        ret.put("sessionId", bridgeSid);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopNativeSpeechRecognition(PluginCall call) {
        long requestedSessionId = call.getLong("sessionId", -1L);
        long currentSessionId = speechSessionSeq.get();

        // A delayed stop callback from an older JS recognizer must not cancel a newer session.
        if (requestedSessionId >= 0L && requestedSessionId != currentSessionId) {
            JSObject staleRet = new JSObject();
            staleRet.put("stopped", true);
            staleRet.put("staleSession", true);
            staleRet.put("sessionId", requestedSessionId);
            staleRet.put("activeSessionId", currentSessionId);
            call.resolve(staleRet);
            return;
        }

        long sid = speechSessionSeq.getAndIncrement();
        boolean wasActive = isSpeechActive;
        isSpeechActive = false;
        AudioCoordinator.getInstance(getContext()).stopCommandRecognition();
        AiForegroundService.syncWakePauseFromSavedState();
        if (wasActive) {
            emitSpeechStateEvent("stopped", sid, 0, "", "Đã dừng phiên nghe");
        }
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        ret.put("sessionId", sid);
        call.resolve(ret);
    }

    private static final String API_VAULT_PREFS = "vl_secure_api_vault";
    private static final String API_VAULT_KEY = "api_slots_enc";
    private static final String ANDROID_KEY_ALIAS = "ViLuongApiVaultAesKey";

    /**
     * Read-only key lookup. Loading an encrypted vault must not generate a new key,
     * because that key cannot decrypt ciphertext written by the previous installation.
     */
    private SecretKey getExistingVaultSecretKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(ANDROID_KEY_ALIAS)) {
            throw new KeyStoreException("API vault encryption key is missing: " + ANDROID_KEY_ALIAS);
        }
        KeyStore.Entry entry = ks.getEntry(ANDROID_KEY_ALIAS, null);
        if (!(entry instanceof KeyStore.SecretKeyEntry)) {
            throw new KeyStoreException("API vault encryption key is unavailable: " + ANDROID_KEY_ALIAS);
        }
        return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
    }

    private SecretKey getOrCreateVaultSecretKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ANDROID_KEY_ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(ANDROID_KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        KeyGenerator keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
            ANDROID_KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build();
        keyGen.init(spec);
        return keyGen.generateKey();
    }

    @PluginMethod
    public void saveSecureApiKeys(PluginCall call) {
        String payload = call.getString("payload", "");
        SharedPreferences prefs = getContext().getSharedPreferences(API_VAULT_PREFS, Context.MODE_PRIVATE);
        try {
            SecretKey key = getOrCreateVaultSecretKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] cipherBytes = cipher.doFinal(payload.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[1 + iv.length + cipherBytes.length];
            combined[0] = (byte) iv.length;
            System.arraycopy(iv, 0, combined, 1, iv.length);
            System.arraycopy(cipherBytes, 0, combined, 1 + iv.length, cipherBytes.length);
            String encoded = Base64.encodeToString(combined, Base64.NO_WRAP);
            final String stagingKey = API_VAULT_KEY + "_staging";
            boolean staged = prefs.edit()
                .putString(stagingKey, encoded)
                .putBoolean("is_enc_staging", true)
                .commit();
            if (!staged) throw new IllegalStateException("Android did not stage the encrypted API-key vault.");

            String stagedValue = prefs.getString(stagingKey, "");
            if (!prefs.getBoolean("is_enc_staging", false) || stagedValue == null || stagedValue.isEmpty()) {
                throw new IllegalStateException("Staged API-key vault entry is missing.");
            }
            byte[] stagedCombined = Base64.decode(stagedValue, Base64.NO_WRAP);
            if (stagedCombined.length < 14) throw new IllegalArgumentException("Staged API-key vault entry is truncated.");
            int stagedIvLength = stagedCombined[0] & 0xFF;
            if (stagedIvLength < 12 || stagedCombined.length <= 1 + stagedIvLength) {
                throw new IllegalArgumentException("Staged API-key vault IV or ciphertext is invalid.");
            }
            byte[] stagedIv = new byte[stagedIvLength];
            byte[] stagedCipherBytes = new byte[stagedCombined.length - 1 - stagedIvLength];
            System.arraycopy(stagedCombined, 1, stagedIv, 0, stagedIv.length);
            System.arraycopy(stagedCombined, 1 + stagedIvLength, stagedCipherBytes, 0, stagedCipherBytes.length);
            Cipher verifyCipher = Cipher.getInstance("AES/GCM/NoPadding");
            verifyCipher.init(Cipher.DECRYPT_MODE, getExistingVaultSecretKey(), new GCMParameterSpec(128, stagedIv));
            String verifiedPayload = new String(verifyCipher.doFinal(stagedCipherBytes), StandardCharsets.UTF_8);
            if (!payload.equals(verifiedPayload)) {
                throw new IllegalStateException("Staged API-key vault did not match the submitted payload.");
            }

            // Publish only after durable staging and decrypt/read-back verification.
            boolean committed = prefs.edit()
                .putString(API_VAULT_KEY, stagedValue)
                .putBoolean("is_enc", true)
                .remove(stagingKey)
                .remove("is_enc_staging")
                .commit();
            if (!committed) throw new IllegalStateException("Android did not publish the verified encrypted API-key vault.");
        } catch (Exception error) {
            Log.e("ViLuongBridge", "Could not encrypt API keys; preserving the existing vault entry.", error);
            call.reject("Không thể mã hóa API Key bằng Android Keystore. Dữ liệu đã lưu trước đó được giữ nguyên.", error);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("saved", true);
        ret.put("encrypted", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void loadSecureApiKeys(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(API_VAULT_PREFS, Context.MODE_PRIVATE);
        String raw = prefs.getString(API_VAULT_KEY, "");
        boolean isEnc = prefs.getBoolean("is_enc", false);
        String resultPayload = "";
        boolean decryptFailed = false;
        if (raw != null && !raw.isEmpty()) {
            if (!isEnc) {
                resultPayload = raw;
            } else {
                try {
                    byte[] combined = Base64.decode(raw, Base64.NO_WRAP);
                    if (combined.length < 14) throw new IllegalArgumentException("Encrypted API-key vault entry is truncated.");
                    int ivLen = combined[0] & 0xFF;
                    if (ivLen < 12 || combined.length <= 1 + ivLen) {
                        throw new IllegalArgumentException("Encrypted API-key vault entry has an invalid IV or payload.");
                    }
                    byte[] iv = new byte[ivLen];
                    byte[] cipherBytes = new byte[combined.length - 1 - ivLen];
                    System.arraycopy(combined, 1, iv, 0, ivLen);
                    System.arraycopy(combined, 1 + ivLen, cipherBytes, 0, cipherBytes.length);
                    SecretKey key = getExistingVaultSecretKey();
                    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
                    byte[] plain = cipher.doFinal(cipherBytes);
                    resultPayload = new String(plain, StandardCharsets.UTF_8);
                } catch (Exception error) {
                    decryptFailed = true;
                    Log.w("ViLuongBridge", "Could not decrypt the existing API vault entry; it was left unchanged.", error);
                    resultPayload = "";
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("payload", resultPayload);
        ret.put("encrypted", isEnc);
        ret.put("decryptFailed", decryptFailed);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearSecureApiKeys(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(API_VAULT_PREFS, Context.MODE_PRIVATE);
        boolean cleared = prefs.edit().clear().commit();
        if (!cleared) {
            call.reject("Không thể xóa API Key khỏi Android Keystore.");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("cleared", true);
        call.resolve(ret);
    }

    private static final String SERVICE_API_VAULT_PREFS = "vl_secure_service_api_vault";
    private static final String SERVICE_API_VAULT_KEY = "service_keys_enc";

    private static final String SERVICE_ANDROID_KEY_ALIAS = "ViLuongServiceApiVaultAesKey";

    private SecretKey getExistingServiceVaultSecretKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(SERVICE_ANDROID_KEY_ALIAS)) {
            throw new KeyStoreException("Service API vault encryption key is missing: " + SERVICE_ANDROID_KEY_ALIAS);
        }
        KeyStore.Entry entry = ks.getEntry(SERVICE_ANDROID_KEY_ALIAS, null);
        if (!(entry instanceof KeyStore.SecretKeyEntry)) {
            throw new KeyStoreException("Service API vault encryption key is unavailable: " + SERVICE_ANDROID_KEY_ALIAS);
        }
        return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
    }

    private SecretKey getOrCreateServiceVaultSecretKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(SERVICE_ANDROID_KEY_ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(SERVICE_ANDROID_KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
            throw new KeyStoreException("Service API vault encryption key alias exists but is invalid.");
        }
        KeyGenerator keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
            SERVICE_ANDROID_KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build();
        keyGen.init(spec);
        return keyGen.generateKey();
    }

    @PluginMethod
    public void saveSecureServiceApiKeys(PluginCall call) {
        String payload = call.getString("payload", "");
        SharedPreferences prefs = getContext().getSharedPreferences(SERVICE_API_VAULT_PREFS, Context.MODE_PRIVATE);
        try {
            SecretKey key = getOrCreateServiceVaultSecretKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] cipherBytes = cipher.doFinal(payload.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[1 + iv.length + cipherBytes.length];
            combined[0] = (byte) iv.length;
            System.arraycopy(iv, 0, combined, 1, iv.length);
            System.arraycopy(cipherBytes, 0, combined, 1 + iv.length, cipherBytes.length);
            String encoded = Base64.encodeToString(combined, Base64.NO_WRAP);
            final String stagingKey = SERVICE_API_VAULT_KEY + "_staging";
            boolean staged = prefs.edit()
                .putString(stagingKey, encoded)
                .putBoolean("is_enc_staging", true)
                .commit();
            if (!staged) throw new IllegalStateException("Android did not stage the encrypted service-key vault.");

            String stagedValue = prefs.getString(stagingKey, "");
            if (!prefs.getBoolean("is_enc_staging", false) || stagedValue == null || stagedValue.isEmpty()) {
                throw new IllegalStateException("Staged service-key vault entry is missing.");
            }
            byte[] stagedCombined = Base64.decode(stagedValue, Base64.NO_WRAP);
            if (stagedCombined.length < 14) throw new IllegalArgumentException("Staged service-key vault entry is truncated.");
            int stagedIvLength = stagedCombined[0] & 0xFF;
            if (stagedIvLength < 12 || stagedCombined.length <= 1 + stagedIvLength) {
                throw new IllegalArgumentException("Staged service-key vault IV or ciphertext is invalid.");
            }
            byte[] stagedIv = new byte[stagedIvLength];
            byte[] stagedCipherBytes = new byte[stagedCombined.length - 1 - stagedIvLength];
            System.arraycopy(stagedCombined, 1, stagedIv, 0, stagedIv.length);
            System.arraycopy(stagedCombined, 1 + stagedIvLength, stagedCipherBytes, 0, stagedCipherBytes.length);
            Cipher verifyCipher = Cipher.getInstance("AES/GCM/NoPadding");
            verifyCipher.init(Cipher.DECRYPT_MODE, getExistingServiceVaultSecretKey(), new GCMParameterSpec(128, stagedIv));
            String verifiedPayload = new String(verifyCipher.doFinal(stagedCipherBytes), StandardCharsets.UTF_8);
            if (!payload.equals(verifiedPayload)) {
                throw new IllegalStateException("Staged service-key vault did not match the submitted payload.");
            }

            // Publish only after durable staging and decrypt/read-back verification.
            boolean committed = prefs.edit()
                .putString(SERVICE_API_VAULT_KEY, stagedValue)
                .putBoolean("is_enc", true)
                .remove(stagingKey)
                .remove("is_enc_staging")
                .commit();
            if (!committed) throw new IllegalStateException("Android did not publish the verified encrypted service-key vault.");
        } catch (Exception error) {
            Log.e("ViLuongBridge", "Could not encrypt service API keys; preserving the existing vault entry.", error);
            call.reject("Không thể mã hóa khóa dịch vụ bằng Android Keystore. Dữ liệu đã lưu trước đó được giữ nguyên.", error);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("saved", true);
        ret.put("encrypted", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void loadSecureServiceApiKeys(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(SERVICE_API_VAULT_PREFS, Context.MODE_PRIVATE);
        String raw = prefs.getString(SERVICE_API_VAULT_KEY, "");
        boolean isEnc = prefs.getBoolean("is_enc", false);
        String resultPayload = "";
        boolean decryptFailed = false;
        if (raw != null && !raw.isEmpty()) {
            if (!isEnc) {
                resultPayload = raw;
            } else {
                try {
                    byte[] combined = Base64.decode(raw, Base64.NO_WRAP);
                    if (combined.length < 14) throw new IllegalArgumentException("Encrypted service-key vault entry is truncated.");
                    int ivLen = combined[0] & 0xFF;
                    if (ivLen < 12 || combined.length <= 1 + ivLen) {
                        throw new IllegalArgumentException("Encrypted service-key vault entry has an invalid IV or payload.");
                    }
                    byte[] iv = new byte[ivLen];
                    byte[] cipherBytes = new byte[combined.length - 1 - ivLen];
                    System.arraycopy(combined, 1, iv, 0, ivLen);
                    System.arraycopy(combined, 1 + ivLen, cipherBytes, 0, cipherBytes.length);
                    SecretKey key = getExistingServiceVaultSecretKey();
                    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
                    byte[] plain = cipher.doFinal(cipherBytes);
                    resultPayload = new String(plain, StandardCharsets.UTF_8);
                } catch (Exception error) {
                    decryptFailed = true;
                    Log.w("ViLuongBridge", "Could not decrypt the existing service API vault entry; it was left unchanged.", error);
                    resultPayload = "";
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("payload", resultPayload);
        ret.put("encrypted", isEnc);
        ret.put("decryptFailed", decryptFailed);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestAddQuickSettingsTile(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            try {
                android.app.StatusBarManager sbm = getContext().getSystemService(android.app.StatusBarManager.class);
                if (sbm != null) {
                    android.graphics.drawable.Icon assistantIcon = android.graphics.drawable.Icon.createWithResource(
                        getContext(), android.R.drawable.ic_btn_speak_now
                    );
                    android.graphics.drawable.Icon notificationIcon = android.graphics.drawable.Icon.createWithResource(
                        getContext(), R.drawable.ic_tile_notification
                    );
                    String appName = getContext().getString(R.string.app_name);
                    ComponentName assistantTile = new ComponentName(getContext(), QuickAssistantTileService.class);
                    ComponentName notificationTile = new ComponentName(getContext(), NotificationReaderTileService.class);
                    sbm.requestAddTileService(
                        assistantTile, appName, assistantIcon, getContext().getMainExecutor(), assistantResult -> {
                            try {
                                sbm.requestAddTileService(
                                    notificationTile, appName, notificationIcon, getContext().getMainExecutor(), notificationResult -> {
                                        JSObject ret = new JSObject();
                                        ret.put("requested", true);
                                        ret.put("assistantResult", assistantResult);
                                        ret.put("notificationResult", notificationResult);
                                        ret.put("message", "Đã gửi yêu cầu thêm cả hai ô OK Trợ lý AI và Đọc thông báo. Nếu ROM không hiện hộp xác nhận thứ hai, mở Sửa Quick Settings và kéo cả hai ô vào khu vực đang dùng.");
                                        call.resolve(ret);
                                    }
                                );
                            } catch (Exception secondError) {
                                JSObject ret = new JSObject();
                                ret.put("requested", true);
                                ret.put("assistantResult", assistantResult);
                                ret.put("message", "Đã yêu cầu thêm OK Trợ lý AI. Vui lòng kéo thêm ô Đọc thông báo trong danh sách ô của ứng dụng.");
                                call.resolve(ret);
                            }
                        }
                    );
                    return;
                }
            } catch (Exception ignored) { }
        }
        JSObject ret = new JSObject();
        ret.put("requested", false);
        ret.put("message", "Kéo Quick Settings từ trên xuống, chọn Sửa và thêm cả OK Trợ lý AI cùng Đọc thông báo trong nhóm VĨ LƯƠNG Ai BUSINESS.");
        call.resolve(ret);
    }

    @PluginMethod
    public void replayLastNotificationTenTimes(PluginCall call) {
        String fallbackText = call.getString("fallbackText", "");
        NotificationReaderService.replayLastNotificationTenTimes(getContext(), fallbackText);
        JSObject ret = new JSObject();
        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncNotificationTtsConfig(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE);
        boolean enabled = call.getBoolean("enabled", true);
        int rawVolume = call.getInt("volume", 90);
        int clampedVolume = Math.max(0, Math.min(100, rawVolume));
        String persona = call.getString("persona", "gentle_girl");
        Float speechRateObj = call.getFloat("speechRate");
        float speechRate = speechRateObj != null ? speechRateObj : 1.0f;
        boolean shareRateWithNotifications = call.getBoolean("shareSpeechRateWithNotifications", true);
        boolean readDuringDnd = call.getBoolean("readDuringDnd", false);
        String readMode = call.getString("readMode", "selected");

        float customPitch = prefs.getFloat(NotificationReaderService.KEY_TTS_CUSTOM_PITCH, 0f);
        if (call.getData().has("customPitch")) {
            Float pitchObj = call.getFloat("customPitch");
            customPitch = pitchObj != null ? pitchObj : 0f;
        }
        String nativeVoiceName = prefs.getString(NotificationReaderService.KEY_TTS_NATIVE_VOICE, "");
        if (call.getData().has("nativeVoiceName")) {
            String v = call.getString("nativeVoiceName", "");
            nativeVoiceName = v != null ? v : "";
        }
        String ttsEngine = prefs.getString(NotificationReaderService.KEY_TTS_ENGINE, "");
        if (call.getData().has("ttsEngine")) {
            String eng = call.getString("ttsEngine", "");
            ttsEngine = eng != null ? eng : "";
        }

        NotificationReaderService.saveTtsConfig(
            getContext(),
            enabled,
            clampedVolume,
            persona,
            speechRate,
            shareRateWithNotifications,
            readDuringDnd,
            readMode,
            customPitch,
            nativeVoiceName,
            ttsEngine
        );
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("volume", clampedVolume);
        ret.put("dndActive", NotificationReaderService.isDeviceInDoNotDisturb(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void getNotificationTtsConfig(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE);
        boolean hasSavedConfig = prefs.contains(NotificationReaderService.KEY_TTS_VOLUME);
        int volume = Math.max(0, Math.min(100, prefs.getInt(NotificationReaderService.KEY_TTS_VOLUME, 90)));
        boolean enabled = prefs.getBoolean(NotificationReaderService.KEY_TTS_ENABLED, true);
        String persona = prefs.getString(NotificationReaderService.KEY_TTS_PERSONA, "gentle_girl");
        float speechRate = prefs.getFloat(NotificationReaderService.KEY_TTS_SPEECH_RATE, 1.0f);
        boolean shareRate = prefs.getBoolean(NotificationReaderService.KEY_TTS_SHARE_RATE_NOTIF, true);
        boolean readDuringDnd = prefs.getBoolean(NotificationReaderService.KEY_READ_DURING_DND, false);
        String readMode = prefs.getString(NotificationReaderService.KEY_READ_MODE, "selected");
        float customPitch = prefs.getFloat(NotificationReaderService.KEY_TTS_CUSTOM_PITCH, 0f);
        String nativeVoiceName = prefs.getString(NotificationReaderService.KEY_TTS_NATIVE_VOICE, "");
        String ttsEngine = prefs.getString(NotificationReaderService.KEY_TTS_ENGINE, "");

        JSObject ret = new JSObject();
        ret.put("hasSavedConfig", hasSavedConfig);
        ret.put("volume", volume);
        ret.put("enabled", enabled);
        ret.put("persona", persona != null ? persona : "gentle_girl");
        ret.put("speechRate", speechRate);
        ret.put("shareSpeechRateWithNotifications", shareRate);
        ret.put("readDuringDnd", readDuringDnd);
        ret.put("readMode", readMode != null ? readMode : "selected");
        ret.put("customPitch", customPitch);
        ret.put("nativeVoiceName", nativeVoiceName != null ? nativeVoiceName : "");
        ret.put("ttsEngine", ttsEngine != null ? ttsEngine : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void getNativeTtsVoices(PluginCall call) {
        JSONObject snap = AudioCoordinator.getInstance(getContext()).getTtsVoiceCatalogSnapshot();
        JSObject ret = new JSObject();
        ret.put("ready", snap.optBoolean("ready", false));
        ret.put("currentEngine", snap.optString("currentEngine", ""));
        ret.put("preferredEngine", snap.optString("preferredEngine", ""));
        ret.put("activeVoiceName", snap.optString("activeVoiceName", ""));
        ret.put("selectedVoiceName", snap.optString("selectedVoiceName", ""));
        ret.put("customPitch", snap.optDouble("customPitch", 0.0));
        ret.put("effectivePitch", snap.optDouble("effectivePitch", 1.0));
        ret.put("effectiveRate", snap.optDouble("effectiveRate", 1.0));

        JSArray engines = new JSArray();
        JSONArray rawEngines = snap.optJSONArray("engines");
        if (rawEngines != null) {
            for (int i = 0; i < rawEngines.length(); i++) {
                JSONObject e = rawEngines.optJSONObject(i);
                if (e == null) continue;
                JSObject jsE = new JSObject();
                jsE.put("name", e.optString("name", ""));
                jsE.put("label", e.optString("label", ""));
                engines.put(jsE);
            }
        }
        ret.put("engines", engines);

        JSArray voices = new JSArray();
        JSONArray rawVoices = snap.optJSONArray("voices");
        if (rawVoices != null) {
            for (int i = 0; i < rawVoices.length(); i++) {
                JSONObject v = rawVoices.optJSONObject(i);
                if (v == null) continue;
                JSObject jsV = new JSObject();
                jsV.put("name", v.optString("name", ""));
                jsV.put("locale", v.optString("locale", ""));
                jsV.put("quality", v.optInt("quality", 0));
                jsV.put("networkRequired", v.optBoolean("networkRequired", false));
                jsV.put("isVietnamese", v.optBoolean("isVietnamese", false));
                voices.put(jsV);
            }
        }
        ret.put("voices", voices);
        call.resolve(ret);
    }

    @PluginMethod
    public void setNativeTtsVoiceConfig(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean(NotificationReaderService.KEY_TTS_ENABLED, true);
        int volume = Math.max(0, Math.min(100, prefs.getInt(NotificationReaderService.KEY_TTS_VOLUME, 90)));
        String persona = prefs.getString(NotificationReaderService.KEY_TTS_PERSONA, "gentle_girl");
        float speechRate = prefs.getFloat(NotificationReaderService.KEY_TTS_SPEECH_RATE, 1.0f);
        boolean shareRate = prefs.getBoolean(NotificationReaderService.KEY_TTS_SHARE_RATE_NOTIF, true);
        boolean readDuringDnd = prefs.getBoolean(NotificationReaderService.KEY_READ_DURING_DND, false);
        String readMode = prefs.getString(NotificationReaderService.KEY_READ_MODE, "selected");

        float customPitch = prefs.getFloat(NotificationReaderService.KEY_TTS_CUSTOM_PITCH, 0f);
        if (call.getData().has("customPitch")) {
            Float pitchObj = call.getFloat("customPitch");
            customPitch = pitchObj != null ? pitchObj : 0f;
        }
        String nativeVoiceName = prefs.getString(NotificationReaderService.KEY_TTS_NATIVE_VOICE, "");
        if (call.getData().has("nativeVoiceName")) {
            String v = call.getString("nativeVoiceName", "");
            nativeVoiceName = v != null ? v : "";
        }
        String ttsEngine = prefs.getString(NotificationReaderService.KEY_TTS_ENGINE, "");
        if (call.getData().has("ttsEngine")) {
            String eng = call.getString("ttsEngine", "");
            ttsEngine = eng != null ? eng : "";
        }

        NotificationReaderService.saveTtsConfig(
            getContext(),
            enabled,
            volume,
            persona,
            speechRate,
            shareRate,
            readDuringDnd,
            readMode,
            customPitch,
            nativeVoiceName,
            ttsEngine
        );
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("customPitch", customPitch);
        ret.put("nativeVoiceName", nativeVoiceName);
        ret.put("ttsEngine", ttsEngine);
        call.resolve(ret);
    }

    @PluginMethod
    public void getRecentNativeNotifications(PluginCall call) {
        List<org.json.JSONObject> stored = NotificationReaderService.getStoredRecentNotifications(getContext());
        JSArray arr = new JSArray();
        for (org.json.JSONObject item : stored) {
            try {
                JSObject jsItem = new JSObject();
                jsItem.put("uniqueKey", item.optString("uniqueKey", ""));
                jsItem.put("notifId", item.optInt("notifId", 0));
                jsItem.put("postTime", item.optLong("postTime", 0L));
                jsItem.put("packageName", item.optString("packageName", ""));
                jsItem.put("profileId", item.optString("profileId", "0"));
                jsItem.put("appName", item.optString("appName", ""));
                jsItem.put("sender", item.optString("sender", ""));
                jsItem.put("message", item.optString("message", ""));
                jsItem.put("logLine", item.optString("logLine", ""));
                jsItem.put("timestamp", item.optLong("timestamp", 0L));
                jsItem.put("assistantWorkBackgroundHandled", item.optBoolean("assistantWorkBackgroundHandled", false));
                arr.put(jsItem);
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("items", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void speakNativeTts(PluginCall call) {
        String text = call.getString("text", "");
        boolean interruptCurrent = call.getBoolean("interrupt", true);
        String token = call.getString("token", "");
        Integer volumeObj = call.getInt("volume");
        String persona = call.getString("persona", null);
        Float speechRateObj = call.getFloat("speechRate");
        Float customPitchObj = call.getData().has("customPitch") ? call.getFloat("customPitch") : null;
        String nativeVoiceNameObj = call.getData().has("nativeVoiceName") ? call.getString("nativeVoiceName", "") : null;
        String ttsEngineObj = call.getData().has("ttsEngine") ? call.getString("ttsEngine", "") : null;

        AudioCoordinator coordinator = AudioCoordinator.getInstance(getContext());
        if (volumeObj != null || persona != null || speechRateObj != null || customPitchObj != null || nativeVoiceNameObj != null || ttsEngineObj != null) {
            SharedPreferences prefs = getContext().getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE);
            boolean enabled = prefs.getBoolean(NotificationReaderService.KEY_TTS_ENABLED, true);
            int targetVol = volumeObj != null
                ? Math.max(0, Math.min(100, volumeObj))
                : coordinator.getConfiguredVolumePercent();
            String targetPersona = persona != null
                ? persona
                : prefs.getString(NotificationReaderService.KEY_TTS_PERSONA, "gentle_girl");
            float targetRate = speechRateObj != null
                ? speechRateObj
                : prefs.getFloat(NotificationReaderService.KEY_TTS_SPEECH_RATE, 1.0f);
            boolean shareRate = prefs.getBoolean(NotificationReaderService.KEY_TTS_SHARE_RATE_NOTIF, true);
            boolean readDuringDnd = prefs.getBoolean(NotificationReaderService.KEY_READ_DURING_DND, false);
            String readMode = prefs.getString(NotificationReaderService.KEY_READ_MODE, "selected");
            float targetPitch = customPitchObj != null
                ? customPitchObj
                : prefs.getFloat(NotificationReaderService.KEY_TTS_CUSTOM_PITCH, 0f);
            String targetVoice = nativeVoiceNameObj != null
                ? nativeVoiceNameObj
                : prefs.getString(NotificationReaderService.KEY_TTS_NATIVE_VOICE, "");
            String targetEngine = ttsEngineObj != null
                ? ttsEngineObj
                : prefs.getString(NotificationReaderService.KEY_TTS_ENGINE, "");
            NotificationReaderService.saveTtsConfig(
                getContext(),
                enabled,
                targetVol,
                targetPersona,
                targetRate,
                shareRate,
                readDuringDnd,
                readMode,
                targetPitch,
                targetVoice,
                targetEngine
            );
        }

        String trimmed = text != null ? text.trim() : "";
        if (!trimmed.isEmpty()) {
            coordinator.enqueueAssistantSpeech(trimmed, interruptCurrent, token, null);
        }
        JSObject ret = new JSObject();
        ret.put("spoken", !trimmed.isEmpty());
        call.resolve(ret);
    }

    @PluginMethod
    public void speakNotificationTts(PluginCall call) {
        String text = call.getString("text", "");
        boolean interruptReplayBatch = call.getBoolean("interruptReplayBatch", false);
        String trimmed = text == null ? "" : text.trim();
        SharedPreferences prefs = getContext().getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE);
        if (trimmed.isEmpty() || !prefs.getBoolean(NotificationReaderService.KEY_TTS_ENABLED, true)) {
            JSObject ret = new JSObject();
            ret.put("queued", false);
            ret.put("reason", trimmed.isEmpty() ? "empty_text" : "notification_tts_disabled");
            call.resolve(ret);
            return;
        }
        AudioCoordinator coordinator = AudioCoordinator.getInstance(getContext());
        coordinator.refreshTtsConfigFromPrefs();
        coordinator.enqueueNotificationSpeech(trimmed, interruptReplayBatch);
        JSObject ret = new JSObject();
        ret.put("queued", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopNativeSpeech(PluginCall call) {
        AudioCoordinator.getInstance(getContext()).stopAllTts();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopNotificationSpeechOnly(PluginCall call) {
        AudioCoordinator.getInstance(getContext()).stopNotificationTtsOnly();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopAssistantSpeechOnly(PluginCall call) {
        AudioCoordinator.getInstance(getContext()).stopAssistantTtsOnly();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setNotificationPlaybackPaused(PluginCall call) {
        boolean paused = call.getBoolean("paused", false);
        AudioCoordinator coordinator = AudioCoordinator.getInstance(getContext());
        if (paused) {
            coordinator.pauseNotificationTts();
        } else {
            coordinator.resumeNotificationTts();
        }
        JSObject ret = new JSObject();
        ret.put("paused", paused);
        call.resolve(ret);
    }

    @PluginMethod
    public void setJsTtsSpeaking(PluginCall call) {
        boolean speaking = call.getBoolean("speaking", false);
        AudioCoordinator.getInstance(getContext()).setJsTtsSpeaking(speaking);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAudioCoordinatorState(PluginCall call) {
        AudioCoordinator coordinator = AudioCoordinator.getInstance(getContext());
        JSObject ret = new JSObject();
        ret.put("audioState", coordinator.getAudioState().name());
        ret.put("micMode", coordinator.getMicMode().name());
        ret.put("commandMicBusy", coordinator.isCommandMicBusy());
        ret.put("nativeTtsSpeaking", coordinator.isNativeTtsSpeaking());
        ret.put("jsTtsSpeaking", coordinator.isJsTtsSpeaking());
        ret.put("ttsReady", coordinator.isTtsReady());
        ret.put("lastTtsError", coordinator.getLastTtsError());
        ret.put("notificationQueueSize", coordinator.getNotificationQueueSize());
        ret.put("assistantQueueSize", coordinator.getAssistantQueueSize());
        ret.put("notificationListenerConnected", NotificationReaderService.isListenerConnected());
        call.resolve(ret);
    }

    private static class YouTubeSearchOutcome {
        final JSArray items = new JSArray();
        String errorMsg = "";
        String nextPageToken = "";
    }

    private static String readYouTubeResponseBody(HttpURLConnection connection, int maxChars) throws Exception {
        StringBuilder body = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(
            new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8)
        )) {
            String line;
            while ((line = reader.readLine()) != null && body.length() < maxChars) {
                body.append(line).append('\n');
            }
        }
        return body.toString();
    }

    private static JSONObject extractYouTubeInitialDataObject(String html) {
        if (html == null || html.isEmpty()) return null;
        // YouTube changes the bootstrap assignment between app/web and desktop/mobile.
        String[] markers = new String[]{
            "var ytInitialData = ",
            "window[\"ytInitialData\"] = ",
            "window.ytInitialData = ",
            "ytInitialData = ",
            "ytInitialData="
        };
        for (String marker : markers) {
            int searchFrom = 0;
            while (searchFrom < html.length()) {
                int markerIndex = html.indexOf(marker, searchFrom);
                if (markerIndex < 0) break;
                int jsonStart = html.indexOf('{', markerIndex + marker.length());
                if (jsonStart < 0 || jsonStart - markerIndex > 512) {
                    searchFrom = markerIndex + marker.length();
                    continue;
                }
                int jsonEnd = findBalancedJsonEnd(html, jsonStart);
                if (jsonEnd > jsonStart) {
                    try {
                        return new JSONObject(html.substring(jsonStart, jsonEnd + 1));
                    } catch (Exception ignored) {}
                }
                searchFrom = markerIndex + marker.length();
            }
        }
        return null;
    }

    private static JSONObject extractYouTubeConfigObject(String html) {
        if (html == null || html.isEmpty()) return null;
        int searchFrom = 0;
        while (searchFrom < html.length()) {
            int callIndex = html.indexOf("ytcfg.set(", searchFrom);
            if (callIndex < 0) break;
            int jsonStart = html.indexOf('{', callIndex + "ytcfg.set(".length());
            if (jsonStart < 0) break;
            int jsonEnd = findBalancedJsonEnd(html, jsonStart);
            if (jsonEnd > jsonStart) {
                try {
                    JSONObject config = new JSONObject(html.substring(jsonStart, jsonEnd + 1));
                    if (!config.optString("INNERTUBE_API_KEY", "").isEmpty()) return config;
                } catch (Exception ignored) {
                }
            }
            searchFrom = callIndex + "ytcfg.set(".length();
        }
        return null;
    }

    private static String extractYouTubeConfigString(String html, String key) {
        if (html == null || key == null || key.isEmpty()) return "";
        try {
            Pattern pattern = Pattern.compile(
                "\"" + Pattern.quote(key) + "\"\\s*:\\s*\"([^\"]+)\""
            );
            Matcher matcher = pattern.matcher(html);
            return matcher.find() ? matcher.group(1) : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    private static String readYouTubeCommandToken(Object node) {
        if (!(node instanceof JSONObject)) return "";
        JSONObject object = (JSONObject) node;
        String direct = object.optString("token", "").trim();
        if (!direct.isEmpty()) return direct;

        JSONObject innerTube = object.optJSONObject("innertubeCommand");
        if (innerTube != null) {
            JSONObject nested = innerTube.optJSONObject("continuationCommand");
            if (nested != null) {
                String token = nested.optString("token", "").trim();
                if (!token.isEmpty()) return token;
            }
        }
        return findYouTubeContinuationToken(object);
    }

    private static String findYouTubeContinuationToken(Object node) {
        if (node == null) return "";
        if (node instanceof JSONObject) {
            JSONObject object = (JSONObject) node;

            // Legacy renderer format.
            JSONObject continuationRenderer = object.optJSONObject("continuationItemRenderer");
            if (continuationRenderer != null) {
                JSONObject endpoint = continuationRenderer.optJSONObject("continuationEndpoint");
                if (endpoint != null) {
                    JSONObject command = endpoint.optJSONObject("continuationCommand");
                    String token = readYouTubeCommandToken(command);
                    if (!token.isEmpty()) return token;
                }
                JSONObject button = continuationRenderer.optJSONObject("button");
                JSONObject buttonRenderer = button == null ? null : button.optJSONObject("buttonRenderer");
                String buttonToken = buttonRenderer == null ? "" :
                    findYouTubeContinuationToken(buttonRenderer.opt("command"));
                if (!buttonToken.isEmpty()) return buttonToken;
            }

            // Newer YouTube layout: continuationItemViewModel.continuationCommand
            // wraps innertubeCommand, which then contains another continuationCommand.token.
            JSONObject continuationViewModel = object.optJSONObject("continuationItemViewModel");
            if (continuationViewModel != null) {
                String token = readYouTubeCommandToken(continuationViewModel.opt("continuationCommand"));
                if (!token.isEmpty()) return token;
            }

            JSONObject nextData = object.optJSONObject("nextContinuationData");
            if (nextData != null) {
                String token = nextData.optString("continuation", nextData.optString("token", "")).trim();
                if (!token.isEmpty()) return token;
            }
            JSONObject reloadData = object.optJSONObject("reloadContinuationData");
            if (reloadData != null) {
                String token = reloadData.optString("continuation", reloadData.optString("token", "")).trim();
                if (!token.isEmpty()) return token;
            }

            JSONObject directCommand = object.optJSONObject("continuationCommand");
            if (directCommand != null) {
                String token = readYouTubeCommandToken(directCommand);
                if (!token.isEmpty()) return token;
            }

            JSONArray names = object.names();
            if (names != null) {
                for (int i = 0; i < names.length(); i++) {
                    String token = findYouTubeContinuationToken(object.opt(names.optString(i)));
                    if (!token.isEmpty()) return token;
                }
            }
        } else if (node instanceof JSONArray) {
            JSONArray array = (JSONArray) node;
            for (int i = 0; i < array.length(); i++) {
                String token = findYouTubeContinuationToken(array.opt(i));
                if (!token.isEmpty()) return token;
            }
        }
        return "";
    }

    private static String findPrimaryYouTubeSearchContinuation(JSONObject initialData) {
        if (initialData == null) return "";
        JSONObject contents = initialData.optJSONObject("contents");
        JSONObject twoColumn = contents == null ? null
            : contents.optJSONObject("twoColumnSearchResultsRenderer");
        JSONObject primary = twoColumn == null ? null
            : twoColumn.optJSONObject("primaryContents");
        JSONObject sectionList = primary == null ? null
            : primary.optJSONObject("sectionListRenderer");
        JSONArray sections = sectionList == null ? null : sectionList.optJSONArray("contents");
        if (sections != null) {
            for (int i = 0; i < sections.length(); i++) {
                String token = findYouTubeContinuationToken(sections.opt(i));
                if (!token.isEmpty()) return token;
            }
        }
        return findYouTubeContinuationToken(initialData);
    }

    private static String buildYouTubeContinuationState(
        String token,
        String apiKey,
        String clientVersion,
        String visitorData,
        JSONObject clientContext
    ) {
        try {
            JSONObject state = new JSONObject();
            state.put("token", token);
            state.put("apiKey", apiKey);
            state.put("clientVersion", clientVersion);
            state.put("visitorData", visitorData != null ? visitorData : "");
            if (clientContext != null) state.put("context", clientContext);
            return state.toString();
        } catch (Exception ignored) {
            return "";
        }
    }

    /**
     * Fetch the first real YouTube video-search page and its continuation state.
     * InnerTube POST is the primary path; parsed ytInitialData is the fallback.
     */
    private static YouTubeSearchOutcome fetchYouTubeInitialRelatedPage(String query, int limit) {
        YouTubeSearchOutcome htmlFallback = new YouTubeSearchOutcome();
        HttpURLConnection connection = null;
        String html = "";
        JSONObject initialData = null;
        JSONObject clientContext = null;
        String apiKey = "";
        String clientVersion = "";
        String visitorData = "";
        try {
            String encoded = URLEncoder.encode(query, "UTF-8");
            URL url = new URL(
                "https://www.youtube.com/results?search_query=" + encoded + "&sp=EgIQAQ%3D%3D"
            );
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(9000);
            connection.setReadTimeout(12000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            );
            connection.setRequestProperty("Accept-Language", "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7");
            connection.setRequestProperty("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                htmlFallback.errorMsg = "YouTube trang tìm kiếm trả về HTTP " + status + ".";
                Log.w(TAG, htmlFallback.errorMsg);
            } else {
                html = readYouTubeResponseBody(connection, 3_500_000);
            }
        } catch (Exception error) {
            htmlFallback.errorMsg = "Không đọc được trang khởi tạo YouTube: "
                + (error.getMessage() != null ? error.getMessage() : "lỗi mạng");
            Log.w(TAG, htmlFallback.errorMsg, error);
        } finally {
            if (connection != null) {
                try { connection.disconnect(); } catch (Exception ignored) {}
            }
        }

        if (!html.isEmpty()) {
            initialData = extractYouTubeInitialDataObject(html);
            JSONObject config = extractYouTubeConfigObject(html);
            apiKey = config != null
                ? config.optString("INNERTUBE_API_KEY", "")
                : extractYouTubeConfigString(html, "INNERTUBE_API_KEY");
            clientVersion = config != null
                ? config.optString("INNERTUBE_CLIENT_VERSION", "")
                : extractYouTubeConfigString(html, "INNERTUBE_CLIENT_VERSION");
            visitorData = config != null
                ? config.optString("VISITOR_DATA", "")
                : extractYouTubeConfigString(html, "VISITOR_DATA");

            if (initialData != null) {
                collectVideoRenderersFromJson(initialData, htmlFallback.items,
                    new HashSet<>(), Math.max(1, limit));
                if (visitorData.isEmpty()) {
                    JSONObject responseContext = initialData.optJSONObject("responseContext");
                    if (responseContext != null) visitorData = responseContext.optString("visitorData", "");
                }
            }

            if (config != null) clientContext = config.optJSONObject("INNERTUBE_CONTEXT");
            if (clientContext == null && !clientVersion.isEmpty()) {
                try {
                    JSONObject client = new JSONObject();
                    client.put("clientName", "WEB");
                    client.put("clientVersion", clientVersion);
                    client.put("hl", "vi");
                    client.put("gl", "VN");
                    if (!visitorData.isEmpty()) client.put("visitorData", visitorData);
                    clientContext = new JSONObject();
                    clientContext.put("client", client);
                } catch (Exception ignored) {}
            }

            String htmlToken = initialData == null ? "" : findPrimaryYouTubeSearchContinuation(initialData);
            if (!htmlToken.isEmpty() && !apiKey.isEmpty() && !clientVersion.isEmpty()) {
                htmlFallback.nextPageToken = buildYouTubeContinuationState(
                    htmlToken, apiKey, clientVersion, visitorData, clientContext
                );
            }
        }

        if (!apiKey.isEmpty() && !clientVersion.isEmpty() && clientContext != null) {
            YouTubeSearchOutcome innerTubePage = fetchYouTubeInitialInnerTubeSearchPage(
                query, limit, apiKey, clientVersion, visitorData, clientContext
            );
            if (innerTubePage.items.length() > 0) {
                if (innerTubePage.nextPageToken.isEmpty()) {
                    innerTubePage.nextPageToken = htmlFallback.nextPageToken;
                }
                if (!innerTubePage.nextPageToken.isEmpty() || htmlFallback.items.length() == 0) {
                    return innerTubePage;
                }
            }
            if (htmlFallback.items.length() == 0 && htmlFallback.nextPageToken.isEmpty()) {
                return innerTubePage;
            }
            Log.w(TAG, "YouTube InnerTube first-page request fell back to parsed HTML: "
                + innerTubePage.errorMsg);
        }

        if (htmlFallback.items.length() > 0) {
            if (htmlFallback.nextPageToken.isEmpty()) {
                htmlFallback.errorMsg = "YouTube trả video nhưng không cấp continuation token cho trang kế tiếp.";
            }
            return htmlFallback;
        }
        if (apiKey.isEmpty() || clientVersion.isEmpty()) {
            htmlFallback.errorMsg = "YouTube không cung cấp cấu hình InnerTube để phân trang (có thể trang bị giới hạn hoặc đổi mẫu HTML).";
        } else if (htmlFallback.errorMsg.isEmpty()) {
            htmlFallback.errorMsg = "Không trích xuất được video hoặc continuation token từ YouTube.";
        }
        return htmlFallback;
    }

    private static YouTubeSearchOutcome fetchYouTubeInitialInnerTubeSearchPage(
        String query,
        int limit,
        String apiKey,
        String clientVersion,
        String visitorData,
        JSONObject context
    ) {
        YouTubeSearchOutcome out = new YouTubeSearchOutcome();
        HttpURLConnection connection = null;
        try {
            URL url = new URL(
                "https://www.youtube.com/youtubei/v1/search?key="
                    + URLEncoder.encode(apiKey, "UTF-8") + "&prettyPrint=false"
            );
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setConnectTimeout(9000);
            connection.setReadTimeout(12000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("X-Goog-Api-Format-Version", "1");
            connection.setRequestProperty("x-origin", "https://www.youtube.com");
            connection.setRequestProperty("Origin", "https://www.youtube.com");
            connection.setRequestProperty("Referer", "https://www.youtube.com/");
            connection.setRequestProperty("X-YouTube-Client-Name", "1");
            connection.setRequestProperty("X-YouTube-Client-Version", clientVersion);
            connection.setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            );
            if (visitorData != null && !visitorData.isEmpty()) {
                connection.setRequestProperty("X-Goog-Visitor-Id", visitorData);
            }

            JSONObject payload = new JSONObject();
            payload.put("context", context);
            payload.put("query", query);
            payload.put("params", "EgIQAQ==");
            byte[] requestBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(requestBytes);
                output.flush();
            }

            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                out.errorMsg = "YouTube InnerTube tìm trang đầu trả về HTTP " + status + ".";
                Log.w(TAG, out.errorMsg);
                return out;
            }

            JSONObject response = new JSONObject(readYouTubeResponseBody(connection, 2_000_000));
            collectVideoRenderersFromJson(response, out.items, new HashSet<>(), Math.max(1, limit));
            String nextToken = findYouTubeContinuationToken(response);
            if (!nextToken.isEmpty()) {
                out.nextPageToken = buildYouTubeContinuationState(
                    nextToken, apiKey, clientVersion, visitorData, context
                );
            }
            if (out.items.length() == 0) {
                out.errorMsg = "YouTube InnerTube không trả video cho từ khóa này.";
            } else if (out.nextPageToken.isEmpty()) {
                out.errorMsg = "YouTube trả video nhưng không có continuation token tiếp theo.";
            }
        } catch (Exception error) {
            out.errorMsg = "Không tải được trang tìm kiếm InnerTube của YouTube: "
                + (error.getMessage() != null ? error.getMessage() : "lỗi không xác định");
            Log.w(TAG, out.errorMsg, error);
        } finally {
            if (connection != null) {
                try { connection.disconnect(); } catch (Exception ignored) {}
            }
        }
        return out;
    }

    /**
     * A continuation token can expire or become incompatible when YouTube rolls
     * its WEB client schema. Refresh the initial search context once so the UI
     * can deduplicate the repeated first page and continue with a fresh token.
     */
    private static YouTubeSearchOutcome refreshYouTubeContinuationSession(
        String query, int limit, String previousError
    ) {
        if (query == null || query.trim().isEmpty()) {
            YouTubeSearchOutcome failed = new YouTubeSearchOutcome();
            failed.errorMsg = previousError == null || previousError.isEmpty()
                ? "Không thể làm mới phiên video liên quan của YouTube."
                : previousError;
            return failed;
        }
        Log.w(TAG, "Refreshing YouTube related-video continuation session after an empty/invalid page.");
        YouTubeSearchOutcome refreshed = fetchYouTubeInitialRelatedPage(query, limit);
        if (!refreshed.nextPageToken.isEmpty()) {
            // The first-page items are safe to return: appendVideoQueue rejects
            // already-seen video IDs and keeps the currently playing item intact.
            refreshed.errorMsg = "";
            return refreshed;
        }
        if (refreshed.items.length() == 0 && previousError != null && !previousError.isEmpty()) {
            String refreshError = refreshed.errorMsg == null || refreshed.errorMsg.isEmpty()
                ? "YouTube chưa cấp phiên phân trang mới."
                : refreshed.errorMsg;
            refreshed.errorMsg = previousError + " Làm mới phiên cũng thất bại: " + refreshError;
        }
        return refreshed;
    }
    private static YouTubeSearchOutcome fetchYouTubeContinuationPage(String continuationState, String query, int limit) {
        YouTubeSearchOutcome out = new YouTubeSearchOutcome();
        HttpURLConnection connection = null;
        try {
            JSONObject state = new JSONObject(continuationState);
            String token = state.optString("token", "").trim();
            String apiKey = state.optString("apiKey", "").trim();
            String clientVersion = state.optString("clientVersion", "").trim();
            String visitorData = state.optString("visitorData", "").trim();
            if (token.isEmpty() || apiKey.isEmpty() || clientVersion.isEmpty()) {
                out.errorMsg = "Thiếu thông tin phân trang tiếp theo của YouTube.";
                return refreshYouTubeContinuationSession(query, limit, out.errorMsg);
            }

            String encodedKey = URLEncoder.encode(apiKey, "UTF-8");
            URL url = new URL(
                "https://www.youtube.com/youtubei/v1/search?key=" + encodedKey + "&prettyPrint=false"
            );
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setConnectTimeout(9000);
            connection.setReadTimeout(12000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("X-Goog-Api-Format-Version", "1");
            connection.setRequestProperty("x-origin", "https://www.youtube.com");
            connection.setRequestProperty("Origin", "https://www.youtube.com");
            connection.setRequestProperty("Referer", "https://www.youtube.com/");
            connection.setRequestProperty("X-YouTube-Client-Name", "1");
            connection.setRequestProperty("X-YouTube-Client-Version", clientVersion);
            connection.setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            );
            if (!visitorData.isEmpty()) connection.setRequestProperty("X-Goog-Visitor-Id", visitorData);

            JSONObject context = state.optJSONObject("context");
            if (context == null) {
                JSONObject client = new JSONObject();
                client.put("clientName", "WEB");
                client.put("clientVersion", clientVersion);
                client.put("hl", "vi");
                client.put("gl", "VN");
                if (!visitorData.isEmpty()) client.put("visitorData", visitorData);
                context = new JSONObject();
                context.put("client", client);
            }
            JSONObject payload = new JSONObject();
            payload.put("context", context);
            payload.put("continuation", token);

            byte[] requestBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(requestBytes);
                output.flush();
            }

            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                out.errorMsg = "YouTube phân trang trả về HTTP " + status;
                Log.w(TAG, out.errorMsg);
                return refreshYouTubeContinuationSession(query, limit, out.errorMsg);
            }

            String responseBody = readYouTubeResponseBody(connection, 1_400_000);
            JSONObject response = new JSONObject(responseBody);
            collectVideoRenderersFromJson(response, out.items, new HashSet<>(), Math.max(1, limit));

            String nextToken = findYouTubeContinuationToken(response);
            if (!nextToken.isEmpty() && !nextToken.equals(token)) {
                out.nextPageToken = buildYouTubeContinuationState(
                    nextToken, apiKey, clientVersion, visitorData, context
                );
            }
            if (out.items.length() == 0 && out.nextPageToken.isEmpty()) {
                out.errorMsg = "YouTube không trả thêm video hoặc continuation token.";
                return refreshYouTubeContinuationSession(query, limit, out.errorMsg);
            }
        } catch (Exception error) {
            out.errorMsg = "Không tải được trang video YouTube tiếp theo: "
                + (error.getMessage() != null ? error.getMessage() : "lỗi không xác định");
            Log.w(TAG, out.errorMsg, error);
            return refreshYouTubeContinuationSession(query, limit, out.errorMsg);
        } finally {
            if (connection != null) {
                try { connection.disconnect(); } catch (Exception ignored) {}
            }
        }
        return out;
    }

    private static YouTubeSearchOutcome fetchYouTubeSearchResultsInternal(String query, int limit) {
        YouTubeSearchOutcome out = new YouTubeSearchOutcome();
        HttpURLConnection conn = null;
        try {
            String encoded = URLEncoder.encode(query, "UTF-8");
            URL url = new URL(
                "https://www.youtube.com/results?search_query=" + encoded + "&sp=EgIQAQ%3D%3D"
            );
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(6500);
            conn.setReadTimeout(7500);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
            );
            conn.setRequestProperty("Accept-Language", "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7");

            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                )) {
                    String line;
                    int maxChars = 900_000;
                    while ((line = br.readLine()) != null && sb.length() < maxChars) {
                        sb.append(line).append('\n');
                    }
                }
                JSArray parsed = parseYouTubeSearchHtmlStatic(sb.toString(), limit);
                for (int i = 0; i < parsed.length(); i++) {
                    out.items.put(parsed.opt(i));
                }
                if (out.items.length() == 0) {
                    out.errorMsg = "Không trích xuất được videoId từ kết quả tìm kiếm YouTube.";
                }
            } else {
                out.errorMsg = "YouTube trả về mã HTTP " + code;
            }
        } catch (Exception e) {
            out.errorMsg = "Không kết nối được YouTube từ thiết bị: " + (e.getMessage() != null ? e.getMessage() : "timeout");
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
        return out;
    }

    @PluginMethod
    public void resolveYouTubeTrack(PluginCall call) {
        final String query = call.getString("query", "").trim();
        final int limit = Math.max(1, Math.min(8, call.getInt("limit", 5)));
        if (query.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("items", new JSArray());
            ret.put("error", "Thiếu tên bài hát hoặc video để tìm trên YouTube.");
            call.resolve(ret);
            return;
        }

        BG_IO_EXECUTOR.execute(() -> {
            YouTubeSearchOutcome res = fetchYouTubeSearchResultsInternal(query, limit);
            JSObject ret = new JSObject();
            ret.put("ok", res.items.length() > 0);
            ret.put("items", res.items);
            if (!res.errorMsg.isEmpty()) ret.put("error", res.errorMsg);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void resolveYouTubeRelatedPage(PluginCall call) {
        final String query = call.getString("query", "").trim();
        final String continuationToken = call.getString("continuationToken", "").trim();
        final int limit = Math.max(1, Math.min(25, call.getInt("limit", 20)));
        if (query.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("items", new JSArray());
            ret.put("nextPageToken", JSONObject.NULL);
            ret.put("error", "Thiếu từ khóa video liên quan.");
            call.resolve(ret);
            return;
        }

        BG_IO_EXECUTOR.execute(() -> {
            YouTubeSearchOutcome res = continuationToken.isEmpty()
                ? fetchYouTubeInitialRelatedPage(query, limit)
                : fetchYouTubeContinuationPage(continuationToken, query, limit);
            JSObject ret = new JSObject();
            ret.put("ok", res.items.length() > 0);
            ret.put("items", res.items);
            ret.put("nextPageToken", res.nextPageToken.isEmpty()
                ? JSONObject.NULL : res.nextPageToken);
            if (!res.errorMsg.isEmpty()) ret.put("error", res.errorMsg);
            call.resolve(ret);
        });
    }

    private static boolean isSafePublicHttpTarget(String rawUrl) {
        if (rawUrl == null) return false;
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty() || trimmed.length() > 2048) return false;
        try {
            URL parsed = new URL(trimmed);
            String protocol = parsed.getProtocol() != null ? parsed.getProtocol().toLowerCase(Locale.ROOT) : "";
            if (!"https".equals(protocol) && !"http".equals(protocol)) return false;
            String host = parsed.getHost() != null ? parsed.getHost().toLowerCase(Locale.ROOT).trim() : "";
            if (host.isEmpty() || "localhost".equals(host) || host.endsWith(".local") || host.endsWith(".internal")) {
                return false;
            }
            InetAddress[] addrs = InetAddress.getAllByName(host);
            if (addrs == null || addrs.length == 0) return false;
            for (InetAddress addr : addrs) {
                if (addr.isAnyLocalAddress()
                    || addr.isLoopbackAddress()
                    || addr.isLinkLocalAddress()
                    || addr.isSiteLocalAddress()
                    || addr.isMulticastAddress()) {
                    return false;
                }
                byte[] raw = addr.getAddress();
                if (raw != null && raw.length == 4) {
                    int b0 = raw[0] & 0xFF;
                    int b1 = raw[1] & 0xFF;
                    if (b0 == 0 || b0 == 10 || b0 == 127) return false;
                    if (b0 == 169 && b1 == 254) return false;
                    if (b0 == 172 && b1 >= 16 && b1 <= 31) return false;
                    if (b0 == 192 && b1 == 168) return false;
                    if (b0 == 100 && b1 >= 64 && b1 <= 127) return false;
                }
            }
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void fetchPublicWebUrl(PluginCall call) {
        final String rawUrl = call.getString("url", "").trim();
        final int timeoutMs = Math.max(3000, Math.min(12000, call.getInt("timeoutMs", 8000)));
        if (rawUrl.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("status", 0);
            ret.put("finalUrl", "");
            ret.put("contentType", "");
            ret.put("body", "");
            ret.put("error", "Thiếu URL cần tải.");
            call.resolve(ret);
            return;
        }

        BG_IO_EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            String currentUrl = rawUrl;
            int status = 0;
            String contentType = "";
            String body = "";
            String errorMsg = "";
            try {
                for (int hop = 0; hop < 4; hop++) {
                    if (!isSafePublicHttpTarget(currentUrl)) {
                        errorMsg = "URL không hợp lệ hoặc không thuộc mạng công khai.";
                        break;
                    }
                    URL u = new URL(currentUrl);
                    conn = (HttpURLConnection) u.openConnection();
                    conn.setRequestMethod("GET");
                    conn.setConnectTimeout(timeoutMs);
                    conn.setReadTimeout(timeoutMs);
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestProperty(
                        "User-Agent",
                        "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
                    );
                    conn.setRequestProperty(
                        "Accept",
                        "application/json, application/rss+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.8"
                    );
                    conn.setRequestProperty("Accept-Language", "vi-VN,vi;q=0.9,en;q=0.7");

                    status = conn.getResponseCode();
                    if (status >= 300 && status < 400) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (loc == null || loc.trim().isEmpty()) {
                            errorMsg = "Chuyển hướng không hợp lệ.";
                            break;
                        }
                        URL next = new URL(u, loc.trim());
                        currentUrl = next.toString();
                        continue;
                    }

                    contentType = conn.getContentType() != null ? conn.getContentType() : "";
                    InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                    if (stream != null) {
                        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                        byte[] chunk = new byte[8192];
                        int maxBytes = 512 * 1024;
                        int totalRead = 0;
                        int n;
                        while (totalRead < maxBytes && (n = stream.read(chunk, 0, Math.min(chunk.length, maxBytes - totalRead))) != -1) {
                            buffer.write(chunk, 0, n);
                            totalRead += n;
                        }
                        try {
                            stream.close();
                        } catch (Exception ignored) {
                        }
                        body = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
                    }
                    break;
                }
            } catch (Exception e) {
                errorMsg = e.getMessage() != null ? e.getMessage() : "Không thể tải trang web công khai.";
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                    }
                }
            }

            boolean ok = errorMsg.isEmpty() && status >= 200 && status < 400 && !body.isEmpty();
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            ret.put("status", status);
            ret.put("finalUrl", currentUrl);
            ret.put("contentType", contentType);
            ret.put("body", body);
            if (!errorMsg.isEmpty()) {
                ret.put("error", errorMsg);
            } else if (!ok && status >= 400) {
                ret.put("error", "Nguồn phản hồi HTTP " + status);
            }
            call.resolve(ret);
        });
    }

    private static JSArray parseYouTubeSearchHtmlStatic(String html, int limit) {
        JSArray out = new JSArray();
        if (html == null || html.isEmpty()) return out;
        Set<String> seenIds = new HashSet<>();

        try {
            String[] markers = new String[]{"var ytInitialData = ", "window[\"ytInitialData\"] = "};
            String jsonStr = null;
            for (String marker : markers) {
                int idx = html.indexOf(marker);
                if (idx >= 0) {
                    int start = html.indexOf('{', idx + marker.length());
                    if (start >= 0) {
                        int end = findBalancedJsonEnd(html, start);
                        if (end > start) {
                            jsonStr = html.substring(start, end + 1);
                            break;
                        }
                    }
                }
            }
            if (jsonStr != null) {
                JSONObject root = new JSONObject(jsonStr);
                collectVideoRenderersFromJson(root, out, seenIds, limit);
            }
        } catch (Exception ignored) {
        }

        if (out.length() == 0) {
            try {
                Pattern p = Pattern.compile("\"videoRenderer\":\\{\"videoId\":\"([a-zA-Z0-9_-]{11})\".*?\"title\":\\{\"runs\":\\[\\{\"text\":\"((?:\\.|[^\"\\\\])*)\"");
                Matcher m = p.matcher(html);
                while (m.find() && out.length() < limit) {
                    String vid = m.group(1);
                    String rawTitle = m.group(2);
                    if (vid == null || seenIds.contains(vid)) continue;
                    seenIds.add(vid);
                    String cleanTitle = rawTitle != null
                        ? rawTitle.replace("\\\"", "\"").replace("\\u0026", "&").replace("\\\\", "\\")
                        : vid;
                    JSObject item = new JSObject();
                    item.put("videoId", vid);
                    item.put("title", cleanTitle);
                    item.put("artist", "YouTube");
                    item.put("thumbnailUrl", "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg");
                    item.put("externalUrl", "https://www.youtube.com/watch?v=" + vid);
                    out.put(item);
                }
            } catch (Exception ignored) {
            }
        }
        return out;
    }

    private static int findBalancedJsonEnd(String src, int openIdx) {
        int depth = 0;
        boolean inString = false;
        boolean escaped = false;
        int len = src.length();
        for (int i = openIdx; i < len; i++) {
            char c = src.charAt(i);
            if (escaped) {
                escaped = false;
                continue;
            }
            if (inString) {
                if (c == '\\') escaped = true;
                else if (c == '"') inString = false;
                continue;
            }
            if (c == '"') {
                inString = true;
            } else if (c == '{') {
                depth++;
            } else if (c == '}') {
                depth--;
                if (depth == 0) return i;
            }
        }
        return -1;
    }

    private static String firstYouTubeText(JSONObject object) {
        if (object == null) return "";
        String content = object.optString("content", "").trim();
        if (!content.isEmpty()) return content;
        String simple = object.optString("simpleText", "").trim();
        if (!simple.isEmpty()) return simple;
        JSONArray runs = object.optJSONArray("runs");
        if (runs != null) {
            StringBuilder text = new StringBuilder();
            for (int i = 0; i < runs.length(); i++) {
                JSONObject run = runs.optJSONObject(i);
                if (run != null) text.append(run.optString("text", ""));
            }
            return text.toString().trim();
        }
        return "";
    }

    private static String firstYouTubeLockupChannel(JSONObject lockupMetadata) {
        JSONObject metadata = lockupMetadata == null ? null : lockupMetadata.optJSONObject("metadata");
        JSONObject contentMetadata = metadata == null ? null : metadata.optJSONObject("contentMetadataViewModel");
        JSONArray rows = contentMetadata == null ? null : contentMetadata.optJSONArray("metadataRows");
        if (rows == null) return "YouTube";
        for (int rowIndex = 0; rowIndex < rows.length(); rowIndex++) {
            JSONObject row = rows.optJSONObject(rowIndex);
            JSONArray parts = row == null ? null : row.optJSONArray("metadataParts");
            if (parts == null) continue;
            for (int partIndex = 0; partIndex < parts.length(); partIndex++) {
                JSONObject part = parts.optJSONObject(partIndex);
                JSONObject text = part == null ? null : part.optJSONObject("text");
                String candidate = firstYouTubeText(text);
                if (candidate.isEmpty()) continue;
                String lower = candidate.toLowerCase(Locale.ROOT);
                if (lower.contains("view") || lower.contains("lượt xem")
                        || lower.contains("ago") || lower.contains("trước")
                        || lower.contains("streamed") || lower.contains("phát trực tiếp")) continue;
                return candidate;
            }
        }
        return "YouTube";
    }

    private static String firstYouTubeLockupThumbnail(JSONObject lockup) {
        JSONObject contentImage = lockup == null ? null : lockup.optJSONObject("contentImage");
        JSONObject thumbnailViewModel = contentImage == null ? null : contentImage.optJSONObject("thumbnailViewModel");
        JSONObject image = thumbnailViewModel == null ? null : thumbnailViewModel.optJSONObject("image");
        JSONArray sources = image == null ? null : image.optJSONArray("sources");
        if (sources != null) {
            for (int i = sources.length() - 1; i >= 0; i--) {
                JSONObject source = sources.optJSONObject(i);
                String url = source == null ? "" : source.optString("url", "").trim();
                if (!url.isEmpty()) return url;
            }
        }
        return "";
    }

    private static void addYouTubeVideoItem(
        JSArray out,
        Set<String> seenIds,
        String videoId,
        String title,
        String channel,
        String thumbnailUrl,
        int limit
    ) {
        String cleanId = videoId == null ? "" : videoId.trim();
        if (cleanId.length() != 11 || seenIds.contains(cleanId) || out.length() >= limit) return;
        seenIds.add(cleanId);
        String cleanTitle = title == null || title.trim().isEmpty() ? cleanId : title.trim();
        String cleanChannel = channel == null || channel.trim().isEmpty() ? "YouTube" : channel.trim();
        String cleanThumbnail = thumbnailUrl == null || thumbnailUrl.trim().isEmpty()
            ? "https://i.ytimg.com/vi/" + cleanId + "/hqdefault.jpg"
            : thumbnailUrl.trim();
        JSObject item = new JSObject();
        item.put("videoId", cleanId);
        item.put("title", cleanTitle);
        item.put("artist", cleanChannel);
        item.put("thumbnailUrl", cleanThumbnail);
        item.put("externalUrl", "https://www.youtube.com/watch?v=" + cleanId);
        out.put(item);
    }

    private static void collectVideoRenderersFromJson(Object node, JSArray out, Set<String> seenIds, int limit) {
        if (node == null || out.length() >= limit) return;
        if (node instanceof JSONObject) {
            JSONObject obj = (JSONObject) node;
            // Search/related results may use compact/grid/card renderers instead of
            // the desktop videoRenderer shape. Normalize them into the same queue item.
            String[] alternateRendererKeys = {
                "compactVideoRenderer", "gridVideoRenderer", "videoCardRenderer", "videoLockupRenderer"
            };
            for (String rendererKey : alternateRendererKeys) {
                JSONObject renderer = obj.optJSONObject(rendererKey);
                if (renderer == null) continue;
                String videoId = renderer.optString("videoId", renderer.optString("contentId", "")).trim();
                String title = firstYouTubeText(renderer.optJSONObject("title"));
                if (title.isEmpty()) title = firstYouTubeText(renderer.optJSONObject("headline"));
                if (title.isEmpty()) title = firstYouTubeText(renderer.optJSONObject("primaryText"));
                String channel = firstYouTubeText(renderer.optJSONObject("ownerText"));
                if (channel.isEmpty()) channel = firstYouTubeText(renderer.optJSONObject("shortBylineText"));
                if (channel.isEmpty()) channel = firstYouTubeText(renderer.optJSONObject("longBylineText"));
                if (channel.isEmpty()) channel = firstYouTubeText(renderer.optJSONObject("bylineText"));
                String thumbnailUrl = "";
                JSONObject thumbnailObject = renderer.optJSONObject("thumbnail");
                JSONArray thumbnails = thumbnailObject == null ? null : thumbnailObject.optJSONArray("thumbnails");
                if (thumbnails != null && thumbnails.length() > 0) {
                    JSONObject lastThumbnail = thumbnails.optJSONObject(thumbnails.length() - 1);
                    if (lastThumbnail != null) thumbnailUrl = lastThumbnail.optString("url", "");
                }
                if (thumbnailUrl.isEmpty()) {
                    JSONObject thumbnailViewModel = renderer.optJSONObject("thumbnailViewModel");
                    JSONObject image = thumbnailViewModel == null ? null : thumbnailViewModel.optJSONObject("image");
                    JSONArray sources = image == null ? null : image.optJSONArray("sources");
                    if (sources != null && sources.length() > 0) {
                        JSONObject lastSource = sources.optJSONObject(sources.length() - 1);
                        if (lastSource != null) thumbnailUrl = lastSource.optString("url", "");
                    }
                }
                addYouTubeVideoItem(out, seenIds, videoId, title, channel, thumbnailUrl, limit);
            }

            JSONObject videoRenderer = obj.optJSONObject("videoRenderer");
            if (videoRenderer != null) {
                String videoId = videoRenderer.optString("videoId", "").trim();
                JSONObject titleObject = videoRenderer.optJSONObject("title");
                String title = firstYouTubeText(titleObject);
                JSONObject ownerObject = videoRenderer.optJSONObject("ownerText");
                String channel = firstYouTubeText(ownerObject);
                String thumbnailUrl = "";
                JSONObject thumbnailObject = videoRenderer.optJSONObject("thumbnail");
                JSONArray thumbnails = thumbnailObject == null ? null : thumbnailObject.optJSONArray("thumbnails");
                if (thumbnails != null && thumbnails.length() > 0) {
                    JSONObject lastThumbnail = thumbnails.optJSONObject(thumbnails.length() - 1);
                    if (lastThumbnail != null) thumbnailUrl = lastThumbnail.optString("url", "");
                }
                addYouTubeVideoItem(out, seenIds, videoId, title, channel, thumbnailUrl, limit);
            }

            // YouTube's newer related-video response can replace videoRenderer with
            // lockupViewModel (contentType VIDEO, contentId = video ID).
            JSONObject lockupViewModel = obj.optJSONObject("lockupViewModel");
            if (lockupViewModel != null
                    && "LOCKUP_CONTENT_TYPE_VIDEO".equals(lockupViewModel.optString("contentType", ""))) {
                String videoId = lockupViewModel.optString("contentId", "").trim();
                JSONObject metadata = lockupViewModel.optJSONObject("metadata");
                JSONObject lockupMetadata = metadata == null ? null : metadata.optJSONObject("lockupMetadataViewModel");
                JSONObject titleObject = lockupMetadata == null ? null : lockupMetadata.optJSONObject("title");
                String title = firstYouTubeText(titleObject);
                String channel = firstYouTubeLockupChannel(lockupMetadata);
                String thumbnailUrl = firstYouTubeLockupThumbnail(lockupViewModel);
                addYouTubeVideoItem(out, seenIds, videoId, title, channel, thumbnailUrl, limit);
            }

            // Keep Shorts that are returned in an explicit Shorts lockup, but don't
            // treat playlist/show lockups as video results.
            JSONObject shortsLockup = obj.optJSONObject("shortsLockupViewModel");
            if (shortsLockup != null) {
                JSONObject onTap = shortsLockup.optJSONObject("onTap");
                JSONObject innerTube = onTap == null ? null : onTap.optJSONObject("innertubeCommand");
                JSONObject reelEndpoint = innerTube == null ? null : innerTube.optJSONObject("reelWatchEndpoint");
                String videoId = reelEndpoint == null ? "" : reelEndpoint.optString("videoId", "");
                JSONObject overlay = shortsLockup.optJSONObject("overlayMetadata");
                JSONObject primaryText = overlay == null ? null : overlay.optJSONObject("primaryText");
                String title = firstYouTubeText(primaryText);
                addYouTubeVideoItem(out, seenIds, videoId, title, "YouTube Shorts", "", limit);
            }

            JSONArray names = obj.names();
            if (names != null) {
                for (int i = 0; i < names.length() && out.length() < limit; i++) {
                    String key = names.optString(i);
                    collectVideoRenderersFromJson(obj.opt(key), out, seenIds, limit);
                }
            }
        } else if (node instanceof JSONArray) {
            JSONArray array = (JSONArray) node;
            for (int i = 0; i < array.length() && out.length() < limit; i++) {
                collectVideoRenderersFromJson(array.opt(i), out, seenIds, limit);
            }
        }
    }

    public static class MusicLaunchResult {
        public final boolean opened;
        public final String title;
        public final String method;
        public final boolean pendingUnlock;

        public MusicLaunchResult(boolean opened, String title, String method) {
            this(opened, title, method, false);
        }

        public MusicLaunchResult(boolean opened, String title, String method, boolean pendingUnlock) {
            this.opened = opened;
            this.title = title != null ? title : "";
            this.method = method != null ? method : "none";
            this.pendingUnlock = pendingUnlock;
        }
    }

    private static boolean tryLaunchMediaPlayFromSearch(Context ctx, PackageManager pm, String pkg, String query) {
        if (ctx == null || pm == null || pkg == null || pkg.isEmpty()) return false;
        try {
            Intent intent = new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH);
            intent.setPackage(pkg);
            intent.putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*");
            intent.putExtra(SearchManager.QUERY, query);
            intent.putExtra("query", query);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (intent.resolveActivity(pm) != null) {
                ctx.startActivity(intent);
                return true;
            }
        } catch (ActivityNotFoundException error) {
            Log.w("ViLuongMedia", "ActivityNotFoundException ACTION_MEDIA_PLAY_FROM_SEARCH package=" + pkg + ", locked=" + isKeyguardLocked(ctx), error);
        } catch (SecurityException error) {
            Log.w("ViLuongMedia", "SecurityException ACTION_MEDIA_PLAY_FROM_SEARCH package=" + pkg + ", locked=" + isKeyguardLocked(ctx), error);
        } catch (Exception error) {
            Log.w("ViLuongMedia", "Media search launch failed package=" + pkg + ", locked=" + isKeyguardLocked(ctx), error);
        }
        return false;
    }

    private static boolean isKeyguardLocked(Context ctx) {
        try {
            KeyguardManager km = (KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
            return km != null && km.isKeyguardLocked();
        } catch (Exception error) {
            Log.w("ViLuongMedia", "Could not read keyguard state", error);
            return false;
        }
    }

    private static MusicLaunchResult queueYouTubeUntilUnlock(Context ctx, String videoId, String query, String fallbackUrl) {
        String safeQuery = query != null ? query.trim() : "";
        String safeVideoId = videoId != null ? videoId.trim() : "";
        String safeUrl = fallbackUrl != null ? fallbackUrl.trim() : "";
        ctx.getSharedPreferences(PENDING_MEDIA_PREFS, Context.MODE_PRIVATE).edit()
            .putString(PENDING_MEDIA_QUERY, safeQuery)
            .putString(PENDING_MEDIA_VIDEO_ID, safeVideoId)
            .putString(PENDING_MEDIA_URL, safeUrl)
            .putLong("saved_at", System.currentTimeMillis())
            .apply();
        // Search text is user-intent data: never write it to Logcat.
        Log.i("ViLuongMedia", "LOCKED_MEDIA_DEFERRED: isKeyguardLocked=true, targetPackage=com.google.android.youtube, queryLength=" + safeQuery.length() + ", hasVideoId=" + !safeVideoId.isEmpty() + ", pendingSaved=true, spokenFallbackQueued=true");
        try {
            AudioCoordinator.getInstance(ctx).enqueueAssistantSpeech(
                "Em chưa thể mở nhạc khi màn hình đang khóa. Anh mở khóa điện thoại giúp em nhé. Em đã lưu lệnh và sẽ tiếp tục mở nhạc sau khi mở khóa.",
                true
            );
        } catch (Exception error) {
            Log.w("ViLuongMedia", "Could not announce deferred YouTube launch", error);
        }
        return new MusicLaunchResult(true, safeQuery, "pending_unlock", true);
    }

    public static void launchPendingYouTubeMediaIfUnlocked(Activity activity) {
        if (activity == null || isKeyguardLocked(activity)) return;
        android.content.SharedPreferences prefs = activity.getSharedPreferences(PENDING_MEDIA_PREFS, Context.MODE_PRIVATE);
        String query = prefs.getString(PENDING_MEDIA_QUERY, "");
        String videoId = prefs.getString(PENDING_MEDIA_VIDEO_ID, "");
        String url = prefs.getString(PENDING_MEDIA_URL, "");
        long savedAt = prefs.getLong("saved_at", 0L);
        if ((query == null || query.trim().isEmpty()) && (videoId == null || videoId.trim().isEmpty())) return;
        // Expire new-format deferred requests after 24 hours. A missing timestamp is
        // treated as a legacy record and is consumed once for upgrade compatibility.
        if (savedAt > 0L && System.currentTimeMillis() - savedAt > PENDING_MEDIA_TTL_MS) {
            prefs.edit().remove(PENDING_MEDIA_QUERY).remove(PENDING_MEDIA_VIDEO_ID)
                .remove(PENDING_MEDIA_URL).remove("saved_at").apply();
            Log.i("ViLuongMedia", "Deferred YouTube request expired after lock-screen timeout");
            return;
        }
        // Clear first to avoid duplicate launches if onResume fires more than once.
        prefs.edit().remove(PENDING_MEDIA_QUERY).remove(PENDING_MEDIA_VIDEO_ID).remove(PENDING_MEDIA_URL).remove("saved_at").apply();
        MusicLaunchResult result = launchYouTubeMediaInternal(activity, videoId, query, url);
        Log.i("ViLuongMedia", "Deferred YouTube launch after unlock: opened=" + result.opened + ", method=" + result.method);
    }

    public static MusicLaunchResult launchYouTubeMediaInternal(
        Context ctx,
        String videoId,
        String query,
        String fallbackUrl
    ) {
        if (ctx == null) return new MusicLaunchResult(false, query, "none");
        PackageManager pm = ctx.getPackageManager();
        String safeVid = videoId != null ? videoId.trim() : "";
        String safeQuery = query != null ? query.trim() : "";
        String safeFallback = fallbackUrl != null ? fallbackUrl.trim() : "";
        if (isKeyguardLocked(ctx)) {
            boolean handedToSystemVoiceSession =
                ViLuongVoiceInteractionService.showLockScreenYouTubeMedia(safeVid, safeQuery);
            if (handedToSystemVoiceSession) {
                Log.i("ViLuongMedia", "LOCK_SCREEN_YOUTUBE_HANDOFF: system voice session accepted the playback request.");
                return new MusicLaunchResult(true, safeVid.isEmpty() ? safeQuery : safeVid,
                    "lock_screen_voice_interaction_youtube");
            }
            Log.w("ViLuongMedia", "LOCK_SCREEN_YOUTUBE_HANDOFF_UNAVAILABLE: no active system VoiceInteractionService.");
            return new MusicLaunchResult(false, safeVid.isEmpty() ? safeQuery : safeVid,
                "lock_screen_voice_interaction_unavailable");
        }
        boolean opened = false;
        String method = "none";

        if (!safeVid.isEmpty()) {
            if (!safeVid.matches("^[A-Za-z0-9_-]{11}$")) {
                Log.w("ViLuongMedia", "Refusing invalid YouTube video ID.");
                return new MusicLaunchResult(false, safeVid, "invalid_video_id");
            }

            final String watchUrl = "https://www.youtube.com/watch?v=" + Uri.encode(safeVid);

            // First open the exact HTTPS watch URL inside the official YouTube package.
            // This is more reliable than a generic YouTube launch/search intent on Android ROMs.
            try {
                Intent appWatchIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(watchUrl));
                appWatchIntent.setPackage("com.google.android.youtube");
                appWatchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                if (appWatchIntent.resolveActivity(pm) != null) {
                    ctx.startActivity(appWatchIntent);
                    opened = true;
                    method = "youtube_app_watch_url";
                }
            } catch (ActivityNotFoundException error) {
                Log.w("ViLuongMedia", "YouTube app watch URL activity not found.", error);
            } catch (SecurityException error) {
                Log.w("ViLuongMedia", "YouTube app watch URL launch denied.", error);
            } catch (Exception error) {
                Log.w("ViLuongMedia", "YouTube app watch URL launch failed.", error);
            }

            // Compatibility fallback for YouTube builds that only register the vnd scheme.
            if (!opened) {
                try {
                    Intent appSchemeIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("vnd.youtube:" + safeVid));
                    appSchemeIntent.setPackage("com.google.android.youtube");
                    appSchemeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    if (appSchemeIntent.resolveActivity(pm) != null) {
                        ctx.startActivity(appSchemeIntent);
                        opened = true;
                        method = "youtube_app_video_scheme";
                    }
                } catch (ActivityNotFoundException error) {
                    Log.w("ViLuongMedia", "YouTube video scheme activity not found.", error);
                } catch (SecurityException error) {
                    Log.w("ViLuongMedia", "YouTube video scheme launch denied.", error);
                } catch (Exception error) {
                    Log.w("ViLuongMedia", "YouTube video scheme launch failed.", error);
                }
            }

            // If the app cannot be launched, open this exact watch URL in a browser.
            // Never replace a valid video ID with the YouTube home/search screen.
            if (!opened) {
                try {
                    Intent watchWebIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(watchUrl));
                    watchWebIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(watchWebIntent);
                    opened = true;
                    method = "youtube_web_watch_url";
                } catch (ActivityNotFoundException error) {
                    Log.w("ViLuongMedia", "No app can open the exact YouTube watch URL.", error);
                } catch (SecurityException error) {
                    Log.w("ViLuongMedia", "Exact YouTube watch URL launch denied.", error);
                } catch (Exception error) {
                    Log.w("ViLuongMedia", "Exact YouTube watch URL launch failed.", error);
                }
            }

            // A supplied video ID is authoritative: do not continue into ACTION_SEARCH.
            return new MusicLaunchResult(opened, safeVid, method);
        }

        if (!opened && !safeQuery.isEmpty()) {
            try {
                Intent ytSearchIntent = new Intent(Intent.ACTION_SEARCH);
                ytSearchIntent.setPackage("com.google.android.youtube");
                ytSearchIntent.putExtra("query", safeQuery);
                ytSearchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (ytSearchIntent.resolveActivity(pm) != null) {
                    ctx.startActivity(ytSearchIntent);
                    opened = true;
                    method = "youtube_app_search";
                }
            } catch (ActivityNotFoundException error) {
                Log.w("ViLuongMedia", "ActivityNotFoundException opening YouTube package=com.google.android.youtube, locked=" + isKeyguardLocked(ctx), error);
            } catch (SecurityException error) {
                Log.w("ViLuongMedia", "SecurityException opening YouTube package=com.google.android.youtube, locked=" + isKeyguardLocked(ctx), error);
            } catch (Exception error) {
                Log.w("ViLuongMedia", "YouTube launch failed package=com.google.android.youtube, locked=" + isKeyguardLocked(ctx), error);
            }
        }

        if (!opened) {
            String targetUrl = !safeFallback.isEmpty()
                ? safeFallback
                : ("https://www.youtube.com/results?search_query=" + Uri.encode(safeQuery));
            try {
                Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl));
                browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(browserIntent);
                opened = true;
                method = "browser_search";
            } catch (ActivityNotFoundException error) {
                Log.w("ViLuongMedia", "ActivityNotFoundException opening URL package=browser, locked=" + isKeyguardLocked(ctx), error);
            } catch (SecurityException error) {
                Log.w("ViLuongMedia", "SecurityException opening URL package=browser, locked=" + isKeyguardLocked(ctx), error);
            } catch (Exception error) {
                Log.w("ViLuongMedia", "Browser search fallback failed package=browser, locked=" + isKeyguardLocked(ctx), error);
            }
        }
        return new MusicLaunchResult(opened, safeQuery, method);
    }

    public static MusicLaunchResult launchMusicPlaybackNative(Context ctx, String rawQuery) {
        if (ctx == null) return new MusicLaunchResult(false, "", "none");
        PackageManager pm = ctx.getPackageManager();
        String norm = normalizeLookupText(rawQuery);

        String targetAppHint = "";
        if (norm.contains("spotify")) targetAppHint = "com.spotify.music";
        else if (norm.contains("zing") || norm.contains("zing mp3")) targetAppHint = "com.zing.mp3";
        else if (norm.contains("nhaccuatui") || norm.contains("nhac cua tui")) targetAppHint = "ht.nct";
        else if (norm.contains("youtube music") || norm.contains("yt music")) targetAppHint = "com.google.android.apps.youtube.music";

        String cleanedQuery = rawQuery != null ? rawQuery.trim() : "";
        cleanedQuery = cleanedQuery
            .replaceFirst("(?i)^(?:hãy\\s+)?(?:mở|nghe|phát|bật|tìm)\\s*(?:giúp\\s+tôi\\s+|cho\\s+tôi\\s+)?(?:bài\\s+hát|ca\\s+khúc|bài|nhạc|video|clip)?\\s*", "")
            .replaceAll("(?i)\\b(?:trên\\s+(?:youtube\\s+music|youtube|spotify|zing\\s+mp3|zing|nhaccuatui)|giúp\\s+tôi|cho\\s+tôi|nhé|nha)\\b", "")
            .replaceAll("\\s+", " ")
            .trim();
        if (cleanedQuery.isEmpty()) {
            cleanedQuery = "nhạc việt nhẹ nhàng";
        }

        boolean youtubeTarget = targetAppHint.isEmpty()
            || "com.google.android.youtube".equals(targetAppHint)
            || "com.google.android.apps.youtube.music".equals(targetAppHint);
        // Resolve the requested YouTube video even while keyguard is active.
        // launchYouTubeMediaInternal hands the exact video to the system voice session.
        if (!targetAppHint.isEmpty()) {
            if (tryLaunchMediaPlayFromSearch(ctx, pm, targetAppHint, cleanedQuery)) {
                return new MusicLaunchResult(true, cleanedQuery, "media_play_search:" + targetAppHint);
            }
            if ("com.spotify.music".equals(targetAppHint)) {
                try {
                    Intent spIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("spotify:search:" + Uri.encode(cleanedQuery)));
                    spIntent.setPackage("com.spotify.music");
                    spIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (spIntent.resolveActivity(pm) != null) {
                        ctx.startActivity(spIntent);
                        return new MusicLaunchResult(true, cleanedQuery, "spotify_uri");
                    }
                } catch (Exception ignored) {
                }
            }
            try {
                Intent appLaunch = pm.getLaunchIntentForPackage(targetAppHint);
                if (appLaunch != null) {
                    appLaunch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(appLaunch);
                    return new MusicLaunchResult(true, cleanedQuery, "app_launch:" + targetAppHint);
                }
            } catch (Exception ignored) {
            }
        }

        String resolvedVideoId = "";
        String resolvedTitle = cleanedQuery;
        try {
            YouTubeSearchOutcome yt = fetchYouTubeSearchResultsInternal(cleanedQuery, 1);
            if (yt.items.length() > 0) {
                JSONObject first = yt.items.optJSONObject(0);
                if (first != null) {
                    resolvedVideoId = first.optString("videoId", "");
                    String t = first.optString("title", "");
                    if (!t.isEmpty()) resolvedTitle = t;
                }
            }
        } catch (Exception ignored) {
        }

        if (!resolvedVideoId.isEmpty()) {
            MusicLaunchResult ytRes = launchYouTubeMediaInternal(ctx, resolvedVideoId, resolvedTitle, "");
            if (ytRes.opened) {
                return new MusicLaunchResult(true, resolvedTitle, ytRes.method);
            }
        }

        String[] fallbackApps = new String[]{
            "com.google.android.apps.youtube.music",
            "com.spotify.music",
            "com.zing.mp3",
            "ht.nct"
        };
        for (String pkg : fallbackApps) {
            if (tryLaunchMediaPlayFromSearch(ctx, pm, pkg, cleanedQuery)) {
                return new MusicLaunchResult(true, cleanedQuery, "media_play_search:" + pkg);
            }
        }

        return launchYouTubeMediaInternal(ctx, "", cleanedQuery, "");
    }

    @PluginMethod
    public void openYouTubeMedia(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            String videoId = call.getString("videoId", "").trim();
            String query = call.getString("query", "").trim();
            String fallbackUrl = call.getString("url", "").trim();
            MusicLaunchResult res = launchYouTubeMediaInternal(getContext(), videoId, query, fallbackUrl);
            ret.put("opened", res.opened);
            ret.put("pendingUnlock", res.pendingUnlock);
            ret.put("method", res.method);
        } catch (Throwable error) {
            Log.e("ViLuongMedia", "openYouTubeMedia failed; keep manual result links available", error);
            ret.put("opened", false);
            ret.put("pendingUnlock", false);
            ret.put("method", "safe_fallback");
            ret.put("error", error.getClass().getSimpleName() + ": " + String.valueOf(error.getMessage()));
        }
        call.resolve(ret);
    }

    private boolean isRoleAssistantHeldInternal() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                RoleManager rm = getContext().getSystemService(RoleManager.class);
                if (rm != null && rm.isRoleHeld(RoleManager.ROLE_ASSISTANT)) {
                    return true;
                }
            } catch (Exception ignored) {
            }
        }
        return false;
    }

    private String readSecureSettingSafe(String key) {
        try {
            String val = Settings.Secure.getString(getContext().getContentResolver(), key);
            return val != null ? val : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    private boolean isDefaultAssistantHeldInternal() {
        if (isRoleAssistantHeldInternal()) {
            return true;
        }
        String pkg = getContext().getPackageName();
        String assistant = readSecureSettingSafe("assistant");
        String voiceInteraction = readSecureSettingSafe("voice_interaction_service");
        return assistant.contains(pkg) || voiceInteraction.contains(pkg);
    }

    private boolean isHonorOrHuaweiDevice() {
        String manufacturer = Build.MANUFACTURER != null ? Build.MANUFACTURER.toLowerCase(Locale.ROOT) : "";
        String brand = Build.BRAND != null ? Build.BRAND.toLowerCase(Locale.ROOT) : "";
        return manufacturer.contains("honor")
            || manufacturer.contains("huawei")
            || brand.contains("honor")
            || brand.contains("huawei");
    }

    @PluginMethod
    public void isDefaultAssistant(PluginCall call) {
        boolean roleAvailable = false;
        boolean roleHeld = isRoleAssistantHeldInternal();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                RoleManager rm = getContext().getSystemService(RoleManager.class);
                roleAvailable = rm != null && rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT);
            } catch (Exception ignored) {
            }
        }
        String assistantSetting = readSecureSettingSafe("assistant");
        String voiceInteractionSetting = readSecureSettingSafe("voice_interaction_service");
        boolean micGranted = getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;

        JSObject ret = new JSObject();
        ret.put("isDefault", isDefaultAssistantHeldInternal());
        ret.put("roleAvailable", roleAvailable);
        ret.put("roleHeld", roleHeld);
        ret.put("assistantSetting", assistantSetting);
        ret.put("voiceInteractionSetting", voiceInteractionSetting);
        ret.put("manufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "");
        ret.put("brand", Build.BRAND != null ? Build.BRAND : "");
        ret.put("model", Build.MODEL != null ? Build.MODEL : "");
        ret.put("androidVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("isHonorOrHuawei", isHonorOrHuaweiDevice());
        ret.put("micGranted", micGranted);
        ret.put("batteryIgnored", isBatteryIgnoredInternal());
        ret.put("overlayGranted", isOverlayGrantedInternal());
        ret.put("notificationListenerEnabled", isNotifListenerEnabledInternal());
        call.resolve(ret);
    }

    private boolean tryOpenVoiceInputOrDefaultAppsSettings() {
        Context ctx = getContext();
        String[] actions = new String[]{
            Settings.ACTION_VOICE_INPUT_SETTINGS,
            Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS
        };
        for (String action : actions) {
            try {
                Intent intent = new Intent(action);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(ctx.getPackageManager()) != null) {
                    ctx.startActivity(intent);
                    return true;
                }
            } catch (Exception ignored) {
            }
        }
        try {
            Intent details = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + ctx.getPackageName())
            );
            details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(details);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void requestDefaultAssistantRole(PluginCall call) {
        if (isDefaultAssistantHeldInternal()) {
            JSObject ret = new JSObject();
            ret.put("isDefault", true);
            ret.put("opened", false);
            ret.put("alreadyDefault", true);
            call.resolve(ret);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                RoleManager rm = getContext().getSystemService(RoleManager.class);
                if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT)) {
                    Intent roleIntent = rm.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT);
                    startActivityForResult(call, roleIntent, "defaultAssistantRoleCallback");
                    return;
                }
            } catch (Exception ignored) {
            }
        }

        boolean opened = tryOpenVoiceInputOrDefaultAppsSettings();
        JSObject ret = new JSObject();
        ret.put("isDefault", isDefaultAssistantHeldInternal());
        ret.put("opened", opened);
        ret.put("usedSettingsScreen", true);
        call.resolve(ret);
    }

    @ActivityCallback
    private void defaultAssistantRoleCallback(PluginCall call, ActivityResult result) {
        if (call == null) return;
        boolean nowDefault = isDefaultAssistantHeldInternal();
        JSObject ret = new JSObject();
        ret.put("isDefault", nowDefault);
        ret.put("opened", true);
        ret.put("cancelled", !nowDefault);
        call.resolve(ret);
    }

    @PluginMethod
    public void openDefaultAssistantSettings(PluginCall call) {
        boolean opened = tryOpenVoiceInputOrDefaultAppsSettings();
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        ret.put("isDefault", isDefaultAssistantHeldInternal());
        call.resolve(ret);
    }

    @PluginMethod
    public void openHonorBackgroundSettings(PluginCall call) {
        Context ctx = getContext();
        PackageManager pm = ctx.getPackageManager();
        String[][] oemTargets = new String[][]{
            {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
            {"com.hihonor.systemmanager", "com.hihonor.systemmanager.appcontrol.activity.StartupAppControlActivity"},
            {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
            {"com.huawei.systemmanager", "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"}
        };
        for (String[] pair : oemTargets) {
            try {
                Intent intent = new Intent();
                intent.setComponent(new ComponentName(pair[0], pair[1]));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(pm) != null) {
                    ctx.startActivity(intent);
                    JSObject ret = new JSObject();
                    ret.put("opened", true);
                    ret.put("target", pair[1]);
                    call.resolve(ret);
                    return;
                }
            } catch (Exception ignored) {
            }
        }

        boolean opened = false;
        String fallbackTarget = "battery_optimization_settings";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent batIntent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                batIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (batIntent.resolveActivity(pm) != null) {
                    ctx.startActivity(batIntent);
                    opened = true;
                }
            } catch (Exception ignored) {
            }
        }
        if (!opened) {
            fallbackTarget = "app_details";
            try {
                Intent appDetails = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                appDetails.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(appDetails);
                opened = true;
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        ret.put("target", fallbackTarget);
        call.resolve(ret);
    }

    public static void emitVideoPipModeChanged(boolean active) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null) {
            try {
                JSObject data = new JSObject();
                data.put("active", active);
                inst.notifyListeners("videoPipModeChanged", data);
            } catch (Throwable ignored) {
            }
        }
    }

    /** NativeVideoPlayerActivity temporarily owns the shared Media3 output. */
    public static void emitNativeVideoActivityActive(boolean active) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst == null) return;
        if (!active && FloatingBubbleService.isVideoOverlayVisible()) return;
        Activity activity = inst.getActivity();
        if (active && activity != null) {
            Runnable suspend = () -> {
                PlayerView surface = inst.nativeVideoSurfaceView;
                if (surface == null) return;
                try {
                    surface.setVisibility(View.GONE);
                    surface.setPlayer(null);
                } catch (Throwable error) {
                    Log.w(TAG, "Could not detach MainActivity Media3 surface for native video Activity", error);
                }
                if (inst.nativeVideoSurfaceOwner == VIDEO_SURFACE_MEDIA3) {
                    inst.nativeVideoSurfaceOwner = VIDEO_SURFACE_NONE;
                }
            };
            if (Looper.myLooper() == Looper.getMainLooper()) suspend.run();
            else activity.runOnUiThread(suspend);
        }
        try {
            JSObject data = new JSObject();
            data.put("active", active);
            inst.notifyListeners("nativeVideoActivityActive", data);
        } catch (Throwable ignored) {
        }
    }

    public static void emitEmbeddedBrowserEvent(JSObject payload) {
        ViLuongBridgePlugin inst = getLiveBridgeInstance();
        if (inst != null && payload != null) {
            try {
                inst.notifyListeners("embeddedBrowserEvent", payload);
            } catch (Throwable ignored) {
            }
        }
    }

    @PluginMethod
    public void setVideoPictureInPictureEligible(PluginCall call) {
        boolean eligible = Boolean.TRUE.equals(call.getBoolean("eligible", false));
        AiForegroundService.setVideoPictureInPictureEligible(eligible);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void enterVideoPictureInPicture(PluginCall call) {
        Activity activity = getActivity();
        boolean useNativeMedia3 = Boolean.TRUE.equals(call.getBoolean("nativeMedia3", false));
        boolean entered = false;
        String error = null;
        try {
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
                error = "Màn hình ứng dụng không còn hoạt động.";
            } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                error = "Thiết bị cần Android 8.0 trở lên để dùng PiP.";
            } else if (useNativeMedia3) {
                Intent playerIntent = new Intent(activity, NativeVideoPlayerActivity.class);
                playerIntent.putExtra(NativeVideoPlayerActivity.EXTRA_ENTER_PIP_ON_CONNECT, true);
                playerIntent.addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION);
                activity.startActivity(playerIntent);
                // Only one PlayerView may own the shared Media3 video output.
                // The PiP Activity attaches its own controller surface; detach the
                // MainActivity TextureView until that Activity finishes.
                if (nativeVideoSurfaceView != null) {
                    nativeVideoSurfaceView.setVisibility(View.GONE);
                    nativeVideoSurfaceView.setPlayer(null);
                }
                if (nativeVideoSurfaceOwner == VIDEO_SURFACE_MEDIA3) {
                    nativeVideoSurfaceOwner = VIDEO_SURFACE_NONE;
                }
                entered = true; // Native Activity enters PiP after attaching to the shared Media3 session.
            } else {
                entered = activity instanceof MainActivity
                    && ((MainActivity) activity).enterVideoPictureInPicture();
            }
        } catch (Throwable failure) {
            error = failure.getMessage() == null
                ? "Không thể mở cửa sổ video nổi." : failure.getMessage();
        }
        JSObject ret = new JSObject();
        ret.put("entered", entered);
        if (!entered) ret.put("error", error == null
            ? "Thiết bị hoặc phiên Android hiện tại không hỗ trợ PiP video." : error);
        call.resolve(ret);
    }

    /** Show the shared local Media3 video session in the existing cross-app Liquid Glass overlay. */
    @PluginMethod
    public void showNativeVideoOverlay(PluginCall call) {
        Context context = getContext();
        boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context);
        boolean shown = false;
        String error = null;
        if (granted) {
            shown = FloatingBubbleService.showVideoOverlay(context);
            if (!shown) error = "Không thể khởi chạy cửa sổ video nổi.";
        } else {
            error = "Chưa cấp quyền Hiển thị trên ứng dụng khác.";
        }
        JSObject ret = new JSObject();
        ret.put("shown", shown);
        ret.put("permissionRequired", !granted);
        if (error != null) ret.put("error", error);
        call.resolve(ret);
    }

    @PluginMethod
    public void setMediaFullscreenActive(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        FloatingBubbleService.setHiddenForMediaFullscreen(active);
        EmbeddedBrowserManager.getInstance().setUnifiedMediaFullscreenWindowState(getActivity(), active);
        JSObject ret = new JSObject(); ret.put("ok", true); ret.put("active", active); call.resolve(ret);
    }

    @PluginMethod
    public void setVideoKeepScreenOn(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        JSObject result = new JSObject();
        if (activity instanceof MainActivity) {
            ((MainActivity) activity).setVideoKeepScreenOn(enabled);
            result.put("ok", true);
            result.put("enabled", enabled);
        } else {
            result.put("ok", false);
            result.put("error", "MainActivity không khả dụng.");
        }
        call.resolve(result);
    }

    @PluginMethod
    public void getNativeVideoTracks(PluginCall call) {
        MediaController controller = nativeVideoSurfaceController;
        JSObject result = new JSObject();
        JSArray items = new JSArray();
        if (controller == null || nativeVideoSurfaceOwner != VIDEO_SURFACE_MEDIA3) {
            result.put("available", false);
            result.put("reason", "Nguồn hiện tại không chạy bằng Media3 native hoặc chưa có phiên Media3.");
            result.put("tracks", items);
            call.resolve(result);
            return;
        }
        try {
            int groupIndex = 0;
            for (Tracks.Group group : controller.getCurrentTracks().getGroups()) {
                int type = group.getType();
                for (int trackIndex = 0; trackIndex < group.length; trackIndex++) {
                    Format format = group.getTrackFormat(trackIndex);
                    JSObject item = new JSObject();
                    item.put("groupIndex", groupIndex);
                    item.put("trackIndex", trackIndex);
                    item.put("type", type);
                    item.put("typeLabel", type == C.TRACK_TYPE_AUDIO ? "audio"
                        : type == C.TRACK_TYPE_TEXT ? "text"
                        : type == C.TRACK_TYPE_VIDEO ? "video" : "other");
                    item.put("supported", group.isTrackSupported(trackIndex));
                    item.put("selected", group.isTrackSelected(trackIndex));
                    item.put("label", format.label == null ? "" : format.label);
                    item.put("language", format.language == null ? "" : format.language);
                    item.put("mimeType", format.sampleMimeType == null ? "" : format.sampleMimeType);
                    item.put("codecs", format.codecs == null ? "" : format.codecs);
                    item.put("width", format.width > 0 ? format.width : 0);
                    item.put("height", format.height > 0 ? format.height : 0);
                    item.put("frameRate", format.frameRate > 0 ? format.frameRate : 0);
                    item.put("bitrate", format.bitrate > 0 ? format.bitrate : 0);
                    item.put("channelCount", format.channelCount > 0 ? format.channelCount : 0);
                    items.put(item);
                }
                groupIndex++;
            }
            androidx.media3.common.VideoSize videoSize = controller.getVideoSize();
            result.put("available", true);
            result.put("tracks", items);
            result.put("videoWidth", videoSize.width);
            result.put("videoHeight", videoSize.height);
            result.put("pixelRatio", videoSize.pixelWidthHeightRatio);
            result.put("positionMs", Math.max(0L, controller.getCurrentPosition()));
            result.put("durationMs", controller.getDuration() > 0L ? controller.getDuration() : 0L);
            result.put("playing", controller.isPlaying());
            result.put("playbackSpeed", controller.getPlaybackParameters().speed);
        } catch (Throwable error) {
            result.put("available", false);
            result.put("tracks", items);
            result.put("error", error.getMessage() == null ? "Không đọc được track Media3." : error.getMessage());
        }
        call.resolve(result);
    }

    @PluginMethod
    public void setNativeVideoTrack(PluginCall call) {
        MediaController controller = nativeVideoSurfaceController;
        JSObject result = new JSObject();
        if (controller == null || nativeVideoSurfaceOwner != VIDEO_SURFACE_MEDIA3) {
            result.put("ok", false);
            result.put("error", "Nguồn hiện tại không có phiên Media3 native để đổi track.");
            call.resolve(result);
            return;
        }
        int type = call.getInt("trackType", C.TRACK_TYPE_TEXT);
        int groupIndex = call.getInt("groupIndex", -1);
        int trackIndex = call.getInt("trackIndex", -1);
        try {
            if (!controller.isCommandAvailable(Player.COMMAND_SET_TRACK_SELECTION_PARAMETERS)) {
                result.put("ok", false);
                result.put("error", "Phiên Media3 không cho phép đổi track.");
                call.resolve(result);
                return;
            }
            androidx.media3.common.TrackSelectionParameters.Builder builder =
                controller.getTrackSelectionParameters().buildUpon().clearOverridesOfType(type);
            if (type == C.TRACK_TYPE_TEXT && trackIndex == -1) {
                builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true);
            } else if (trackIndex >= 0) {
                List<Tracks.Group> groups = controller.getCurrentTracks().getGroups();
                if (groupIndex < 0 || groupIndex >= groups.size()) {
                    throw new IllegalArgumentException("Nhóm track không còn tồn tại.");
                }
                Tracks.Group group = groups.get(groupIndex);
                if (group.getType() != type || trackIndex >= group.length
                        || !group.isTrackSupported(trackIndex)) {
                    throw new IllegalArgumentException("Track không được nguồn hiện tại hỗ trợ.");
                }
                builder.setTrackTypeDisabled(type, false);
                builder.addOverride(new TrackSelectionOverride(
                    group.getMediaTrackGroup(), Collections.singletonList(trackIndex)));
            } else {
                builder.setTrackTypeDisabled(type, false);
            }
            controller.setTrackSelectionParameters(builder.build());
            result.put("ok", true);
        } catch (Throwable error) {
            result.put("ok", false);
            result.put("error", error.getMessage() == null ? "Không đổi được track." : error.getMessage());
        }
        call.resolve(result);
    }

    @PluginMethod
    public void captureNativeVideoFrame(PluginCall call) {
        Activity activity = getActivity();
        PlayerView playerView = nativeVideoSurfaceView;
        if (activity == null || playerView == null || nativeVideoSurfaceOwner != VIDEO_SURFACE_MEDIA3) {
            JSObject result = new JSObject();
            result.put("saved", false);
            result.put("error", "Chụp khung hình chỉ khả dụng khi video đang chạy bằng Media3 native.");
            call.resolve(result);
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                View surface = playerView.getVideoSurfaceView();
                if (!(surface instanceof TextureView)) {
                    JSObject result = new JSObject();
                    result.put("saved", false);
                    result.put("error", "Bề mặt video hiện tại không hỗ trợ chụp TextureView.");
                    call.resolve(result);
                    return;
                }
                Bitmap bitmap = ((TextureView) surface).getBitmap();
                if (bitmap == null || bitmap.getWidth() <= 0 || bitmap.getHeight() <= 0) {
                    if (bitmap != null) bitmap.recycle();
                    JSObject result = new JSObject();
                    result.put("saved", false);
                    result.put("error", "Khung hình chưa sẵn sàng để chụp.");
                    call.resolve(result);
                    return;
                }
                new Thread(() -> {
                    String fileName = "VL_VIDEO_" + new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US)
                        .format(new java.util.Date()) + ".png";
                    Uri savedUri = null;
                    String savedPath = null;
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            ContentValues values = new ContentValues();
                            values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
                            values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                            values.put(MediaStore.Images.Media.RELATIVE_PATH,
                                Environment.DIRECTORY_PICTURES + "/ViLuongBusiness");
                            values.put(MediaStore.Images.Media.IS_PENDING, 1);
                            savedUri = getContext().getContentResolver().insert(
                                MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                            if (savedUri == null) throw new IllegalStateException("Không tạo được ảnh trong thư viện.");
                            try (OutputStream output = getContext().getContentResolver().openOutputStream(savedUri)) {
                                if (output == null || !bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)) {
                                    throw new IllegalStateException("Không ghi được ảnh khung hình.");
                                }
                                output.flush();
                            }
                            ContentValues completed = new ContentValues();
                            completed.put(MediaStore.Images.Media.IS_PENDING, 0);
                            getContext().getContentResolver().update(savedUri, completed, null, null);
                        } else {
                            File folder = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_PICTURES),
                                "ViLuongBusiness");
                            if (!folder.exists() && !folder.mkdirs()) {
                                throw new IllegalStateException("Không tạo được thư mục lưu ảnh.");
                            }
                            File outputFile = new File(folder, fileName);
                            try (FileOutputStream output = new FileOutputStream(outputFile)) {
                                if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)) {
                                    throw new IllegalStateException("Không ghi được ảnh khung hình.");
                                }
                                output.flush();
                            }
                            savedPath = outputFile.getAbsolutePath();
                        }
                        JSObject result = new JSObject();
                        result.put("saved", true);
                        result.put("fileName", fileName);
                        if (savedUri != null) result.put("uri", savedUri.toString());
                        if (savedPath != null) result.put("path", savedPath);
                        call.resolve(result);
                    } catch (Throwable error) {
                        if (savedUri != null) {
                            try { getContext().getContentResolver().delete(savedUri, null, null); }
                            catch (Throwable ignored) {}
                        }
                        JSObject result = new JSObject();
                        result.put("saved", false);
                        result.put("error", error.getMessage() == null ? "Không lưu được ảnh khung hình." : error.getMessage());
                        call.resolve(result);
                    } finally {
                        bitmap.recycle();
                    }
                }, "VLVideoFrameCapture").start();
            } catch (Throwable error) {
                JSObject result = new JSObject();
                result.put("saved", false);
                result.put("error", error.getMessage() == null ? "Không chụp được khung hình video." : error.getMessage());
                call.resolve(result);
            }
        });
    }

    @PluginMethod
    public void setNativeVideoResizeMode(PluginCall call) {
        PlayerView surface = nativeVideoSurfaceView;
        String mode = call.getString("mode", "fit");
        JSObject result = new JSObject();
        if (surface == null || nativeVideoSurfaceOwner != VIDEO_SURFACE_MEDIA3) {
            result.put("ok", false);
            result.put("error", "Tùy chọn tỷ lệ native chỉ hỗ trợ nguồn Media3.");
            call.resolve(result);
            return;
        }
        int resizeMode;
        if ("fill".equals(mode)) {
            resizeMode = androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_ZOOM;
        } else if ("stretch".equals(mode)) {
            resizeMode = androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FILL;
        } else if ("fit".equals(mode) || "original".equals(mode)) {
            resizeMode = androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FIT;
        } else {
            result.put("ok", false);
            result.put("error", "Kiểu hiển thị không hợp lệ.");
            call.resolve(result);
            return;
        }
        try {
            surface.setResizeMode(resizeMode);
            result.put("ok", true);
            result.put("mode", mode);
        } catch (Throwable error) {
            result.put("ok", false);
            result.put("error", error.getMessage() == null ? "Không đổi được tỷ lệ Media3." : error.getMessage());
        }
        call.resolve(result);
    }

    @PluginMethod
    public void setNativeVideoSubtitleStyle(PluginCall call) {
        PlayerView surface = nativeVideoSurfaceView;
        JSObject result = new JSObject();
        if (surface == null || nativeVideoSurfaceOwner != VIDEO_SURFACE_MEDIA3
                || surface.getSubtitleView() == null) {
            result.put("ok", false);
            result.put("error", "Kiểu chữ phụ đề chỉ chỉnh được trên bề mặt Media3 native.");
            call.resolve(result);
            return;
        }
        try {
            int fontSize = Math.max(12, Math.min(42, call.getInt("fontSize", 22)));
            int foreground = Color.WHITE;
            int background = Color.TRANSPARENT;
            String textColor = call.getString("textColor", "white");
            String backgroundColor = call.getString("backgroundColor", "transparent");
            if ("yellow".equalsIgnoreCase(textColor)) foreground = Color.YELLOW;
            else if ("cyan".equalsIgnoreCase(textColor)) foreground = Color.CYAN;
            else if ("white".equalsIgnoreCase(textColor)) foreground = Color.WHITE;
            if ("black".equalsIgnoreCase(backgroundColor)) background = 0xB8000000;
            else if ("blue".equalsIgnoreCase(backgroundColor)) background = 0xB8203A70;
            else if ("transparent".equalsIgnoreCase(backgroundColor)) background = Color.TRANSPARENT;
            surface.getSubtitleView().setStyle(new androidx.media3.ui.CaptionStyleCompat(
                foreground, background, Color.TRANSPARENT,
                androidx.media3.ui.CaptionStyleCompat.EDGE_TYPE_OUTLINE,
                Color.BLACK, null));
            surface.getSubtitleView().setFractionalTextSize(fontSize / 400f);
            result.put("ok", true);
            result.put("fontSize", fontSize);
            result.put("textColor", textColor);
            result.put("backgroundColor", backgroundColor);
        } catch (Throwable error) {
            result.put("ok", false);
            result.put("error", error.getMessage() == null ? "Không đổi được kiểu phụ đề." : error.getMessage());
        }
        call.resolve(result);
    }

    @PluginMethod
    public void setNativeVideoDecoderMode(PluginCall call) {
        String mode = call.getString("mode", "auto");
        if (!"auto".equals(mode) && !"hardware".equals(mode) && !"software".equals(mode)) {
            call.reject("Chế độ giải mã video không hợp lệ.");
            return;
        }
        getContext().getSharedPreferences("vl_native_media3_settings", Context.MODE_PRIVATE)
            .edit().putString("video_decoder_mode", mode).apply();
        JSObject result = new JSObject();
        result.put("ok", true);
        result.put("mode", mode);
        result.put("appliesOnNextMedia3Session", true);
        call.resolve(result);
    }

    @PluginMethod
    public void getVideoScreenBrightness(PluginCall call) {
        Activity activity = getActivity();
        JSObject ret = new JSObject();
        if (activity instanceof MainActivity) {
            ret.put("ok", true);
            ret.put("value", ((MainActivity) activity).getVideoScreenBrightnessPercent());
        } else { ret.put("ok", false); ret.put("value", 100); }
        call.resolve(ret);
    }

    @PluginMethod
    public void setVideoOrientation(PluginCall call) {
        String mode = call.getString("mode", "auto");
        Activity activity = getActivity();
        JSObject ret = new JSObject();
        if (activity instanceof MainActivity) {
            ((MainActivity) activity).setVideoOrientationMode(mode, success -> {
                ret.put("ok", success);
                ret.put("mode", "landscape".equalsIgnoreCase(mode) ? "landscape" : "auto");
                if (!success) ret.put("error", "Android không xác nhận được hướng màn hình yêu cầu.");
                call.resolve(ret);
            });
            return;
        } else {
            ret.put("ok", false);
            ret.put("error", "MainActivity không khả dụng.");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void setVideoScreenBrightness(PluginCall call) {
        int value = call.getInt("value", -1);
        Activity activity = getActivity();
        JSObject ret = new JSObject();
        if (activity instanceof MainActivity) {
            if (value < 0) ((MainActivity) activity).restoreVideoScreenBrightness();
            else ((MainActivity) activity).setVideoScreenBrightnessPercent(value);
            ret.put("ok", true);
        } else { ret.put("ok", false); ret.put("error", "MainActivity không khả dụng."); }
        call.resolve(ret);
    }

    @PluginMethod
    public void setImmersiveVideoMode(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity instanceof MainActivity) {
            ((MainActivity) activity).setImmersiveVideoMode(enabled, success -> {
                JSObject ret = new JSObject();
                ret.put("ok", success);
                ret.put("enabled", enabled);
                if (!success) ret.put("error", "Android không hoàn tất được chế độ toàn màn hình.");
                call.resolve(ret);
            });
        } else {
            JSObject ret = new JSObject(); ret.put("ok", false); ret.put("error", "MainActivity không khả dụng."); call.resolve(ret);
        }
    }

    private String getBrowserStorageUid() {
        try {
            Class<?> authClass = Class.forName("com.google.firebase.auth.FirebaseAuth");
            Object auth = authClass.getMethod("getInstance").invoke(null);
            Object user = authClass.getMethod("getCurrentUser").invoke(auth);
            if (user != null) {
                String uid = (String) user.getClass().getMethod("getUid").invoke(user);
                if (uid != null && !uid.trim().isEmpty()) return uid.trim();
            }
        } catch (Throwable error) {
            Log.w(TAG, "Could not resolve Firebase UID for browser storage; using device-local scope.", error);
        }
        return "device_local";
    }

    private boolean isAllowedBrowserStateKey(String key) {
        return "history".equals(key) || "bookmarks".equals(key) || "tabs".equals(key)
            || "custom_sources".equals(key) || "settings".equals(key) || "downloads".equals(key)
            || "search_cache".equals(key) || "ai_commands".equals(key) || "visits".equals(key);
    }

    @PluginMethod
    public void getBrowserState(PluginCall call) {
        String key = call.getString("stateKey", "").trim();
        if (!isAllowedBrowserStateKey(key)) { call.reject("Loại dữ liệu trình duyệt không hợp lệ."); return; }
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            try {
                NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(getContext());
                NativeBrowserStateEntity row = database.browserStateDao().get(getBrowserStorageUid(), key);
                if (row == null) {
                    result.put("found", false);
                    result.put("payloadJson", "");
                    result.put("updatedAt", 0);
                } else {
                    String payload = row.payloadJson == null ? "" : row.payloadJson;
                    if (payload.isEmpty() && row.payloadIv != null && !row.payloadIv.isEmpty()
                        && row.payloadCiphertext != null && !row.payloadCiphertext.isEmpty()) {
                        payload = NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
                    } else if ((row.payloadIv == null || row.payloadIv.isEmpty())
                        != (row.payloadCiphertext == null || row.payloadCiphertext.isEmpty())) {
                        throw new IllegalStateException("Metadata mã hóa dữ liệu trình duyệt không đầy đủ; dữ liệu được giữ nguyên.");
                    }
                    result.put("found", !payload.isEmpty());
                    result.put("payloadJson", payload);
                    result.put("updatedAt", row.updatedAt);
                }
            } catch (Throwable error) {
                result.put("found", false);
                result.put("payloadJson", "");
                result.put("error", error.getMessage() == null ? "Không đọc được dữ liệu trình duyệt trong Room." : error.getMessage());
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void saveBrowserState(PluginCall call) {
        String key = call.getString("stateKey", "").trim();
        String payload = call.getString("payloadJson", "");
        if (!isAllowedBrowserStateKey(key)) { call.reject("Loại dữ liệu trình duyệt không hợp lệ."); return; }
        if (payload == null || payload.isEmpty() || payload.length() > 2 * 1024 * 1024) {
            call.reject("Dữ liệu trình duyệt trống hoặc vượt giới hạn 2 MB.");
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            try {
                NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(getContext());
                boolean allowKeyInitialization = !database.hasEncryptedPayloadRows();
                String[] encrypted = NativePayloadCipher.encryptForStore(payload, allowKeyInitialization);
                if (encrypted == null || encrypted.length != 2) throw new IllegalStateException("Không mã hóa được dữ liệu trình duyệt.");
                NativeBrowserStateEntity row = new NativeBrowserStateEntity();
                row.uid = getBrowserStorageUid();
                row.stateKey = key;
                row.payloadJson = "";
                row.payloadIv = encrypted[0];
                row.payloadCiphertext = encrypted[1];
                row.updatedAt = System.currentTimeMillis();
                database.browserStateDao().upsert(row);
                result.put("ok", true);
                result.put("updatedAt", row.updatedAt);
            } catch (Throwable error) {
                result.put("ok", false);
                result.put("error", error.getMessage() == null ? "Không lưu được dữ liệu trình duyệt vào Room." : error.getMessage());
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void deleteBrowserState(PluginCall call) {
        String key = call.getString("stateKey", "").trim();
        if (!isAllowedBrowserStateKey(key)) { call.reject("Loại dữ liệu trình duyệt không hợp lệ."); return; }
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            try {
                int deleted = NativeBusinessDatabase.getInstance(getContext())
                    .browserStateDao().delete(getBrowserStorageUid(), key);
                result.put("ok", true);
                result.put("deleted", deleted > 0);
            } catch (Throwable error) {
                result.put("ok", false);
                result.put("error", error.getMessage() == null ? "Không xóa được dữ liệu trình duyệt." : error.getMessage());
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void syncBrowserBookmarks(PluginCall call) {
        String bookmarksJson = call.getString("bookmarksJson", "[]");
        if (bookmarksJson == null || bookmarksJson.length() > 512 * 1024) {
            call.reject("Danh sách dấu trang vượt giới hạn lưu trữ.");
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            try {
                JSONArray incoming = new JSONArray(bookmarksJson);
                JSONArray safe = new JSONArray();
                java.util.HashSet<String> urls = new java.util.HashSet<>();
                for (int i = 0; i < incoming.length() && safe.length() < 100; i++) {
                    JSONObject item = incoming.optJSONObject(i);
                    if (item == null) continue;
                    String url = item.optString("url", "").trim();
                    if (!(url.startsWith("https://") || url.startsWith("http://")) || url.length() > 4096 || !urls.add(url)) continue;
                    JSONObject row = new JSONObject();
                    row.put("id", item.optString("id", "bookmark-" + i));
                    row.put("title", item.optString("title", ""));
                    row.put("url", url);
                    safe.put(row);
                }
                NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(getContext());
                String[] encrypted = NativePayloadCipher.encryptForStore(safe.toString(), !database.hasEncryptedPayloadRows());
                NativeBrowserStateEntity row = new NativeBrowserStateEntity();
                row.uid = getBrowserStorageUid(); row.stateKey = "bookmarks"; row.payloadJson = "";
                row.payloadIv = encrypted[0]; row.payloadCiphertext = encrypted[1]; row.updatedAt = System.currentTimeMillis();
                database.browserStateDao().upsert(row);
                result.put("ok", true); result.put("count", safe.length());
            } catch (Throwable error) {
                result.put("ok", false);
                result.put("error", error.getMessage() == null ? "Không đồng bộ được dấu trang native." : error.getMessage());
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void syncBrowserCustomSources(PluginCall call) {
        String sourcesJson = call.getString("sourcesJson", "[]");
        if (sourcesJson == null || sourcesJson.length() > 512 * 1024) {
            call.reject("Danh sách nguồn tìm kiếm vượt giới hạn lưu trữ.");
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            try {
                JSONArray incoming = new JSONArray(sourcesJson);
                JSONArray safe = new JSONArray();
                java.util.HashSet<String> ids = new java.util.HashSet<>();
                for (int i = 0; i < incoming.length() && safe.length() < 50; i++) {
                    JSONObject item = incoming.optJSONObject(i);
                    if (item == null) continue;
                    String id = item.optString("id", "").trim();
                    String name = item.optString("name", "").trim();
                    String domain = item.optString("domain", "").trim();
                    String template = item.optString("searchUrlTemplate", "").trim();
                    if (!id.startsWith("custom:") || id.length() > 100 || !ids.add(id)
                        || name.length() < 2 || name.length() > 80
                        || domain.isEmpty() || domain.length() > 255
                        || !(template.startsWith("https://") || template.startsWith("http://"))
                        || !template.contains("{query}") || template.length() > 4096) continue;
                    JSONObject row = new JSONObject();
                    row.put("id", id); row.put("name", name); row.put("domain", domain);
                    row.put("searchUrlTemplate", template);
                    if (item.has("packageName")) row.put("packageName", item.optString("packageName", ""));
                    row.put("enabled", item.optBoolean("enabled", true));
                    row.put("builtin", item.optBoolean("builtin", false));
                    safe.put(row);
                }
                NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(getContext());
                String[] encrypted = NativePayloadCipher.encryptForStore(safe.toString(), !database.hasEncryptedPayloadRows());
                NativeBrowserStateEntity row = new NativeBrowserStateEntity();
                row.uid = getBrowserStorageUid(); row.stateKey = "custom_sources"; row.payloadJson = "";
                row.payloadIv = encrypted[0]; row.payloadCiphertext = encrypted[1]; row.updatedAt = System.currentTimeMillis();
                database.browserStateDao().upsert(row);
                result.put("ok", true); result.put("count", safe.length());
            } catch (Throwable error) {
                result.put("ok", false);
                result.put("error", error.getMessage() == null ? "Không đồng bộ được nguồn tìm kiếm native." : error.getMessage());
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void syncBrowserTabs(PluginCall call) {
        String tabsJson = call.getString("tabsJson", "[]");
        String requestedActiveId = call.getString("activeTabId", "");
        if (tabsJson == null || tabsJson.length() > 1024 * 1024) {
            call.reject("Trạng thái các tab trình duyệt vượt giới hạn lưu trữ.");
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            try {
                JSONArray incoming = new JSONArray(tabsJson);
                JSONArray safeTabs = new JSONArray();
                java.util.HashSet<String> ids = new java.util.HashSet<>();
                for (int i = 0; i < incoming.length() && safeTabs.length() < 6; i++) {
                    JSONObject tab = incoming.optJSONObject(i);
                    if (tab == null) continue;
                    String id = tab.optString("id", "").trim();
                    if (id.isEmpty() || !ids.add(id)) continue;
                    if (!tab.has("navStack") || !(tab.opt("navStack") instanceof JSONArray)) continue;
                    tab.remove("loadingSearch");
                    tab.remove("searchError");
                    safeTabs.put(tab);
                }
                String activeId = requestedActiveId == null ? "" : requestedActiveId.trim();
                boolean activeFound = false;
                for (int i = 0; i < safeTabs.length(); i++) {
                    if (activeId.equals(safeTabs.getJSONObject(i).optString("id", ""))) { activeFound = true; break; }
                }
                if (!activeFound && safeTabs.length() > 0) activeId = safeTabs.getJSONObject(0).optString("id", "");
                JSONObject payload = new JSONObject();
                payload.put("activeTabId", activeId);
                payload.put("tabs", safeTabs);
                NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(getContext());
                String[] encrypted = NativePayloadCipher.encryptForStore(
                    payload.toString(), !database.hasEncryptedPayloadRows()
                );
                NativeBrowserStateEntity row = new NativeBrowserStateEntity();
                row.uid = getBrowserStorageUid();
                row.stateKey = "tabs";
                row.payloadJson = "";
                row.payloadIv = encrypted[0];
                row.payloadCiphertext = encrypted[1];
                row.updatedAt = System.currentTimeMillis();
                database.browserStateDao().upsert(row);
                result.put("ok", true);
                result.put("activeTabId", activeId);
                result.put("tabCount", safeTabs.length());
            } catch (Throwable error) {
                result.put("ok", false);
                result.put("error", error.getMessage() == null ? "Không đồng bộ được trạng thái tab native." : error.getMessage());
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void filterBrowserResults(PluginCall call) {
        String resultsJson = call.getString("resultsJson", "[]");
        String filtersJson = call.getString("filtersJson", "{}");
        if (resultsJson == null || resultsJson.length() > 1024 * 1024) {
            call.reject("Danh sách kết quả tìm kiếm vượt giới hạn xử lý.");
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            try {
                JSONArray input = new JSONArray(resultsJson);
                JSONObject filters = new JSONObject(filtersJson == null ? "{}" : filtersJson);
                JSONArray output = NativeBrowserSearchEngine.filterAndSort(input, filters);
                result.put("ok", true);
                result.put("resultsJson", output.toString());
                result.put("count", output.length());
            } catch (Throwable error) {
                result.put("ok", false);
                result.put("resultsJson", resultsJson);
                result.put("error", error.getMessage() == null ? "Không lọc được kết quả tìm kiếm native." : error.getMessage());
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void resolveAssistantBrowserCommand(PluginCall call) {
        String rawText = call.getString("rawText", "");
        boolean browserOpen = Boolean.TRUE.equals(call.getBoolean("browserOpen", false));
        String currentQuery = call.getString("currentQuery", "");
        String currentSource = call.getString("currentSource", "all");
        String customSourcesJson = call.getString("customSourcesJson", "[]");
        if (rawText == null || rawText.trim().isEmpty() || rawText.length() > 4000) {
            JSObject result = new JSObject();
            result.put("handled", false);
            result.put("actionJson", "");
            call.resolve(result);
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            JSObject result = new JSObject();
            try {
                JSONArray customSources = new JSONArray(customSourcesJson == null ? "[]" : customSourcesJson);
                JSONObject action = NativeBrowserCommandRouter.resolve(
                    rawText, browserOpen, currentQuery, currentSource, customSources
                );
                result.put("handled", action != null);
                result.put("actionJson", action == null ? "" : action.toString());
            } catch (Throwable error) {
                result.put("handled", false);
                result.put("actionJson", "");
                result.put("error", error.getMessage() == null ? "Không phân tích được lệnh trình duyệt native." : error.getMessage());
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void openEmbeddedBrowser(PluginCall call) {
        String url = call.getString("url", "");
        double x = call.getDouble("x", 0.0);
        double y = call.getDouble("y", 0.0);
        double width = call.getDouble("width", 0.0);
        double height = call.getDouble("height", 0.0);
        double pixelRatio = call.getDouble("pixelRatio", (double) getContext().getResources().getDisplayMetrics().density);
        boolean opened = EmbeddedBrowserManager.getInstance().open(getActivity(), url, x, y, width, height, pixelRatio);
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void setEmbeddedBrowserBounds(PluginCall call) {
        double x = call.getDouble("x", 0.0);
        double y = call.getDouble("y", 0.0);
        double width = call.getDouble("width", 0.0);
        double height = call.getDouble("height", 0.0);
        double pixelRatio = call.getDouble("pixelRatio", (double) getContext().getResources().getDisplayMetrics().density);
        boolean visible = Boolean.TRUE.equals(call.getBoolean("visible", true));
        EmbeddedBrowserManager.getInstance().setBounds(getActivity(), x, y, width, height, pixelRatio, visible);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setEmbeddedBrowserFullscreen(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        EmbeddedBrowserManager.getInstance().setBrowserFullscreenMode(enabled);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void goBackEmbeddedBrowser(PluginCall call) {
        boolean navigated = EmbeddedBrowserManager.getInstance().goBackSyncState();
        JSObject ret = new JSObject();
        ret.put("navigated", navigated);
        call.resolve(ret);
    }

    @PluginMethod
    public void goForwardEmbeddedBrowser(PluginCall call) {
        EmbeddedBrowserManager.getInstance().goForward();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    /**
     * Translate a bounded batch of page text outside the WebView renderer.
     * Running the request natively avoids website CSP connect-src and browser
     * CORS restrictions that can silently block translation fetch() calls.
     */
    static String translateWebTextToVietnamese(String source) {
        if (source == null || source.trim().isEmpty() || source.length() > 4500) return "";
        HttpURLConnection connection = null;
        BufferedReader reader = null;
        try {
            String endpoint = "https://translate.googleapis.com/translate_a/single"
                + "?client=gtx&sl=auto&tl=vi&dt=t&q="
                + URLEncoder.encode(source.trim(), "UTF-8");
            connection = (HttpURLConnection) new URL(endpoint).openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(7000);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36");
            int code = connection.getResponseCode();
            if (code < 200 || code >= 300) return "";
            reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8));
            StringBuilder body = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null && body.length() < 120000) body.append(line);
            JSONArray root = new JSONArray(body.toString());
            JSONArray segments = root.optJSONArray(0);
            if (segments == null) return "";
            StringBuilder translated = new StringBuilder();
            for (int i = 0; i < segments.length(); i++) {
                JSONArray segment = segments.optJSONArray(i);
                if (segment != null) translated.append(segment.optString(0, ""));
            }
            return translated.toString().trim();
        } catch (Exception ignored) {
            return "";
        } finally {
            if (reader != null) {
                try { reader.close(); } catch (Exception ignored) {}
            }
            if (connection != null) {
                try { connection.disconnect(); } catch (Exception ignored) {}
            }
        }
    }

    @PluginMethod
    public void translateWebTexts(PluginCall call) {
        final JSArray sourceTexts = call.getArray("texts");
        if (sourceTexts == null || sourceTexts.length() == 0) {
            JSObject empty = new JSObject();
            empty.put("ok", false);
            empty.put("translated", new JSArray());
            empty.put("translatedCount", 0);
            empty.put("error", "Không có nội dung cần dịch.");
            call.resolve(empty);
            return;
        }
        if (sourceTexts.length() > 20) {
            call.reject("Mỗi lượt dịch chỉ nhận tối đa 20 đoạn văn bản.");
            return;
        }
        BG_IO_EXECUTOR.execute(() -> {
            JSArray translated = new JSArray();
            int translatedCount = 0;
            for (int i = 0; i < sourceTexts.length(); i++) {
                String source = sourceTexts.optString(i, "");
                String value = translateWebTextToVietnamese(source);
                translated.put(value);
                if (!value.isEmpty()) translatedCount++;
            }
            JSObject ret = new JSObject();
            ret.put("ok", translatedCount > 0);
            ret.put("translated", translated);
            ret.put("translatedCount", translatedCount);
            if (translatedCount == 0) {
                ret.put("error", "Máy chủ dịch không trả về nội dung.");
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void translateEmbeddedBrowserPage(PluginCall call) {
        String expectedUrl = call.getString("url", "").trim();
        if (expectedUrl.isEmpty() || expectedUrl.length() > 4096) {
            call.reject("Địa chỉ trang cần dịch không hợp lệ.");
            return;
        }
        EmbeddedBrowserManager.getInstance().translateNativeShellPage(expectedUrl, message -> {
            JSObject result = new JSObject();
            String safeMessage = message == null ? "Không nhận được kết quả dịch trang." : message;
            result.put("ok", safeMessage.startsWith("Đã dịch "));
            result.put("message", safeMessage);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void restoreEmbeddedBrowserTranslation(PluginCall call) {
        String expectedUrl = call.getString("url", "").trim();
        EmbeddedBrowserManager.getInstance().restoreNativeShellPageTranslation(
            expectedUrl.isEmpty() ? null : expectedUrl,
            message -> {
                JSObject result = new JSObject();
                String safeMessage = message == null ? "Không có bản dịch cần khôi phục." : message;
                result.put("ok", safeMessage.equals("Đã khôi phục nội dung gốc.")
                    || safeMessage.equals("Không có bản dịch cần khôi phục."));
                result.put("message", safeMessage);
                call.resolve(result);
            }
        );
    }

    @PluginMethod
    public void cancelEmbeddedBrowserTranslation(PluginCall call) {
        EmbeddedBrowserManager.getInstance().cancelNativeShellPageTranslation();
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
    }

    @PluginMethod
    public void evaluateEmbeddedBrowserJavaScript(PluginCall call) {
        String script = call.getString("script", "");
        if (script == null || script.trim().isEmpty() || script.length() > 120000) {
            JSObject ret = new JSObject(); ret.put("ok", false); ret.put("value", ""); call.resolve(ret); return;
        }
        EmbeddedBrowserManager.getInstance().evaluatePageJavaScript(script, value -> {
            JSObject ret = new JSObject(); ret.put("ok", true); ret.put("value", value == null ? "" : value); call.resolve(ret);
        });
    }

    @PluginMethod
    public void getCurrentEmbeddedVideoUrl(PluginCall call) {
        EmbeddedBrowserManager.getInstance().getCurrentVideoUrl(url -> {
            JSObject ret = new JSObject();
            ret.put("url", url == null ? "" : url);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void setEmbeddedBrowserDesktopMode(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        EmbeddedBrowserManager.getInstance().setDesktopMode(enabled);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopEmbeddedBrowserLoading(PluginCall call) {
        EmbeddedBrowserManager.getInstance().stopLoading();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void reloadEmbeddedBrowser(PluginCall call) {
        EmbeddedBrowserManager.getInstance().reload();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void closeEmbeddedBrowser(PluginCall call) {
        EmbeddedBrowserManager.getInstance().close();
        JSObject ret = new JSObject();
        ret.put("closed", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void pauseEmbeddedBrowserMedia(PluginCall call) {
        EmbeddedBrowserManager.getInstance().pauseEmbeddedMedia();
        JSObject ret = new JSObject();
        ret.put("paused", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openOfficialAppOrWeb(PluginCall call) {
        String packageName = call.getString("packageName", "");
        String url = call.getString("url", "");
        boolean opened = EmbeddedBrowserManager.openOfficialAppOrWeb(getActivity(), packageName, url);
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncWeatherWidgetApiKey(PluginCall call) {
        String key = call.getString("apiKey", "").trim();
        try {
            WidgetSecretStore.save(getContext(), key);
            WeatherCalendarWidgetProvider.refreshWeather(getContext());
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception error) {
            Log.e("ViLuongBridge", "Could not persist the encrypted weather widget key.", error);
            call.reject("Không thể lưu khóa thời tiết an toàn cho widget.", error);
        }
    }

    @PluginMethod
    public void getWeatherWidgetStyle(PluginCall call) {
        int style = getContext().getSharedPreferences("vl_weather_calendar_widget", Context.MODE_PRIVATE).getInt("style", 0);
        int widgetCount = android.appwidget.AppWidgetManager.getInstance(getContext()).getAppWidgetIds(
                new android.content.ComponentName(getContext(), WeatherCalendarWidgetProvider.class)).length;
        JSObject ret = new JSObject(); ret.put("ok", true); ret.put("style", style); ret.put("widgetCount", widgetCount); call.resolve(ret);
    }

    @PluginMethod
    public void setWeatherWidgetStyle(PluginCall call) {
        int style = Math.max(0, Math.min(4, call.getInt("style", 0)));
        int widgetCount = WeatherCalendarWidgetProvider.setStyle(getContext(), style);
        JSObject ret = new JSObject(); ret.put("ok", true); ret.put("style", style); ret.put("widgetCount", widgetCount); call.resolve(ret);
    }

    @PluginMethod
    public void syncWeatherWidgetWeather(PluginCall call) {
        String city = call.getString("city", "");
        String condition = call.getString("condition", "");
        int temperature = call.getInt("tempC", Integer.MIN_VALUE);
        if (temperature == Integer.MIN_VALUE || city.trim().isEmpty() || condition.trim().isEmpty()) {
            JSObject ret = new JSObject(); ret.put("ok", false); ret.put("reason", "missing_weather_fields"); call.resolve(ret); return;
        }
        Integer high = call.getData().has("tempMaxC") && !call.getData().isNull("tempMaxC") ? call.getInt("tempMaxC") : null;
        Integer low = call.getData().has("tempMinC") && !call.getData().isNull("tempMinC") ? call.getInt("tempMinC") : null;
        int code = call.getInt("weatherCode", -1);
        WeatherCalendarWidgetProvider.syncWeatherFromApp(getContext(), city, condition, temperature, high, low, code);
        JSObject ret = new JSObject(); ret.put("ok", true); ret.put("synced", true); call.resolve(ret);
    }

    @PluginMethod
    public void setWeatherAlertSchedule(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        String locationLabel = call.getString("locationLabel", "");
        Double lat = call.getData().has("lat") && !call.getData().isNull("lat") ? call.getDouble("lat") : null;
        Double lon = call.getData().has("lon") && !call.getData().isNull("lon") ? call.getDouble("lon") : null;
        boolean scheduled = WeatherAlertReceiver.configure(getContext(), enabled, locationLabel, lat, lon);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("scheduled", scheduled);
        call.resolve(ret);
    }

    @PluginMethod
    public void setHourlyAnnouncementSchedule(PluginCall call) {
        org.json.JSONArray values = call.getData().optJSONArray("hours");
        java.util.TreeSet<Integer> selected = new java.util.TreeSet<>();
        if (values != null) {
            for (int i = 0; i < values.length(); i++) {
                int hour = values.optInt(i, -1);
                if (hour >= 0 && hour <= 23) selected.add(hour);
            }
        }
        int[] hours = new int[selected.size()];
        int index = 0;
        for (Integer hour : selected) hours[index++] = hour;
        boolean scheduled = HourlyAnnouncementReceiver.configure(getContext(), hours);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("scheduled", scheduled);
        ret.put("selectedCount", hours.length);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncWeatherWidgetReminder(PluginCall call) {
        String text = call.getString("text", "Nhắc việc & lịch giao");
        if (text == null || text.trim().isEmpty()) text = "Nhắc việc & lịch giao";
        if (text.length() > 90) text = text.substring(0, 87) + "…";
        getContext().getSharedPreferences("vl_weather_calendar_widget", Context.MODE_PRIVATE).edit().putString("reminder", text).apply();
        WeatherCalendarWidgetProvider.refreshAll(getContext());
        JSObject ret = new JSObject(); ret.put("ok", true); call.resolve(ret);
    }

    @PluginMethod
    public void setSystemBarAppearance(PluginCall call) {
        String statusBarColor = call.getString("statusBarColor", "#EDE9FE");
        String navigationBarColor = call.getString("navigationBarColor", "#F0F9FF");
        boolean darkIcons = Boolean.TRUE.equals(call.getBoolean("darkIcons", true));
        Activity act = getActivity();
        if (act instanceof MainActivity) {
            ((MainActivity) act).applySystemBarAppearance(
                statusBarColor,
                navigationBarColor,
                darkIcons,
                true
            );
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    /**
     * Reads HONOR Global Reach device eligibility data from the official KitProvider.
     *
     * This only performs the documented device-side UUID/business-switch query.
     * It does NOT publish a capsule: scenario registration and the event payload
     * must come from the authorized HONOR developer documentation for this app.
     */
    @PluginMethod
    public void queryHonorGlobalReachDevice(PluginCall call) {
        final Context appContext = getContext().getApplicationContext();
        BG_IO_EXECUTOR.execute(() -> {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("provider", "content://com.hihonor.brain.kitservice.provider.KitProvider");

            try {
                Uri providerUri = Uri.parse(
                    "content://com.hihonor.brain.kitservice.provider.KitProvider"
                );
                Bundle params = new Bundle();
                ArrayList<String> queryParams = new ArrayList<>(1);
                queryParams.add("uuid");
                params.putStringArrayList("queryParamList", queryParams);

                ContentResolver resolver = appContext.getContentResolver();
                Bundle result = resolver.call(
                    providerUri,
                    "queryBusinessData",
                    "globalReach",
                    params
                );

                if (result == null || result.isEmpty()) {
                    ret.put("reason", "empty_provider_response");
                    call.resolve(ret);
                    return;
                }

                boolean enabled = result.getBoolean("result", false);
                ret.put("businessEnabled", enabled);

                if (!enabled) {
                    ret.put("reason", "honor_global_reach_disabled_or_not_authorized");
                    call.resolve(ret);
                    return;
                }

                String uuid = result.getString("uuid");
                if (uuid == null || uuid.trim().isEmpty()) {
                    ret.put("reason", "uuid_missing");
                    call.resolve(ret);
                    return;
                }

                ret.put("ok", true);
                ret.put("uuid", uuid.trim());

                Object expiry = result.get("expireTime");
                if (expiry != null) {
                    ret.put("expireTime", String.valueOf(expiry));
                }
                ret.put("reason", "device_query_success_scenario_required");
                call.resolve(ret);
            } catch (SecurityException error) {
                ret.put("reason", "kit_service_access_denied");
                ret.put("detail", error.getMessage() != null ? error.getMessage() : "");
                call.resolve(ret);
            } catch (Throwable error) {
                ret.put("reason", "kit_provider_query_failed");
                ret.put("detail", error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName());
                call.resolve(ret);
            }
        });
    }
}