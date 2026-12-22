package com.viluong.ai.business;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** Dedicated home-screen entry for the flip-clock Liquid Glass weather widget. */
public final class FlipClockWeatherWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        WeatherCalendarWidgetProvider.scheduleWeatherRefresh(context);
        WeatherCalendarWidgetProvider.refreshFlipClockWidgets(context);
        WeatherCalendarWidgetProvider.refreshWeather(context);
    }

    @Override
    public void onEnabled(Context context) {
        WeatherCalendarWidgetProvider.scheduleWeatherRefresh(context);
        WeatherCalendarWidgetProvider.refreshWeather(context);
    }

    @Override
    public void onDisabled(Context context) {
        WeatherCalendarWidgetProvider.cancelWeatherRefreshIfNoWidgets(context);
    }
}
