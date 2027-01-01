package com.viluong.ai.business;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.annotation.Nullable;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Keeps WebView-based media owners runnable while their user-started media is playing.
 *
 * The main Capacitor WebView, the legacy native YouTube WebView and the embedded
 * browser can overlap during hand-off. Each owner therefore holds an independent
 * lease; one owner's pause/teardown must never release another owner's foreground
 * service or partial WakeLock.
 *
 * This service does not decode or play audio and deliberately does not request
 * Audio Focus. Chromium remains the sole owner of each WebView audio stream.
 */
public final class WebViewMediaKeepAliveService extends Service {
    private static final String TAG = "VLWebViewMedia";
    private static final String CHANNEL_ID = "vl_webview_media";
    private static final int NOTIFICATION_ID = 7319;
    private static final String ACTION_START = "com.viluong.ai.business.WEBVIEW_MEDIA_START";
    private static final String EXTRA_OWNER = "vl_media_owner";
    private static final String EXTRA_GENERATION = "vl_media_owner_generation";
    private static final String DEFAULT_OWNER = "legacy";
    private static final long PAUSE_GRACE_MS = 12_000L;

    private static volatile boolean active = false;
    private static volatile WebViewMediaKeepAliveService instance;
    private static final ConcurrentHashMap<String, AtomicLong> OWNER_GENERATIONS =
        new ConcurrentHashMap<>();

    private final android.os.Handler handler =
        new android.os.Handler(android.os.Looper.getMainLooper());
    private final Set<String> activeOwners = ConcurrentHashMap.newKeySet();
    private final Map<String, Runnable> delayedOwnerStops = new HashMap<>();
    private final Runnable stopWhenEmpty = () -> {
        if (activeOwners.isEmpty()) {
            stopForegroundCompat();
            stopSelf();
        }
    };
    private PowerManager.WakeLock wakeLock;

    public static boolean isActive() {
        return active;
    }

    public static boolean isOwnerActive(String owner) {
        WebViewMediaKeepAliveService service = instance;
        return service != null && service.activeOwners.contains(normalizeOwner(owner));
    }

    public static Intent startIntent(android.content.Context context) {
        return startIntent(context, DEFAULT_OWNER);
    }

    public static Intent startIntent(android.content.Context context, String owner) {
        String key = normalizeOwner(owner);
        long generation = nextOwnerGeneration(key);
        return new Intent(context, WebViewMediaKeepAliveService.class)
            .setAction(ACTION_START)
            .putExtra(EXTRA_OWNER, key)
            .putExtra(EXTRA_GENERATION, generation);
    }

    public static void requestStopAfterGrace() {
        requestStopAfterGrace(DEFAULT_OWNER);
    }

    public static void requestStopAfterGrace(String owner) {
        String key = normalizeOwner(owner);
        long generation = nextOwnerGeneration(key);
        WebViewMediaKeepAliveService service = instance;
        if (service == null) return;
        service.handler.post(() -> service.scheduleOwnerStop(key, generation));
    }

    private static String normalizeOwner(String owner) {
        if (owner == null || owner.trim().isEmpty()) return DEFAULT_OWNER;
        return owner.trim();
    }

    private static long nextOwnerGeneration(String owner) {
        return OWNER_GENERATIONS.computeIfAbsent(owner, ignored -> new AtomicLong())
            .incrementAndGet();
    }

    private static long currentOwnerGeneration(String owner) {
        AtomicLong value = OWNER_GENERATIONS.get(owner);
        return value == null ? 0L : value.get();
    }

    private void scheduleOwnerStop(String owner, long generation) {
        if (generation != currentOwnerGeneration(owner)) return;
        Runnable previous = delayedOwnerStops.remove(owner);
        if (previous != null) handler.removeCallbacks(previous);
        Runnable stop = () -> {
            delayedOwnerStops.remove(owner);
            if (generation != currentOwnerGeneration(owner)) return;
            activeOwners.remove(owner);
            Log.i(TAG, "owner pause grace expired owner=" + owner
                + " remainingOwners=" + activeOwners.size());
            stopIfNoOwnersRemain();
        };
        delayedOwnerStops.put(owner, stop);
        handler.postDelayed(stop, PAUSE_GRACE_MS);
        Log.i(TAG, "owner pause; retaining WebView media for " + PAUSE_GRACE_MS
            + "ms owner=" + owner + " activeOwners=" + activeOwners.size());
    }

    private void stopIfNoOwnersRemain() {
        if (!activeOwners.isEmpty()) return;
        // Give an immediately following Play/start command a chance to add its
        // owner before stopping the shared service. This avoids a stopSelf race
        // during rapid music/video/browser hand-offs.
        handler.removeCallbacks(stopWhenEmpty);
        handler.postDelayed(stopWhenEmpty, 250L);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (!ACTION_START.equals(action)) {
            Log.w(TAG, "Ignoring keep-alive command without a valid owner start action.");
            return START_NOT_STICKY;
        }

        String owner = normalizeOwner(intent.getStringExtra(EXTRA_OWNER));
        long generation = intent.getLongExtra(EXTRA_GENERATION, 0L);
        if (generation <= 0L) generation = nextOwnerGeneration(owner);
        if (generation != currentOwnerGeneration(owner)) {
            // Every startForegroundService() call must be answered with startForeground().
            active = true;
            startForegroundCompat();
            Log.i(TAG, "Ignoring stale keep-alive start owner=" + owner
                + " generation=" + generation);
            stopIfNoOwnersRemain();
            return START_NOT_STICKY;
        }

        handler.removeCallbacks(stopWhenEmpty);
        Runnable previous = delayedOwnerStops.remove(owner);
        if (previous != null) handler.removeCallbacks(previous);
        activeOwners.add(owner);
        active = true;
        startForegroundCompat();
        acquireWakeLock();
        Log.i(TAG, "keep-alive active owner=" + owner
            + " activeOwners=" + activeOwners.size()
            + "; WebView remains the audio player");
        return START_NOT_STICKY;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "Phát media trong WebView", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Giữ trình phát media hoạt động khi ứng dụng ở nền.");
        channel.setShowBadge(false);
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        Intent launch = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this, 7319, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("VĨ LƯƠNG BUSINESS")
            .setContentText("Đang phát media trong WebView")
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build();
    }

    private void startForegroundCompat() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void acquireWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) return;
        try {
            PowerManager manager = (PowerManager) getSystemService(POWER_SERVICE);
            if (manager == null) return;
            wakeLock = manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ViLuong:WebViewMedia");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire();
        } catch (Throwable error) {
            Log.w(TAG, "partial wake lock unavailable", error);
        }
    }

    private void stopForegroundCompat() {
        active = false;
        for (Runnable stop : delayedOwnerStops.values()) handler.removeCallbacks(stop);
        delayedOwnerStops.clear();
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Throwable error) {
            Log.w(TAG, "wake lock release failed", error);
        }
        wakeLock = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            //noinspection deprecation
            stopForeground(true);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Do not stop while one or more user-started WebView media owners hold a lease.
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(stopWhenEmpty);
        activeOwners.clear();
        stopForegroundCompat();
        if (instance == this) instance = null;
        Log.i(TAG, "service destroyed");
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}