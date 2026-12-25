package com.viluong.ai.business;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** Independent launcher entry for Liquid Glass widget design 4. */
public final class UltraClearWeatherWidgetProvider extends AppWidgetProvider {
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        WeatherCalendarWidgetProvider.scheduleWeatherRefresh(context);
        WeatherCalendarWidgetProvider.refreshStyle(context, manager, appWidgetIds, 3);
        WeatherCalendarWidgetProvider.refreshWeather(context);
    }

    @Override public void onEnabled(Context context) {
        WeatherCalendarWidgetProvider.scheduleWeatherRefresh(context);
        WeatherCalendarWidgetProvider.refreshWeather(context);
    }

    @Override public void onDisabled(Context context) {
        WeatherCalendarWidgetProvider.cancelWeatherRefreshIfNoWidgets(context);
    }
}
