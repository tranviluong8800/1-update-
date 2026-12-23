package com.viluong.ai.business;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.Location;
import android.location.LocationManager;
import android.os.CancellationSignal;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.atomic.AtomicBoolean;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.widget.RemoteViews;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** One configurable home-screen widget provider; the in-app selector chooses among five Liquid Glass designs. */
public class WeatherCalendarWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_MIC = "com.viluong.ai.business.WIDGET_MIC";
    public static final String ACTION_NEXT_STYLE = "com.viluong.ai.business.WIDGET_NEXT_STYLE";
    public static final String ACTION_PERIODIC_WEATHER = "com.viluong.ai.business.WIDGET_PERIODIC_WEATHER";
    private static final long WEATHER_REFRESH_INTERVAL_MS = 60L * 60L * 1000L;
    private static final AtomicBoolean WEATHER_REFRESHING = new AtomicBoolean(false);
    private static final String PREFS = "vl_weather_calendar_widget";
    private static final String KEY_STYLE = "style";
    private static final String KEY_WEATHER = "weather_cache";
    private static final int STYLE_COUNT = 5;
    private static final String[] STYLE_LABELS = {
        "Ngang cổ điển · Classic 3D",
        "Tầng tách rời · Split Glass",
        "Tâm điểm 3D · Hero Center",
        "Kính siêu trong · Ultra Clear",
        "Chân trời đổi sắc · Horizon 3D",
    };
    private static final String KEY_WEATHER_CITY = "weather_city";
    private static final String KEY_WEATHER_CONDITION = "weather_condition";
    private static final String KEY_WEATHER_TEMP = "weather_temp_c";
    private static final String KEY_WEATHER_TEMP_MAX = "weather_temp_max_c";
    private static final String KEY_WEATHER_TEMP_MIN = "weather_temp_min_c";
    private static final String KEY_WEATHER_CODE = "weather_code";

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        scheduleWeatherRefresh(context);
        int style = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_STYLE, 0);
        refreshStyle(context, manager, ids, style);
        refreshWeatherAsync(context);
    }

    @Override public void onEnabled(Context context) {
        scheduleWeatherRefresh(context);
    }

    @Override public void onDisabled(Context context) {
        cancelWeatherRefreshIfNoWidgets(context);
    }

    public static void scheduleWeatherRefresh(Context context) {
        android.app.AlarmManager alarms = (android.app.AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        Intent intent = new Intent(context, WidgetActionReceiver.class).setAction(ACTION_PERIODIC_WEATHER);
        PendingIntent pending = PendingIntent.getBroadcast(context, 5305, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long first = android.os.SystemClock.elapsedRealtime() + 60L * 1000L;
        alarms.setInexactRepeating(android.app.AlarmManager.ELAPSED_REALTIME_WAKEUP,
                first, WEATHER_REFRESH_INTERVAL_MS, pending);
    }

    public static void cancelWeatherRefreshIfNoWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int legacyCount = manager.getAppWidgetIds(new ComponentName(context, WeatherCalendarWidgetProvider.class)).length;
        if (legacyCount > 0) return;
        android.app.AlarmManager alarms = (android.app.AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        Intent intent = new Intent(context, WidgetActionReceiver.class).setAction(ACTION_PERIODIC_WEATHER);
        PendingIntent pending = PendingIntent.getBroadcast(context, 5305, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        alarms.cancel(pending);
        pending.cancel();
    }

    public static void refreshAll(Context context) {
        AppWidgetManager manager=AppWidgetManager.getInstance(context);
        refreshProvider(context, manager, WeatherCalendarWidgetProvider.class,
                context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_STYLE, 0));
        refreshProvider(context, manager, SplitGlassWeatherWidgetProvider.class, 1);
        refreshProvider(context, manager, HeroCenterWeatherWidgetProvider.class, 2);
        refreshProvider(context, manager, UltraClearWeatherWidgetProvider.class, 3);
        refreshProvider(context, manager, HorizonWeatherWidgetProvider.class, 4);
    }

    private static void refreshProvider(Context context, AppWidgetManager manager,
                                        Class<? extends AppWidgetProvider> provider, int style) {
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, provider));
        refreshStyle(context, manager, ids, style);
    }

    public static void refreshStyle(Context context, AppWidgetManager manager, int[] ids, int style) {
        if (ids == null || ids.length == 0) return;
        refreshAll(context, manager, ids, Math.floorMod(style, STYLE_COUNT));
    }

    /** Refresh the dedicated flip-clock widget instances without changing the five legacy styles. */
    public static void refreshFlipClockWidgets(Context context) {
        Context app = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(app);
        int[] ids = manager.getAppWidgetIds(new ComponentName(app, FlipClockWeatherWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        LocalDate date = LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh"));
        int[] lunar = VietnameseLunarCalendar.fromSolar(date);
        SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        for (int id : ids) updateFlipClockWidget(app, manager, id, prefs, date, lunar);
    }

    /** Persist the selected glass skin and notify Android's widget host immediately. */
    public static int setStyle(Context context, int requestedStyle) {
        int style = Math.floorMod(requestedStyle, STYLE_COUNT);
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putInt(KEY_STYLE, style).apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, WeatherCalendarWidgetProvider.class));
        if (ids.length == 0) return 0;
        Intent update = new Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        update.setComponent(new ComponentName(context, WeatherCalendarWidgetProvider.class));
        update.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
        context.sendBroadcast(update);
        return ids.length;
    }

    private static void refreshAll(Context c, AppWidgetManager manager, int[] ids, int style) {
        LocalDate date=LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh"));
        int[] lunar=VietnameseLunarCalendar.fromSolar(date);
        String holiday=VietnameseLunarCalendar.holidayLabel(date,lunar[0],lunar[1]);
        if (holiday.isEmpty()) {
            for (int i=1;i<=30;i++) {
                LocalDate candidate=date.plusDays(i); int[] l=VietnameseLunarCalendar.fromSolar(candidate);
                if (l[0]==1 && l[1]==1 && l[3]==0) { holiday="Còn "+i+" ngày đến Tết"; break; }
            }
        }
        String dow=date.format(DateTimeFormatter.ofPattern("EEE",new Locale("vi","VN")));
        SharedPreferences p=c.getSharedPreferences(PREFS,Context.MODE_PRIVATE);
        long nowMs = System.currentTimeMillis();
        long weatherSyncedAt = Math.max(p.getLong("weather_app_synced_at", 0L), p.getLong("weather_cached_at", 0L));
        boolean weatherFresh = weatherSyncedAt > 0L
                && nowMs >= weatherSyncedAt
                && nowMs - weatherSyncedAt <= 3L * 60L * 60L * 1000L;
        String cityLabel = weatherFresh ? normalizeLocationLabel(p.getString(KEY_WEATHER_CITY, "")) : "Vị trí chưa cập nhật";
        if (weatherFresh && cityLabel.isEmpty()) cityLabel = "Vị trí hiện tại";
        String solar=dow+", "+date.format(DateTimeFormatter.ofPattern("dd/MM"))+" · "+compactText(cityLabel, 24);
        String lunarText="ÂL "+lunar[0]+"/"+lunar[1]+(lunar[3]==1?" nhuận":"")+(holiday.isEmpty()?"":" · "+compactText(holiday, 20));
        String weather=p.getString(KEY_WEATHER,"");
        String condition=weatherFresh ? p.getString(KEY_WEATHER_CONDITION,"") : "";
        int weatherCode=weatherFresh ? p.getInt(KEY_WEATHER_CODE,-1) : -1;
        int currentTemp=weatherFresh ? p.getInt(KEY_WEATHER_TEMP,Integer.MIN_VALUE) : Integer.MIN_VALUE;
        int highTemp=weatherFresh ? p.getInt(KEY_WEATHER_TEMP_MAX,Integer.MIN_VALUE) : Integer.MIN_VALUE;
        int lowTemp=weatherFresh ? p.getInt(KEY_WEATHER_TEMP_MIN,Integer.MIN_VALUE) : Integer.MIN_VALUE;
        String weatherUpdated = weatherFresh
                ? java.time.Instant.ofEpochMilli(weatherSyncedAt).atZone(ZoneId.of("Asia/Ho_Chi_Minh")).format(DateTimeFormatter.ofPattern("HH:mm"))
                : "";
        String reminder=p.getString("reminder","Nhắc nợ · Lịch giao hàng");
        for(int id:ids){
            int[] layouts={R.layout.widget_lunar_weather,R.layout.widget_weather_calendar_split,R.layout.widget_weather_calendar_hero,R.layout.widget_weather_calendar_clear,R.layout.widget_weather_calendar_horizon};
            RemoteViews v=new RemoteViews(c.getPackageName(),layouts[Math.floorMod(style,5)]);
            v.setTextViewText(R.id.widget_time,java.time.LocalTime.now(ZoneId.of("Asia/Ho_Chi_Minh")).format(DateTimeFormatter.ofPattern("HH:mm")));
            v.setTextViewText(R.id.widget_solar,solar);
            v.setTextViewText(R.id.widget_lunar,lunarText);
            String weatherSummary = currentTemp == Integer.MIN_VALUE
                    ? "Chưa có dữ liệu mới"
                    : currentTemp + "° · " + compactText(condition, 14) + " · " + weatherUpdated;
            if (highTemp != Integer.MIN_VALUE || lowTemp != Integer.MIN_VALUE) {
                weatherSummary += " ↑" + (highTemp == Integer.MIN_VALUE ? "—" : highTemp) + "° ↓" + (lowTemp == Integer.MIN_VALUE ? "—" : lowTemp) + "°";
                weatherSummary = compactText(weatherSummary, 30);
            }
            v.setTextViewText(R.id.widget_weather, weatherSummary);
            int hour=java.time.LocalTime.now(ZoneId.of("Asia/Ho_Chi_Minh")).getHour();
            if (weatherCode < 0 && condition.trim().isEmpty()) {
                v.setViewVisibility(R.id.widget_weather_icon, android.view.View.INVISIBLE);
            } else {
                int weatherIcon=weatherIconResource(weatherCode, condition, hour);
                v.setImageViewResource(R.id.widget_weather_icon,weatherIcon);
                v.setViewVisibility(R.id.widget_weather_icon, android.view.View.VISIBLE);
                v.setContentDescription(R.id.widget_weather_icon, "Thời tiết: " + condition);
            }
            v.setTextViewText(R.id.widget_reminder,reminder);
            v.setTextViewText(R.id.widget_style,STYLE_LABELS[Math.floorMod(style,STYLE_LABELS.length)]);
            int[] bgs={R.drawable.widget_glass_classic,R.drawable.widget_glass_split,R.drawable.widget_glass_hero,R.drawable.widget_glass_clear,R.drawable.widget_glass_horizon};
            int background=bgs[Math.floorMod(style,5)];
            if(style==4){background=hour<11?R.drawable.widget_glass_horizon_morning:(hour<18?R.drawable.widget_glass_horizon_evening:R.drawable.widget_glass_horizon_night); if(!holiday.isEmpty()) background=R.drawable.widget_glass_horizon_evening;}
            v.setInt(R.id.widget_root,"setBackgroundResource",background);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                try {
                    android.app.WallpaperManager wallpaper = (android.app.WallpaperManager) c.getSystemService(Context.WALLPAPER_SERVICE);
                    android.app.WallpaperColors colors = wallpaper == null ? null : wallpaper.getWallpaperColors(android.app.WallpaperManager.FLAG_SYSTEM);
                    android.graphics.Color wallpaperColor = colors == null ? null : colors.getPrimaryColor();
                    if (wallpaperColor != null) {
                        int base = wallpaperColor.toArgb();
                        int tint = android.graphics.Color.argb(54, android.graphics.Color.red(base), android.graphics.Color.green(base), android.graphics.Color.blue(base));
                        v.setColorStateList(R.id.widget_root, "setBackgroundTintList", android.content.res.ColorStateList.valueOf(tint));
                    }
                } catch (Exception ignored) { /* Keep glass palette if wallpaper colors are unavailable. */ }
            }
            Intent mic=new Intent(c,WidgetActionReceiver.class).setAction(ACTION_MIC);
            v.setOnClickPendingIntent(R.id.widget_mic,PendingIntent.getBroadcast(c,4100+id,mic,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE));
            Intent next=new Intent(c,WidgetActionReceiver.class).setAction(ACTION_NEXT_STYLE);
            v.setOnClickPendingIntent(R.id.widget_style,PendingIntent.getBroadcast(c,4200+id,next,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE));
            Intent open=new Intent(c,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_SINGLE_TOP);
            v.setOnClickPendingIntent(R.id.widget_root,PendingIntent.getActivity(c,4300+id,open,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE));
            manager.updateAppWidget(id,v);
        }
    }

    static void updateFlipClockWidget(Context context, AppWidgetManager manager, int id,
                                              SharedPreferences prefs, LocalDate date, int[] lunar) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_weather_calendar_flip);
        Locale vi = new Locale("vi", "VN");
        String weekday = date.format(DateTimeFormatter.ofPattern("EEEE", vi));
        weekday = capitalizeVietnameseDay(weekday);
        String solar = weekday + ", " + date.getDayOfMonth() + " tháng " + date.getMonthValue();
        String lunarLabel = "Âm lịch " + lunar[0] + " tháng " + lunar[1] + (lunar[3] == 1 ? " (nhuận)" : "");
        views.setTextViewText(R.id.widget_flip_solar, solar);
        views.setTextViewText(R.id.widget_flip_lunar, lunarLabel);

        long nowMs = System.currentTimeMillis();
        long weatherSyncedAt = Math.max(prefs.getLong("weather_app_synced_at", 0L), prefs.getLong("weather_cached_at", 0L));
        boolean weatherFresh = weatherSyncedAt > 0L
                && nowMs >= weatherSyncedAt
                && nowMs - weatherSyncedAt <= 3L * 60L * 60L * 1000L;
        String city = weatherFresh ? prefs.getString(KEY_WEATHER_CITY, "").trim() : "";
        String updatedAt = weatherFresh
                ? java.time.Instant.ofEpochMilli(weatherSyncedAt).atZone(ZoneId.of("Asia/Ho_Chi_Minh")).format(DateTimeFormatter.ofPattern("HH:mm"))
                : "";
        views.setTextViewText(R.id.widget_flip_city,
                city.isEmpty() ? "Vị trí chưa cập nhật" : city + " · " + updatedAt);
        if (weatherFresh && prefs.contains(KEY_WEATHER_TEMP)) {
            views.setTextViewText(R.id.widget_flip_temperature, prefs.getInt(KEY_WEATHER_TEMP, 0) + "°");
        } else {
            views.setTextViewText(R.id.widget_flip_temperature, "—°");
        }
        String high = weatherFresh && prefs.contains(KEY_WEATHER_TEMP_MAX)
                ? "↑ " + prefs.getInt(KEY_WEATHER_TEMP_MAX, 0) + "°" : "↑ —°";
        String low = weatherFresh && prefs.contains(KEY_WEATHER_TEMP_MIN)
                ? "↓ " + prefs.getInt(KEY_WEATHER_TEMP_MIN, 0) + "°" : "↓ —°";
        views.setTextViewText(R.id.widget_flip_high_low, high + "\n" + low);

        int code = weatherFresh ? prefs.getInt(KEY_WEATHER_CODE, -1) : -1;
        String condition = weatherFresh ? prefs.getString(KEY_WEATHER_CONDITION, "") : "";
        if (code < 0 && condition.trim().isEmpty()) {
            // No successful weather response yet: do not show a guessed sun/cloud icon.
            views.setViewVisibility(R.id.widget_flip_weather_icon, android.view.View.INVISIBLE);
        } else {
            int icon = weatherIconResource(code, condition,
                    java.time.LocalTime.now(ZoneId.of("Asia/Ho_Chi_Minh")).getHour());
            views.setImageViewResource(R.id.widget_flip_weather_icon, icon);
            views.setViewVisibility(R.id.widget_flip_weather_icon, android.view.View.VISIBLE);
            views.setContentDescription(R.id.widget_flip_weather_icon, "Thời tiết: " + condition);
        }

        Intent mic = new Intent(context, WidgetActionReceiver.class).setAction(ACTION_MIC);
        PendingIntent micPending = PendingIntent.getBroadcast(context, 5100 + id, mic,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_flip_mic, micPending);

        Intent open = new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPending = PendingIntent.getActivity(context, 5200 + id, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_flip_root, openPending);
        manager.updateAppWidget(id, views);
    }

    private static String capitalizeVietnameseDay(String value) {
        if (value == null || value.isEmpty()) return "";
        String[] parts = value.split(" ");
        StringBuilder result = new StringBuilder();
        for (String part : parts) {
            if (part.isEmpty()) continue;
            if (result.length() > 0) result.append(' ');
            result.append(part.substring(0, 1).toUpperCase(new Locale("vi", "VN")));
            if (part.length() > 1) result.append(part.substring(1));
        }
        return result.toString();
    }

    private static int weatherIconResource(int code, String condition, int hour) {
        String lower = condition == null ? "" : condition.toLowerCase(new Locale("vi", "VN"));
        if (code == 95 || code == 96 || code == 99 || lower.contains("dông") || lower.contains("giông")
                || lower.contains("sấm") || lower.contains("thunder") || lower.contains("storm")) {
            return R.drawable.widget_weather_thunder;
        }
        if ((code >= 71 && code <= 77) || code == 85 || code == 86) return R.drawable.widget_weather_snow;
        if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || lower.contains("mưa") || lower.contains("rain")
                || lower.contains("drizzle") || lower.contains("shower")) {
            return R.drawable.widget_weather_rain;
        }
        if ((code == 0 || lower.contains("quang đãng") || lower.contains("clear") || lower.contains("nắng")) && (hour >= 18 || hour < 6)) {
            return R.drawable.widget_weather_night;
        }
        if (code == 0 || lower.contains("nắng") || lower.contains("sunny")) return R.drawable.widget_weather_sun;
        return R.drawable.widget_weather_sun_cloud;
    }

    /** Called by the app's own Open-Meteo forecast pipeline; no second weather API/key is required. */
    public static void syncWeatherFromApp(Context context, String city, String condition,
                                          int temperature, Integer high, Integer low, int weatherCode) {
        SharedPreferences.Editor editor = context.getApplicationContext()
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        if (city != null && !city.trim().isEmpty()) editor.putString(KEY_WEATHER_CITY, normalizeLocationLabel(city));
        if (condition != null && !condition.trim().isEmpty()) editor.putString(KEY_WEATHER_CONDITION, condition.trim());
        editor.putInt(KEY_WEATHER_TEMP, temperature);
        String displayCity = city == null ? "" : normalizeLocationLabel(city);
        String displayCondition = condition == null ? "" : condition.trim();
        if (!displayCity.isEmpty() && !displayCondition.isEmpty()) {
            editor.putString(KEY_WEATHER, displayCity + " · " + temperature + "°C · " + displayCondition);
        }
        if (high != null) editor.putInt(KEY_WEATHER_TEMP_MAX, high); else editor.remove(KEY_WEATHER_TEMP_MAX);
        if (low != null) editor.putInt(KEY_WEATHER_TEMP_MIN, low); else editor.remove(KEY_WEATHER_TEMP_MIN);
        editor.putInt(KEY_WEATHER_CODE, weatherCode);
        editor.putLong("weather_app_synced_at", System.currentTimeMillis());
        editor.apply();
        refreshAll(context);
    }

    /** Normalize reverse-geocoded Vietnamese locality names before persisting/displaying them. */
    private static String normalizeLocationLabel(String value) {
        if (value == null) return "";
        String normalized = value.trim().replaceAll("\\s+", " ");
        normalized = normalized.replaceAll("(?i)^quận\\s*\\d*\\s*,?\\s*", "");
        normalized = normalized.replaceAll("(?i)\\bquận\\s+", "");
        normalized = normalized.replaceAll("(?i)^huyện\\s+", "");
        normalized = normalized.replaceAll("(?i)^thành phố\\s+", "TP. ");
        normalized = normalized.replaceAll("(?i)^tỉnh\\s+", "");
        return compactText(normalized, 32);
    }

    /** Keep RemoteViews payloads short and free of line breaks/duplicate whitespace. */
    private static String compactText(String value, int maxChars) {
        if (value == null) return "";
        String clean = value.replaceAll("[\\r\\n\\t]+", " ").replaceAll("\\s+", " ").trim();
        if (clean.length() <= maxChars) return clean;
        if (maxChars <= 1) return clean.substring(0, Math.max(0, maxChars));
        return clean.substring(0, maxChars - 1).trim() + "…";
    }

    private static String compactWeatherLabel(String weather) {
        if (weather == null || weather.trim().isEmpty()) return "Thời tiết";
        String[] parts = weather.split("\\s*·\\s*");
        if (parts.length >= 3) {
            String temperature = parts[1].replace("°C", "°").trim();
            String description = parts[2].trim();
            if (!description.isEmpty()) {
                description = description.substring(0, 1).toUpperCase(new Locale("vi", "VN")) + description.substring(1);
            }
            return (temperature + " · " + description).trim();
        }
        if (weather.toLowerCase(new Locale("vi", "VN")).contains("chạm để cập nhật")) return "Chạm để cập nhật";
        return compactText(weather, 28);
    }

    public static void refreshWeather(Context c) { refreshWeatherAsync(c); }

    private static void refreshWeatherAsync(Context c) {
        if (!WEATHER_REFRESHING.compareAndSet(false, true)) return;
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                LocationManager lm = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
                Location loc = null;
                try {
                    if (lm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        AtomicReference<Location> found = new AtomicReference<>();
                        CountDownLatch latch = new CountDownLatch(1);
                        CancellationSignal cancel = new CancellationSignal();
                        try {
                            lm.getCurrentLocation(LocationManager.NETWORK_PROVIDER, cancel, c.getMainExecutor(), value -> {
                                found.set(value);
                                latch.countDown();
                            });
                            latch.await(2200, TimeUnit.MILLISECONDS);
                        } catch (Exception ignored) {
                            cancel.cancel();
                        }
                        loc = found.get();
                    }
                    if (loc == null && lm != null) loc = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                    if (loc == null && lm != null) loc = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                } catch (SecurityException ignored) {
                    return;
                }
                if (loc == null) return;

                String url = "https://api.open-meteo.com/v1/forecast?latitude=" + loc.getLatitude()
                        + "&longitude=" + loc.getLongitude()
                        + "&current=temperature_2m,weather_code"
                        + "&daily=temperature_2m_max,temperature_2m_min"
                        + "&forecast_days=1&timezone=Asia%2FHo_Chi_Minh";
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(4500);
                conn.setReadTimeout(4500);
                conn.setRequestProperty("User-Agent", "ViLuongBusiness-FlipClockWidget/1.0");
                if (conn.getResponseCode() != 200) return;

                java.io.InputStream in = conn.getInputStream();
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                byte[] buffer = new byte[2048];
                int count;
                while ((count = in.read(buffer)) > 0) out.write(buffer, 0, count);
                JSONObject json = new JSONObject(out.toString("UTF-8"));
                JSONObject current = json.getJSONObject("current");
                JSONObject daily = json.getJSONObject("daily");
                int temperature = (int) Math.round(current.getDouble("temperature_2m"));
                int code = current.getInt("weather_code");
                String condition = weatherLabelForCode(code);
                SharedPreferences prefs = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                long appSyncAt = prefs.getLong("weather_app_synced_at", 0L);
                if (appSyncAt > 0L && System.currentTimeMillis() - appSyncAt < 3L * 60L * 60L * 1000L) {
                    refreshAll(c);
                    refreshFlipClockWidgets(c);
                    return;
                }
                // This fallback label is the current area configured for the app;
                // the temperature/condition below still come from the live GPS coordinates.
                String city = "Bình Trị Đông, TP. Hồ Chí Minh";
                SharedPreferences.Editor editor = prefs.edit()
                        .putString(KEY_WEATHER_CITY, city)
                        .putString(KEY_WEATHER_CONDITION, condition)
                        .putInt(KEY_WEATHER_TEMP, temperature)
                        .putInt(KEY_WEATHER_CODE, code)
                        .putString(KEY_WEATHER, city + " · " + temperature + "°C · " + condition)
                        .putLong("weather_cached_at", System.currentTimeMillis());
                org.json.JSONArray highs = daily.optJSONArray("temperature_2m_max");
                org.json.JSONArray lows = daily.optJSONArray("temperature_2m_min");
                if (highs != null && highs.length() > 0 && !highs.isNull(0)) {
                    editor.putInt(KEY_WEATHER_TEMP_MAX, (int) Math.round(highs.getDouble(0)));
                } else {
                    editor.remove(KEY_WEATHER_TEMP_MAX);
                }
                if (lows != null && lows.length() > 0 && !lows.isNull(0)) {
                    editor.putInt(KEY_WEATHER_TEMP_MIN, (int) Math.round(lows.getDouble(0)));
                } else {
                    editor.remove(KEY_WEATHER_TEMP_MIN);
                }
                editor.apply();
                refreshAll(c);
                refreshFlipClockWidgets(c);
            } catch (Exception ignored) {
                // Keep the last successfully fetched app/widget weather snapshot; never invent values.
            } finally {
                if (conn != null) conn.disconnect();
                WEATHER_REFRESHING.set(false);
            }
        }, "vl-widget-weather").start();
    }

    private static String weatherLabelForCode(int code) {
        if (code == 0) return "Trời quang";
        if (code == 1) return "Ít mây";
        if (code == 2) return "Mây rải rác";
        if (code == 3) return "Nhiều mây";
        if (code == 45 || code == 48) return "Sương mù";
        if (code >= 51 && code <= 57) return "Mưa phùn";
        if (code >= 61 && code <= 67) return "Mưa";
        if (code >= 71 && code <= 77) return "Tuyết";
        if (code >= 80 && code <= 82) return "Mưa rào";
        if (code == 85 || code == 86) return "Mưa tuyết";
        if (code >= 95) return "Dông";
        return "Chưa rõ thời tiết";
    }

}
