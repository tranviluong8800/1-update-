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
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
            || Intent.ACTION_LOCKED_BOOT_COMPLETED.equals(action)
            || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
            || "android.intent.action.QUICKBOOT_POWERON".equals(action)) {
            // AlarmManager alarms are cleared by reboot. Re-arm the widget forecast
            // refresh independently of the assistant boot preference so widgets keep
            // updating even when background voice assistant is disabled.
            try {
                android.appwidget.AppWidgetManager widgets = android.appwidget.AppWidgetManager.getInstance(context);
                int legacyWidgetCount = widgets.getAppWidgetIds(new android.content.ComponentName(
                    context, WeatherCalendarWidgetProvider.class)).length;
                int flipWidgetCount = widgets.getAppWidgetIds(new android.content.ComponentName(
                    context, FlipClockWeatherWidgetProvider.class)).length;
                if (legacyWidgetCount + flipWidgetCount > 0) {
                    WeatherCalendarWidgetProvider.scheduleWeatherRefresh(context);
                    WeatherCalendarWidgetProvider.refreshAll(context);
                    WeatherCalendarWidgetProvider.refreshFlipClockWidgets(context);
                    WeatherCalendarWidgetProvider.refreshWeather(context);
                }
            } catch (Exception ignored) {
                // Widget refresh is best-effort during device startup; never block boot.
            }
            try {
                NotificationReaderService.ensureRebindIfPermitted(context);
            } catch (Exception ignored) {
            }
            try {
                AiForegroundService.loadConfig(context);
                if (!AiForegroundService.shouldRunForegroundServiceOnBoot(context)) {
                    return;
                }
                Intent serviceIntent = new Intent(context, AiForegroundService.class);
                serviceIntent.putExtra(AiForegroundService.EXTRA_FROM_BOOT, true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(serviceIntent);
                } else {
                    context.startService(serviceIntent);
                }
            } catch (Exception ignored) {
                // Safe no-op if OEM blocks background start on boot
            }
        }
    }
}
