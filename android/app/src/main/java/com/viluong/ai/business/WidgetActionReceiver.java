package com.viluong.ai.business;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;

public class WidgetActionReceiver extends BroadcastReceiver {
    private static long lastUserPresent;

    private void refreshWidgetsAsync(Context appContext, boolean refreshWeather) {
        final PendingResult pending = goAsync();
        Thread worker = new Thread(() -> {
            try {
                if (refreshWeather) {
                    // refreshWeather already updates every widget style and the flip-clock widget.
                    WeatherCalendarWidgetProvider.refreshWeather(appContext);
                } else {
                    WeatherCalendarWidgetProvider.refreshAll(appContext);
                }
            } catch (Throwable error) {
                android.util.Log.w("VLWidget", "Widget refresh skipped during process recovery", error);
            } finally {
                try { pending.finish(); } catch (Throwable ignored) { }
            }
        }, "VL-WidgetRefresh");
        worker.setDaemon(true);
        worker.start();
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        if (appContext == null) appContext = context;
        String action = intent == null ? "" : intent.getAction();

        if (Intent.ACTION_DATE_CHANGED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_WALLPAPER_CHANGED.equals(action)) {
            refreshWidgetsAsync(appContext, false);
            return;
        }
        if (Intent.ACTION_USER_PRESENT.equals(action)) {
            long now = SystemClock.elapsedRealtime();
            synchronized (WidgetActionReceiver.class) {
                if (now - lastUserPresent < 5000) return;
                lastUserPresent = now;
            }
            refreshWidgetsAsync(appContext, false);
            return;
        }
        if (WeatherCalendarWidgetProvider.ACTION_PERIODIC_WEATHER.equals(action)) {
            refreshWidgetsAsync(appContext, true);
            return;
        }
        if (WeatherCalendarWidgetProvider.ACTION_NEXT_STYLE.equals(action)) {
            try {
                android.content.SharedPreferences prefs = appContext.getSharedPreferences(
                    "vl_weather_calendar_widget", Context.MODE_PRIVATE);
                WeatherCalendarWidgetProvider.setStyle(appContext, (prefs.getInt("style", 0) + 1) % 5);
            } catch (Throwable error) {
                android.util.Log.w("VLWidget", "Widget style update skipped", error);
            }
            return;
        }
        if (WeatherCalendarWidgetProvider.ACTION_MIC.equals(action)) {
            try {
                AiForegroundService.loadConfig(appContext);
                // A widget tap is an explicit user invocation. Promote the existing
                // single microphone service before opening the bubble so Android 14+
                // does not reject SpeechRecognizer from a background-only service.
                boolean micServiceStarted = AiForegroundService.startMicForegroundFromVoiceInteraction(appContext);
                if (!micServiceStarted) {
                    android.util.Log.w("VLWidget", "Microphone foreground service did not start; the bubble will use its permission/error fallback.");
                }
                FloatingBubbleService.startWakeSession(appContext, "", false, "home_widget_mic");
            } catch (Throwable error) {
                // Keep widget action independent: never launch MainActivity as a microphone fallback.
                android.util.Log.e("VLWidget", "Unable to start the independent assistant session from widget", error);
            }
        }
    }
}
