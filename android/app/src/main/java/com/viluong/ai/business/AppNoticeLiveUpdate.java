package com.viluong.ai.business;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * Posts app status notices to HONOR/Android.
 *
 * Android 16+ may promote eligible ongoing notices to Live Updates / Live Capsule.
 * If promotion is unavailable or rejected, a normal Android notification is posted
 * instead. The fallback remains independently dismissible and is not removed when
 * the in-app toast queue advances.
 */
public final class AppNoticeLiveUpdate {
    private static final String CHANNEL_ID = "vl_app_live_updates";
    private static final int LIVE_UPDATE_ID = 62026;
    private static final int FIRST_FALLBACK_ID = 63000;
    private static final String EXTRA_NOTIFICATION_ID = "notification_id";
    private static final AtomicInteger NEXT_FALLBACK_ID = new AtomicInteger(FIRST_FALLBACK_ID);
    private static final Handler HANDLER = new Handler(Looper.getMainLooper());
    private static Context lastContext;
    private static final Runnable AUTO_DISMISS = () -> cancelInternal(lastContext);

    private AppNoticeLiveUpdate() {}

    public static synchronized boolean show(Context context, String title, String message, String severity, long durationMs) {
        if (context == null) return false;
        Context app = context.getApplicationContext();
        NotificationManager manager = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return false;

        final String cleanTitle = title == null || title.trim().isEmpty()
                ? "VĨ LƯƠNG BUSINESS" : title.trim();
        final String cleanMessage = message == null ? "" : message.trim();
        final String cleanSeverity = severity == null ? "info" : severity.trim().toLowerCase();
        final long timeout = Math.max(5000L, Math.min(15000L, durationMs));

        try {
            ensureChannel(manager);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = manager.getNotificationChannel(CHANNEL_ID);
                if (channel == null || channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
            }

            HANDLER.removeCallbacks(AUTO_DISMISS);
            lastContext = app;

            boolean promotionAllowed = false;
            if (Build.VERSION.SDK_INT >= 36) {
                try {
                    promotionAllowed = manager.canPostPromotedNotifications();
                } catch (Throwable ignored) {
                    // A failed promotion capability check must not block normal notices.
                }
            }

            if (promotionAllowed) {
                try {
                    Notification promoted = buildNotification(
                            app, cleanTitle, cleanMessage, cleanSeverity, LIVE_UPDATE_ID, true, timeout);
                    manager.notify(LIVE_UPDATE_ID, promoted);
                    if (isActuallyPromoted(manager)) {
                        HANDLER.postDelayed(AUTO_DISMISS, timeout);
                        return true;
                    }
                } catch (Throwable ignored) {
                    // Promotion is optional. Continue with the ordinary notification.
                }
                // A permission check is not proof of promotion. Remove any rejected
                // ongoing candidate before posting the ordinary notification fallback.
                try { manager.cancel(LIVE_UPDATE_ID); } catch (Throwable ignored) {}
            }

            postFallback(manager, app, cleanTitle, cleanMessage, cleanSeverity, timeout);
            return true;
        } catch (SecurityException denied) {
            // POST_NOTIFICATIONS may be denied by the user or HONOR system policy.
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void ensureChannel(NotificationManager manager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Thông báo Vĩ Lương BUSINESS",
                    NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Thông báo trạng thái thao tác của Vĩ Lương BUSINESS");
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }
    }

    private static Notification buildNotification(
            Context app,
            String title,
            String message,
            String severity,
            int notificationId,
            boolean requestPromotion,
            long timeout) {

        Intent open = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
        PendingIntent content = open == null ? null : PendingIntent.getActivity(
                app, notificationId, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent closeIntent = new Intent(app, AppNoticeDismissReceiver.class)
                .setAction(AppNoticeDismissReceiver.ACTION_DISMISS)
                .putExtra(EXTRA_NOTIFICATION_ID, notificationId);
        PendingIntent close = PendingIntent.getBroadcast(
                app, notificationId, closeIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        int icon = android.R.drawable.ic_dialog_info;
        if ("error".equals(severity) || "warning".equals(severity)) {
            icon = android.R.drawable.ic_dialog_alert;
        } else if ("success".equals(severity)) {
            icon = android.R.drawable.checkbox_on_background;
        }

        Notification.Builder builder = new Notification.Builder(app, CHANNEL_ID)
                .setSmallIcon(icon)
                .setContentTitle(title)
                .setContentText(message)
                .setStyle(new Notification.BigTextStyle().bigText(message))
                .setCategory(Notification.CATEGORY_STATUS)
                .setOnlyAlertOnce(true)
                .setAutoCancel(false)
                .addAction(new Notification.Action.Builder(null, "Đóng", close).build());

        if (content != null) builder.setContentIntent(content);

        if (requestPromotion && Build.VERSION.SDK_INT >= 36) {
            builder.setOngoing(true);
            builder.setRequestPromotedOngoing(true);
        } else {
            // Errors and warnings stay in the notification shade until dismissed.
            // Informational/success notices expire after their visible reading window.
            builder.setOngoing(false);
            if (!"error".equals(severity) && !"warning".equals(severity)) {
                builder.setTimeoutAfter(timeout);
            }
        }
        return builder.build();
    }

    private static void postFallback(
            NotificationManager manager,
            Context app,
            String title,
            String message,
            String severity,
            long timeout) {
        int fallbackId = NEXT_FALLBACK_ID.incrementAndGet();
        if (fallbackId < FIRST_FALLBACK_ID) {
            NEXT_FALLBACK_ID.set(FIRST_FALLBACK_ID);
            fallbackId = NEXT_FALLBACK_ID.incrementAndGet();
        }
        Notification fallback = buildNotification(
                app, title, message, severity, fallbackId, false, timeout);
        manager.notify(fallbackId, fallback);
    }

    private static boolean isActuallyPromoted(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < 36) return false;
        try {
            android.service.notification.StatusBarNotification[] active = manager.getActiveNotifications();
            if (active == null) return false;
            for (android.service.notification.StatusBarNotification item : active) {
                if (item != null && item.getId() == LIVE_UPDATE_ID
                        && (item.getNotification().flags & Notification.FLAG_PROMOTED_ONGOING) != 0) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
            // Treat inability to verify as not promoted and use the ordinary fallback.
        }
        return false;
    }

    public static synchronized void cancel(Context context) {
        Context app = context == null ? lastContext : context.getApplicationContext();
        cancelInternal(app);
    }

    static synchronized void cancelNotification(Context context, int notificationId) {
        Context app = context == null ? lastContext : context.getApplicationContext();
        if (app == null) return;
        if (notificationId == LIVE_UPDATE_ID) {
            cancelInternal(app);
            return;
        }
        try {
            NotificationManager manager = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) manager.cancel(notificationId);
        } catch (Throwable ignored) {}
    }

    private static synchronized void cancelInternal(Context context) {
        HANDLER.removeCallbacks(AUTO_DISMISS);
        if (context == null) return;
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) manager.cancel(LIVE_UPDATE_ID);
        } catch (Throwable ignored) {}
    }

    static String notificationIdExtraKey() {
        return EXTRA_NOTIFICATION_ID;
    }
}
