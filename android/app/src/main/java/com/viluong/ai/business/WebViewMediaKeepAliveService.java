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

/**
 * Keeps the main Capacitor WebView runnable while its YouTube iframe is playing.
 *
 * This service does not decode or play audio and deliberately does not request
 * Audio Focus. Chromium remains the sole owner of the YouTube audio stream.
 */
public final class WebViewMediaKeepAliveService extends Service {
    private static final String TAG = "VLWebViewMedia";
    private static final String CHANNEL_ID = "vl_webview_media";
    private static final int NOTIFICATION_ID = 7319;
    private static final String ACTION_START = "com.viluong.ai.business.WEBVIEW_MEDIA_START";
    private static final String ACTION_STOP = "com.viluong.ai.business.WEBVIEW_MEDIA_STOP";
    private static final long PAUSE_GRACE_MS = 12_000L;

    private static volatile boolean active = false;
    private static volatile WebViewMediaKeepAliveService instance;
    private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    private PowerManager.WakeLock wakeLock;
    private final Runnable delayedStop = () -> {
        Log.i(TAG, "pause grace expired; stopping WebView media keep-alive");
        stopForegroundCompat();
        stopSelf();
    };

    public static boolean isActive() {
        return active;
    }

    public static Intent startIntent(android.content.Context context) {
        return new Intent(context, WebViewMediaKeepAliveService.class).setAction(ACTION_START);
    }

    public static void requestStopAfterGrace() {
        WebViewMediaKeepAliveService service = instance;
        if (service == null) return;
        service.handler.removeCallbacks(service.delayedStop);
        service.handler.postDelayed(service.delayedStop, PAUSE_GRACE_MS);
        Log.i(TAG, "pause received; retaining WebView for " + PAUSE_GRACE_MS + "ms");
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
        if (ACTION_START.equals(action)) {
            handler.removeCallbacks(delayedStop);
            active = true;
            startForegroundCompat();
            acquireWakeLock();
            Log.i(TAG, "keep-alive active; WebView remains the audio player");
        } else {
            stopForegroundCompat();
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "Phát media trong WebView", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Giữ trình phát YouTube hoạt động khi ứng dụng ở nền.");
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
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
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
        handler.removeCallbacks(delayedStop);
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
        // Do not stop on task removal while the user-started media session is active.
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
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
