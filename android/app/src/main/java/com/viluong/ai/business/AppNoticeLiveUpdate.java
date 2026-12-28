package com.viluong.ai.business;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

/**
 * Mirrors the app-wide status bus into Android notifications.
 * Android 16+ promotion is attempted when available; a regular system
 * notification is used whenever promotion is unavailable or rejected.
 */
public final class AppNoticeLiveUpdate {
    private static final String CHANNEL_ID = "vl_app_live_updates";
    private static final int NOTIFICATION_ID = 62026;
    private static final Handler HANDLER = new Handler(Looper.getMainLooper());
    private static Context lastContext;
    private static final Runnable AUTO_DISMISS = () -> cancelInternal(lastContext);

    private AppNoticeLiveUpdate() {}

    public static synchronized boolean show(Context context, String title, String message, String severity, long durationMs) {
        if (context == null) return false;
        Context app = context.getApplicationContext();
        if (Build.VERSION.SDK_INT >= 33
                && app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        NotificationManager manager = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return false;

        String safeTitle = title == null || title.trim().isEmpty() ? "VĨ LƯƠNG BUSINESS" : title.trim();
        String safeMessage = message == null ? "" : message.trim();
        String safeSeverity = severity == null ? "info" : severity.trim().toLowerCase(java.util.Locale.ROOT);
        long timeout = Math.max(5000L, Math.min(15000L, durationMs));

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID, "Thông báo Vĩ Lương BUSINESS", NotificationManager.IMPORTANCE_DEFAULT);
                channel.setDescription("Thông báo trạng thái thao tác của Vĩ Lương BUSINESS");
                channel.setShowBadge(false);
                manager.createNotificationChannel(channel);
            }

            Intent open = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
            PendingIntent content = open == null ? null : PendingIntent.getActivity(
                    app, 62026, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Intent closeIntent = new Intent(app, AppNoticeDismissReceiver.class)
                    .setAction(AppNoticeDismissReceiver.ACTION_DISMISS);
            PendingIntent close = PendingIntent.getBroadcast(
                    app, 62027, closeIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

            int icon = android.R.drawable.ic_dialog_info;
            if ("error".equals(safeSeverity) || "warning".equals(safeSeverity)) {
                icon = android.R.drawable.ic_dialog_alert;
            } else if ("success".equals(safeSeverity)) {
                icon = android.R.drawable.checkbox_on_background;
            }

            // Try the real Android promoted ongoing-notification path first.
            if (Build.VERSION.SDK_INT >= 36) {
                try {
                    manager.notify(NOTIFICATION_ID,
                            buildNotification(app, safeTitle, safeMessage, icon, content, close, true));
                    if (isActuallyPromoted(manager)) {
                        scheduleAutoDismiss(app, timeout);
                        return true;
                    }
                    manager.cancel(NOTIFICATION_ID);
                } catch (Throwable ignored) {
                    try { manager.cancel(NOTIFICATION_ID); } catch (Throwable ignoredAgain) {}
                }
            }

            // Fallback: a normal Android notification, including on Android 13–15
            // and HONOR builds that do not promote third-party Live Updates.
            manager.notify(NOTIFICATION_ID,
                    buildNotification(app, safeTitle, safeMessage, icon, content, close, false));
            scheduleAutoDismiss(app, timeout);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static Notification buildNotification(
            Context app, String title, String message, int icon,
            PendingIntent content, PendingIntent close, boolean requestPromotion) {
        Notification.Builder builder = new Notification.Builder(app, CHANNEL_ID)
                .setSmallIcon(icon)
                .setContentTitle(title)
                .setContentText(message)
                .setStyle(new Notification.BigTextStyle().bigText(message))
                .setCategory(Notification.CATEGORY_STATUS)
                .setOnlyAlertOnce(true)
                .setAutoCancel(!requestPromotion)
                .addAction(new Notification.Action.Builder(null, "Đóng", close).build());
        if (content != null) builder.setContentIntent(content);
        if (requestPromotion) {
            builder.setOngoing(true);
            builder.setAutoCancel(false);
            builder.setRequestPromotedOngoing(true);
        } else {
            builder.setOngoing(false);
        }
        return builder.build();
    }

    private static boolean isActuallyPromoted(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < 36) return false;
        try {
            android.service.notification.StatusBarNotification[] active = manager.getActiveNotifications();
            if (active == null) return false;
            for (android.service.notification.StatusBarNotification item : active) {
                if (item != null && item.getId() == NOTIFICATION_ID
                        && (item.getNotification().flags & Notification.FLAG_PROMOTED_ONGOING) != 0) {
                    return true;
                }
            }
        } catch (Throwable ignored) {}
        return false;
    }

    private static void scheduleAutoDismiss(Context app, long durationMs) {
        lastContext = app;
        HANDLER.removeCallbacks(AUTO_DISMISS);
        HANDLER.postDelayed(AUTO_DISMISS, Math.max(5000L, Math.min(15000L, durationMs)));
    }

    public static synchronized void cancel(Context context) {
        Context app = context == null ? lastContext : context.getApplicationContext();
        cancelInternal(app);
    }

    private static synchronized void cancelInternal(Context context) {
        HANDLER.removeCallbacks(AUTO_DISMISS);
        if (context == null) return;
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) manager.cancel(NOTIFICATION_ID);
        } catch (Throwable ignored) {}
    }
}