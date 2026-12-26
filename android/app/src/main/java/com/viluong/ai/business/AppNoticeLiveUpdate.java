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

/** One native notification for the app's own transient notices. */
public final class AppNoticeLiveUpdate {
    private static final String CHANNEL_ID = "vl_app_live_updates";
    private static final int NOTIFICATION_ID = 62026;
    private static final Handler HANDLER = new Handler(Looper.getMainLooper());
    private static Context lastContext;
    private static final Runnable AUTO_DISMISS = () -> cancelInternal(lastContext);

    private AppNoticeLiveUpdate() {}

    public static synchronized boolean show(Context context, String title, String message, String severity, long durationMs) {
        if (context == null || Build.VERSION.SDK_INT < 36) return false;
        Context app = context.getApplicationContext();
        NotificationManager manager = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return false;
        try {
            if (!manager.canPostPromotedNotifications()) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Thông báo Vĩ Lương BUSINESS", NotificationManager.IMPORTANCE_DEFAULT);
                channel.setDescription("Thông báo tác vụ của chính ứng dụng Vĩ Lương BUSINESS");
                channel.setShowBadge(false);
                manager.createNotificationChannel(channel);
            }
            Intent open = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
            PendingIntent content = open == null ? null : PendingIntent.getActivity(app, 62026, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Intent closeIntent = new Intent(app, AppNoticeDismissReceiver.class).setAction(AppNoticeDismissReceiver.ACTION_DISMISS);
            PendingIntent close = PendingIntent.getBroadcast(app, 62027, closeIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            int icon = android.R.drawable.ic_dialog_info;
            if ("error".equals(severity)) icon = android.R.drawable.ic_dialog_alert;
            else if ("success".equals(severity)) icon = android.R.drawable.checkbox_on_background;
            Notification.Builder builder = new Notification.Builder(app, CHANNEL_ID)
                    .setSmallIcon(icon)
                    .setContentTitle(title == null || title.trim().isEmpty() ? "VĨ LƯƠNG BUSINESS" : title.trim())
                    .setContentText(message == null ? "" : message.trim())
                    .setStyle(new Notification.BigTextStyle().bigText(message == null ? "" : message.trim()))
                    .setCategory(Notification.CATEGORY_STATUS)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setAutoCancel(false)
                    .addAction(new Notification.Action.Builder(null, "Đóng", close).build());
            if (content != null) builder.setContentIntent(content);
            builder.setRequestPromotedOngoing(true);
            manager.notify(NOTIFICATION_ID, builder.build());

            // Suppress the in-app copy only after Android itself confirms promotion.
            // canPostPromotedNotifications() alone is only a permission check.
            boolean actuallyPromoted = false;
            android.service.notification.StatusBarNotification[] active = manager.getActiveNotifications();
            if (active != null) {
                for (android.service.notification.StatusBarNotification item : active) {
                    if (item != null && item.getId() == NOTIFICATION_ID
                            && (item.getNotification().flags & Notification.FLAG_PROMOTED_ONGOING) != 0) {
                        actuallyPromoted = true;
                        break;
                    }
                }
            }
            if (!actuallyPromoted) {
                manager.cancel(NOTIFICATION_ID);
                return false;
            }

            lastContext = app;
            HANDLER.removeCallbacks(AUTO_DISMISS);
            HANDLER.postDelayed(AUTO_DISMISS, Math.max(5000L, Math.min(15000L, durationMs)));
            return true;
        } catch (Throwable ignored) {
            return false;
        }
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
