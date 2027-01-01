package com.viluong.ai.business;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

public final class UnansweredMessageReminderWorker extends Worker {
    public static final String KEY_NOTIFICATION_KEY = "notification_key";
    public static final String KEY_PACKAGE_NAME = "package_name";
    public static final String KEY_PROFILE_ID = "profile_id";
    public static final String KEY_APP_NAME = "app_name";
    public static final String KEY_SENDER = "sender";
    public static final String KEY_MESSAGE = "message";
    public static final String KEY_MESSAGE_COUNT = "message_count";
    public static final String KEY_START_REPEAT = "start_repeat";

    private static final String CHANNEL_ID = "vl_proactive_work";
    public static final String WORK_TAG = "vl_unanswered_message_repeat";
    public static final String PERIODIC_WORK_TAG = "vl_unanswered_message_periodic";
    private static final String PREFS_NAME = NotificationReaderService.PREFS_NAME;

    public UnansweredMessageReminderWorker(
            @NonNull Context context,
            @NonNull WorkerParameters params
    ) {
        super(context, params);
    }

    public static String uniqueWorkName(String notificationKey) {
        String key = notificationKey == null ? "" : notificationKey;
        return "vl_unanswered_message_repeat_" + Integer.toHexString(key.hashCode());
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(NotificationReaderService.KEY_UNANSWERED_MESSAGE_REMINDER_ENABLED, true)
                || (!getInputData().getBoolean(KEY_START_REPEAT, false)
                    && !prefs.getBoolean(NotificationReaderService.KEY_REPEAT_UNANSWERED_MESSAGE_REMINDER_ENABLED, false))
                || !prefs.getBoolean(NotificationReaderService.KEY_PROACTIVE_ASSISTANT_ENABLED, true)
                || !prefs.getBoolean(NotificationReaderService.KEY_PROACTIVE_UNANSWERED_MESSAGE_ENABLED, true)) {
            return Result.success();
        }

        // If this reminder was scheduled before device DND became active, keep it
        // pending and retry after DND instead of completing and losing its only run.
        // Notifications that arrive while DND is already active are still not
        // scheduled by NotificationReaderService, preserving the no-backlog rule.
        if (prefs.getBoolean(NotificationReaderService.KEY_RESPECT_DEVICE_DND, false)
                && NotificationReaderService.isDeviceInDoNotDisturb(context)) {
            android.util.Log.i("UnansweredMessageRepeat", "Reminder deferred while device DND is active");
            return Result.retry();
        }

        String packageName = getInputData().getString(KEY_PACKAGE_NAME);
        if (packageName == null || packageName.trim().isEmpty()) return Result.success();
        String profileId = getInputData().getString(KEY_PROFILE_ID);
        if (profileId == null || profileId.trim().isEmpty()) profileId = "0";
        java.util.Set<String> allowedPackages = prefs.getStringSet(
                NotificationReaderService.KEY_PROACTIVE_MESSAGE_PACKAGES,
                new java.util.HashSet<>()
        );
        int currentProfileId = Math.max(0, android.os.Process.myUid() / 100000);
        boolean selectedProfile = allowedPackages != null
                && (allowedPackages.contains(profileId + ":" + packageName)
                    || (String.valueOf(currentProfileId).equals(profileId)
                        && allowedPackages.contains(packageName)));
        if (!selectedProfile) return Result.success();

        String appName = getInputData().getString(KEY_APP_NAME);
        String sender = getInputData().getString(KEY_SENDER);
        String conversationKey = getInputData().getString(KEY_NOTIFICATION_KEY);
        int messageCount = NotificationReaderService.getUnansweredMessageBatchCount(context, conversationKey);
        // The durable batch is removed only by the explicit "Đã xử lý" action.
        // A stale WorkManager input must never resurrect a cleared conversation.
        if (messageCount <= 0) return Result.success();
        String cleanApp = appName == null || appName.trim().isEmpty() ? packageName : appName.trim();
        String cleanSender = sender == null ? "" : sender.trim();
        String displaySender = cleanSender.isEmpty() ? "người gửi chưa rõ" : cleanSender;
        String countLabel = messageCount + " tin nhắn";

        String title = "Nhắc lại " + countLabel + " chưa xử lý";
        String body = displaySender + " · " + cleanApp + " đã gửi " + countLabel
                + ". Anh mở ứng dụng để kiểm tra và phản hồi.";
        String speech = "Trợ lý AI Vĩ Lương Business phát hiện " + displaySender
                + " trên " + cleanApp + " đã gửi " + countLabel
                + " nhưng anh chưa xác nhận xử lý. Anh vui lòng kiểm tra nhé.";

        try {
            NotificationManager manager =
                    (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    NotificationChannel channel = new NotificationChannel(
                            CHANNEL_ID,
                            "Nhắc việc chủ động",
                            NotificationManager.IMPORTANCE_DEFAULT
                    );
                    channel.setDescription("Nhắc lại tin nhắn chưa mở mỗi 15 phút khi được bật");
                    manager.createNotificationChannel(channel);
                }

                Intent openIntent = new Intent(context, MainActivity.class);
                openIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                String notificationKey = getInputData().getString(KEY_NOTIFICATION_KEY);
                int requestCode = notificationKey == null ? 1500 : notificationKey.hashCode() & 0x7fffffff;
                PendingIntent pendingIntent = PendingIntent.getActivity(
                        context,
                        requestCode,
                        openIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT
                                | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)
                );
                Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? new Notification.Builder(context, CHANNEL_ID)
                        : new Notification.Builder(context);
                builder.setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle(title)
                        .setContentText(body)
                        .setStyle(new Notification.BigTextStyle().bigText(body))
                        .setContentIntent(pendingIntent)
                        .setAutoCancel(true)
                        .setCategory(Notification.CATEGORY_MESSAGE)
                        .setOnlyAlertOnce(false);
                int notificationId = 150000 + (requestCode % 100000000);
                manager.notify(notificationKey, notificationId, builder.build());
            }

            boolean voiceEnabled = prefs.getBoolean(NotificationReaderService.KEY_PROACTIVE_VOICE_ENABLED, true)
                    && !isQuietHours(prefs);
            if (voiceEnabled) {
                AudioCoordinator.getInstance(context).enqueueAssistantSpeech(
                        speech,
                        false,
                        "unanswered-repeat-" + uniqueWorkName(getInputData().getString(KEY_NOTIFICATION_KEY)),
                        null
                );
            }
        } catch (Throwable error) {
            android.util.Log.w("UnansweredMessageRepeat", "Could not issue 15-minute reminder", error);
        }
        if (getInputData().getBoolean(KEY_START_REPEAT, false)
                && prefs.getBoolean(
                NotificationReaderService.KEY_REPEAT_UNANSWERED_MESSAGE_REMINDER_ENABLED, false)) {
            androidx.work.Data repeatInput = new androidx.work.Data.Builder()
                    .putString(KEY_NOTIFICATION_KEY, getInputData().getString(KEY_NOTIFICATION_KEY))
                    .putString(KEY_PACKAGE_NAME, getInputData().getString(KEY_PACKAGE_NAME))
                    .putString(KEY_PROFILE_ID, getInputData().getString(KEY_PROFILE_ID))
                    .putString(KEY_APP_NAME, getInputData().getString(KEY_APP_NAME))
                    .putString(KEY_SENDER, getInputData().getString(KEY_SENDER))
                    .putString(KEY_MESSAGE, getInputData().getString(KEY_MESSAGE))
                    .putInt(KEY_MESSAGE_COUNT, messageCount)
                    .putBoolean(KEY_START_REPEAT, false)
                    .build();
            androidx.work.PeriodicWorkRequest repeatRequest =
                    new androidx.work.PeriodicWorkRequest.Builder(
                            UnansweredMessageReminderWorker.class, 15L,
                            java.util.concurrent.TimeUnit.MINUTES)
                            .setInitialDelay(15L, java.util.concurrent.TimeUnit.MINUTES)
                            .setInputData(repeatInput)
                            .addTag(WORK_TAG)
                            .addTag(PERIODIC_WORK_TAG)
                            .build();
            androidx.work.WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                    uniquePeriodicWorkName(repeatInput.getString(KEY_NOTIFICATION_KEY)),
                    androidx.work.ExistingPeriodicWorkPolicy.REPLACE,
                    repeatRequest
            );
        }
        return Result.success();
    }

    public static String uniquePeriodicWorkName(String notificationKey) {
        return uniqueWorkName(notificationKey) + "_periodic";
    }

    private boolean isQuietHours(SharedPreferences prefs) {
        if (!prefs.getBoolean(NotificationReaderService.KEY_PROACTIVE_QUIET_ENABLED, false)) {
            return false;
        }
        java.util.Calendar calendar = java.util.Calendar.getInstance();
        int hour = calendar.get(java.util.Calendar.HOUR_OF_DAY);
        int start = Math.max(0, Math.min(23,
                prefs.getInt(NotificationReaderService.KEY_PROACTIVE_QUIET_START_HOUR, 22)));
        int end = Math.max(0, Math.min(23,
                prefs.getInt(NotificationReaderService.KEY_PROACTIVE_QUIET_END_HOUR, 7)));
        if (start == end) return true;
        if (start < end) return hour >= start && hour < end;
        return hour >= start || hour < end;
    }
}
