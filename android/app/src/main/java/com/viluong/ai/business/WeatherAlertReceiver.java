package com.viluong.ai.business;

import android.Manifest;
import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

public final class WeatherAlertReceiver extends BroadcastReceiver {
    private static final String TAG = "VLWeatherAlert";
    private static final String ACTION_CHECK = "com.viluong.ai.business.WEATHER_ALERT_CHECK";
    private static final String PREFS = "vl_weather_alert_schedule";
    private static final long CHECK_INTERVAL_MS = 15L * 60L * 1000L;
    private static final long INITIAL_DELAY_MS = 45L * 1000L;
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_LOCATION = "location_label";
    private static final String KEY_LAT = "latitude";
    private static final String KEY_LON = "longitude";
    private static final String KEY_LAST_EVENT = "last_alert_event";

    private static final class ForecastLocation {
        final double lat, lon;
        final String label;
        ForecastLocation(double lat, double lon, String label) { this.lat = lat; this.lon = lon; this.label = label; }
    }
    private static final class RainEvent {
        final long atMs;
        final String timeLabel;
        RainEvent(long atMs, String timeLabel) { this.atMs = atMs; this.timeLabel = timeLabel; }
    }

    public static boolean configure(Context context, boolean enabled, String locationLabel, Double lat, Double lon) {
        Context app = context.getApplicationContext();
        SharedPreferences.Editor edit = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_ENABLED, enabled);
        if (locationLabel != null) edit.putString(KEY_LOCATION, locationLabel.trim());
        if (lat != null && lon != null && Double.isFinite(lat) && Double.isFinite(lon)
                && Math.abs(lat) <= 90.0 && Math.abs(lon) <= 180.0) {
            edit.putFloat(KEY_LAT, lat.floatValue()).putFloat(KEY_LON, lon.floatValue());
        }
        edit.apply();
        if (!enabled) { cancel(app); return false; }
        return scheduleNext(app, INITIAL_DELAY_MS);
    }

    public static void restoreSchedule(Context context) {
        Context app = context.getApplicationContext();
        if (app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ENABLED, false)) scheduleNext(app, INITIAL_DELAY_MS);
    }

    private static PendingIntent pendingIntent(Context context) {
        Intent intent = new Intent(context, WeatherAlertReceiver.class).setAction(ACTION_CHECK);
        return PendingIntent.getBroadcast(context, 5417, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private static boolean scheduleNext(Context context, long delayMs) {
        try {
            AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarms == null) return false;
            long triggerAt = System.currentTimeMillis() + Math.max(30_000L, delayMs);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent(context));
            else alarms.set(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent(context));
            return true;
        } catch (Throwable error) { Log.w(TAG, "Unable to schedule weather alert check", error); return false; }
    }
    private static void cancel(Context context) {
        try {
            AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarms != null) alarms.cancel(pendingIntent(context));
        } catch (Throwable error) { Log.w(TAG, "Unable to cancel weather alert check", error); }
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null || !ACTION_CHECK.equals(intent.getAction())) return;
        Context app = context.getApplicationContext();
        if (!app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ENABLED, false)) return;
        scheduleNext(app, CHECK_INTERVAL_MS);
        final PendingResult pending = goAsync();
        Thread worker = new Thread(() -> {
            try { checkAndSpeak(app); }
            catch (Throwable error) { Log.w(TAG, "Weather alert check skipped safely", error); }
            finally { try { pending.finish(); } catch (Throwable ignored) { } }
        }, "VL-WeatherAlert");
        worker.setDaemon(true);
        worker.start();
    }

    private static void checkAndSpeak(Context context) {
        SharedPreferences schedule = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!schedule.getBoolean(KEY_ENABLED, false) || !hasNetwork(context)) return;
        ForecastLocation location = resolveLocation(context, schedule);
        if (location == null) { Log.i(TAG, "Weather alert waiting for a permitted or saved location"); return; }
        String urlText = String.format(Locale.US,
                "https://api.open-meteo.com/v1/forecast?latitude=%.6f&longitude=%.6f&hourly=precipitation_probability,precipitation,weather_code,wind_gusts_10m&forecast_days=1&timezone=Asia%%2FHo_Chi_Minh",
                location.lat, location.lon);
        JSONObject response = fetchJson(urlText);
        JSONObject hourly = response == null ? null : response.optJSONObject("hourly");
        if (hourly == null) return;
        JSONArray times = hourly.optJSONArray("time"), probabilities = hourly.optJSONArray("precipitation_probability");
        JSONArray precipitation = hourly.optJSONArray("precipitation"), codes = hourly.optJSONArray("weather_code");
        JSONArray gusts = hourly.optJSONArray("wind_gusts_10m");
        if (times == null || probabilities == null || precipitation == null || codes == null || gusts == null) return;
        long now = System.currentTimeMillis();
        RainEvent event = null;
        int count = Math.min(times.length(), Math.min(probabilities.length(), Math.min(precipitation.length(), Math.min(codes.length(), gusts.length()))));
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        for (int i = 0; i < count; i++) {
            String time = times.optString(i, "");
            if (time.isEmpty()) continue;
            long eventAt;
            try { eventAt = LocalDateTime.parse(time, DateTimeFormatter.ISO_LOCAL_DATE_TIME).atZone(zone).toInstant().toEpochMilli(); }
            catch (Throwable ignored) { continue; }
            if (eventAt <= now || eventAt > now + 60L * 60L * 1000L) continue;
            double probability = probabilities.optDouble(i, Double.NaN), mm = precipitation.optDouble(i, Double.NaN);
            int code = codes.optInt(i, -1);
            double gust = gusts.optDouble(i, Double.NaN);
            if (!Double.isFinite(probability) || !Double.isFinite(mm) || code < 0 || !Double.isFinite(gust)) continue;
            boolean badWeather = (probability >= 65.0 && mm >= 0.5) || mm >= 2.0
                    || (code >= 61 && code <= 82) || code >= 95 || gust >= 45.0;
            if (badWeather) {
                String label = LocalDateTime.ofInstant(java.time.Instant.ofEpochMilli(eventAt), zone)
                        .format(DateTimeFormatter.ofPattern("HH:mm"));
                event = new RainEvent(eventAt, label); break;
            }
        }
        if (event == null) return;
        String signature = String.format(Locale.US, "%.3f,%.3f|%d", location.lat, location.lon, event.atMs);
        if (signature.equals(schedule.getString(KEY_LAST_EVENT, ""))) return;
        SharedPreferences ttsPrefs = context.getSharedPreferences(NotificationReaderService.PREFS_NAME, Context.MODE_PRIVATE);
        if (!ttsPrefs.getBoolean(NotificationReaderService.KEY_TTS_ENABLED, true)) return;
        schedule.edit().putString(KEY_LAST_EVENT, signature).apply();
        String message = "Cảnh báo thời tiết. Dự báo tại " + location.label + " có mưa hoặc thời tiết xấu khoảng "
                + event.timeLabel + ", trong vòng một giờ tới. Anh chuẩn bị áo mưa và che chắn hàng hóa.";
        AudioCoordinator coordinator = AudioCoordinator.getInstance(context);
        coordinator.refreshTtsConfigFromPrefs();
        coordinator.enqueueNotificationSpeech(message, false);
        Log.i(TAG, "Queued one-hour weather warning on Notification TTS channel");
    }

    private static ForecastLocation resolveLocation(Context context, SharedPreferences prefs) {
        float savedLat = prefs.getFloat(KEY_LAT, Float.NaN), savedLon = prefs.getFloat(KEY_LON, Float.NaN);
        String label = prefs.getString(KEY_LOCATION, "").trim();
        if (Float.isFinite(savedLat) && Float.isFinite(savedLon) && Math.abs(savedLat) <= 90.0 && Math.abs(savedLon) <= 180.0)
            return new ForecastLocation(savedLat, savedLon, label.isEmpty() ? "vị trí đã lưu" : label);
        Location last = getLastKnownLocation(context);
        if (last != null) {
            String resolved = reverseGeocode(context, last.getLatitude(), last.getLongitude());
            return new ForecastLocation(last.getLatitude(), last.getLongitude(), resolved.isEmpty()
                    ? (label.isEmpty() ? "vị trí GPS gần nhất" : label) : resolved);
        }
        if (!label.isEmpty()) {
            try {
                if (Geocoder.isPresent()) {
                    java.util.List<android.location.Address> matches = new Geocoder(context, new Locale("vi", "VN")).getFromLocationName(label, 1);
                    if (matches != null && !matches.isEmpty()) {
                        android.location.Address address = matches.get(0);
                        if (address.hasLatitude() && address.hasLongitude()) return new ForecastLocation(address.getLatitude(), address.getLongitude(), label);
                    }
                }
            } catch (Throwable error) { Log.w(TAG, "Manual weather location could not be geocoded", error); }
        }
        return null;
    }
    private static Location getLastKnownLocation(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return null;
        try {
            LocationManager manager = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
            if (manager == null) return null;
            Location best = null;
            for (String provider : new String[]{LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER}) {
                try { Location candidate = manager.getLastKnownLocation(provider); if (candidate != null && (best == null || candidate.getTime() > best.getTime())) best = candidate; }
                catch (SecurityException ignored) { }
            }
            if (best != null && System.currentTimeMillis() - best.getTime() <= 24L * 60L * 60L * 1000L) return best;
        } catch (Throwable error) { Log.w(TAG, "Last-known location unavailable", error); }
        return null;
    }
    private static String reverseGeocode(Context context, double lat, double lon) {
        try {
            if (!Geocoder.isPresent()) return "";
            java.util.List<android.location.Address> matches = new Geocoder(context, new Locale("vi", "VN")).getFromLocation(lat, lon, 1);
            if (matches == null || matches.isEmpty()) return "";
            android.location.Address address = matches.get(0);
            String label = address.getSubLocality();
            if (label == null || label.isEmpty()) label = address.getSubAdminArea();
            String city = address.getAdminArea();
            return city == null || city.isEmpty() ? (label == null ? "" : label)
                    : (label == null || label.isEmpty() ? city : label + ", " + city);
        } catch (Throwable ignored) { return ""; }
    }
    private static JSONObject fetchJson(String rawUrl) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(rawUrl).openConnection();
            connection.setRequestMethod("GET"); connection.setConnectTimeout(9000); connection.setReadTimeout(9000);
            connection.setInstanceFollowRedirects(true); connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "ViLuongBusiness-WeatherAlert/1.0");
            int status = connection.getResponseCode(); if (status < 200 || status >= 300) return null;
            StringBuilder body = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), java.nio.charset.StandardCharsets.UTF_8))) {
                String line; while ((line = reader.readLine()) != null && body.length() < 600_000) body.append(line);
            }
            return new JSONObject(body.toString());
        } catch (Throwable error) { Log.w(TAG, "Live Open-Meteo forecast unavailable", error); return null; }
        finally { if (connection != null) connection.disconnect(); }
    }
    private static boolean hasNetwork(Context context) {
        try {
            ConnectivityManager manager = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (manager == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                android.net.Network network = manager.getActiveNetwork();
                NetworkCapabilities caps = network == null ? null : manager.getNetworkCapabilities(network);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            }
            android.net.NetworkInfo info = manager.getActiveNetworkInfo(); return info != null && info.isConnected();
        } catch (Throwable ignored) { return false; }
    }
}
