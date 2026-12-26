package com.viluong.ai.business;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Set;
import java.util.TreeSet;

/** Delivers selected hourly announcements even when the WebView is suspended. */
public final class HourlyAnnouncementReceiver extends BroadcastReceiver {
    private static final String TAG = "VLHourlyAnnouncement";
    private static final String ACTION_ANNOUNCE = "com.viluong.ai.business.HOURLY_ANNOUNCE";
    private static final String PREFS = "vl_hourly_announcement";
    private static final String KEY_HOURS = "hours";
    private static final String KEY_LAST_FIRED = "last_fired";
    private static final int REQUEST_CODE = 5421;

    public static boolean configure(Context context, int[] hours) {
        Context app = context.getApplicationContext();
        Set<String> selected = new TreeSet<>();
        if (hours != null) {
            for (int hour : hours) {
                if (hour >= 0 && hour <= 23) selected.add(String.valueOf(hour));
            }
        }
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putStringSet(KEY_HOURS, selected)
                .apply();
        if (selected.isEmpty()) {
            cancel(app);
            Log.i(TAG, "Hourly announcements disabled: no selected hours");
            return false;
        }
        if (!NotificationReaderService.isReaderEnabled(app)) {
            cancel(app);
            Log.i(TAG, "Hourly announcements saved but paused with the shared reader switch OFF");
            return false;
        }
        boolean scheduled = scheduleNext(app);
        Log.i(TAG, "Hourly announcement schedule configured; selectedHours=" + selected.size()
                + ", scheduled=" + scheduled);
        return scheduled;
    }

    public static void restoreSchedule(Context context) {
        Context app = context.getApplicationContext();
        if (NotificationReaderService.isReaderEnabled(app) && !selectedHours(app).isEmpty()) {
            scheduleNext(app);
        } else {
            cancel(app);
        }
    }

    /** Keeps the hourly alarm coupled to the shared notification-reader master switch. */
    public static void onReaderEnabledChanged(Context context, boolean enabled) {
        if (context == null) return;
        Context app = context.getApplicationContext();
        if (enabled && !selectedHours(app).isEmpty()) {
            scheduleNext(app);
        } else {
            cancel(app);
        }
        NotificationReaderTileService.requestTileSync(app);
    }

    private static Set<String> selectedHours(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Set<String> stored = prefs.getStringSet(KEY_HOURS, null);
        return stored == null ? new TreeSet<>() : new TreeSet<>(stored);
    }

    private static PendingIntent pendingIntent(Context context) {
        Intent intent = new Intent(context, HourlyAnnouncementReceiver.class).setAction(ACTION_ANNOUNCE);
        return PendingIntent.getBroadcast(context, REQUEST_CODE, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static boolean scheduleNext(Context context) {
        try {
            Set<String> hours = selectedHours(context);
            if (hours.isEmpty() || !NotificationReaderService.isReaderEnabled(context)) {
                cancel(context);
                return false;
            }
            ZoneId zone = ZoneId.systemDefault();
            LocalDateTime candidate = LocalDateTime.now(zone).withMinute(0).withSecond(0).withNano(0).plusHours(1);
            for (int i = 0; i < 24 * 8; i++, candidate = candidate.plusHours(1)) {
                if (hours.contains(String.valueOf(candidate.getHour()))) {
                    long triggerAt = candidate.atZone(zone).toInstant().toEpochMilli();
                    AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
                    if (alarms == null) return false;
                    PendingIntent alarmIntent = pendingIntent(context);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                            && alarms.canScheduleExactAlarms()) {
                        // Use an exact idle-capable alarm when Android grants the special access.
                        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, alarmIntent);
                        Log.i(TAG, "Exact hourly alarm scheduled for " + candidate);
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        // Keep the feature working when exact-alarm access is not granted.
                        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, alarmIntent);
                        Log.w(TAG, "Exact-alarm access unavailable; scheduled an idle-capable inexact alarm for " + candidate);
                    } else {
                        alarms.set(AlarmManager.RTC_WAKEUP, triggerAt, alarmIntent);
                    }
                    Log.i(TAG, "Next hourly announcement scheduled for " + candidate);
                    return true;
                }
            }
            return false;
        } catch (Throwable error) {
            Log.e(TAG, "Unable to schedule next hourly announcement", error);
            return false;
        }
    }

    private static void cancel(Context context) {
        try {
            AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarms != null) alarms.cancel(pendingIntent(context));
        } catch (Throwable error) {
            Log.w(TAG, "Unable to cancel hourly announcement", error);
        }
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null || !ACTION_ANNOUNCE.equals(intent.getAction())) return;
        Context app = context.getApplicationContext();
        Set<String> hours = selectedHours(app);
        if (hours.isEmpty()) return;
        if (!NotificationReaderService.isReaderEnabled(app)) {
            cancel(app);
            Log.i(TAG, "Hourly announcement skipped because the shared reader switch is OFF");
            return;
        }

        // Re-arm first so a TTS initialization failure cannot permanently stop the schedule.
        scheduleNext(app);

        ZonedDateTime now = ZonedDateTime.now();
        int hour = now.getHour();
        if (!hours.contains(String.valueOf(hour))) {
            Log.i(TAG, "Hourly alarm arrived outside a selected hour; speech skipped");
            return;
        }

        String firedKey = now.format(DateTimeFormatter.ofPattern("yyyyMMddHH"));
        SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (firedKey.equals(prefs.getString(KEY_LAST_FIRED, ""))) {
            Log.i(TAG, "Duplicate hourly announcement suppressed");
            return;
        }
        prefs.edit().putString(KEY_LAST_FIRED, firedKey).apply();

        String speech = "Bây giờ là " + hour + " giờ đúng.";
        final PendingResult pending = goAsync();
        final Handler mainHandler = new Handler(Looper.getMainLooper());
        final Runnable timeout = () -> {
            Log.w(TAG, "Hourly announcement receiver timed out while waiting for TTS completion");
            try { pending.finish(); } catch (Throwable ignored) { }
        };
        mainHandler.postDelayed(timeout, 45_000L);
        try {
            AudioCoordinator.getInstance(app).enqueueAssistantSpeech(speech, false, () -> {
                mainHandler.removeCallbacks(timeout);
                try { pending.finish(); } catch (Throwable ignored) { }
            });
            Log.i(TAG, "Hourly announcement queued for hour " + hour);
        } catch (Throwable error) {
            mainHandler.removeCallbacks(timeout);
            try { pending.finish(); } catch (Throwable ignored) { }
            Log.e(TAG, "Unable to queue hourly announcement", error);
        }
    }
}
