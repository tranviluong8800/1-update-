package com.viluong.ai.business;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;

public class WidgetActionReceiver extends BroadcastReceiver {
    private static long lastUserPresent;
    @Override public void onReceive(Context context, Intent intent) {
        String action=intent==null?"":intent.getAction();
        if(Intent.ACTION_DATE_CHANGED.equals(action) || Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
            WeatherCalendarWidgetProvider.refreshAll(context);
            return;
        }
        if(Intent.ACTION_USER_PRESENT.equals(action)) {
            long now=SystemClock.elapsedRealtime();
            synchronized(WidgetActionReceiver.class){ if(now-lastUserPresent<5000) return; lastUserPresent=now; }
            WeatherCalendarWidgetProvider.refreshAll(context);
            WeatherCalendarWidgetProvider.refreshFlipClockWidgets(context);
            return;
        }
        if(WeatherCalendarWidgetProvider.ACTION_PERIODIC_WEATHER.equals(action)) {
            WeatherCalendarWidgetProvider.refreshWeather(context);
            WeatherCalendarWidgetProvider.refreshFlipClockWidgets(context);
            WeatherCalendarWidgetProvider.refreshAll(context);
            return;
        }
        if(WeatherCalendarWidgetProvider.ACTION_NEXT_STYLE.equals(action)) {
            android.content.SharedPreferences p=context.getSharedPreferences("vl_weather_calendar_widget",Context.MODE_PRIVATE);
            WeatherCalendarWidgetProvider.setStyle(context,(p.getInt("style",0)+1)%5);
            return;
        }
        if(WeatherCalendarWidgetProvider.ACTION_MIC.equals(action)) {
            try {
                AiForegroundService.loadConfig(context);
                FloatingBubbleService.startWakeSession(context, "", false, "home_widget_mic");
            } catch(Exception ignored) {
                // Keep the widget action independent: never launch MainActivity as a microphone fallback.
                android.util.Log.e("VLWidget", "Unable to start the independent assistant session from widget", ignored);
            }
        }
    }
}
