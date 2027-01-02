
package com.viluong.ai.business;

import android.Manifest;
import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.speech.SpeechRecognizer;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.AccelerateInterpolator;
import android.view.animation.LinearInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import com.google.common.util.concurrent.ListenableFuture;

import java.text.Normalizer;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Dedicated Liquid Glass 3D Floating Assistant Overlay Service.
 *
 * Key guarantees:
 * 1. Strictly checks Settings.canDrawOverlays(context) before adding TYPE_APPLICATION_OVERLAY.
 *    If permission is missing or denied, falls back safely to a tap-to-open notification without crashing.
 * 2. Connected directly to real assistant states (IDLE, LISTENING, THINKING, SPEAKING, ERROR) and
 *    real microphone RMS amplitude from AudioCoordinator's single shared SpeechRecognizer.
 * 3. Every wake session gets a unique monotonic sessionId (AtomicLong). Per-session silence timeout
 *    (default 7,000 ms, configurable 4,000-15,000 ms), active-speech cap (18s), processing watchdog
 *    (22s), and exit animations are strictly gated by sessionId so stale callbacks NEVER hang or dismiss a new session.
 * 4. Smoothly remembers user-dragged (x, y) coordinates in SharedPreferences and clamps to screen bounds.
 * 5. Handles WebView-dead/backgrounded delivery cleanly with ACK verification, basic offline time/date
 *    fallback, Activity launch when allowed, and honest native TTS status if Android suspended the WebView.
 */
public class FloatingBubbleService extends Service {

    private static final String TAG = "FloatingBubbleService";
    private static final String PREFS_NAME = "vl_floating_bubble_prefs";
    private static final String KEY_POS_X = "bubble_pos_x";
    private static final String KEY_POS_Y = "bubble_pos_y";
    private static final String KEY_HONOR_CAPSULE_POSITION_MIGRATED = "honor_capsule_position_migrated";
    private static final float PILL_OFFSET_DP = 6f;
    private static final float PILL_HEIGHT_DP = 34f;
    private static final int PILL_BUBBLE_GAP_DP = 8;
    private static final String WAKE_ALERT_CHANNEL_ID = "viluong_ai_wake_alert";
    private static final int WAKE_ALERT_NOTIFICATION_ID = 1009;

    public static final long DEFAULT_SILENCE_TIMEOUT_MS = 7000L;
    private static final long MIN_SILENCE_TIMEOUT_MS = 4000L;
    private static final long MAX_SILENCE_TIMEOUT_MS = 15000L;
    private static final long ACTIVE_SPEECH_MAX_MS = 18000L;
    private static final long BRIDGE_ACK_TIMEOUT_MS = 2200L;
    private static final long BRIDGE_COLD_BOOT_WAIT_MS = 2400L;
    private static final long PROCESSING_WATCHDOG_MS = 22000L;
    private static final long SPEAKING_WATCHDOG_MS = 32000L;
    private static final long ERROR_DISPLAY_MS = 2500L;
    // 6s wake-recorder hand-off + 30s notification-TTS gate + scheduling margin.
    private static final long MIC_ACQUIRE_TIMEOUT_MS = 40000L;
    private static final long POST_SPEECH_LINGER_MS = 1400L;
    private static final long WAKE_RESUME_COOLDOWN_MS = 450L;

    public static final String ACTION_START_WAKE_SESSION =
        "com.viluong.ai.business.BUBBLE_START_WAKE";
    public static final String ACTION_UPDATE_STATE =
        "com.viluong.ai.business.BUBBLE_UPDATE_STATE";
    public static final String ACTION_DISMISS =
        "com.viluong.ai.business.BUBBLE_DISMISS";
    public static final String ACTION_SHOW_MACHINE_PAYMENT_ALERT =
        "com.viluong.ai.business.BUBBLE_SHOW_MACHINE_PAYMENT_ALERT";
    public static final String ACTION_SHOW_VIDEO_OVERLAY =
        "com.viluong.ai.business.BUBBLE_SHOW_VIDEO_OVERLAY";
    public static final String ACTION_HIDE_VIDEO_OVERLAY =
        "com.viluong.ai.business.BUBBLE_HIDE_VIDEO_OVERLAY";

    private static final String EXTRA_PAYMENT_NOTIFICATION_ID = "payment_notification_id";
    private static final String EXTRA_PAYMENT_PROFILE_ID = "payment_profile_id";
    private static final String EXTRA_PAYMENT_PACKAGE = "payment_package";
    private static final String EXTRA_PAYMENT_APP = "payment_app";
    private static final String EXTRA_PAYMENT_SENDER = "payment_sender";
    private static final String EXTRA_PAYMENT_MESSAGE = "payment_message";
    private static final String EXTRA_PAYMENT_IS_BANK = "payment_is_bank";

    public static final String EXTRA_SESSION_ID = "bubble_session_id";
    public static final String EXTRA_REMAINDER = "bubble_remainder";
    public static final String EXTRA_IS_LOCKED = "bubble_is_locked";
    public static final String EXTRA_TRIGGER = "bubble_trigger";
    public static final String EXTRA_STATE = "bubble_state";
    public static final String EXTRA_TEXT = "bubble_text";
    public static final String EXTRA_START_LISTENING = "bubble_start_listening";

    public enum BubbleState {
        IDLE,
        LISTENING,
        THINKING,
        SPEAKING,
        ERROR
    }

    private static volatile FloatingBubbleService activeService;
    private static final ExecutorService ACTION_EXECUTOR =
        Executors.newSingleThreadExecutor();
    private static final AtomicLong sessionCounter = new AtomicLong(0L);

    private static volatile long currentSessionId = 0L;
    private static volatile BubbleState currentState = BubbleState.IDLE;
    private static volatile String currentCaption = "";
    private static volatile boolean overlayAttached = false;
    private static volatile boolean hiddenForMediaFullscreen = false;
    private static volatile boolean sessionAcknowledgedByJs = false;
    private static volatile boolean nativeOwnedSpeechForSession = false;
    private static volatile boolean videoOverlayRequested = false;

    private Handler mainHandler;
    private WindowManager windowManager;
    private WindowManager.LayoutParams layoutParams;
    private LinearLayout rootLayout;
    private LiquidGlassBubbleView orbView;
    private TextView captionView;
    private boolean expandedForLockedSession = false;

    private TextView trashDropTarget;
    private boolean trashDropTargetAttached = false;
    private ValueAnimator hideAnimator;

    // Payment prompts share this service's existing overlay and WindowManager root.
    private LinearLayout paymentAlertPanel;
    private boolean paymentAlertExpanded = false;
    private String activePaymentNotificationId = "";
    private String activePaymentProfileId = "0";
    private String activePaymentPackage = "";
    private String activePaymentApp = "";
    private String activePaymentSender = "";
    private String activePaymentMessage = "";
    private boolean activePaymentIsBank = false;
    private int paymentSavedRootOrientation = LinearLayout.HORIZONTAL;
    private int paymentSavedRootVisibility = View.VISIBLE;
    private int paymentSavedRootPaddingLeft;
    private int paymentSavedRootPaddingTop;
    private int paymentSavedRootPaddingRight;
    private int paymentSavedRootPaddingBottom;
    private int paymentSavedWindowWidth;
    private int paymentSavedWindowHeight;
    private int paymentSavedWindowGravity;
    private int paymentSavedWindowX;
    private int paymentSavedWindowY;
    private int[] paymentSavedChildVisibility = new int[0];

    // Floating video reuses the existing MediaSession; it never creates another ExoPlayer.
    private FrameLayout videoOverlayRoot;
    private PlayerView videoOverlayPlayerView;
    private LinearLayout videoOverlayPanel;
    private TextView videoOverlayPlayButton;
    private SeekBar videoOverlaySeekBar;
    private View videoOverlayResizeHandle;
    private View videoOverlayVideoSurface;
    private TextView videoOverlayTrashTarget;
    private boolean videoOverlayTrashTargetAttached = false;
    private WindowManager.LayoutParams videoOverlayLayoutParams;
    private MediaController videoOverlayController;
    private ListenableFuture<MediaController> videoOverlayControllerFuture;
    private boolean videoOverlayScrubbing = false;
    private final Player.Listener videoOverlayPlayerListener = new Player.Listener() {
        @Override public void onIsPlayingChanged(boolean isPlaying) {
            if (videoOverlayPlayButton != null) videoOverlayPlayButton.setText(isPlaying ? "Ⅱ" : "▶");
        }
        @Override public void onPlaybackStateChanged(int state) { updateVideoOverlayProgressOnMain(); }
        @Override public void onEvents(Player player, Player.Events events) { updateVideoOverlayProgressOnMain(); }
    };
    private final Runnable videoOverlayProgressTicker = new Runnable() {
        @Override public void run() {
            if (videoOverlayRoot == null) return;
            updateVideoOverlayProgressOnMain();
            mainHandler.postDelayed(this, 700L);
        }
    };

    private Runnable silenceTimeoutRunnable;
    private Runnable processingWatchdogRunnable;
    private Runnable bridgeAckTimeoutRunnable;
    private Runnable autoDismissRunnable;
    private Runnable resumeWakeRunnable;

    private volatile boolean speechDetectedInSession = false;
    private volatile boolean commandRecognitionReadyForSession = false;
    private volatile boolean currentSessionLocked = false;
    private volatile String currentTriggerSource = "wake_word";

    // -------------------------------------------------------------------------
    // Public Static Control API
    // -------------------------------------------------------------------------

    public static boolean isSessionActive() {
        BubbleState st = currentState;

        return currentSessionId > 0L && (
            st == BubbleState.LISTENING
                || st == BubbleState.THINKING
                || st == BubbleState.SPEAKING
        );
    }

    public static boolean isOverlayVisible() {
        return overlayAttached && activeService != null;
    }

    public static boolean isVideoOverlayVisible() {
        FloatingBubbleService service = activeService;
        return videoOverlayRequested || (service != null && service.videoOverlayRoot != null);
    }

    /** Show the compact video window using the one existing Media3 session. */
    public static boolean showVideoOverlay(Context context) {
        if (context == null || !canDrawOverlaySafely(context)) return false;
        videoOverlayRequested = true;
        Context app = context.getApplicationContext();
        FloatingBubbleService service = activeService;
        if (service != null && service.mainHandler != null) {
            service.mainHandler.post(service::showVideoOverlayOnMain);
            return true;
        }
        try {
            Intent intent = new Intent(app, FloatingBubbleService.class);
            intent.setAction(ACTION_SHOW_VIDEO_OVERLAY);
            app.startService(intent);
            return true;
        } catch (Throwable error) {
            videoOverlayRequested = false;
            Log.e(TAG, "Could not start existing overlay service for floating video", error);
            return false;
        }
    }

    public static void hideVideoOverlay() {
        FloatingBubbleService service = activeService;
        if (service != null && service.mainHandler != null) {
            service.mainHandler.post(service::removeVideoOverlayOnMain);
        }
    }

    /** Hide the assistant bubble while the in-app media player owns fullscreen. */
    public static void setHiddenForMediaFullscreen(boolean hidden) {
        hiddenForMediaFullscreen = hidden;
        FloatingBubbleService service = activeService;
        if (service == null || service.mainHandler == null) return;
        service.mainHandler.post(() -> {
            try {
                if (service.rootLayout != null) {
                    service.rootLayout.setVisibility(hidden ? View.INVISIBLE : View.VISIBLE);
                }
                // A hidden translucent overlay must not keep invalidating its custom
                // Canvas while video fullscreen is rendering underneath it.
                if (service.orbView != null) {
                    if (hidden) service.orbView.stopAnimationLoop();
                    else if (service.rootLayout != null
                        && service.rootLayout.getVisibility() == View.VISIBLE) {
                        service.orbView.startAnimationLoop();
                    }
                }
                if (service.trashDropTarget != null) {
                    service.trashDropTarget.setVisibility(hidden ? View.INVISIBLE : View.VISIBLE);
                }
            } catch (Throwable ignored) {
            }
        });
    }

    public static long getCurrentSessionId() {
        return currentSessionId;
    }

    public static BubbleState getCurrentState() {
        return currentState;
    }

    public static String getCurrentCaption() {
        return currentCaption != null ? currentCaption : "";
    }

    public static long clampSilenceTimeout(long ms) {
        if (ms <= 0L) {
            return DEFAULT_SILENCE_TIMEOUT_MS;
        }

        return Math.max(
            MIN_SILENCE_TIMEOUT_MS,
            Math.min(MAX_SILENCE_TIMEOUT_MS, ms)
        );
    }

    public static boolean isServiceActive() {
        return activeService != null && activeService.mainHandler != null;
    }

    /** Use the existing assistant overlay for machine deposit/payment prompts. */
    public static boolean showMachinePaymentAlert(
            Context context, String notificationId, String profileId,
            String packageName, String appName, String sender, String message,
            boolean bankSource
    ) {
        if (context == null || !canDrawOverlaySafely(context)) return false;
        Context appContext = context.getApplicationContext();
        Intent intent = new Intent(appContext, FloatingBubbleService.class);
        intent.setAction(ACTION_SHOW_MACHINE_PAYMENT_ALERT);
        intent.putExtra(EXTRA_PAYMENT_NOTIFICATION_ID, notificationId == null ? "" : notificationId);
        intent.putExtra(EXTRA_PAYMENT_PROFILE_ID, profileId == null ? "0" : profileId);
        intent.putExtra(EXTRA_PAYMENT_PACKAGE, packageName == null ? "" : packageName);
        intent.putExtra(EXTRA_PAYMENT_APP, appName == null ? "" : appName);
        intent.putExtra(EXTRA_PAYMENT_SENDER, sender == null ? "" : sender);
        intent.putExtra(EXTRA_PAYMENT_MESSAGE, message == null ? "" : message);
        intent.putExtra(EXTRA_PAYMENT_IS_BANK, bankSource);

        FloatingBubbleService service = activeService;
        if (service != null && service.mainHandler != null) {
            service.mainHandler.post(() -> service.showMachinePaymentAlertOnMain(
                    intent.getStringExtra(EXTRA_PAYMENT_NOTIFICATION_ID),
                    intent.getStringExtra(EXTRA_PAYMENT_PROFILE_ID),
                    intent.getStringExtra(EXTRA_PAYMENT_PACKAGE),
                    intent.getStringExtra(EXTRA_PAYMENT_APP),
                    intent.getStringExtra(EXTRA_PAYMENT_SENDER),
                    intent.getStringExtra(EXTRA_PAYMENT_MESSAGE),
                    intent.getBooleanExtra(EXTRA_PAYMENT_IS_BANK, false)
            ));
            return true;
        }
        try {
            appContext.startService(intent);
            return true;
        } catch (Throwable error) {
            Log.e(TAG, "Could not start existing FloatingBubbleService for payment prompt", error);
            return false;
        }
    }

    public static boolean canDrawOverlaySafely(Context context) {
        if (context == null) {
            return false;
        }

        try {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                || Settings.canDrawOverlays(context);
        } catch (Exception ignored) {
            return false;
        }
    }

    public static long startWakeSession(
        Context context,
        String remainder,
        boolean isLocked,
        String triggerSource
    ) {
        if (context == null) {
            return 0L;
        }

        final long sessionId = sessionCounter.incrementAndGet();
        final String cleanRem = remainder != null ? remainder.trim() : "";

        final String cleanTrigger =
            (triggerSource != null && !triggerSource.trim().isEmpty())
                ? triggerSource.trim()
                : "wake_word";

        FloatingBubbleService svc = activeService;

        if (svc != null && svc.mainHandler != null) {
            svc.mainHandler.post(() ->
                svc.beginWakeSessionOnMain(
                    sessionId,
                    cleanRem,
                    isLocked,
                    cleanTrigger,
                    true
                )
            );

            return sessionId;
        }

        try {
            Intent intent = new Intent(
                context.getApplicationContext(),
                FloatingBubbleService.class
            );

            intent.setAction(ACTION_START_WAKE_SESSION);
            intent.putExtra(EXTRA_SESSION_ID, sessionId);
            intent.putExtra(EXTRA_REMAINDER, cleanRem);
            intent.putExtra(EXTRA_IS_LOCKED, isLocked);
            intent.putExtra(EXTRA_TRIGGER, cleanTrigger);
            intent.putExtra(EXTRA_START_LISTENING, true);

            context.getApplicationContext().startService(intent);

        } catch (Exception e) {
            Log.w(
                TAG,
                "Unable to start FloatingBubbleService from background: "
                    + e.getMessage()
            );

            postWakeTapNotification(
                context,
                cleanRem,
                "Chạm để nói lệnh với Trợ lý Vĩ Lương"
            );

            AiForegroundService.syncWakePauseFromSavedState();
        }

        return sessionId;
    }

    public static void acknowledgeJsCommand(long sessionId) {
        if (sessionId <= 0L || sessionId != currentSessionId) {
            return;
        }

        sessionAcknowledgedByJs = true;

        FloatingBubbleService svc = activeService;

        if (svc != null && svc.mainHandler != null) {
            svc.mainHandler.post(() -> {
                if (
                    currentSessionId == sessionId
                        && svc.bridgeAckTimeoutRunnable != null
                ) {
                    svc.mainHandler.removeCallbacks(
                        svc.bridgeAckTimeoutRunnable
                    );

                    svc.bridgeAckTimeoutRunnable = null;
                }
            });
        }
    }

    public static void updateStateFromJs(
        long sessionId,
        String stateName,
        String text
    ) {
        FloatingBubbleService svc = activeService;

        if (svc == null || svc.mainHandler == null) {
            return;
        }

        svc.mainHandler.post(() -> {
            long activeId = currentSessionId;

            if (activeId <= 0L) {
                return;
            }

            if (sessionId > 0L && sessionId != activeId) {
                return;
            }

            BubbleState parsed = parseState(stateName);
            String caption = text != null ? text.trim() : "";

            if (parsed == BubbleState.IDLE) {
                svc.scheduleAutoDismissOnMain(
                    activeId,
                    POST_SPEECH_LINGER_MS
                );
                return;
            }

            if (parsed == BubbleState.THINKING) {
                sessionAcknowledgedByJs = true;
                svc.cancelBridgeAckTimerOnMain();
                svc.cancelAutoDismissOnMain();

                svc.applyVisualStateOnMain(
                    BubbleState.THINKING,
                    caption.isEmpty()
                        ? "Đang xử lý..."
                        : truncateCaption(caption)
                );

                svc.armProcessingWatchdogOnMain(
                    activeId,
                    PROCESSING_WATCHDOG_MS
                );

                return;
            }

            if (parsed == BubbleState.SPEAKING) {
                sessionAcknowledgedByJs = true;
                svc.cancelBridgeAckTimerOnMain();
                svc.cancelAutoDismissOnMain();

                svc.applyVisualStateOnMain(
                    BubbleState.SPEAKING,
                    caption.isEmpty()
                        ? "Đang trả lời..."
                        : truncateCaption(caption)
                );

                svc.armProcessingWatchdogOnMain(
                    activeId,
                    SPEAKING_WATCHDOG_MS
                );

                return;
            }

            if (parsed == BubbleState.LISTENING) {
                svc.beginWakeSessionOnMain(
                    activeId,
                    "",
                    svc.currentSessionLocked,
                    "continue",
                    true
                );
                return;
            }

            if (parsed == BubbleState.ERROR) {
                svc.cancelAllSessionTimersOnMain();

                svc.applyVisualStateOnMain(
                    BubbleState.ERROR,
                    caption.isEmpty()
                        ? "Không thể xử lý lúc này"
                        : truncateCaption(caption)
                );

                svc.scheduleAutoDismissOnMain(
                    activeId,
                    ERROR_DISPLAY_MS
                );
            }
        });
    }

    public static void onNativeAssistantTtsStateChanged(
        boolean speaking,
        String textSnippet
    ) {
        FloatingBubbleService svc = activeService;

        if (svc == null || svc.mainHandler == null) {
            return;
        }

        svc.mainHandler.post(() -> {
            long activeId = currentSessionId;

            if (activeId <= 0L || !overlayAttached) {
                return;
            }

            if (speaking) {
                if (
                    currentState == BubbleState.THINKING
                        || currentState == BubbleState.SPEAKING
                ) {
                    svc.cancelAutoDismissOnMain();

                    String label =
                        (textSnippet != null && !textSnippet.trim().isEmpty())
                            ? truncateCaption(textSnippet.trim())
                            : "Đang trả lời...";

                    svc.applyVisualStateOnMain(
                        BubbleState.SPEAKING,
                        label
                    );

                    svc.armProcessingWatchdogOnMain(
                        activeId,
                        SPEAKING_WATCHDOG_MS
                    );
                }
            } else {
                if (
                    currentState == BubbleState.SPEAKING
                        && !nativeOwnedSpeechForSession
                ) {
                    svc.scheduleAutoDismissOnMain(
                        activeId,
                        POST_SPEECH_LINGER_MS
                    );
                }
            }
        });
    }

    public static void dismissSession(Context context, long sessionId) {
        FloatingBubbleService svc = activeService;

        if (svc != null && svc.mainHandler != null) {
            svc.mainHandler.post(() ->
                svc.finishAndHideSessionOnMain(sessionId, true)
            );
            return;
        }

        currentSessionId = 0L;
        currentState = BubbleState.IDLE;
        currentCaption = "";
        overlayAttached = false;

        AiForegroundService.syncWakePauseFromSavedState();

        if (context != null) {
            try {
                context.getApplicationContext().stopService(
                    new Intent(
                        context.getApplicationContext(),
                        FloatingBubbleService.class
                    )
                );
            } catch (Exception ignored) {
            }
        }
    }

    private static BubbleState parseState(String raw) {
        if (raw == null) {
            return BubbleState.IDLE;
        }

        String lower = raw.trim().toLowerCase(Locale.ROOT);

        if ("listening".equals(lower)) {
            return BubbleState.LISTENING;
        }

        if ("thinking".equals(lower) || "processing".equals(lower)) {
            return BubbleState.THINKING;
        }

        if ("speaking".equals(lower) || "replying".equals(lower)) {
            return BubbleState.SPEAKING;
        }

        if ("error".equals(lower)) {
            return BubbleState.ERROR;
        }

        return BubbleState.IDLE;
    }

    private static String truncateCaption(String text) {
        if (text == null) {
            return "";
        }

        String clean = text.replaceAll("\\s+", " ").trim();

        return clean.length() > 78
            ? clean.substring(0, 75) + "..."
            : clean;
    }

    // -------------------------------------------------------------------------
    // Service Lifecycle
    // -------------------------------------------------------------------------

    @Override
    public void onCreate() {
        super.onCreate();

        // Android services are process-singletons, but a stale instance can briefly
        // survive a restart. Detach its WindowManager view before claiming ownership.
        FloatingBubbleService previous = activeService;
        if (previous != null && previous != this) {
            try {
                previous.removeOverlayImmediatelyOnMain();
                previous.cancelAllSessionTimersOnMain();
                previous.cancelResumeWakeTimerOnMain();
            } catch (Throwable error) {
                Log.w(TAG, "Could not clear stale assistant overlay owner", error);
            }
        }
        activeService = this;
        mainHandler = new Handler(Looper.getMainLooper());

        try {
            windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        } catch (Exception ignored) {
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        activeService = this;

        if (intent == null) {
            return START_NOT_STICKY;
        }

        String action = intent.getAction();

        if (ACTION_START_WAKE_SESSION.equals(action)) {
            long sid = intent.getLongExtra(EXTRA_SESSION_ID, 0L);

            if (sid <= 0L) {
                sid = sessionCounter.incrementAndGet();
            }

            final long finalSid = sid;
            final String remainder = intent.getStringExtra(EXTRA_REMAINDER);
            final boolean isLocked = intent.getBooleanExtra(
                EXTRA_IS_LOCKED,
                false
            );
            final String trigger = intent.getStringExtra(EXTRA_TRIGGER);
            final boolean startListening = intent.getBooleanExtra(
                EXTRA_START_LISTENING,
                true
            );

            mainHandler.post(() ->
                beginWakeSessionOnMain(
                    finalSid,
                    remainder != null ? remainder.trim() : "",
                    isLocked,
                    trigger != null ? trigger : "wake_word",
                    startListening
                )
            );

        } else if (ACTION_SHOW_MACHINE_PAYMENT_ALERT.equals(action)) {
            final String notificationId = intent.getStringExtra(EXTRA_PAYMENT_NOTIFICATION_ID);
            final String profileId = intent.getStringExtra(EXTRA_PAYMENT_PROFILE_ID);
            final String packageName = intent.getStringExtra(EXTRA_PAYMENT_PACKAGE);
            final String appName = intent.getStringExtra(EXTRA_PAYMENT_APP);
            final String sender = intent.getStringExtra(EXTRA_PAYMENT_SENDER);
            final String message = intent.getStringExtra(EXTRA_PAYMENT_MESSAGE);
            final boolean bankSource = intent.getBooleanExtra(EXTRA_PAYMENT_IS_BANK, false);
            mainHandler.post(() -> showMachinePaymentAlertOnMain(
                    notificationId, profileId, packageName, appName, sender, message, bankSource
            ));

        } else if (ACTION_SHOW_VIDEO_OVERLAY.equals(action)) {
            mainHandler.post(this::showVideoOverlayOnMain);

        } else if (ACTION_HIDE_VIDEO_OVERLAY.equals(action)) {
            mainHandler.post(this::removeVideoOverlayOnMain);

        } else if (ACTION_UPDATE_STATE.equals(action)) {
            long sid = intent.getLongExtra(EXTRA_SESSION_ID, 0L);
            String st = intent.getStringExtra(EXTRA_STATE);
            String txt = intent.getStringExtra(EXTRA_TEXT);

            updateStateFromJs(sid, st, txt);

        } else if (ACTION_DISMISS.equals(action)) {
            long sid = intent.getLongExtra(EXTRA_SESSION_ID, 0L);

            mainHandler.post(() ->
                finishAndHideSessionOnMain(sid, true)
            );
        }

        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        // A superseded instance must never clear the active owner's session,
        // microphone or overlay flags during a rapid service restart.
        if (activeService == this) {
            removeVideoOverlayOnMain();
            cancelAllSessionTimersOnMain();
            cancelResumeWakeTimerOnMain();

            AudioCoordinator.getInstance(this)
                .stopBackgroundCommandRecognition();

            removeOverlayImmediatelyOnMain();

            currentSessionId = 0L;
            currentState = BubbleState.IDLE;
            currentCaption = "";
            overlayAttached = false;
            activeService = null;

            AiForegroundService.syncWakePauseFromSavedState();
        } else {
            // The new owner already detached this instance's view in onCreate().
            if (orbView != null) {
                orbView.stopAnimationLoop();
            }
        }

        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // -------------------------------------------------------------------------
    // Core Wake Session State Machine (Main Thread Only)
    // -------------------------------------------------------------------------

    private void beginWakeSessionOnMain(
        long sessionId,
        String remainder,
        boolean isLocked,
        String triggerSource,
        boolean startListening
    ) {
        if (sessionId < currentSessionId) {
            return;
        }

        cancelAllSessionTimersOnMain();
        cancelResumeWakeTimerOnMain();

        if (hideAnimator != null) {
            hideAnimator.cancel();
            hideAnimator = null;
        }

        currentSessionId = sessionId;
        currentSessionLocked = isLocked;
        currentTriggerSource = triggerSource;
        speechDetectedInSession = false;
        commandRecognitionReadyForSession = false;
        sessionAcknowledgedByJs = false;
        nativeOwnedSpeechForSession = false;

        AiForegroundService.setWakeListenerPaused(true);

        boolean hasOverlay = canDrawOverlaySafely(this);

        if (!hasOverlay) {
            Log.w(
                TAG,
                "Overlay permission not granted; posting safe tap-to-open wake notification."
            );

            postWakeTapNotification(
                this,
                remainder,
                "Chưa cấp quyền bong bóng nổi. Chạm để mở Trợ lý Vĩ Lương."
            );

            ViLuongBridgePlugin.emitFloatingBubbleState(
                sessionId,
                "overlay_permission_required",
                "Chưa cấp quyền hiển thị trên ứng dụng khác"
            );

            if (!remainder.isEmpty()) {
                dispatchTranscriptOnMain(sessionId, remainder);
                return;
            }

            if (!isLocked) {
                currentSessionId = 0L;
                currentState = BubbleState.IDLE;
                scheduleResumeWakeOnMain();
            }

            return;
        }

        ensureOverlayAttachedOnMain();

        if (!overlayAttached) {
            postWakeTapNotification(
                this,
                remainder,
                "Chạm để gọi Trợ lý Vĩ Lương"
            );

            currentSessionId = 0L;
            currentState = BubbleState.IDLE;

            scheduleResumeWakeOnMain();
            return;
        }

        if (!remainder.isEmpty()) {
            if (AiForegroundService.isEndConversationCommand(remainder)) {
                applyVisualStateOnMain(
                    BubbleState.IDLE,
                    "Đã đóng trợ lý"
                );

                scheduleAutoDismissOnMain(sessionId, 600L);
                return;
            }

            dispatchTranscriptOnMain(sessionId, remainder);
            return;
        }

        if (!startListening) {
            applyVisualStateOnMain(
                BubbleState.IDLE,
                "Chạm để nói lệnh..."
            );

            scheduleAutoDismissOnMain(
                sessionId,
                clampSilenceTimeout(
                    AiForegroundService.bubbleSilenceTimeoutMs
                )
            );

            return;
        }

        if (
            checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED
        ) {
            applyVisualStateOnMain(
                BubbleState.ERROR,
                "Chưa cấp quyền micro"
            );

            scheduleAutoDismissOnMain(sessionId, ERROR_DISPLAY_MS);
            return;
        }

        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            applyVisualStateOnMain(
                BubbleState.ERROR,
                "Máy chưa có dịch vụ nhận giọng nói"
            );

            scheduleAutoDismissOnMain(sessionId, ERROR_DISPLAY_MS);
            return;
        }

        applyVisualStateOnMain(
            BubbleState.THINKING,
            "Đang kết nối micro..."
        );

        long silenceTimeoutMs = clampSilenceTimeout(
            AiForegroundService.bubbleSilenceTimeoutMs
        );

        armMicStartupTimeoutOnMain(sessionId);

        AudioCoordinator.getInstance(this)
            .startBackgroundCommandRecognition(
                new AudioCoordinator.CommandSpeechCallback() {

                    @Override
                    public void onReady() {
                        if (currentSessionId != sessionId) {
                            return;
                        }

                        commandRecognitionReadyForSession = true;
                        cancelSilenceTimeoutOnMain();
                        armSilenceTimeoutOnMain(sessionId, silenceTimeoutMs);
                        applyVisualStateOnMain(
                            BubbleState.LISTENING,
                            "Đang nghe lệnh..."
                        );
                    }

                    @Override
                    public void onBeginningOfSpeech() {
                        if (currentSessionId != sessionId) {
                            return;
                        }

                        commandRecognitionReadyForSession = true;
                        speechDetectedInSession = true;

                        armSilenceTimeoutOnMain(
                            sessionId,
                            ACTIVE_SPEECH_MAX_MS
                        );
                    }

                    @Override
                    public void onRmsChanged(float rmsdB) {
                        if (
                            currentSessionId != sessionId
                                || orbView == null
                        ) {
                            return;
                        }

                        float normalized = Math.max(
                            0f,
                            Math.min(1f, (rmsdB + 2f) / 12f)
                        );

                        orbView.setAudioLevel(normalized);
                    }

                    @Override
                    public void onPartial(String text) {
                        if (currentSessionId != sessionId) {
                            return;
                        }

                        String clean = text != null ? text.trim() : "";

                        if (!clean.isEmpty()) {
                            commandRecognitionReadyForSession = true;
                            speechDetectedInSession = true;

                            armSilenceTimeoutOnMain(
                                sessionId,
                                ACTIVE_SPEECH_MAX_MS
                            );

                            applyVisualStateOnMain(
                                BubbleState.LISTENING,
                                currentSessionLocked
                                    ? "Đang nghe..."
                                    : truncateCaption(clean)
                            );
                        }
                    }

                    @Override
                    public void onResult(String text) {
                        if (currentSessionId != sessionId) {
                            return;
                        }

                        cancelSilenceTimeoutOnMain();

                        if (orbView != null) {
                            orbView.setAudioLevel(0f);
                        }

                        String raw = text != null ? text.trim() : "";
                        String stripped =
                            AiForegroundService.extractAfterWakeWord(raw);

                        // A wake-only transcript (for example "OK trợ lý" or
                        // Vosk's "Ô kê trợ lý") is not a user command. The wake
                        // listener has already greeted the user; forwarding the
                        // raw wake phrase to JS makes the offline knowledge
                        // fallback answer it as though it were a question.
                        if (
                            stripped.isEmpty()
                                && AiForegroundService.isExactWakeWord(raw)
                        ) {
                            Log.i(
                                TAG,
                                "Wake phrase acknowledged without command; skip transcript dispatch."
                            );
                            finishAndHideSessionOnMain(sessionId, true);
                            return;
                        }

                        String command = !stripped.isEmpty()
                            ? stripped
                            : raw;

                        if (command.isEmpty()) {
                            finishAndHideSessionOnMain(sessionId, true);
                            return;
                        }

                        if (
                            AiForegroundService.isEndConversationCommand(raw)
                                || AiForegroundService.isEndConversationCommand(command)
                        ) {
                            applyVisualStateOnMain(
                                BubbleState.IDLE,
                                "Đã đóng trợ lý"
                            );

                            scheduleAutoDismissOnMain(sessionId, 550L);
                            return;
                        }

                        dispatchTranscriptOnMain(sessionId, command);
                    }

                    @Override
                    public void onError(int errorCode) {
                        if (currentSessionId != sessionId) {
                            return;
                        }

                        cancelSilenceTimeoutOnMain();

                        if (orbView != null) {
                            orbView.setAudioLevel(0f);
                        }

                        if (
                            errorCode == SpeechRecognizer.ERROR_NO_MATCH
                                || errorCode == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                        ) {
                            finishAndHideSessionOnMain(sessionId, true);
                            return;
                        }

                        String errMsg =
                            mapSpeechErrorToVietnamese(errorCode);

                        applyVisualStateOnMain(
                            BubbleState.ERROR,
                            errMsg
                        );

                        scheduleAutoDismissOnMain(
                            sessionId,
                            ERROR_DISPLAY_MS
                        );
                    }

                    @Override
                    public void onEnded() {
                        // Result/error already transitioned state.
                    }
                },
                sessionId
            );
    }

    private void dispatchTranscriptOnMain(
        long sessionId,
        String command
    ) {
        if (currentSessionId != sessionId) {
            return;
        }

        cancelSilenceTimeoutOnMain();
        cancelAutoDismissOnMain();

        String shownText = currentSessionLocked
            ? "Đang xử lý câu lệnh..."
            : truncateCaption(command);

        applyVisualStateOnMain(
            BubbleState.THINKING,
            shownText
        );

        armProcessingWatchdogOnMain(
            sessionId,
            PROCESSING_WATCHDOG_MS
        );

        boolean isLockedNow = isDeviceLocked();
        currentSessionLocked = isLockedNow;

        ViLuongBridgePlugin.emitNativeVoiceCommand(
            sessionId,
            command,
            isLockedNow,
            currentTriggerSource
        );

        cancelBridgeAckTimerOnMain();

        bridgeAckTimeoutRunnable = () -> {
            if (
                currentSessionId != sessionId
                    || sessionAcknowledgedByJs
            ) {
                return;
            }

            String offlineReply =
                tryInstantLocalTimeDateAnswer(command);

            if (offlineReply != null) {
                speakNativeBubbleReplyOnMain(
                    sessionId,
                    offlineReply
                );
                return;
            }

            if (
                tryExecuteNativeVoiceActionOnMain(
                    sessionId,
                    command,
                    isLockedNow
                )
            ) {
                return;
            }

            // A WebView reference can still exist while its renderer/JS thread is
            // background-suspended. Missing ACK is the reliable signal, so always
            // try to bring the app UI forward after native fallbacks have run.
            boolean launched = tryLaunchMainActivityForPendingCommand(
                sessionId,
                command,
                isLockedNow
            );

            if (launched) {
                bridgeAckTimeoutRunnable = () -> {
                    if (
                        currentSessionId != sessionId
                            || sessionAcknowledgedByJs
                    ) {
                        return;
                    }

                    handleUnreachableWebViewFallbackOnMain(
                        sessionId,
                        command
                    );
                };

                mainHandler.postDelayed(
                    bridgeAckTimeoutRunnable,
                    BRIDGE_COLD_BOOT_WAIT_MS
                );

                return;
            }

            handleUnreachableWebViewFallbackOnMain(
                sessionId,
                command
            );
        };

        mainHandler.postDelayed(
            bridgeAckTimeoutRunnable,
            BRIDGE_ACK_TIMEOUT_MS
        );
    }

    private boolean tryExecuteNativeVoiceActionOnMain(
        long sessionId,
        String command,
        boolean isLockedNow
    ) {
        if (command == null || command.trim().isEmpty()) {
            return false;
        }

        String trimmed = command.trim();

        String norm = Normalizer.normalize(
            trimmed,
            Normalizer.Form.NFD
        )
            .replaceAll("[\\p{InCombiningDiacriticalMarks}]", "")
            .replace('đ', 'd')
            .replace('Đ', 'D')
            .toLowerCase(Locale.ROOT)
            .replaceAll("\\s+", " ")
            .trim()
            .replaceFirst("^(?:ok tro ly|hey vi luong|vi luong)\\s+", "");

        if (norm.startsWith("tim ") && !norm.contains("mo ")) {
            // Let "mở nhạc" work, not pure search questions.
        }

        // Commands that must remain useful while the WebView is backgrounded are
        // handled natively before waiting for the JavaScript bridge.
        if (isReadNotificationsCommand(norm)) {
            if (!NotificationReaderService.isNotificationAccessGranted(this)) {
                speakNativeBubbleReplyOnMain(
                    sessionId,
                    "Chưa được cấp quyền Truy cập thông báo. Anh mở Cài đặt, cấp quyền Đọc thông báo cho Vĩ Lương Business rồi thử lại nhé."
                );
                return true;
            }

            java.util.List<org.json.JSONObject> recent =
                NotificationReaderService.getStoredRecentNotifications(getApplicationContext());
            if (recent == null || recent.isEmpty()) {
                String emptyReply = NotificationReaderService.isListenerConnected()
                    ? "Hiện chưa có thông báo mới được lưu để đọc."
                    : "Quyền Đọc thông báo đã được cấp nhưng Android chưa kết nối dịch vụ đọc thông báo. Anh mở ứng dụng Vĩ Lương Business, kiểm tra lại quyền Truy cập thông báo rồi thử lại.";
                speakNativeBubbleReplyOnMain(sessionId, emptyReply);
                return true;
            }

            StringBuilder spoken = new StringBuilder("Các thông báo mới nhất. ");
            int count = 0;
            for (org.json.JSONObject item : recent) {
                if (item == null || count >= 5) break;
                String appName = item.optString("appName", "").trim();
                String sender = item.optString("sender", "").trim();
                String message = item.optString("message", "").trim();
                if (message.isEmpty()) continue;
                if (count > 0) spoken.append(". ");
                if (!appName.isEmpty()) spoken.append(appName).append(". ");
                if (!sender.isEmpty()) spoken.append(sender).append(" nhắn: ");
                spoken.append(message);
                count++;
            }
            if (count == 0) {
                speakNativeBubbleReplyOnMain(sessionId, "Chưa có nội dung thông báo hợp lệ để đọc.");
            } else {
                speakNativeBubbleReplyOnMain(sessionId, spoken.toString());
            }
            return true;
        }

        String appLaunchReply = tryLaunchCommonAppOnMain(norm, isLockedNow);
        if (appLaunchReply != null) {
            speakNativeBubbleReplyOnMain(sessionId, appLaunchReply);
            return true;
        }

        String deviceReply =
            ViLuongBridgePlugin.tryExecuteNativeLockSafeDeviceCommand(
                getApplicationContext(),
                trimmed
            );

        if (deviceReply != null) {
            speakNativeBubbleReplyOnMain(
                sessionId,
                deviceReply
            );
            return true;
        }

        Pattern callPattern = Pattern.compile(
            "^(?:hay\\s+)?(?:goi\\s+dien|goi\\s+ngay|goi)\\s*(?:thoai\\s*)?(?:cho|toi|den|so)?\\s+(.+)$",
            Pattern.CASE_INSENSITIVE
        );

        Matcher callMatcher = callPattern.matcher(norm);

        if (callMatcher.find()) {
            String rawTarget = trimmed.replaceFirst(
                "(?i)^(?:hãy\\s+)?(?:gọi\\s+điện|gọi\\s+ngay|gọi)\\s*(?:thoại\\s*)?(?:cho|tới|đến|số)?\\s+",
                ""
            ).replaceAll(
                "(?i)\\b(?:giúp\\s+tôi|cho\\s+tôi|nhé|nha|đi)\\b",
                ""
            ).trim();

            String normTarget = callMatcher.group(1) != null
                ? callMatcher.group(1).trim()
                : "";

            if (
                !rawTarget.isEmpty()
                    && !normTarget.contains("tro ly")
                    && !normTarget.contains("vi luong")
            ) {
                if (isLockedNow) {
                    speakNativeBubbleReplyOnMain(
                        sessionId,
                        "Để thực hiện cuộc gọi, anh mở khóa màn hình trước giúp em nhé."
                    );
                    return true;
                }

                cancelBridgeAckTimerOnMain();

                armProcessingWatchdogOnMain(
                    sessionId,
                    PROCESSING_WATCHDOG_MS
                );

                applyVisualStateOnMain(
                    BubbleState.THINKING,
                    truncateCaption("Đang tìm " + rawTarget + "...")
                );

                final Context appCtx = getApplicationContext();

                ACTION_EXECUTOR.execute(() -> {
                    ViLuongBridgePlugin.ContactLookupResult res =
                        ViLuongBridgePlugin.findBestContactPhone(
                            appCtx,
                            rawTarget,
                            ""
                        );

                    boolean dialed = res.found
                        && ViLuongBridgePlugin.dialPhoneNumberInternal(
                            appCtx,
                            res.phone
                        );

                    final String reply;

                    if (dialed) {
                        String display = !res.name.isEmpty()
                            ? res.name
                            : res.phone;

                        reply = "Đang gọi cho " + display + ".";

                    } else if (!res.hasPermission) {
                        reply =
                            "Ứng dụng chưa được cấp quyền Danh bạ hoặc Gọi điện để thực hiện cuộc gọi.";

                    } else {
                        reply =
                            "Chưa tìm thấy số của " + rawTarget + " trong danh bạ.";
                    }

                    if (mainHandler != null) {
                        mainHandler.post(() ->
                            speakNativeBubbleReplyOnMain(
                                sessionId,
                                reply
                            )
                        );
                    }
                });

                return true;
            }
        }

        boolean isMusicIntent =
            norm.startsWith("mo nhac")
                || norm.startsWith("nghe nhac")
                || norm.startsWith("phat nhac")
                || norm.startsWith("bat nhac")
                || norm.startsWith("mo bai")
                || norm.startsWith("nghe bai")
                || norm.startsWith("phat bai")
                || norm.startsWith("bat bai")
                || norm.startsWith("mo ca khuc")
                || norm.startsWith("nghe ca khuc")
                || norm.startsWith("phat ca khuc")
                || norm.startsWith("mo youtube")
                || norm.startsWith("bat youtube")
                || norm.contains(" mo nhac ")
                || norm.contains(" mo bai ")
                || norm.contains(" nghe nhac ")
                || norm.contains(" phat nhac ");

        if (isMusicIntent) {
            if (isLockedNow) {
                speakNativeBubbleReplyOnMain(
                    sessionId,
                    "Để mở nhạc, anh mở khóa màn hình trước giúp em nhé."
                );
                return true;
            }

            cancelBridgeAckTimerOnMain();

            armProcessingWatchdogOnMain(
                sessionId,
                PROCESSING_WATCHDOG_MS
            );

            applyVisualStateOnMain(
                BubbleState.THINKING,
                "Đang mở trình phát nhạc..."
            );

            final Context appCtx = getApplicationContext();

            ACTION_EXECUTOR.execute(() -> {
                String reply;
                try {
                    // Route bubble music requests back through TabAssistant's
                    // search flow so Android playback has one Media3 session owner.
                    // Keep the existing wake intent authenticated and prevent a
                    // second microphone startup: the bubble has already heard the command.
                    Intent assistantIntent = new Intent(appCtx, MainActivity.class);
                    assistantIntent.setAction(Intent.ACTION_ASSIST);
                    assistantIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    assistantIntent.putExtra(MainActivity.EXTRA_LOCK_SCREEN_WAKE, true);
                    assistantIntent.putExtra(MainActivity.EXTRA_PENDING_VOICE_COMMAND, trimmed);
                    assistantIntent.putExtra(MainActivity.EXTRA_ASSISTANT_TRIGGER, "floating_bubble_music");
                    assistantIntent.putExtra(MainActivity.EXTRA_SKIP_AUTO_LISTEN, true);
                    MainActivity.authorizeInternalWakeIntent(assistantIntent);
                    appCtx.startActivity(assistantIntent);
                    reply = "Đang chuyển yêu cầu nhạc vào Trợ lý AI Vĩ Lương.";
                } catch (Throwable error) {
                    Log.w("VLFloatingBubble", "Could not route music request to the in-app Media3 player", error);
                    reply = "Chưa mở được Trợ lý AI để phát nhạc.";
                }

                if (mainHandler != null) {
                    final String spokenReply = reply;
                    mainHandler.post(() ->
                        speakNativeBubbleReplyOnMain(sessionId, spokenReply)
                    );
                }
            });

            return true;
        }

        return false;
    }

    private boolean isReadNotificationsCommand(String norm) {
        if (norm == null) return false;
        boolean readVerb = norm.matches("^(?:hay\\s+)?(?:doc|doc lai|kiem tra)(?:\\s+het)?(?:\\s+cho toi)?\\b.*$");
        return (readVerb && (norm.contains("thong bao") || norm.contains("tin nhan")))
            || norm.matches("^(?:hay\\s+)?(?:cac\\s+)?thong bao moi co gi$");
    }

    /** Native fallback for common app-launch requests when the WebView is not alive. */
    private String tryLaunchCommonAppOnMain(String norm, boolean isLockedNow) {
        if (norm == null) return null;
        String packageName = null;
        String displayName = null;
        if (norm.matches("^(?:hay\\s+)?(?:mo|bat)\\s+zalo(?:\\s+cho toi)?$")) {
            packageName = "com.zing.zalo"; displayName = "Zalo";
        } else if (norm.matches("^(?:hay\\s+)?(?:mo|bat)\\s+messenger(?:\\s+cho toi)?$")) {
            packageName = "com.facebook.orca"; displayName = "Messenger";
        } else if (norm.matches("^(?:hay\\s+)?(?:mo|bat)\\s+telegram(?:\\s+cho toi)?$")) {
            packageName = "org.telegram.messenger"; displayName = "Telegram";
        } else if (norm.matches("^(?:hay\\s+)?(?:mo|bat)\\s+gmail(?:\\s+cho toi)?$")) {
            packageName = "com.google.android.gm"; displayName = "Gmail";
        } else if (norm.matches("^(?:hay\\s+)?(?:mo|bat)\\s+chrome(?:\\s+cho toi)?$")) {
            packageName = "com.android.chrome"; displayName = "Chrome";
        } else if (norm.matches("^(?:hay\\s+)?(?:mo|bat)\\s+youtube(?:\\s+cho toi)?$")) {
            packageName = "com.google.android.youtube"; displayName = "YouTube";
        } else if (norm.matches("^(?:hay\\s+)?(?:mo|bat)\\s+maps(?:\\s+cho toi)?$")) {
            packageName = "com.google.android.apps.maps"; displayName = "Google Maps";
        }
        if (packageName == null) return null;
        if (isLockedNow) return "Để mở " + displayName + ", anh mở khóa màn hình trước giúp em nhé.";
        try {
            Intent launch = getPackageManager().getLaunchIntentForPackage(packageName);
            if (launch == null) return "Không tìm thấy ứng dụng " + displayName + " trên điện thoại.";
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(launch);
            return "Đang mở " + displayName + ".";
        } catch (Exception error) {
            Log.w(TAG, "NATIVE_APP_LAUNCH_FAILED package=" + packageName, error);
            return "Android chưa cho phép mở " + displayName + " từ nền. Anh chạm bong bóng hoặc mở khóa rồi thử lại.";
        }
    }

    private void handleUnreachableWebViewFallbackOnMain(
        long sessionId,
        String command
    ) {
        if (currentSessionId != sessionId) {
            return;
        }

        Log.w(TAG, "VOICE_COMMAND_BRIDGE_UNACKNOWLEDGED"
            + " trigger=" + currentTriggerSource
            + " locked=" + currentSessionLocked
            + " notificationAccess=" + NotificationReaderService.isNotificationAccessGranted(this)
            + " listenerConnected=" + NotificationReaderService.isListenerConnected()
            + " command=" + truncateCaption(command));

        String msg =
            "Giao diện trợ lý chưa phản hồi lệnh này. Các lệnh Android hỗ trợ trực tiếp đã được xử lý riêng; lệnh này cần mở giao diện Vĩ Lương Business để tiếp tục.";

        postWakeTapNotification(
            this,
            command,
            "Chạm để trả lời: " + truncateCaption(command)
        );

        speakNativeBubbleReplyOnMain(sessionId, msg);
    }

    private void speakNativeBubbleReplyOnMain(
        long sessionId,
        String replyText
    ) {
        if (currentSessionId != sessionId) {
            return;
        }

        cancelBridgeAckTimerOnMain();

        nativeOwnedSpeechForSession = true;

        applyVisualStateOnMain(
            BubbleState.SPEAKING,
            truncateCaption(replyText)
        );

        armProcessingWatchdogOnMain(
            sessionId,
            SPEAKING_WATCHDOG_MS
        );

        AudioCoordinator.getInstance(this)
            .enqueueAssistantSpeech(replyText, true, () -> {

                if (mainHandler != null) {
                    mainHandler.post(() -> {
                        nativeOwnedSpeechForSession = false;

                        if (currentSessionId == sessionId) {
                            scheduleAutoDismissOnMain(
                                sessionId,
                                POST_SPEECH_LINGER_MS
                            );
                        }
                    });
                }
            });
    }

    private boolean tryLaunchMainActivityForPendingCommand(
        long sessionId,
        String command,
        boolean isLocked
    ) {
        try {
            Intent intent = new Intent(this, MainActivity.class);

            intent.putExtra(
                MainActivity.EXTRA_LOCK_SCREEN_WAKE,
                true
            );

            intent.putExtra(
                MainActivity.EXTRA_WAKE_WORD_DETECTED,
                false
            );

            intent.putExtra(
                MainActivity.EXTRA_SKIP_AUTO_LISTEN,
                true
            );

            intent.putExtra(
                MainActivity.EXTRA_PENDING_VOICE_COMMAND,
                command
            );

            intent.putExtra(
                MainActivity.EXTRA_WAKE_SESSION_ID,
                sessionId
            );

            intent.putExtra(
                MainActivity.EXTRA_ASSISTANT_TRIGGER,
                currentTriggerSource
            );

            intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );

            MainActivity.authorizeInternalWakeIntent(intent);
            startActivity(intent);
            return true;

        } catch (Exception e) {
            Log.w(
                TAG,
                "Background activity launch restricted by Android: "
                    + e.getMessage()
            );

            return false;
        }
    }

    private String tryInstantLocalTimeDateAnswer(String transcript) {
        if (transcript == null) {
            return null;
        }

        String norm = Normalizer.normalize(
            transcript,
            Normalizer.Form.NFD
        )
            .replaceAll("[\\p{InCombiningDiacriticalMarks}]", "")
            .replace('đ', 'd')
            .replace('Đ', 'D')
            .toLowerCase(Locale.ROOT)
            .trim();

        if (
            norm.contains("may gio")
                || norm.equals("bay gio la may gio")
                || norm.contains("gio hien tai")
        ) {
            SimpleDateFormat sdf = new SimpleDateFormat(
                "HH 'giờ' mm 'phút'",
                new Locale("vi", "VN")
            );

            return "Bây giờ là " + sdf.format(new Date()) + " anh nhé.";
        }

        if (
            norm.contains("hom nay ngay may")
                || norm.contains("hom nay thu may")
                || norm.equals("ngay hom nay")
        ) {
            SimpleDateFormat sdf = new SimpleDateFormat(
                "EEEE, 'ngày' dd 'tháng' MM 'năm' yyyy",
                new Locale("vi", "VN")
            );

            return "Hôm nay là " + sdf.format(new Date()) + " anh nhé.";
        }

        return null;
    }

    private String mapSpeechErrorToVietnamese(int errorCode) {
        switch (errorCode) {
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Chưa cấp quyền micro";

            case SpeechRecognizer.ERROR_AUDIO:
                return "Không thu được âm thanh micro";

            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "Micro đang bận, thử gọi lại";

            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "Lỗi mạng khi nhận giọng nói";

            case SpeechRecognizer.ERROR_SERVER:
                return "Dịch vụ giọng nói tạm lỗi";

            default:
                return "Không bật được micro (mã " + errorCode + ")";
        }
    }

    // -------------------------------------------------------------------------
    // Per-Session Timers & Safe Dismissal (Zero Stale Callback Leaks)
    // -------------------------------------------------------------------------

    private void armMicStartupTimeoutOnMain(long sessionId) {
        cancelSilenceTimeoutOnMain();
        silenceTimeoutRunnable = () -> {
            if (currentSessionId != sessionId || commandRecognitionReadyForSession) {
                return;
            }
            silenceTimeoutRunnable = null;
            Log.w(TAG, "Microphone acquisition timed out before SpeechRecognizer onReady; session=" + sessionId);
            AudioCoordinator.getInstance(FloatingBubbleService.this)
                .stopBackgroundCommandRecognition();
            applyVisualStateOnMain(
                BubbleState.ERROR,
                "Micro chưa sẵn sàng. Kiểm tra dịch vụ nhận giọng nói."
            );
            scheduleAutoDismissOnMain(sessionId, ERROR_DISPLAY_MS);
        };
        mainHandler.postDelayed(silenceTimeoutRunnable, MIC_ACQUIRE_TIMEOUT_MS);
    }

    private void armSilenceTimeoutOnMain(
        long sessionId,
        long delayMs
    ) {
        cancelSilenceTimeoutOnMain();

        silenceTimeoutRunnable = () -> {
            if (currentSessionId != sessionId) {
                return;
            }

            if (currentState != BubbleState.LISTENING) {
                return;
            }

            Log.d(
                TAG,
                "Silence timeout (" + delayMs
                    + "ms) reached for session " + sessionId
            );

            AudioCoordinator.getInstance(FloatingBubbleService.this)
                .stopBackgroundCommandRecognition();

            finishAndHideSessionOnMain(sessionId, true);
        };

        mainHandler.postDelayed(
            silenceTimeoutRunnable,
            delayMs
        );
    }

    private void armProcessingWatchdogOnMain(
        long sessionId,
        long delayMs
    ) {
        cancelProcessingWatchdogOnMain();

        processingWatchdogRunnable = () -> {
            if (currentSessionId != sessionId) {
                return;
            }

            Log.w(
                TAG,
                "Watchdog expired for session "
                    + sessionId
                    + " in state "
                    + currentState
            );

            finishAndHideSessionOnMain(sessionId, true);
        };

        mainHandler.postDelayed(
            processingWatchdogRunnable,
            delayMs
        );
    }

    private void scheduleAutoDismissOnMain(
        long sessionId,
        long delayMs
    ) {
        cancelAutoDismissOnMain();

        autoDismissRunnable = () -> {
            if (currentSessionId != sessionId) {
                return;
            }

            finishAndHideSessionOnMain(sessionId, true);
        };

        mainHandler.postDelayed(
            autoDismissRunnable,
            delayMs
        );
    }

    private void cancelSilenceTimeoutOnMain() {
        if (
            silenceTimeoutRunnable != null
                && mainHandler != null
        ) {
            mainHandler.removeCallbacks(silenceTimeoutRunnable);
            silenceTimeoutRunnable = null;
        }
    }

    private void cancelProcessingWatchdogOnMain() {
        if (
            processingWatchdogRunnable != null
                && mainHandler != null
        ) {
            mainHandler.removeCallbacks(processingWatchdogRunnable);
            processingWatchdogRunnable = null;
        }
    }

    private void cancelBridgeAckTimerOnMain() {
        if (
            bridgeAckTimeoutRunnable != null
                && mainHandler != null
        ) {
            mainHandler.removeCallbacks(bridgeAckTimeoutRunnable);
            bridgeAckTimeoutRunnable = null;
        }
    }

    private void cancelAutoDismissOnMain() {
        if (
            autoDismissRunnable != null
                && mainHandler != null
        ) {
            mainHandler.removeCallbacks(autoDismissRunnable);
            autoDismissRunnable = null;
        }
    }

    private void cancelResumeWakeTimerOnMain() {
        if (
            resumeWakeRunnable != null
                && mainHandler != null
        ) {
            mainHandler.removeCallbacks(resumeWakeRunnable);
            resumeWakeRunnable = null;
        }
    }

    private void cancelAllSessionTimersOnMain() {
        cancelSilenceTimeoutOnMain();
        cancelProcessingWatchdogOnMain();
        cancelBridgeAckTimerOnMain();
        cancelAutoDismissOnMain();
    }

    private void finishAndHideSessionOnMain(
        long sessionId,
        boolean resumeWakeListener
    ) {
        if (
            sessionId > 0L
                && currentSessionId != sessionId
        ) {
            return;
        }

        final long closingSessionId = currentSessionId;

        cancelAllSessionTimersOnMain();

        AudioCoordinator.getInstance(this)
            .stopBackgroundCommandRecognition();

        currentSessionId = 0L;
        currentState = BubbleState.IDLE;
        currentCaption = "";
        speechDetectedInSession = false;
        commandRecognitionReadyForSession = false;
        sessionAcknowledgedByJs = false;
        nativeOwnedSpeechForSession = false;

        ViLuongBridgePlugin.emitFloatingBubbleState(
            closingSessionId,
            "idle",
            ""
        );

        if (rootLayout != null && overlayAttached) {
            if (hideAnimator != null) {
                hideAnimator.cancel();
            }

            final View target = rootLayout;

            hideAnimator = ValueAnimator.ofFloat(1f, 0f);
            hideAnimator.setDuration(220L);
            hideAnimator.setInterpolator(
                new AccelerateInterpolator()
            );

            hideAnimator.addUpdateListener(anim -> {
                float v = (float) anim.getAnimatedValue();

                target.setAlpha(v);

                float scale = 0.28f + 0.72f * v;
                target.setScaleX(scale);
                target.setScaleY(scale);
            });

            hideAnimator.addListener(
                new AnimatorListenerAdapter() {
                    @Override
                    public void onAnimationEnd(Animator animation) {
                        hideAnimator = null;

                        if (
                            currentSessionId == 0L
                                && rootLayout == target
                        ) {
                            removeOverlayImmediatelyOnMain();
                        }
                    }
                }
            );

            hideAnimator.start();

        } else {
            removeOverlayImmediatelyOnMain();
        }

        if (resumeWakeListener) {
            scheduleResumeWakeOnMain();
        }
    }

    private void scheduleResumeWakeOnMain() {
        cancelResumeWakeTimerOnMain();

        resumeWakeRunnable = () -> {
            if (currentSessionId == 0L) {
                AiForegroundService.syncWakePauseFromSavedState();
            }
        };

        mainHandler.postDelayed(
            resumeWakeRunnable,
            WAKE_RESUME_COOLDOWN_MS
        );
    }

    /**
     * Expand the existing overlay window for lock-screen assistant sessions.
     * The same WindowManager view is reused: no second bubble/window is created.
     * The existing animated logo view and shared assistant state engine remain
     * the single source of truth.
     */
    private void expandExistingOverlayForLockedSessionOnMain() {
        if (expandedForLockedSession || !currentSessionLocked
                || rootLayout == null || layoutParams == null
                || windowManager == null) {
            return;
        }

        try {
            expandedForLockedSession = true;
            rootLayout.setOrientation(LinearLayout.VERTICAL);
            rootLayout.setGravity(Gravity.CENTER);
            rootLayout.setClipChildren(false);
            rootLayout.setClipToPadding(false);
            rootLayout.setPadding(dp(10), dp(24), dp(10), dp(24));
            rootLayout.setBackground(new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[] {
                    Color.argb(204, 7, 25, 72),
                    Color.argb(210, 8, 42, 105),
                    Color.argb(204, 22, 30, 94),
                    Color.argb(198, 39, 19, 83)
                }
            ));

            DisplayMetrics display = getResources().getDisplayMetrics();
            int availableWidth = Math.max(dp(180), display.widthPixels - dp(28));
            int availableHeight = Math.max(dp(180), display.heightPixels - dp(210));
            int heroSize = Math.min(dp(360), Math.min(availableWidth, availableHeight));

            View logoContainer = rootLayout.getChildAt(0);
            if (logoContainer != null) {
                if (logoContainer instanceof android.view.ViewGroup) {
                    android.view.ViewGroup logoGroup = (android.view.ViewGroup) logoContainer;
                    logoGroup.setClipChildren(false);
                    logoGroup.setClipToPadding(false);
                }
                LinearLayout.LayoutParams logoParams =
                    new LinearLayout.LayoutParams(heroSize, heroSize);
                logoParams.gravity = Gravity.CENTER_HORIZONTAL;
                logoParams.bottomMargin = dp(16);
                logoContainer.setLayoutParams(logoParams);
            }

            // The old layout enlarged only the wrapper while leaving the actual
            // custom View at 82dp. Resize both levels so the lock-screen artwork fills
            // the hero area instead of leaving a mostly empty dark screen.
            if (orbView != null) {
                orbView.setLockedPresentation(true);
                android.view.ViewGroup.LayoutParams orbParams = orbView.getLayoutParams();
                if (orbParams != null) {
                    orbParams.width = heroSize;
                    orbParams.height = heroSize;
                    orbView.setLayoutParams(orbParams);
                }
            }

            if (captionView != null) {
                captionView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16.5f);
                captionView.setGravity(Gravity.CENTER);
                captionView.setMaxWidth(Math.max(dp(220), display.widthPixels - dp(44)));
                captionView.setPadding(dp(22), dp(13), dp(22), dp(13));
                captionView.setMaxLines(2);
                captionView.setElevation(dp(16));
            }

            layoutParams.width = WindowManager.LayoutParams.MATCH_PARENT;
            layoutParams.height = WindowManager.LayoutParams.MATCH_PARENT;
            layoutParams.x = 0;
            layoutParams.y = 0;
            layoutParams.flags |= WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_INSET_DECOR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutParams.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }
            windowManager.updateViewLayout(rootLayout, layoutParams);
            rootLayout.setAlpha(0f);
            rootLayout.animate().alpha(1f).setDuration(220L).start();
        } catch (Throwable error) {
            expandedForLockedSession = false;
            Log.e(TAG, "Unable to expand the existing lock-screen assistant overlay", error);
        }
    }

    private void applyVisualStateOnMain(
        BubbleState state,
        String caption
    ) {
        currentState = state;
        currentCaption = caption != null ? caption : "";

        if (state != BubbleState.IDLE) {
            expandExistingOverlayForLockedSessionOnMain();
        }

        if (orbView != null) {
            orbView.setBubbleState(state);
        }

        if (captionView != null) {
            if (currentCaption.isEmpty()) {
                captionView.setVisibility(View.GONE);

            } else {
                captionView.setText(currentCaption);
                captionView.setVisibility(View.VISIBLE);

                int borderColor;

                if (state == BubbleState.ERROR) {
                    borderColor = Color.argb(
                        210,
                        248,
                        113,
                        113
                    );

                } else if (state == BubbleState.THINKING) {
                    borderColor = Color.argb(
                        210,
                        167,
                        139,
                        250
                    );

                } else if (state == BubbleState.SPEAKING) {
                    borderColor = Color.argb(
                        210,
                        45,
                        212,
                        191
                    );

                } else {
                    borderColor = Color.argb(
                        210,
                        56,
                        189,
                        248
                    );
                }

                GradientDrawable bg = new GradientDrawable(
                    GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{
                        Color.argb(228, 15, 23, 42),
                        Color.argb(222, 30, 41, 59)
                    }
                );

                bg.setCornerRadius(dp(18));
                bg.setStroke(dp(1), borderColor);

                captionView.setBackground(bg);
            }
        }

        if (
            overlayAttached
                && rootLayout != null
                && windowManager != null
                && layoutParams != null
        ) {
            try {
                windowManager.updateViewLayout(
                    rootLayout,
                    layoutParams
                );
            } catch (Exception ignored) {
            }
        }

        ViLuongBridgePlugin.emitFloatingBubbleState(
            currentSessionId,
            state.name().toLowerCase(Locale.ROOT),
            currentCaption
        );
    }

    // -------------------------------------------------------------------------
    // Overlay View Construction (Compact Liquid Glass 3D Orb + Caption Pill)
    // -------------------------------------------------------------------------

    @SuppressLint("ClickableViewAccessibility")
    /**
     * Initial anchor below the physical display cutout and compact camera pill.
     * User-dragged coordinates remain authoritative after the one-time migration.
     */
    private int getHonorBubbleTopY() {
        final int fallback = dp(56);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return fallback;

        try {
            WindowManager wm = getSystemService(WindowManager.class);
            if (wm == null) return fallback;

            android.view.WindowMetrics metrics = wm.getCurrentWindowMetrics();
            if (metrics == null) return fallback;

            android.view.WindowInsets windowInsets = metrics.getWindowInsets();
            if (windowInsets == null) return fallback;

            android.view.DisplayCutout cutout = windowInsets.getDisplayCutout();
            if (cutout == null) return fallback;

            int cutoutBottomPx = 0;
            java.util.List<android.graphics.Rect> bounds = cutout.getBoundingRects();
            if (bounds == null || bounds.isEmpty()) return fallback;

            for (android.graphics.Rect rect : bounds) {
                if (rect != null && !rect.isEmpty()) {
                    cutoutBottomPx = Math.max(cutoutBottomPx, rect.bottom);
                }
            }
            if (cutoutBottomPx <= 0) return fallback;

            int offsetPx = dp(Math.round(PILL_OFFSET_DP));
            int pillHeightPx = dp(Math.round(PILL_HEIGHT_DP));
            int gapPx = dp(PILL_BUBBLE_GAP_DP);

            // Orb is centered under the pill, not beside it.
            int calculatedY = cutoutBottomPx + offsetPx + pillHeightPx + gapPx;
            return Math.max(fallback, calculatedY);
        } catch (Throwable error) {
            Log.w(TAG, "Unable to calculate HONOR camera-pill bubble anchor", error);
            return fallback;
        }
    }

    private void ensureOverlayAttachedOnMain() {
        if (windowManager == null) {
            return;
        }

        if (!canDrawOverlaySafely(this)) {
            return;
        }

        if (overlayAttached && rootLayout != null) {
            rootLayout.setAlpha(1f);
            rootLayout.setScaleX(1f);
            rootLayout.setScaleY(1f);

            if (orbView != null) {
                if (hiddenForMediaFullscreen) orbView.stopAnimationLoop();
                else orbView.startAnimationLoop();
            }

            return;
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.HORIZONTAL);
        root.setGravity(Gravity.CENTER_VERTICAL);
        root.setClipChildren(false);
        root.setClipToPadding(false);
        root.setPadding(dp(4), dp(4), dp(4), dp(4));

        int orbContainerSize = dp(82);

        FrameLayout orbWrapper = new FrameLayout(this);
        orbWrapper.setClipChildren(false);
        orbWrapper.setClipToPadding(false);

        LiquidGlassBubbleView orb =
            new LiquidGlassBubbleView(this);

        FrameLayout.LayoutParams orbLp =
            new FrameLayout.LayoutParams(
                orbContainerSize,
                orbContainerSize
            );

        orbLp.gravity = Gravity.CENTER;
        orbWrapper.addView(orb, orbLp);

        int closeSize = dp(28);

        GradientDrawable closeBg = new GradientDrawable();
        closeBg.setShape(GradientDrawable.OVAL);
        closeBg.setColor(Color.argb(235, 15, 23, 42));
        closeBg.setStroke(
            dp(1),
            Color.argb(220, 226, 232, 240)
        );

        TextView closeBtn = new TextView(this);
        closeBtn.setText("×");
        closeBtn.setTextColor(Color.WHITE);
        closeBtn.setTextSize(
            TypedValue.COMPLEX_UNIT_SP,
            15
        );
        closeBtn.setTypeface(Typeface.DEFAULT_BOLD);
        closeBtn.setGravity(Gravity.CENTER);
        closeBtn.setBackground(closeBg);
        closeBtn.setElevation(dp(10));
        closeBtn.setClickable(true);
        closeBtn.setFocusable(false);

        closeBtn.setOnClickListener(v ->
            finishAndHideSessionOnMain(0L, true)
        );

        FrameLayout.LayoutParams closeLp =
            new FrameLayout.LayoutParams(
                closeSize,
                closeSize
            );

        closeLp.gravity = Gravity.TOP | Gravity.END;
        closeLp.topMargin = 0;
        closeLp.rightMargin = 0;

        orbWrapper.addView(closeBtn, closeLp);
        closeBtn.bringToFront();

        root.addView(
            orbWrapper,
            new LinearLayout.LayoutParams(
                orbContainerSize,
                orbContainerSize
            )
        );

        TextView caption = new TextView(this);
        caption.setTextColor(Color.parseColor("#F8FAFC"));
        caption.setTextSize(
            TypedValue.COMPLEX_UNIT_SP,
            12.5f
        );
        caption.setTypeface(
            Typeface.create(
                Typeface.SANS_SERIF,
                Typeface.BOLD
            )
        );
        caption.setMaxLines(2);
        caption.setEllipsize(TextUtils.TruncateAt.END);
        caption.setMaxWidth(dp(200));
        caption.setPadding(
            dp(12),
            dp(8),
            dp(12),
            dp(8)
        );
        caption.setElevation(dp(6));

        caption.setOnClickListener(v -> {
            try {
                Intent open = new Intent(
                    this,
                    MainActivity.class
                );

                open.putExtra(
                    MainActivity.EXTRA_LOCK_SCREEN_WAKE,
                    isDeviceLocked()
                );

                open.putExtra(
                    MainActivity.EXTRA_SKIP_AUTO_LISTEN,
                    isSessionActive()
                );

                open.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                );

                MainActivity.authorizeInternalWakeIntent(open);
                startActivity(open);

            } catch (Exception ignored) {
            }
        });

        LinearLayout.LayoutParams capLp =
            new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );

        capLp.leftMargin = dp(6);
        root.addView(caption, capLp);

        int overlayType =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        @SuppressWarnings("deprecation")
        int flags =
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED;

        WindowManager.LayoutParams params =
            new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType,
                flags,
                PixelFormat.TRANSLUCENT
            );

        params.gravity = Gravity.TOP | Gravity.START;

        SharedPreferences prefs =
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE);

        DisplayMetrics dm = getResources().getDisplayMetrics();

        // HONOR WIN RT 2 (BRT-AN00): place the assistant orb directly below
        // the centered Magic Capsule. MagicOS does not expose a public API for
        // the capsule's live bounds, so this is a device-specific initial anchor
        // based on the measured 1440x3104 screen and 510 dpi configuration.
        // The position is migrated only once; after that, user drag preferences
        // continue to take priority exactly as before.
        boolean isHonorWinRt2 =
            "BRT-AN00".equalsIgnoreCase(Build.MODEL);

        int defaultX = isHonorWinRt2
            ? Math.max(0, (dm.widthPixels - orbContainerSize) / 2)
            : dp(14);
        int defaultY = isHonorWinRt2
            ? getHonorBubbleTopY()
            : Math.max(dp(90), dm.heightPixels / 5);

        if (
            isHonorWinRt2
                && !prefs.getBoolean(KEY_HONOR_CAPSULE_POSITION_MIGRATED, false)
        ) {
            prefs.edit()
                .putInt(KEY_POS_X, defaultX)
                .putInt(KEY_POS_Y, defaultY)
                .putBoolean(KEY_HONOR_CAPSULE_POSITION_MIGRATED, true)
                .apply();
        }

        params.x = clampX(
            prefs.getInt(KEY_POS_X, defaultX),
            dm.widthPixels,
            orbContainerSize
        );

        params.y = clampY(
            prefs.getInt(KEY_POS_Y, defaultY),
            dm.heightPixels,
            orbContainerSize
        );

        orb.setOnTouchListener(new View.OnTouchListener() {
            private int initX;
            private int initY;
            private float downRawX;
            private float downRawY;
            private boolean dragged;

            @Override
            public boolean onTouch(
                View v,
                MotionEvent event
            ) {
                switch (event.getActionMasked()) {

                    case MotionEvent.ACTION_DOWN:
                        initX = params.x;
                        initY = params.y;
                        downRawX = event.getRawX();
                        downRawY = event.getRawY();
                        dragged = false;
                        return true;

                    case MotionEvent.ACTION_MOVE:
                        int dx = Math.round(
                            event.getRawX() - downRawX
                        );

                        int dy = Math.round(
                            event.getRawY() - downRawY
                        );

                        if (Math.hypot(dx, dy) > 10) {
                            dragged = true;
                        }

                        if (
                            dragged
                                && overlayAttached
                                && rootLayout != null
                                && windowManager != null
                        ) {
                            DisplayMetrics curDm =
                                getResources().getDisplayMetrics();

                            params.x = clampX(
                                initX + dx,
                                curDm.widthPixels,
                                orbContainerSize
                            );

                            params.y = clampY(
                                initY + dy,
                                curDm.heightPixels,
                                orbContainerSize
                            );

                            showTrashDropTargetOnMain(
                                params.y > curDm.heightPixels - dp(170)
                                    || event.getRawY()
                                        > curDm.heightPixels - dp(140)
                            );

                            try {
                                windowManager.updateViewLayout(
                                    rootLayout,
                                    params
                                );
                            } catch (Exception ignored) {
                            }
                        }

                        return true;

                    case MotionEvent.ACTION_UP:
                        if (
                            dragged
                                && params.y
                                    > getResources().getDisplayMetrics().heightPixels
                                        - dp(170)
                        ) {
                            showTrashDropTargetOnMain(false);
                            finishAndHideSessionOnMain(0L, true);
                            return true;
                        }

                        showTrashDropTargetOnMain(false);

                        if (dragged) {
                            prefs.edit()
                                .putInt(KEY_POS_X, params.x)
                                .putInt(KEY_POS_Y, params.y)
                                .apply();

                        } else {
                            long nextSid =
                                sessionCounter.incrementAndGet();

                            beginWakeSessionOnMain(
                                nextSid,
                                "",
                                isDeviceLocked(),
                                "bubble_tap",
                                true
                            );
                        }

                        return true;

                    case MotionEvent.ACTION_CANCEL:
                        showTrashDropTargetOnMain(false);
                        return true;

                    default:
                        return false;
                }
            }
        });

        try {
            root.setVisibility(hiddenForMediaFullscreen ? View.INVISIBLE : View.VISIBLE);
            root.setAlpha(0f);
            root.setScaleX(0.35f);
            root.setScaleY(0.35f);

            windowManager.addView(root, params);

            rootLayout = root;
            orbView = orb;
            captionView = caption;
            layoutParams = params;
            overlayAttached = true;

            if (!hiddenForMediaFullscreen) {
                orb.startAnimationLoop();
            }

            root.animate()
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(260L)
                .setInterpolator(
                    new OvershootInterpolator(1.15f)
                )
                .start();

        } catch (Exception e) {
            Log.e(
                TAG,
                "Failed to add floating bubble overlay",
                e
            );

            orb.stopAnimationLoop();

            rootLayout = null;
            orbView = null;
            captionView = null;
            layoutParams = null;
            overlayAttached = false;
        }
    }

    private void showMachinePaymentAlertOnMain(
            String notificationId, String profileId, String packageName,
            String appName, String sender, String message, boolean bankSource
    ) {
        if (mainHandler == null) return;
        ensureOverlayAttachedOnMain();
        if (rootLayout == null || windowManager == null || layoutParams == null
                || !overlayAttached || !canDrawOverlaySafely(this)) {
            Log.w(TAG, "Payment overlay unavailable; check draw-over-apps permission");
            return;
        }
        if (!paymentAlertExpanded) {
            paymentAlertExpanded = true;
            paymentSavedRootOrientation = rootLayout.getOrientation();
            paymentSavedRootVisibility = rootLayout.getVisibility();
            paymentSavedRootPaddingLeft = rootLayout.getPaddingLeft();
            paymentSavedRootPaddingTop = rootLayout.getPaddingTop();
            paymentSavedRootPaddingRight = rootLayout.getPaddingRight();
            paymentSavedRootPaddingBottom = rootLayout.getPaddingBottom();
            paymentSavedWindowWidth = layoutParams.width;
            paymentSavedWindowHeight = layoutParams.height;
            paymentSavedWindowGravity = layoutParams.gravity;
            paymentSavedWindowX = layoutParams.x;
            paymentSavedWindowY = layoutParams.y;
            paymentSavedChildVisibility = new int[rootLayout.getChildCount()];
            for (int i = 0; i < rootLayout.getChildCount(); i++) {
                paymentSavedChildVisibility[i] = rootLayout.getChildAt(i).getVisibility();
            }
        } else if (paymentAlertPanel != null) {
            rootLayout.removeView(paymentAlertPanel);
            paymentAlertPanel = null;
        }

        activePaymentNotificationId = notificationId == null ? "" : notificationId;
        activePaymentProfileId = profileId == null ? "0" : profileId;
        activePaymentPackage = packageName == null ? "" : packageName;
        activePaymentApp = appName == null ? "" : appName;
        activePaymentSender = sender == null ? "" : sender;
        activePaymentMessage = message == null ? "" : message;
        activePaymentIsBank = bankSource;

        if (orbView != null) orbView.stopAnimationLoop();
        for (int i = 0; i < rootLayout.getChildCount(); i++) rootLayout.getChildAt(i).setVisibility(View.GONE);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(16), dp(14), dp(16), dp(14));
        card.setElevation(dp(18));
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.argb(250, 15, 23, 42), Color.argb(246, 30, 41, 59)});
        bg.setCornerRadius(dp(22));
        bg.setStroke(dp(1), Color.argb(220, 129, 140, 248));
        card.setBackground(bg);

        TextView heading = new TextView(this);
        heading.setText(bankSource ? "Phát hiện chuyển khoản liên quan tiền máy" : "Khách báo cọc / thanh toán máy");
        heading.setTextColor(Color.WHITE);
        heading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        heading.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        card.addView(heading, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView source = new TextView(this);
        source.setText((activePaymentSender.isEmpty() ? "Khách hàng" : activePaymentSender)
                + "  ·  " + (activePaymentApp.isEmpty() ? "Ứng dụng nguồn" : activePaymentApp));
        source.setTextColor(Color.rgb(203, 213, 225));
        source.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        source.setPadding(0, dp(7), 0, dp(4));
        card.addView(source, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView detail = new TextView(this);
        detail.setText(bankSource
                ? "Có thông báo ngân hàng báo tiền vào liên quan giao dịch máy. Mở đơn để đối chiếu trước khi xác nhận."
                : "Có nội dung tin nhắn liên quan đặt cọc hoặc thanh toán máy. Kiểm tra thông tin trước khi lưu đơn.");
        detail.setTextColor(Color.WHITE);
        detail.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        detail.setMaxLines(3);
        detail.setEllipsize(TextUtils.TruncateAt.END);
        detail.setPadding(0, 0, 0, dp(12));
        card.addView(detail, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setGravity(Gravity.CENTER_VERTICAL);

        TextView create = new TextView(this);
        create.setText("Tạo đơn");
        create.setTextColor(Color.WHITE);
        create.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        create.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        create.setGravity(Gravity.CENTER);
        create.setPadding(dp(12), dp(11), dp(12), dp(11));
        GradientDrawable createBg = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{Color.rgb(37, 99, 235), Color.rgb(124, 58, 237)});
        createBg.setCornerRadius(dp(13));
        create.setBackground(createBg);
        create.setClickable(true);
        create.setOnClickListener(v -> completeMachinePaymentAlertOnMain("create"));
        LinearLayout.LayoutParams createLp = new LinearLayout.LayoutParams(0, dp(46), 1f);
        createLp.rightMargin = dp(6);
        actions.addView(create, createLp);

        TextView skip = new TextView(this);
        skip.setText("Bỏ qua");
        skip.setTextColor(Color.WHITE);
        skip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        skip.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        skip.setGravity(Gravity.CENTER);
        skip.setPadding(dp(12), dp(11), dp(12), dp(11));
        GradientDrawable skipBg = new GradientDrawable();
        skipBg.setColor(Color.argb(220, 71, 85, 105));
        skipBg.setCornerRadius(dp(13));
        skipBg.setStroke(dp(1), Color.argb(150, 148, 163, 184));
        skip.setBackground(skipBg);
        skip.setClickable(true);
        skip.setOnClickListener(v -> completeMachinePaymentAlertOnMain("skip"));
        actions.addView(skip, new LinearLayout.LayoutParams(0, dp(46), 1f));

        card.addView(actions, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        paymentAlertPanel = card;
        rootLayout.setOrientation(LinearLayout.VERTICAL);
        rootLayout.setPadding(dp(10), dp(10), dp(10), dp(10));
        rootLayout.addView(card, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        layoutParams.width = WindowManager.LayoutParams.MATCH_PARENT;
        layoutParams.height = WindowManager.LayoutParams.WRAP_CONTENT;
        // Center the payment/order confirmation card vertically on screen.
        // TOP + 24dp pinned it under the status bar and made the panel appear
        // excessively high on tall devices.
        layoutParams.gravity = Gravity.CENTER;
        layoutParams.x = 0;
        layoutParams.y = 0;
        rootLayout.setVisibility(View.VISIBLE);
        rootLayout.setAlpha(1f);
        rootLayout.setScaleX(1f);
        rootLayout.setScaleY(1f);
        try {
            windowManager.updateViewLayout(rootLayout, layoutParams);
        } catch (Throwable error) {
            Log.e(TAG, "Could not expand existing overlay for payment alert", error);
            dismissMachinePaymentAlertOnMain();
        }
    }

    private void completeMachinePaymentAlertOnMain(String action) {
        if (!paymentAlertExpanded) return;
        ViLuongBridgePlugin.emitMachinePaymentAlertAction(
                this, action, activePaymentNotificationId, activePaymentProfileId,
                activePaymentPackage, activePaymentApp, activePaymentSender,
                activePaymentMessage, activePaymentIsBank);
        dismissMachinePaymentAlertOnMain();

        // Creating an order opens the app's order workflow. Do not restore the
        // floating assistant orb underneath/over the order screen; close this
        // overlay session and let the wake listener resume independently.
        if ("create".equals(action)) {
            finishAndHideSessionOnMain(0L, true);
        }
    }

    private void dismissMachinePaymentAlertOnMain() {
        if (!paymentAlertExpanded || rootLayout == null || layoutParams == null) return;
        if (paymentAlertPanel != null) {
            rootLayout.removeView(paymentAlertPanel);
            paymentAlertPanel = null;
        }
        rootLayout.setOrientation(paymentSavedRootOrientation);
        rootLayout.setPadding(paymentSavedRootPaddingLeft, paymentSavedRootPaddingTop,
                paymentSavedRootPaddingRight, paymentSavedRootPaddingBottom);
        for (int i = 0; i < rootLayout.getChildCount() && i < paymentSavedChildVisibility.length; i++) {
            rootLayout.getChildAt(i).setVisibility(paymentSavedChildVisibility[i]);
        }
        layoutParams.width = paymentSavedWindowWidth;
        layoutParams.height = paymentSavedWindowHeight;
        layoutParams.gravity = paymentSavedWindowGravity;
        layoutParams.x = paymentSavedWindowX;
        layoutParams.y = paymentSavedWindowY;
        rootLayout.setVisibility(paymentSavedRootVisibility);
        paymentAlertExpanded = false;
        activePaymentNotificationId = "";
        activePaymentProfileId = "0";
        activePaymentPackage = "";
        activePaymentApp = "";
        activePaymentSender = "";
        activePaymentMessage = "";
        activePaymentIsBank = false;
        try {
            windowManager.updateViewLayout(rootLayout, layoutParams);
        } catch (Throwable error) {
            Log.w(TAG, "Could not restore assistant bubble after payment alert", error);
        }
        if (!hiddenForMediaFullscreen && orbView != null) orbView.startAnimationLoop();
    }

    private void showTrashDropTargetOnMain(boolean show) {
        if (windowManager == null) {
            return;
        }
        if (hiddenForMediaFullscreen && show) {
            return;
        }

        if (show && !trashDropTargetAttached) {
            TextView target = new TextView(this);
            target.setText("🗑  Thả để ẩn bong bóng");
            target.setTextColor(Color.WHITE);
            target.setTextSize(
                TypedValue.COMPLEX_UNIT_SP,
                13
            );
            target.setTypeface(Typeface.DEFAULT_BOLD);
            target.setGravity(Gravity.CENTER);
            target.setPadding(
                dp(20),
                dp(12),
                dp(20),
                dp(12)
            );

            GradientDrawable bg = new GradientDrawable();
            bg.setShape(GradientDrawable.RECTANGLE);
            bg.setCornerRadius(dp(28));
            bg.setColor(Color.argb(235, 190, 24, 93));
            bg.setStroke(
                dp(1),
                Color.argb(230, 253, 164, 175)
            );

            target.setBackground(bg);
            target.setElevation(dp(16));

            int type =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams lp =
                new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    dp(54),
                    type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT
                );

            lp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
            lp.y = dp(30);

            try {
                windowManager.addView(target, lp);
                trashDropTarget = target;
                trashDropTargetAttached = true;
            } catch (Exception ignored) {
            }

        } else if (
            !show
                && trashDropTargetAttached
                && trashDropTarget != null
        ) {
            try {
                windowManager.removeView(trashDropTarget);
            } catch (Exception ignored) {
            }

            trashDropTarget = null;
            trashDropTargetAttached = false;
        }
    }


    // -------------------------------------------------------------------------
    // Compact floating video window (shared Media3 session; no second player)
    // -------------------------------------------------------------------------

    private void showVideoOverlayOnMain() {
        if (videoOverlayRoot != null) {
            videoOverlayRoot.setVisibility(View.VISIBLE);
            videoOverlayRoot.bringToFront();
            return;
        }
        if (windowManager == null || !canDrawOverlaySafely(this)) {
            Log.w(TAG, "Floating video overlay unavailable: overlay permission missing.");
            return;
        }

        android.content.SharedPreferences prefs =
            getSharedPreferences("vl_native_video_overlay", MODE_PRIVATE);
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenW = dm.widthPixels;
        int screenH = dm.heightPixels;
        int defaultWidth = Math.min(dp(260), Math.max(dp(220), screenW - dp(24)));
        int defaultHeight = Math.round(defaultWidth * 0.72f);
        int initialWidth = Math.max(dp(210), Math.min(screenW - dp(16),
            prefs.getInt("width", defaultWidth)));
        int initialHeight = Math.max(dp(150), Math.min(screenH - dp(100),
            prefs.getInt("height", defaultHeight)));
        int initialX = prefs.getInt("x", Math.max(dp(8), screenW - initialWidth - dp(12)));
        int initialY = prefs.getInt("y", dp(110));
        initialX = Math.max(dp(4), Math.min(screenW - initialWidth - dp(4), initialX));
        initialY = Math.max(dp(32), Math.min(screenH - initialHeight - dp(48), initialY));

        FrameLayout root = new FrameLayout(this);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(7), dp(6), dp(7), dp(7));
        GradientDrawable glass = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{0xE82C568D, 0xE827285B, 0xE8141B35}
        );
        glass.setCornerRadius(dp(20));
        glass.setStroke(dp(1), 0xD6B9D8FF);
        panel.setBackground(glass);
        panel.setElevation(dp(18));
        root.addView(panel, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(3), 0, 0, 0);
        TextView title = new TextView(this);
        title.setText("VĨ LƯƠNG  ·  VIDEO");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        title.setSingleLine(true);
        header.addView(title, new LinearLayout.LayoutParams(0, dp(30), 1f));

        FrameLayout expand = new FrameLayout(this);
        expand.setContentDescription("Phóng to trình phát video");
        expand.setFocusable(true);
        expand.setClickable(true);
        expand.setBackground(makeVideoOverlayButtonBackground());
        View expandGlyph = new View(this) {
            private final Paint glyphPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas canvas) {
                super.onDraw(canvas);
                glyphPaint.setColor(Color.WHITE);
                glyphPaint.setStyle(Paint.Style.STROKE);
                glyphPaint.setStrokeWidth(dp(2));
                glyphPaint.setStrokeCap(Paint.Cap.ROUND);
                glyphPaint.setStrokeJoin(Paint.Join.ROUND);
                float w = getWidth();
                float h = getHeight();
                float inset = dp(8);
                float arm = dp(5);
                // Four balanced corner brackets: a true centered expand glyph,
                // independent of font metrics and OEM font substitution.
                canvas.drawLine(inset, inset + arm, inset, inset, glyphPaint);
                canvas.drawLine(inset, inset, inset + arm, inset, glyphPaint);
                canvas.drawLine(w - inset - arm, inset, w - inset, inset, glyphPaint);
                canvas.drawLine(w - inset, inset, w - inset, inset + arm, glyphPaint);
                canvas.drawLine(inset, h - inset - arm, inset, h - inset, glyphPaint);
                canvas.drawLine(inset, h - inset, inset + arm, h - inset, glyphPaint);
                canvas.drawLine(w - inset - arm, h - inset, w - inset, h - inset, glyphPaint);
                canvas.drawLine(w - inset, h - inset - arm, w - inset, h - inset, glyphPaint);
            }
        };
        expand.addView(expandGlyph, new FrameLayout.LayoutParams(-1, -1));
        expand.setElevation(dp(20));
        LinearLayout.LayoutParams expandParams = new LinearLayout.LayoutParams(dp(34), dp(32));
        expandParams.rightMargin = dp(5);
        header.addView(expand, expandParams);

        TextView close = new TextView(this);
        close.setText("✕");
        close.setContentDescription("Đóng khung video nổi");
        close.setTextColor(Color.WHITE);
        close.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        close.setGravity(Gravity.CENTER);
        close.setBackground(makeVideoOverlayButtonBackground());
        header.addView(close, new LinearLayout.LayoutParams(dp(32), dp(30)));
        panel.addView(header);

        header.setOnTouchListener(new View.OnTouchListener() {
            private int startX, startY;
            private float rawX, rawY;
            private boolean moved;
            @Override public boolean onTouch(View v, MotionEvent event) {
                if (videoOverlayLayoutParams == null || videoOverlayRoot == null) return false;
                if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    startX = videoOverlayLayoutParams.x;
                    startY = videoOverlayLayoutParams.y;
                    rawX = event.getRawX();
                    rawY = event.getRawY();
                    moved = false;
                    showVideoOverlayTrashTargetOnMain(true);
                    return true;
                }
                if (event.getActionMasked() == MotionEvent.ACTION_MOVE) {
                    float dx = event.getRawX() - rawX;
                    float dy = event.getRawY() - rawY;
                    if (Math.abs(dx) + Math.abs(dy) > dp(4)) moved = true;
                    if (moved) showVideoOverlayTrashTargetOnMain(true);
                    DisplayMetrics metrics = getResources().getDisplayMetrics();
                    videoOverlayLayoutParams.x = Math.max(dp(4), Math.min(
                        metrics.widthPixels - videoOverlayLayoutParams.width - dp(4),
                        startX + Math.round(dx)));
                    videoOverlayLayoutParams.y = Math.max(dp(32), Math.min(
                        metrics.heightPixels - videoOverlayLayoutParams.height - dp(48),
                        startY + Math.round(dy)));
                    try { windowManager.updateViewLayout(videoOverlayRoot, videoOverlayLayoutParams); }
                    catch (Throwable ignored) {}
                    return true;
                }
                if (event.getActionMasked() == MotionEvent.ACTION_UP) {
                    showVideoOverlayTrashTargetOnMain(false);
                    if (moved && videoOverlayLayoutParams != null) {
                        DisplayMetrics metrics = getResources().getDisplayMetrics();
                        boolean droppedOnTrash = event.getRawY() >= metrics.heightPixels - dp(118)
                            && Math.abs(event.getRawX() - metrics.widthPixels / 2f) <= dp(110);
                        if (droppedOnTrash) {
                            stopAndCloseVideoOverlayOnMain();
                            return true;
                        }
                        int left = dp(4);
                        int right = Math.max(left,
                            metrics.widthPixels - videoOverlayLayoutParams.width - dp(4));
                        videoOverlayLayoutParams.x =
                            videoOverlayLayoutParams.x + videoOverlayLayoutParams.width / 2
                                < metrics.widthPixels / 2 ? left : right;
                        saveVideoOverlayGeometryOnMain();
                        try { windowManager.updateViewLayout(videoOverlayRoot, videoOverlayLayoutParams); }
                        catch (Throwable ignored) {}
                    }
                    return true;
                }
                if (event.getActionMasked() == MotionEvent.ACTION_CANCEL) {
                    showVideoOverlayTrashTargetOnMain(false);
                    return true;
                }
                return false;
            }
        });
        close.setOnClickListener(v -> stopAndCloseVideoOverlayOnMain());
        expand.setOnClickListener(v -> {
            try {
                Intent playerIntent = new Intent(this, NativeVideoPlayerActivity.class);
                playerIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(playerIntent);
                removeVideoOverlayOnMain();
            } catch (Throwable error) {
                Log.e(TAG, "Could not expand floating video player", error);
            }
        });

        PlayerView playerView = new PlayerView(this);
        playerView.setUseController(false);
        playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        playerView.setBackgroundColor(Color.BLACK);
        LinearLayout.LayoutParams videoParams =
            new LinearLayout.LayoutParams(-1, 0, 1f);
        panel.addView(playerView, videoParams);

        LinearLayout controls = new LinearLayout(this);
        controls.setGravity(Gravity.CENTER_VERTICAL);
        controls.setPadding(dp(2), dp(3), dp(20), 0);
        TextView play = new TextView(this);
        play.setText("▶");
        play.setTextColor(Color.WHITE);
        play.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        play.setGravity(Gravity.CENTER);
        play.setBackground(makeVideoOverlayButtonBackground());
        controls.addView(play, new LinearLayout.LayoutParams(dp(36), dp(32)));
        TextView headphones = new TextView(this);
        headphones.setText("🎧");
        headphones.setContentDescription("Ẩn khung nổi và tiếp tục phát âm thanh nền");
        headphones.setTextColor(Color.WHITE);
        headphones.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        headphones.setGravity(Gravity.CENTER);
        headphones.setBackground(makeVideoOverlayButtonBackground());
        LinearLayout.LayoutParams headphonesParams = new LinearLayout.LayoutParams(dp(36), dp(32));
        headphonesParams.leftMargin = dp(4);
        controls.addView(headphones, headphonesParams);
        SeekBar seek = new SeekBar(this);
        seek.setMax(1000);
        LinearLayout.LayoutParams seekParams = new LinearLayout.LayoutParams(0, dp(34), 1f);
        seekParams.leftMargin = dp(5);
        controls.addView(seek, seekParams);
        panel.addView(controls);

        TextView resize = new TextView(this);
        resize.setText("◢");
        resize.setTextColor(Color.WHITE);
        resize.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21);
        resize.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        resize.setGravity(Gravity.CENTER);
        resize.setContentDescription("Kéo để thay đổi kích thước khung video");
        resize.setBackground(makeVideoOverlayResizeHandleBackground());
        resize.setAlpha(1f);
        // The content panel is elevated at 18dp. Keep the resize handle above
        // that panel so its ruby glass background cannot be covered by it.
        resize.setElevation(dp(30));
        resize.setTranslationZ(dp(4));
        FrameLayout.LayoutParams resizeParams =
            new FrameLayout.LayoutParams(dp(42), dp(42), Gravity.BOTTOM | Gravity.RIGHT);
        resizeParams.rightMargin = dp(2);
        resizeParams.bottomMargin = dp(2);
        root.addView(resize, resizeParams);
        resize.setOnTouchListener(new View.OnTouchListener() {
            private int startWidth, startHeight;
            private float rawX, rawY;
            @Override public boolean onTouch(View v, MotionEvent event) {
                if (videoOverlayLayoutParams == null || videoOverlayRoot == null) return false;
                if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    startWidth = videoOverlayLayoutParams.width;
                    startHeight = videoOverlayLayoutParams.height;
                    rawX = event.getRawX();
                    rawY = event.getRawY();
                    return true;
                }
                if (event.getActionMasked() == MotionEvent.ACTION_MOVE) {
                    DisplayMetrics metrics = getResources().getDisplayMetrics();
                    int maxWidth = Math.max(dp(220), metrics.widthPixels - dp(16));
                    int maxHeight = Math.max(dp(160), metrics.heightPixels - dp(96));
                    int nextWidth = Math.max(dp(210), Math.min(maxWidth,
                        startWidth + Math.round(event.getRawX() - rawX)));
                    int nextHeight = Math.max(dp(150), Math.min(maxHeight,
                        startHeight + Math.round(event.getRawY() - rawY)));
                    videoOverlayLayoutParams.width = nextWidth;
                    videoOverlayLayoutParams.height = nextHeight;
                    videoParams.height = 0;
                    videoParams.weight = 1f;
                    try {
                        windowManager.updateViewLayout(videoOverlayRoot, videoOverlayLayoutParams);
                    } catch (Throwable ignored) {}
                    return true;
                }
                if (event.getActionMasked() == MotionEvent.ACTION_UP
                        || event.getActionMasked() == MotionEvent.ACTION_CANCEL) {
                    saveVideoOverlayGeometryOnMain();
                    return true;
                }
                return true;
            }
        });

        play.setOnClickListener(v -> {
            MediaController controller = videoOverlayController;
            if (controller == null) return;
            if (controller.isPlaying()) controller.pause();
            else controller.play();
        });
        headphones.setOnClickListener(v -> {
            // Detach only the floating surface/controller. The existing local
            // Media3 session keeps playing and remains available to system controls.
            removeVideoOverlayOnMain();
        });
        seek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar bar, int progress, boolean fromUser) {}
            @Override public void onStartTrackingTouch(SeekBar bar) { videoOverlayScrubbing = true; }
            @Override public void onStopTrackingTouch(SeekBar bar) {
                MediaController controller = videoOverlayController;
                if (controller != null && controller.getDuration() > 0L) {
                    controller.seekTo(controller.getDuration() * bar.getProgress() / 1000L);
                }
                videoOverlayScrubbing = false;
                updateVideoOverlayProgressOnMain();
            }
        });

        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            initialWidth, initialHeight, type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = initialX;
        params.y = initialY;

        try {
            windowManager.addView(root, params);
            videoOverlayRoot = root;
            videoOverlayPanel = panel;
            videoOverlayPlayerView = playerView;
            videoOverlayPlayButton = play;
            videoOverlaySeekBar = seek;
            videoOverlayResizeHandle = resize;
            videoOverlayVideoSurface = playerView;
            videoOverlayLayoutParams = params;
            connectVideoOverlayControllerOnMain();
            mainHandler.removeCallbacks(videoOverlayProgressTicker);
            mainHandler.post(videoOverlayProgressTicker);
            root.setAlpha(0f);
            root.animate().alpha(1f).setDuration(180L).start();
        } catch (Throwable error) {
            Log.e(TAG, "Could not attach floating video overlay", error);
            removeVideoOverlayOnMain();
        }
    }

    private void saveVideoOverlayGeometryOnMain() {
        if (videoOverlayLayoutParams == null) return;
        getSharedPreferences("vl_native_video_overlay", MODE_PRIVATE).edit()
            .putInt("x", videoOverlayLayoutParams.x)
            .putInt("y", videoOverlayLayoutParams.y)
            .putInt("width", videoOverlayLayoutParams.width)
            .putInt("height", videoOverlayLayoutParams.height)
            .apply();
    }

    private GradientDrawable makeVideoOverlayButtonBackground() {
        GradientDrawable shape = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{0xFF3984D8, 0xFF563CC0});
        shape.setCornerRadius(dp(12));
        shape.setStroke(dp(1), 0x99D8EDFF);
        return shape;
    }

    /** High-contrast translucent ruby handle so resize affordance is easy to spot. */
    private GradientDrawable makeVideoOverlayResizeHandleBackground() {
        GradientDrawable shape = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{0xFFFF8DA8, 0xF8FF174F, 0xF2C9003D});
        shape.setCornerRadius(dp(15));
        shape.setStroke(dp(2), 0xFFFFE6ED);
        return shape;
    }

    private void connectVideoOverlayControllerOnMain() {
        if (videoOverlayRoot == null || videoOverlayPlayerView == null) return;
        // The local-file player owns NativeVideoPlaybackService. Never attach
        // this overlay to the separate music or online-Web playback sessions.
        SessionToken token = new SessionToken(this,
            new ComponentName(this, NativeVideoPlaybackService.class));
        ListenableFuture<MediaController> future =
            new MediaController.Builder(this, token).buildAsync();
        videoOverlayControllerFuture = future;
        future.addListener(() -> mainHandler.post(() -> {
            if (videoOverlayRoot == null || future.isCancelled()) {
                MediaController.releaseFuture(future);
                return;
            }
            try {
                MediaController controller = future.get();
                videoOverlayController = controller;
                videoOverlayPlayerView.setPlayer(controller);
                controller.addListener(videoOverlayPlayerListener);
                updateVideoOverlayProgressOnMain();
            } catch (Throwable error) {
                Log.e(TAG, "Floating video could not connect to the shared Media3 session", error);
                removeVideoOverlayOnMain();
            }
        }), Runnable::run);
    }

    private void updateVideoOverlayProgressOnMain() {
        MediaController controller = videoOverlayController;
        SeekBar seek = videoOverlaySeekBar;
        if (controller == null || seek == null || videoOverlayScrubbing) return;
        long duration = controller.getDuration();
        long position = controller.getCurrentPosition();
        if (duration > 0L && duration != androidx.media3.common.C.TIME_UNSET) {
            seek.setProgress((int) Math.max(0L, Math.min(1000L, position * 1000L / duration)));
        } else {
            seek.setProgress(0);
        }
        if (videoOverlayPlayButton != null) {
            videoOverlayPlayButton.setText(controller.isPlaying() ? "Ⅱ" : "▶");
        }
    }

    private void stopAndCloseVideoOverlayOnMain() {
        MediaController controller = videoOverlayController;
        if (controller != null) {
            try {
                // Use the dedicated local-video session command so the service
                // writes its explicit-stop tombstone, clears the queue and drops
                // the media notification instead of leaving a stopped item alive.
                androidx.media3.session.SessionCommand stopCommand =
                    new androidx.media3.session.SessionCommand("vl.video.STOP", new android.os.Bundle());
                controller.sendCustomCommand(stopCommand, android.os.Bundle.EMPTY);
            } catch (Throwable error) {
                Log.w(TAG, "Could not stop local video from floating close button", error);
                try { controller.stop(); } catch (Throwable ignored) {}
            }
        }
        removeVideoOverlayOnMain();
    }

    private void showVideoOverlayTrashTargetOnMain(boolean show) {
        if (windowManager == null) return;
        if (!show) {
            if (videoOverlayTrashTargetAttached && videoOverlayTrashTarget != null) {
                try { windowManager.removeView(videoOverlayTrashTarget); } catch (Throwable ignored) {}
            }
            videoOverlayTrashTarget = null;
            videoOverlayTrashTargetAttached = false;
            return;
        }
        if (videoOverlayTrashTargetAttached) return;
        TextView target = new TextView(this);
        target.setText("🗑  Thả để dừng video");
        target.setTextColor(Color.WHITE);
        target.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        target.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        target.setGravity(Gravity.CENTER);
        target.setPadding(dp(20), dp(12), dp(20), dp(12));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(28));
        bg.setColor(Color.argb(238, 210, 12, 68));
        bg.setStroke(dp(1), Color.argb(245, 255, 235, 240));
        target.setBackground(bg);
        target.setElevation(dp(22));
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, dp(54), type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        lp.y = dp(30);
        try {
            windowManager.addView(target, lp);
            videoOverlayTrashTarget = target;
            videoOverlayTrashTargetAttached = true;
        } catch (Throwable error) {
            Log.w(TAG, "Could not show local video trash target", error);
        }
    }

    private void removeVideoOverlayOnMain() {
        showVideoOverlayTrashTargetOnMain(false);
        boolean wasRequested = videoOverlayRequested;
        videoOverlayRequested = false;
        mainHandler.removeCallbacks(videoOverlayProgressTicker);
        PlayerView view = videoOverlayPlayerView;
        MediaController controller = videoOverlayController;
        videoOverlayPlayerView = null;
        videoOverlayController = null;
        if (controller != null) {
            try { controller.removeListener(videoOverlayPlayerListener); } catch (Throwable ignored) {}
        }
        if (view != null) {
            try { view.setPlayer(null); } catch (Throwable ignored) {}
        }
        FrameLayout root = videoOverlayRoot;
        videoOverlayRoot = null;
        videoOverlayPanel = null;
        videoOverlayPlayButton = null;
        videoOverlaySeekBar = null;
        videoOverlayResizeHandle = null;
        videoOverlayVideoSurface = null;
        videoOverlayLayoutParams = null;
        if (root != null && windowManager != null) {
            try { if (root.isAttachedToWindow()) windowManager.removeViewImmediate(root); }
            catch (Throwable ignored) {}
        }
        ListenableFuture<MediaController> future = videoOverlayControllerFuture;
        videoOverlayControllerFuture = null;
        if (future != null) {
            try { MediaController.releaseFuture(future); } catch (Throwable ignored) {}
        }
        if (wasRequested || root != null) ViLuongBridgePlugin.emitNativeVideoActivityActive(false);
    }

    private void removeOverlayImmediatelyOnMain() {
        if (orbView != null) {
            orbView.setLockedPresentation(false);
            orbView.stopAnimationLoop();
        }

        if (rootLayout != null && windowManager != null) {
            try {
                rootLayout.animate().cancel();

                if (rootLayout.isAttachedToWindow()) {
                    windowManager.removeViewImmediate(rootLayout);
                }
            } catch (Exception ignored) {
            }
        }

        showTrashDropTargetOnMain(false);

        rootLayout = null;
        orbView = null;
        captionView = null;
        paymentAlertPanel = null;
        paymentAlertExpanded = false;
        activePaymentNotificationId = "";
        activePaymentMessage = "";
        layoutParams = null;
        overlayAttached = false;
        expandedForLockedSession = false;
    }

    private int clampX(
        int x,
        int screenW,
        int viewSize
    ) {
        return Math.max(
            dp(4),
            Math.min(
                Math.max(dp(4), screenW - viewSize - dp(4)),
                x
            )
        );
    }

    private int clampY(
        int y,
        int screenH,
        int viewSize
    ) {
        return Math.max(
            dp(36),
            Math.min(
                Math.max(dp(36), screenH - viewSize - dp(48)),
                y
            )
        );
    }

    private boolean isDeviceLocked() {
        try {
            KeyguardManager km =
                (KeyguardManager) getSystemService(KEYGUARD_SERVICE);

            return km != null && km.isKeyguardLocked();

        } catch (Exception ignored) {
            return false;
        }
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }

    public static void postWakeTapNotification(
        Context context,
        String remainder,
        String bodyText
    ) {
        if (context == null) {
            return;
        }

        try {
            NotificationManager nm =
                (NotificationManager) context.getSystemService(
                    Context.NOTIFICATION_SERVICE
                );

            if (nm == null) {
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                    WAKE_ALERT_CHANNEL_ID,
                    "Kích hoạt Trợ lý Vĩ Lương",
                    NotificationManager.IMPORTANCE_HIGH
                );

                ch.setDescription(
                    "Hiển thị lối tắt chạm mở nhanh khi Android giới hạn bong bóng nổi hoặc mở từ nền."
                );

                ch.setSound(null, null);
                ch.enableVibration(false);

                nm.createNotificationChannel(ch);
            }

            Intent wakeIntent = new Intent(
                context,
                MainActivity.class
            );

            wakeIntent.putExtra(
                MainActivity.EXTRA_LOCK_SCREEN_WAKE,
                true
            );

            wakeIntent.putExtra(
                MainActivity.EXTRA_WAKE_WORD_DETECTED,
                remainder == null || remainder.isEmpty()
            );

            if (remainder != null && !remainder.isEmpty()) {
                wakeIntent.putExtra(
                    MainActivity.EXTRA_PENDING_VOICE_COMMAND,
                    remainder
                );

                wakeIntent.putExtra(
                    MainActivity.EXTRA_SKIP_AUTO_LISTEN,
                    true
                );
            }

            wakeIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            MainActivity.authorizeInternalWakeIntent(wakeIntent);

            PendingIntent pi = PendingIntent.getActivity(
                context,
                4019,
                wakeIntent,
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_IMMUTABLE
                        | PendingIntent.FLAG_UPDATE_CURRENT
                    : PendingIntent.FLAG_UPDATE_CURRENT
            );

            Notification.Builder b =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(
                        context,
                        WAKE_ALERT_CHANNEL_ID
                    )
                    : new Notification.Builder(context);

            Notification n = b
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle("Trợ lý Vĩ Lương đang sẵn sàng")
                .setContentText(
                    bodyText != null
                        ? bodyText
                        : "Chạm để mở trợ lý giọng nói"
                )
                .setAutoCancel(true)
                .setTimeoutAfter(9000L)
                .setContentIntent(pi)
                .build();

            nm.notify(WAKE_ALERT_NOTIFICATION_ID, n);

        } catch (Exception ignored) {
        }
    }

    // -------------------------------------------------------------------------
    // Custom Liquid Glass 3D Sphere View (Blue · Cyan/Teal · Violet)
    // -------------------------------------------------------------------------

    private static final class LiquidGlassBubbleView extends View {

        private final Paint glowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint corePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint auroraPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint specularPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint rimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint spinnerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint barPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint imagePaint =
            new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        private final Paint electricPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

        private final Bitmap orbBitmap;
        private final Bitmap lockedOrbBitmap;
        private boolean lockedPresentation = false;
        private final Matrix shaderMatrix = new Matrix();
        private final RectF arcRect = new RectF();
        private final RectF specRect = new RectF();

        private ValueAnimator loopAnimator;
        private float phase = 0f;
        private float targetLevel = 0f;
        private float smoothLevel = 0f;
        private BubbleState state = BubbleState.IDLE;

        LiquidGlassBubbleView(Context context) {
            super(context);

            Bitmap loaded = null;
            try (
                java.io.InputStream in =
                    context.getAssets().open("viluong_assistant_mark.png")
            ) {
                loaded = BitmapFactory.decodeStream(in);
            } catch (Exception error) {
                Log.e(TAG, "Unable to load original transparent VL assistant mark", error);
            }
            orbBitmap = loaded;

            Bitmap lockedLoaded = null;
            try (
                java.io.InputStream in =
                    context.getAssets().open("viluong_lock_assistant.webp")
            ) {
                lockedLoaded = BitmapFactory.decodeStream(in);
            } catch (Exception error) {
                Log.e(TAG, "Unable to load the exact 3D lock-screen assistant artwork", error);
            }
            lockedOrbBitmap = lockedLoaded;

            imagePaint.setFilterBitmap(true);
            imagePaint.setDither(true);

            rimPaint.setStyle(Paint.Style.STROKE);
            ringPaint.setStyle(Paint.Style.STROKE);
            spinnerPaint.setStyle(Paint.Style.STROKE);
            spinnerPaint.setStrokeCap(Paint.Cap.ROUND);

            barPaint.setStyle(Paint.Style.FILL);
            barPaint.setColor(Color.argb(242, 255, 255, 255));

        }

        /**
         * Render the supplied Vĩ Lương BUSINESS 3D artwork without redrawing,
         * recoloring or rebuilding any part of its logo. Four live electric
         * streaks are a separate overlay around the glass orb.
         */
        private void drawLockedAssistantArtwork(Canvas canvas, float w, float h, float pulse) {
            if (lockedOrbBitmap == null) return;

            float imageSize = Math.min(w, h) * 0.985f;
            float cx = w * 0.5f;
            float cy = h * 0.5f;
            float drawSize = imageSize * pulse;
            RectF imageRect = new RectF(
                cx - drawSize * 0.5f,
                cy - drawSize * 0.5f,
                cx + drawSize * 0.5f,
                cy + drawSize * 0.5f
            );

            glowPaint.setStyle(Paint.Style.FILL);
            glowPaint.setShader(new android.graphics.RadialGradient(
                cx, cy, imageSize * 0.53f,
                new int[] {
                    Color.argb(72, 30, 150, 255),
                    Color.argb(40, 102, 72, 255),
                    Color.argb(0, 12, 28, 82)
                },
                null,
                Shader.TileMode.CLAMP
            ));
            canvas.drawCircle(cx, cy, imageSize * 0.53f, glowPaint);
            glowPaint.setShader(null);

            // This bitmap is the exact supplied generated image. Keep its pixels intact.
            canvas.drawBitmap(lockedOrbBitmap, null, imageRect, imagePaint);
            drawFourRotatingVerticalLightning(canvas, cx, cy, imageSize * 0.47f);
        }

        /**
         * Four individually coloured vertical lightning bolts descend around the
         * orb and rotate using the existing LiquidGlassBubbleView animation phase.
         */
        private void drawFourRotatingVerticalLightning(
                Canvas canvas, float cx, float cy, float radius
        ) {
            final int[][] colors = new int[][] {
                {35, 225, 255},
                {45, 135, 255},
                {157, 86, 255},
                {255, 76, 196}
            };

            for (int boltIndex = 0; boltIndex < 4; boltIndex++) {
                float angle = phase * 0.92f + boltIndex * (float) (Math.PI * 0.5d);
                float orbitX = cx + (float) Math.cos(angle) * radius * 0.78f;
                float orbitY = cy + (float) Math.sin(angle) * radius * 0.20f;
                float topY = orbitY - radius * 0.39f;
                float bottomY = orbitY + radius * 0.48f;
                float depth = 0.42f + 0.58f
                    * (0.5f + 0.5f * (float) Math.cos(angle));
                int alpha = Math.max(80, Math.min(238,
                    Math.round((120f + 112f * depth)
                        * (0.82f + 0.18f * (float) Math.sin(phase * 4.3f + boltIndex)))
                ));
                int red = colors[boltIndex][0];
                int green = colors[boltIndex][1];
                int blue = colors[boltIndex][2];

                android.graphics.Path bolt = new android.graphics.Path();
                final int segments = 10;
                for (int segment = 0; segment <= segments; segment++) {
                    float t = segment / (float) segments;
                    float y = topY + (bottomY - topY) * t;
                    float jag = (float) Math.sin(
                        phase * 5.8f + boltIndex * 2.1f + segment * 2.7f
                    ) * dp(3) * (0.45f + depth * 0.55f);
                    float secondary = (float) Math.sin(
                        phase * 3.7f - segment * 1.9f + boltIndex
                    ) * dp(2);
                    float x = orbitX + jag + secondary;
                    if (segment == 0) bolt.moveTo(x, y);
                    else bolt.lineTo(x, y);
                }

                electricPaint.setStyle(Paint.Style.STROKE);
                electricPaint.setStrokeCap(Paint.Cap.ROUND);
                electricPaint.setStrokeJoin(Paint.Join.ROUND);
                electricPaint.setColor(Color.argb(alpha, red, green, blue));
                electricPaint.setStrokeWidth(dp(4));
                electricPaint.setShadowLayer(
                    dp(12), 0f, 0f, Color.argb(alpha, red, green, blue)
                );
                canvas.drawPath(bolt, electricPaint);

                electricPaint.setShadowLayer(0f, 0f, 0f, Color.TRANSPARENT);
                electricPaint.setColor(Color.argb(
                    Math.min(255, alpha + 24), 235, 250, 255
                ));
                electricPaint.setStrokeWidth(dp(2));
                canvas.drawPath(bolt, electricPaint);

                for (int branchIndex = 2; branchIndex <= 8; branchIndex += 3) {
                    float t = branchIndex / (float) segments;
                    float y = topY + (bottomY - topY) * t;
                    float jag = (float) Math.sin(
                        phase * 5.8f + boltIndex * 2.1f + branchIndex * 2.7f
                    ) * dp(3) * (0.45f + depth * 0.55f);
                    float sx = orbitX + jag;
                    float direction = (branchIndex % 2 == 0) ? 1f : -1f;
                    android.graphics.Path spark = new android.graphics.Path();
                    spark.moveTo(sx, y);
                    spark.lineTo(sx + direction * dp(7), y + dp(4));
                    spark.lineTo(sx + direction * dp(12), y + dp(2));
                    electricPaint.setColor(Color.argb(alpha, red, green, blue));
                    electricPaint.setStrokeWidth(dp(1));
                    electricPaint.setShadowLayer(
                        dp(5), 0f, 0f, Color.argb(alpha, red, green, blue)
                    );
                    canvas.drawPath(spark, electricPaint);
                }
                electricPaint.setShadowLayer(0f, 0f, 0f, Color.TRANSPARENT);
            }
        }

        private void drawElectricArc(
                Canvas canvas,
                float cx,
                float cy,
                float radius,
                float startDegrees,
                float sweepDegrees,
                int red,
                int green,
                int blue,
                float strength
        ) {
            if (strength <= 0f) return;

            float flicker = 0.72f + 0.28f
                * (float) Math.sin(phase * 5.5f + startDegrees);
            int alpha = Math.max(0, Math.min(255,
                Math.round((55f + 190f * strength) * flicker)
            ));

            android.graphics.Path bolt = new android.graphics.Path();
            final int segments = 30;
            for (int i = 0; i <= segments; i++) {
                float t = i / (float) segments;
                float angle = (float) Math.toRadians(
                    startDegrees + sweepDegrees * t
                );
                float jitter = (
                    (float) Math.sin(i * 1.73f + phase * 5.0f) * dp(1)
                    + (float) Math.sin(i * 3.11f - phase * 3.0f) * dp(1)
                ) * strength;
                float rr = radius + jitter;
                float x = cx + (float) Math.cos(angle) * rr;
                float y = cy + (float) Math.sin(angle) * rr;
                if (i == 0) bolt.moveTo(x, y);
                else bolt.lineTo(x, y);
            }

            electricPaint.setStyle(Paint.Style.STROKE);
            electricPaint.setStrokeCap(Paint.Cap.ROUND);
            electricPaint.setStrokeJoin(Paint.Join.ROUND);
            electricPaint.setColor(Color.argb(alpha, red, green, blue));
            electricPaint.setStrokeWidth(Math.max(1f, dp(3) * strength));
            electricPaint.setShadowLayer(
                Math.max(1f, dp(6) * strength),
                0f,
                0f,
                Color.argb(alpha, red, green, blue)
            );
            canvas.drawPath(bolt, electricPaint);

            electricPaint.setShadowLayer(0f, 0f, 0f, Color.TRANSPARENT);
            electricPaint.setColor(Color.argb(
                Math.min(255, alpha + 28), 235, 250, 255
            ));
            electricPaint.setStrokeWidth(Math.max(1f, dp(1)));
            canvas.drawPath(bolt, electricPaint);

            if (strength >= 0.42f) {
                for (int i = 6; i <= 24; i += 9) {
                    float t = i / (float) segments;
                    float angle = (float) Math.toRadians(
                        startDegrees + sweepDegrees * t
                    );
                    float sx = cx + (float) Math.cos(angle) * radius;
                    float sy = cy + (float) Math.sin(angle) * radius;
                    float radialX = (float) Math.cos(angle);
                    float radialY = (float) Math.sin(angle);
                    float tangentX = -radialY;
                    float tangentY = radialX;
                    float direction = (i % 2 == 0) ? 1f : -1f;
                    float reach = dp(9) * strength;

                    android.graphics.Path branch = new android.graphics.Path();
                    branch.moveTo(sx, sy);
                    branch.lineTo(
                        sx + radialX * reach * 0.45f
                            + tangentX * dp(2) * direction,
                        sy + radialY * reach * 0.45f
                            + tangentY * dp(2) * direction
                    );
                    branch.lineTo(
                        sx + radialX * reach
                            - tangentX * dp(2) * direction,
                        sy + radialY * reach
                            - tangentY * dp(2) * direction
                    );

                    electricPaint.setColor(Color.argb(
                        Math.min(255, alpha + 20), red, green, blue
                    ));
                    electricPaint.setStrokeWidth(Math.max(1f, dp(1) * strength));
                    electricPaint.setShadowLayer(
                        Math.max(1f, dp(3) * strength),
                        0f,
                        0f,
                        Color.argb(alpha, red, green, blue)
                    );
                    canvas.drawPath(branch, electricPaint);
                }
            }
            electricPaint.setShadowLayer(0f, 0f, 0f, Color.TRANSPARENT);
        }

        private int dp(int value) {
            return Math.round(
                TypedValue.applyDimension(
                    TypedValue.COMPLEX_UNIT_DIP,
                    value,
                    getResources().getDisplayMetrics()
                )
            );
        }

        void setBubbleState(BubbleState next) {
            this.state = next != null
                ? next
                : BubbleState.IDLE;

            if (this.state != BubbleState.LISTENING) {
                this.targetLevel = 0f;
            }

            invalidate();
        }

        void setLockedPresentation(boolean enabled) {
            if (lockedPresentation == enabled) return;
            lockedPresentation = enabled;
            invalidate();
        }

        void setAudioLevel(float level01) {
            this.targetLevel = Math.max(
                0f,
                Math.min(1f, level01)
            );
        }

        void startAnimationLoop() {
            if (
                loopAnimator != null
                    && loopAnimator.isRunning()
            ) {
                return;
            }

            loopAnimator = ValueAnimator.ofFloat(
                0f,
                (float) (Math.PI * 2.0)
            );

            loopAnimator.setDuration(2600L);
            loopAnimator.setRepeatCount(ValueAnimator.INFINITE);

            loopAnimator.setInterpolator(
                new LinearInterpolator()
            );

            loopAnimator.addUpdateListener(anim -> {
                phase = (float) anim.getAnimatedValue();

                smoothLevel +=
                    (targetLevel - smoothLevel) * 0.28f;

                // Preserve the original full-rate Liquid Glass animation. Do not
                // throttle its gradients, reflections, rings, electric arcs or pulse.
                invalidate();
            });

            loopAnimator.start();
        }

        void stopAnimationLoop() {
            if (loopAnimator != null) {
                loopAnimator.cancel();
                loopAnimator = null;
            }
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);

            float w = getWidth();
            float h = getHeight();

            if (w <= 0 || h <= 0) {
                return;
            }

            if (orbBitmap != null || (lockedPresentation && lockedOrbBitmap != null)) {
                float pulse;
                if (state == BubbleState.LISTENING) {
                    pulse = 1.0f + 0.018f * smoothLevel
                        + 0.004f * (float) Math.sin(phase * 3f);
                } else if (state == BubbleState.THINKING) {
                    pulse = 1.0f + 0.007f * (float) Math.sin(phase * 2.5f);
                } else if (state == BubbleState.SPEAKING) {
                    pulse = 1.0f + 0.010f * (float) Math.sin(phase * 4f);
                } else {
                    pulse = 1.0f + 0.008f * (float) Math.sin(phase * 2f);
                }

                if (lockedPresentation && lockedOrbBitmap != null) {
                    drawLockedAssistantArtwork(canvas, w, h, pulse);
                    return;
                }

                float imageSize = Math.min(w, h) * 0.84f;
                float dw = imageSize * pulse;
                float dh = dw;

                // Two independently rotating blue/red glass orbits. The logo bitmap
                // remains untouched; only the light rings and subtle sparkles animate.
                float logoCenterX = w * 0.5f;
                float logoCenterY = imageSize * 0.5f + dp(1);
                float orbitRadius = imageSize * 0.515f;
                RectF orbitRect = new RectF(
                    logoCenterX - orbitRadius,
                    logoCenterY - orbitRadius,
                    logoCenterX + orbitRadius,
                    logoCenterY + orbitRadius
                );
                int transparent = Color.argb(0, 255, 255, 255);
                SweepGradient blueRedOrbit = new SweepGradient(
                    logoCenterX, logoCenterY,
                    new int[] {
                        Color.rgb(0, 105, 255),
                        Color.argb(20, 0, 105, 255),
                        transparent,
                        Color.rgb(255, 45, 65),
                        Color.argb(18, 255, 45, 65),
                        transparent,
                        Color.rgb(0, 105, 255)
                    },
                    null
                );
                Matrix orbitMatrix = new Matrix();
                orbitMatrix.setRotate((float) Math.toDegrees(phase), logoCenterX, logoCenterY);
                blueRedOrbit.setLocalMatrix(orbitMatrix);
                ringPaint.setShader(blueRedOrbit);
                ringPaint.setStyle(Paint.Style.STROKE);
                ringPaint.setStrokeWidth(Math.max(dp(2), w * 0.025f));
                ringPaint.setAlpha(205);
                canvas.drawOval(orbitRect, ringPaint);

                SweepGradient counterOrbit = new SweepGradient(
                    logoCenterX, logoCenterY,
                    new int[] {
                        Color.argb(15, 0, 105, 255),
                        Color.rgb(40, 160, 255),
                        transparent,
                        Color.rgb(255, 65, 90),
                        transparent,
                        Color.argb(15, 0, 105, 255)
                    },
                    null
                );
                Matrix counterMatrix = new Matrix();
                counterMatrix.setRotate((float) -Math.toDegrees(phase * 0.72f), logoCenterX, logoCenterY);
                counterOrbit.setLocalMatrix(counterMatrix);
                ringPaint.setShader(counterOrbit);
                ringPaint.setStrokeWidth(Math.max(dp(1), w * 0.012f));
                ringPaint.setAlpha(145);
                RectF innerOrbit = new RectF(orbitRect);
                innerOrbit.inset(dp(4), dp(4));
                canvas.drawOval(innerOrbit, ringPaint);
                ringPaint.setShader(null);
                ringPaint.setAlpha(255);

                Paint sparklePaint = specularPaint;
                sparklePaint.setStyle(Paint.Style.FILL);
                for (int i = 0; i < 4; i++) {
                    double angle = phase * (i % 2 == 0 ? 1.0 : -0.72)
                        + i * Math.PI * 0.5;
                    float sx = logoCenterX + (float) Math.cos(angle) * orbitRadius;
                    float sy = logoCenterY + (float) Math.sin(angle) * orbitRadius;
                    float twinkle = 0.45f + 0.55f
                        * (float) Math.sin(phase * 2.4f + i * 1.7f);
                    sparklePaint.setColor(Color.argb(
                        (int) (70 + 150 * twinkle), 235, 248, 255
                    ));
                    canvas.drawCircle(sx, sy, Math.max(dp(1), dp(1) * twinkle), sparklePaint);
                }

                float electricStrength =
                    state == BubbleState.LISTENING ? 1.0f
                        : state == BubbleState.THINKING ? 0.58f
                        : state == BubbleState.SPEAKING ? 0.42f
                        : 0.20f;
                drawElectricArc(
                    canvas, logoCenterX, logoCenterY, orbitRadius * 1.015f,
                    112f, 150f, 35, 175, 255, electricStrength
                );
                drawElectricArc(
                    canvas, logoCenterX, logoCenterY, orbitRadius * 1.015f,
                    -62f, 150f, 255, 55, 78, electricStrength
                );

                RectF imageRect = new RectF(
                    logoCenterX - dw * 0.5f,
                    logoCenterY - dh * 0.5f,
                    logoCenterX + dw * 0.5f,
                    logoCenterY + dh * 0.5f
                );

                canvas.drawBitmap(
                    orbBitmap,
                    null,
                    imageRect,
                    imagePaint
                );

                float centerX = w * 0.5f;
                float baseline = h * 0.965f;

                int count = 9;

                float barWidth = Math.max(
                    1.8f,
                    w * 0.025f
                );

                float gap = w * 0.025f;
                float total =
                    count * barWidth + (count - 1) * gap;

                float start = centerX - total * 0.5f;

                for (int i = 0; i < count; i++) {
                    float wave =
                        0.5f + 0.5f * (float) Math.sin(
                            phase * (
                                state == BubbleState.SPEAKING
                                    ? 5.2f
                                    : 3.8f
                            ) + i * 0.72f
                        );

                    float height;

                    if (state == BubbleState.LISTENING) {
                        height = h * (
                            0.018f
                                + 0.075f * wave
                                + 0.035f * smoothLevel
                        );

                    } else if (state == BubbleState.SPEAKING) {
                        height = h * (
                            0.020f + 0.060f * wave
                        );

                    } else if (state == BubbleState.THINKING) {
                        height = h * (0.018f + 0.052f * wave);
                    } else {
                        height = h * (0.010f + 0.030f * wave);
                    }

                    int[] colors = new int[]{
                        Color.rgb(37, 99, 235),
                        Color.rgb(59, 130, 246),
                        Color.rgb(99, 102, 241),
                        Color.rgb(124, 58, 237),
                        Color.rgb(168, 85, 247),
                        Color.rgb(192, 38, 211),
                        Color.rgb(219, 39, 119),
                        Color.rgb(239, 68, 68),
                        Color.rgb(220, 38, 38)
                    };

                    barPaint.setColor(
                        colors[i % colors.length]
                    );

                    canvas.drawRoundRect(
                        start + i * (barWidth + gap),
                        baseline - height,
                        start + i * (barWidth + gap) + barWidth,
                        baseline,
                        barWidth,
                        barWidth,
                        barPaint
                    );
                }

                return;
            }

            float cx = w * 0.5f;

            float floatOffset =
                (float) Math.sin(phase)
                    * (state == BubbleState.IDLE ? 2.2f : 1.1f);

            float cy = h * 0.5f + floatOffset;
            float baseRadius = Math.min(w, h) * 0.365f;

            float pulse = 0f;

            if (state == BubbleState.LISTENING) {
                pulse =
                    (0.04f + smoothLevel * 0.08f)
                        * baseRadius
                        * (
                            0.7f
                                + 0.3f
                                    * (float) Math.sin(phase * 3f)
                        );

            } else if (state == BubbleState.SPEAKING) {
                pulse =
                    0.055f
                        * baseRadius
                        * (float) Math.sin(phase * 4f);

            } else if (state == BubbleState.THINKING) {
                pulse =
                    0.03f
                        * baseRadius
                        * (float) Math.sin(phase * 2.5f);
            }

            float r = baseRadius + pulse;

            // 1. Expanding outer glass ripple rings
            if (
                state == BubbleState.LISTENING
                    || state == BubbleState.SPEAKING
            ) {
                int ringColor =
                    state == BubbleState.SPEAKING
                        ? Color.rgb(45, 212, 191)
                        : Color.rgb(56, 189, 248);

                for (int i = 0; i < 2; i++) {
                    float t = (
                        phase / (float) (Math.PI * 2.0)
                            + i * 0.5f
                    ) % 1f;

                    float ringRadius =
                        r + t * (
                            baseRadius * (
                                0.34f + smoothLevel * 0.14f
                            )
                        );

                    int alpha = Math.round(
                        (1f - t)
                            * (
                                state == BubbleState.LISTENING
                                    ? 165
                                    : 135
                            )
                    );

                    ringPaint.setColor(
                        Color.argb(
                            Math.max(0, alpha),
                            Color.red(ringColor),
                            Color.green(ringColor),
                            Color.blue(ringColor)
                        )
                    );

                    ringPaint.setStrokeWidth(
                        Math.max(
                            2f,
                            baseRadius * 0.08f * (1f - t * 0.5f)
                        )
                    );

                    canvas.drawCircle(
                        cx,
                        cy,
                        ringRadius,
                        ringPaint
                    );
                }
            }

            // 2. Soft ambient translucent halo
            int haloColor =
                state == BubbleState.ERROR
                    ? Color.argb(95, 248, 113, 113)
                    : state == BubbleState.SPEAKING
                        ? Color.argb(105, 45, 212, 191)
                        : state == BubbleState.THINKING
                            ? Color.argb(110, 139, 92, 246)
                            : Color.argb(100, 56, 189, 248);

            glowPaint.setColor(haloColor);

            canvas.drawCircle(
                cx,
                cy,
                r * 1.14f,
                glowPaint
            );

            // 3. Base Liquid Glass 3D sphere gradient
            int[] baseColors =
                state == BubbleState.ERROR
                    ? new int[]{
                        Color.parseColor("#FB7185"),
                        Color.parseColor("#E11D48"),
                        Color.parseColor("#7C3AED")
                    }
                    : new int[]{
                        Color.parseColor("#38BDF8"),
                        Color.parseColor("#2563EB"),
                        Color.parseColor("#7C3AED")
                    };

            LinearGradient baseGrad = new LinearGradient(
                cx - r,
                cy - r,
                cx + r,
                cy + r,
                baseColors,
                new float[]{0f, 0.52f, 1f},
                Shader.TileMode.CLAMP
            );

            corePaint.setShader(baseGrad);
            corePaint.setAlpha(238);

            canvas.drawCircle(
                cx,
                cy,
                r,
                corePaint
            );

            // 4. Rotating translucent aurora sheen
            SweepGradient aurora = new SweepGradient(
                cx,
                cy,
                new int[]{
                    Color.argb(0, 45, 212, 191),
                    Color.argb(145, 45, 212, 191),
                    Color.argb(135, 167, 139, 250),
                    Color.argb(120, 56, 189, 248),
                    Color.argb(0, 45, 212, 191)
                },
                null
            );

            float rotDeg = (float) Math.toDegrees(
                phase * (
                    state == BubbleState.THINKING
                        ? 2f
                        : 1f
                )
            );

            shaderMatrix.reset();
            shaderMatrix.postRotate(
                rotDeg,
                cx,
                cy
            );

            aurora.setLocalMatrix(shaderMatrix);
            auroraPaint.setShader(aurora);

            canvas.drawCircle(
                cx,
                cy,
                r * 0.92f,
                auroraPaint
            );

            // 5. Curved top-left specular glass reflection
            specRect.set(
                cx - r * 0.68f,
                cy - r * 0.76f,
                cx + r * 0.52f,
                cy - r * 0.04f
            );

            LinearGradient specGrad = new LinearGradient(
                cx,
                cy - r * 0.8f,
                cx,
                cy,
                Color.argb(175, 255, 255, 255),
                Color.argb(12, 255, 255, 255),
                Shader.TileMode.CLAMP
            );

            specularPaint.setShader(specGrad);

            canvas.drawOval(
                specRect,
                specularPaint
            );

            // 6. Frosted glass outer rim
            LinearGradient rimGrad = new LinearGradient(
                cx - r,
                cy - r,
                cx + r,
                cy + r,
                Color.argb(235, 255, 255, 255),
                Color.argb(115, 125, 211, 252),
                Shader.TileMode.CLAMP
            );

            rimPaint.setShader(rimGrad);

            rimPaint.setStrokeWidth(
                Math.max(
                    2.5f,
                    r * 0.075f
                )
            );

            canvas.drawCircle(
                cx,
                cy,
                r - rimPaint.getStrokeWidth() * 0.5f,
                rimPaint
            );

            // 7. Orbiting luminous thinking arc
            if (state == BubbleState.THINKING) {
                arcRect.set(
                    cx - r * 1.09f,
                    cy - r * 1.09f,
                    cx + r * 1.09f,
                    cy + r * 1.09f
                );

                spinnerPaint.setStrokeWidth(
                    Math.max(3f, r * 0.1f)
                );

                spinnerPaint.setColor(
                    Color.argb(235, 165, 243, 252)
                );

                canvas.drawArc(
                    arcRect,
                    rotDeg * 1.4f,
                    110f,
                    false,
                    spinnerPaint
                );

                spinnerPaint.setColor(
                    Color.argb(210, 196, 181, 253)
                );

                canvas.drawArc(
                    arcRect,
                    rotDeg * 1.4f + 180f,
                    80f,
                    false,
                    spinnerPaint
                );
            }

            // 8. Center animated audio bars
            int barCount = 5;

            float barWidth = r * 0.125f;
            float barGap = r * 0.095f;

            float totalW =
                barCount * barWidth
                    + (barCount - 1) * barGap;

            float startX = cx - totalW * 0.5f;

            for (int i = 0; i < barCount; i++) {
                float weight =
                    (i == 2)
                        ? 1.0f
                        : (i == 1 || i == 3)
                            ? 0.78f
                            : 0.52f;

                float wave = 0.5f + 0.5f
                    * (float) Math.sin(
                        phase * (
                            state == BubbleState.SPEAKING
                                ? 5f
                                : 4f
                        ) + i * 0.9f
                    );

                float barH;

                if (state == BubbleState.LISTENING) {
                    barH = r * (
                        0.22f
                            + (
                                0.28f * wave
                                    + 0.52f * smoothLevel
                            ) * weight
                    );

                } else if (state == BubbleState.SPEAKING) {
                    barH = r * (
                        0.22f + 0.58f * wave * weight
                    );

                } else if (state == BubbleState.THINKING) {
                    float dotWave = 0.5f + 0.5f
                        * (float) Math.sin(
                            phase * 3.5f - i * 0.75f
                        );

                    barH = r * (
                        0.16f + 0.26f * dotWave
                    );

                } else if (state == BubbleState.ERROR) {
                    barH = (i == 2)
                        ? r * 0.56f
                        : r * 0.14f;

                } else {
                    barH = r * (
                        0.18f + 0.16f * wave * weight
                    );
                }

                float left = startX
                    + i * (barWidth + barGap);

                float top = cy - barH * 0.5f;

                canvas.drawRoundRect(
                    left,
                    top,
                    left + barWidth,
                    top + barH,
                    barWidth * 0.5f,
                    barWidth * 0.5f,
                    barPaint
                );
            }
        }
    }
}
