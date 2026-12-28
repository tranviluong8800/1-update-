package com.viluong.ai.business;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

public class BootCompletedReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_LOCKED_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                && !"android.intent.action.QUICKBOOT_POWERON".equals(action)) {
            return;
        }

        Context appContext = context.getApplicationContext();
        if (appContext == null) appContext = context;
        final Context safeContext = appContext;
        final PendingResult pending = goAsync();
        Thread worker = new Thread(() -> {
            try {
                // Run the one-time legacy notification-cache migration immediately after
                // package replacement, before Android's next scheduled app-data backup.
                if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
                    // In-place APK updates kill the old process without the AudioRecord worker's
                    // normal finally block. Do not mistake that expected shutdown for a crash.
                    AiForegroundService.prepareForPackageReplacement(safeContext);
                    NotificationReaderService.migrateLegacyRecentNotificationPrefs(safeContext);
                }

                WeatherAlertReceiver.restoreSchedule(safeContext);
                HourlyAnnouncementReceiver.restoreSchedule(safeContext);

                // Re-arm widget updates independently from the background voice preference.
                android.appwidget.AppWidgetManager widgets =
                    android.appwidget.AppWidgetManager.getInstance(safeContext);
                int legacyWidgetCount = widgets.getAppWidgetIds(new android.content.ComponentName(
                    safeContext, WeatherCalendarWidgetProvider.class)).length;
                int flipWidgetCount = widgets.getAppWidgetIds(new android.content.ComponentName(
                    safeContext, FlipClockWeatherWidgetProvider.class)).length;
                // The four retired visual variants no longer have provider classes.
                // Keep reboot recovery scoped to the retained Classic 3D and flip-clock widgets.
                if (legacyWidgetCount + flipWidgetCount > 0) {
                    WeatherCalendarWidgetProvider.scheduleWeatherRefresh(safeContext);
                    WeatherCalendarWidgetProvider.refreshAll(safeContext);
                    WeatherCalendarWidgetProvider.refreshFlipClockWidgets(safeContext);
                    WeatherCalendarWidgetProvider.refreshWeather(safeContext);
                }

                try {
                    NotificationReaderService.ensureRebindIfPermitted(safeContext);
                } catch (Throwable error) {
                    android.util.Log.w("VLBoot", "Notification listener rebind deferred after boot", error);
                }

                AiForegroundService.loadConfig(safeContext);
                // Refresh both Android Quick Settings tiles from the persisted Native source
                // after reboot or an in-place APK update, even if no service needs starting.
                QuickAssistantTileService.requestTileSync(safeContext);
                NotificationReaderTileService.requestTileSync(safeContext);
                if (!AiForegroundService.shouldRunForegroundServiceOnBoot(safeContext)) return;

                Intent serviceIntent = new Intent(safeContext, AiForegroundService.class);
                serviceIntent.putExtra(AiForegroundService.EXTRA_FROM_BOOT, true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    safeContext.startForegroundService(serviceIntent);
                } else {
                    safeContext.startService(serviceIntent);
                }
            } catch (Throwable error) {
                // OEMs may defer service starts during boot; do not crash the app process.
                android.util.Log.w("VLBoot", "Boot recovery work skipped safely", error);
            } finally {
                try { pending.finish(); } catch (Throwable ignored) { }
            }
        }, "VL-BootRecovery");
        worker.setDaemon(true);
        worker.start();
    }
}
