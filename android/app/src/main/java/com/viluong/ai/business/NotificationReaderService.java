package com.viluong.ai.business;

import android.app.Notification;
import android.app.KeyguardManager;
import android.graphics.drawable.Icon;
import android.app.PendingIntent;
import android.app.NotificationChannel;
import android.Manifest;
import android.app.NotificationManager;
import android.app.Person;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.net.Uri;
import android.provider.ContactsContract;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Parcelable;
import android.os.UserHandle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import java.util.concurrent.TimeUnit;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class NotificationReaderService extends NotificationListenerService {

    private static final String TAG = "NotificationReader";

    public static final String PREFS_NAME = "vl_bridge_prefs";
    private static final String RECENT_PREFS_NAME = "vl_notification_recent_private";

    public static final String KEY_MONITORED_PACKAGES = "monitored_packages";
    public static final String KEY_DISABLED_PACKAGES = "disabled_packages";
    public static final String KEY_LAST_NOTIFICATION_SPOKEN = "last_notification_spoken";
    public static final String KEY_RECENT_NOTIF_JSON = "recent_notifications_json";

    public static final String KEY_TTS_ENABLED = "notif_tts_enabled";
    public static final String KEY_TTS_VOLUME = "notif_tts_volume";
    public static final String KEY_TTS_PERSONA = "notif_tts_persona";
    public static final String KEY_TTS_SPEECH_RATE = "tts_speech_rate";
    public static final String KEY_TTS_SHARE_RATE_NOTIF = "tts_share_rate_notif";
    public static final String KEY_TTS_CUSTOM_PITCH = "tts_custom_pitch";
    public static final String KEY_TTS_NATIVE_VOICE = "tts_native_voice_name";
    public static final String KEY_TTS_ENGINE = "tts_engine_package";

    public static final String KEY_READ_DURING_DND = "read_during_dnd";
    public static final String KEY_READ_MODE = "notif_read_mode";

    public static final String KEY_PROACTIVE_ASSISTANT_ENABLED =
            "proactive_notif_assistant_enabled";

    public static final String KEY_PROACTIVE_VOICE_ENABLED =
            "proactive_notif_voice_enabled";

    public static final String KEY_PROACTIVE_BANK_TRANSFER_ENABLED =
            "proactive_notif_bank_transfer_enabled";

    public static final String KEY_PROACTIVE_DEPOSIT_DEBT_ENABLED =
            "proactive_notif_deposit_debt_enabled";

    public static final String KEY_PROACTIVE_MISSED_CALL_ENABLED =
            "proactive_notif_missed_call_enabled";

    public static final String KEY_PROACTIVE_UNANSWERED_MESSAGE_ENABLED =
            "proactive_notif_unanswered_message_enabled";

    public static final String KEY_PROACTIVE_MESSAGE_PACKAGES =
            "proactive_notif_message_packages";

    public static final String KEY_UNANSWERED_MESSAGE_REMINDER_ENABLED =
            "unanswered_message_reminder_enabled";
    public static final String KEY_RESPECT_DEVICE_DND = "respect_device_dnd";
    public static final String KEY_REPEAT_UNANSWERED_MESSAGE_REMINDER_ENABLED =
            "repeat_unanswered_message_reminder_enabled";

    public static final String KEY_PROACTIVE_QUIET_ENABLED =
            "proactive_notif_quiet_enabled";

    public static final String KEY_PROACTIVE_QUIET_START_HOUR =
            "proactive_notif_quiet_start_hour";

    public static final String KEY_PROACTIVE_QUIET_END_HOUR =
            "proactive_notif_quiet_end_hour";

    // Quick Settings Tile: Đọc thông báo.
    // This preference is independent from the assistant tile and global TTS config.
    public static final String KEY_QUICK_TILE_READER_ENABLED =
            "tts_reader_enabled";

    public static final String KEY_QUICK_TILE_READER_REASON =
            "tts_reader_enabled_reason";

    private static final String PROACTIVE_CHANNEL_ID =
            "vl_proactive_work";
    private static final String MACHINE_PAYMENT_CHANNEL_ID = "vl_machine_payment_alerts";
    // A new channel ID is intentional: Android does not allow the app to raise
    // the importance of an already-created user channel programmatically.

    private static final long DEDUPE_WINDOW_MS = 3000L;
    private static final long SPOKEN_NOTIFICATION_TTL_MS = 24L * 60L * 60L * 1000L;
    private static final String KEY_SPOKEN_NOTIFICATION_KEYS = "spoken_notification_keys_v2";
    private static final int MAX_SPOKEN_NOTIFICATION_KEYS = 1500;

    private static final int MAX_STORED_RECENT = 2000;

    private static final Set<String> DEFAULT_IMPORTANT_PACKAGES =
            new HashSet<>(Arrays.asList(
                    "com.zing.zalo",
                    "com.facebook.orca",
                    "com.facebook.mlite",
                    "com.facebook.katana",
                    "org.telegram.messenger",
                    "com.viber.voip",
                    "com.whatsapp",
                    "com.VCB",
                    "com.mbmobile",
                    "vn.com.techcombank.bb.app",
                    "com.mservice.momotransfer",
                    "vn.com.vng.zalopay",
                    "com.vnpay.bidv",
                    "com.tpb.mb.gprsandroid",
                    "com.vietinbank.ipay",
                    "mobile.acb.com.vn",
                    "com.vnpay.vpbankonline",
                    "com.vpbank.neo",
                    "com.vnpay.Agribank3g",
                    "com.agr.agribankplus",
                    "com.sacombank.ewallet",
                    "vn.com.sacombank.mbanking",
                    "com.vib.myvib2",
                    "com.vib.myvib",
                    "com.viettel.viettelpay",
                    "com.bplus.vtpay",
                    "com.vnptpay.android",
                    "vn.com.hdbank.hdbank",
                    "com.seabank.mb1",
                    "com.ocb.omni",
                    "vn.com.msb.smartbank",
                    "com.shb.mobile",
                    "com.cake.app",
                    "io.lifestyle.timo",
                    "vn.timo.timo",
                    "com.eximbank.edigi",
                    "com.google.android.apps.messaging",
                    "com.samsung.android.messaging",
                    "com.android.mms"
            ));

    private static volatile NotificationReaderService activeInstance;

    private static volatile boolean listenerConnected = false;
    private static volatile long lastRebindRequestAtMs = 0L;

    // Deduplication cache: key = package + notification ID + text.
    private final ConcurrentHashMap<String, Long> recentMessageCache =
            new ConcurrentHashMap<>();
    // Durable read-once ledger: package + tag/id + SHA-256(normalized content).
    private final ConcurrentHashMap<String, Long> spokenNotificationLedger =
            new ConcurrentHashMap<>();
    private volatile boolean spokenLedgerLoaded = false;
    private final Object spokenLedgerLock = new Object();

    private Handler mainHandler;
    private boolean speechCoordinatorInitScheduled = false;

    private void scheduleSpeechCoordinatorInit() {
        if (mainHandler == null || speechCoordinatorInitScheduled) return;
        speechCoordinatorInitScheduled = true;
        mainHandler.postDelayed(() -> {
            speechCoordinatorInitScheduled = false;
            if (activeInstance != this || mainHandler == null) return;
            try {
                AudioCoordinator coordinator = AudioCoordinator.getInstance(getApplicationContext());
                coordinator.refreshTtsConfigFromPrefs();
                coordinator.scheduleDrainSpeechQueue();
            } catch (Throwable error) {
                Log.w(TAG, "Deferred notification speech coordinator init skipped", error);
            }
        }, 650L);
    }

    // ---------------------------------------------------------------------
    // QUICK SETTINGS: NOTIFICATION READER TILE
    // ---------------------------------------------------------------------

    /**
     * Returns the independent notification-reader Tile state.
     *
     * Default is true to preserve existing notification-reading behavior
     * for users who have not used this Tile before.
     */
    public static boolean isReaderEnabled(Context context) {

        if (context == null) {
            return false;
        }

        Context appContext = context.getApplicationContext();

        if (appContext == null) {
            appContext = context;
        }

        SharedPreferences prefs = appContext.getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        return prefs.getBoolean(
                KEY_QUICK_TILE_READER_ENABLED,
                true
        );
    }

    /**
     * Changes only the notification-reader Tile state.
     *
     * It does not modify:
     * - Assistant wake-word state.
     * - Global TTS configuration.
     * - Notification monitoring package selection.
     */
    public static void setReaderEnabled(
            Context context,
            boolean enabled,
            String reason
    ) {

        if (context == null) {
            return;
        }

        Context appContext = context.getApplicationContext();

        if (appContext == null) {
            appContext = context;
        }

        SharedPreferences prefs = appContext.getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        prefs.edit()
                .putBoolean(
                        KEY_QUICK_TILE_READER_ENABLED,
                        enabled
                )
                .putString(
                        KEY_QUICK_TILE_READER_REASON,
                        reason == null ? "" : reason
                )
                .commit();

        // The notification reader and hourly clock are one shared feature group.
        // The selected hour list is retained while OFF and alarms resume when ON.
        HourlyAnnouncementReceiver.onReaderEnabledChanged(appContext, enabled);

        // OFF stops only the notification TTS channel; assistant speech and wake
        // settings remain untouched.
        if (!enabled) {
            // Stop the dedicated notification engine and clear its pending utterances.
            NotificationTtsQueue.stop(appContext);
            // Preserve compatibility with the older manual notification replay queue.
            AudioCoordinator coordinator = AudioCoordinator.getExistingInstance();
            if (coordinator != null) coordinator.stopNotificationTtsOnly();
        } else if (isNotificationAccessGranted(appContext) && !isListenerConnected()) {
            ensureRebindIfPermitted(appContext);
        }
        NotificationReaderTileService.requestTileSync(appContext);
        ViLuongBridgePlugin.emitQuickSettingsFeatureStateChanged(
                appContext,
                reason == null ? "notification_reader_state_changed" : reason
        );

        Log.i(
                TAG,
                "Notification reader Tile changed: enabled="
                        + enabled
                        + ", reason="
                        + reason
        );
    }

    // ---------------------------------------------------------------------
    // NOTIFICATION LISTENER STATUS
    // ---------------------------------------------------------------------

    public static boolean isListenerConnected() {

        return listenerConnected && activeInstance != null;
    }

    public static boolean isNotificationAccessGranted(Context context) {

        if (context == null) {
            return false;
        }

        final ComponentName component = new ComponentName(
                context.getPackageName(),
                NotificationReaderService.class.getName()
        );

        // Validate the exact in-package service and its system-only binding permission.
        try {
            if (!context.getPackageName().equals(component.getPackageName())) {
                return false;
            }

            android.content.pm.ServiceInfo serviceInfo =
                    context.getPackageManager().getServiceInfo(component, 0);

            if (!component.getPackageName().equals(serviceInfo.packageName)
                    || !"android.permission.BIND_NOTIFICATION_LISTENER_SERVICE".equals(serviceInfo.permission)) {
                Log.e(TAG, "NotificationListener manifest permission/package mismatch");
                return false;
            }
        } catch (Exception error) {
            Log.w(TAG, "NotificationListener component is missing or invalid", error);
            return false;
        }

        // API 27+ exposes the authoritative NotificationManager permission check.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            try {
                NotificationManager manager = (NotificationManager)
                        context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (manager != null) {
                    return manager.isNotificationListenerAccessGranted(component);
                }
            } catch (Throwable error) {
                Log.w(TAG, "NotificationManager access check failed; using secure-setting fallback", error);
            }
        }

        // API < 27 fallback: parse complete flattened ComponentName entries.
        try {
            String flat = android.provider.Settings.Secure.getString(
                    context.getContentResolver(),
                    "enabled_notification_listeners"
            );

            if (flat == null || flat.trim().isEmpty()) {
                return false;
            }

            for (String entry : flat.split(":")) {
                ComponentName enabledComponent =
                        ComponentName.unflattenFromString(entry.trim());

                if (component.equals(enabledComponent)) {
                    return true;
                }
            }
        } catch (Throwable error) {
            Log.w(TAG, "Secure notification-listener setting could not be read", error);
        }

        return false;
    }

    public static void ensureRebindIfPermitted(Context context) {

        if (context == null
                || Build.VERSION.SDK_INT < Build.VERSION_CODES.N
                || !isNotificationAccessGranted(context)
                || isListenerConnected()) {
            return;
        }

        long now = android.os.SystemClock.elapsedRealtime();
        // Avoid hammering MagicOS with duplicate rebind requests when the shade
        // and Activity resume callbacks arrive close together.
        if (now - lastRebindRequestAtMs < 2500L) {
            return;
        }
        lastRebindRequestAtMs = now;

        try {
            ComponentName component = new ComponentName(
                    context.getPackageName(),
                    NotificationReaderService.class.getName()
            );
            NotificationListenerService.requestRebind(component);
            Log.i(TAG, "NOTIFICATION_LISTENER_REBIND_REQUESTED");
        } catch (Throwable error) {
            Log.w(TAG, "NotificationListener requestRebind failed", error);
        } finally {
            NotificationReaderTileService.requestTileSync(context);
        }
    }

    // ---------------------------------------------------------------------
    // FOREGROUND SERVICE COORDINATION
    // ---------------------------------------------------------------------

    private static void ensureForegroundServiceAlive(Context context) {
        if (context == null) return;
        try {
            // Centralize lifecycle decisions with the assistant/media service.
            // The notification listener remains independently active; this call
            // only keeps its companion foreground notification/service reconciled.
            AiForegroundService.reconcileBackgroundService(
                    context.getApplicationContext(),
                    "notification_reader_lifecycle"
            );
        } catch (Exception error) {
            Log.e(TAG, "NOTIFICATION_FGS_RECONCILE_FAILED: listener remains independent; reason="
                    + error.getMessage(), error);
        }
    }

    // ---------------------------------------------------------------------
    // SERVICE LIFECYCLE
    // ---------------------------------------------------------------------

    @Override
    public void onCreate() {

        super.onCreate();

        activeInstance = this;

        mainHandler = new Handler(Looper.getMainLooper());

        scheduleSpeechCoordinatorInit();

        ensureForegroundServiceAlive(this);
    }

    @Override
    public int onStartCommand(
            Intent intent,
            int flags,
            int startId
    ) {

        activeInstance = this;

        scheduleSpeechCoordinatorInit();

        ensureForegroundServiceAlive(this);

        return START_STICKY;
    }

    @Override
    public void onListenerConnected() {

        super.onListenerConnected();

        activeInstance = this;

        listenerConnected = true;

        Log.i(TAG, "LISTENER_CONNECTED: notification access is active; background notification callbacks are enabled");

        // The listener callback is the authoritative connected-state transition.
        NotificationReaderTileService.requestTileSync(this);
        ensureForegroundServiceAlive(this);

        scheduleSpeechCoordinatorInit();
    }

    @Override
    public void onListenerDisconnected() {

        listenerConnected = false;

        // Stop only the notification-reader engine; Assistant Work and its TTS
        // lifecycle remain independent.
        NotificationTtsQueue.stop(this);
        NotificationReaderTileService.requestTileSync(this);

        Log.e(
                TAG,
                "LISTENER_DISCONNECTED: notification callbacks paused; requesting system rebind"
        );

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {

            try {

                NotificationListenerService.requestRebind(
                        new ComponentName(
                                getPackageName(),
                                NotificationReaderService.class.getName()
                        )
                );

            } catch (Exception ignored) {
            }
        }

        if (mainHandler != null) {
            mainHandler.postDelayed(() -> {
                if (activeInstance == this && mainHandler != null) {
                    ensureRebindIfPermitted(getApplicationContext());
                }
            }, 2000L);
        }

        super.onListenerDisconnected();
    }

    // ---------------------------------------------------------------------
    // NOTIFICATION SPEECH HELPERS
    // ---------------------------------------------------------------------

    public static void enqueueNotificationSpeech(
            Context context,
            String text,
            boolean interruptReplayBatch
    ) {

        if (context == null
                || text == null
                || text.trim().isEmpty()) {

            return;
        }

        if (interruptReplayBatch) {
            AudioCoordinator coordinator = AudioCoordinator.getExistingInstance();
            if (coordinator != null) {
                coordinator.stopNotificationTtsOnly();
            }
        }
        NotificationTtsQueue.enqueue(context, text.trim());
    }

    private static boolean isValidRecentNotificationsJson(String raw) {
        if (raw == null || raw.trim().isEmpty()) return false;
        try {
            new JSONArray(raw);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String mergeRecentNotificationJson(String currentJson, String legacyJson) throws Exception {
        JSONArray current = new JSONArray(currentJson);
        JSONArray legacy = new JSONArray(legacyJson);
        List<JSONObject> merged = new ArrayList<>();
        Set<String> seen = new HashSet<>();

        // Current private-cache records win on duplicate IDs; legacy-only records
        // are retained so a rollback to an older app version cannot lose new History.
        for (int sourceIndex = 0; sourceIndex < 2; sourceIndex++) {
            JSONArray source = sourceIndex == 0 ? current : legacy;
            for (int i = 0; i < source.length(); i++) {
                JSONObject item = source.optJSONObject(i);
                if (item == null) continue;
                String key = item.optString("uniqueKey", "");
                if (key.isEmpty()) {
                    key = item.optString("packageName", "") + "|"
                            + item.optLong("timestamp", 0L) + "|"
                            + item.optString("sender", "") + "|"
                            + item.optString("message", "");
                }
                if (seen.add(key)) merged.add(item);
            }
        }

        merged.sort((left, right) -> Long.compare(
                right.optLong("timestamp", 0L),
                left.optLong("timestamp", 0L)
        ));
        JSONArray result = new JSONArray();
        for (int i = 0; i < merged.size() && i < MAX_STORED_RECENT; i++) {
            result.put(merged.get(i));
        }
        return result.toString();
    }

    /**
     * Move the legacy notification text cache out of the mixed settings file.
     * The old copy is removed only after the private cache has been committed
     * and read back. If migration fails, callers continue using the old file.
     */
    public static synchronized boolean migrateLegacyRecentNotificationPrefs(Context context) {
        if (context == null) return false;
        try {
            SharedPreferences legacy = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences recent = context.getSharedPreferences(RECENT_PREFS_NAME, Context.MODE_PRIVATE);
            boolean hasLegacyJson = legacy.contains(KEY_RECENT_NOTIF_JSON);
            boolean hasLegacySpoken = legacy.contains(KEY_LAST_NOTIFICATION_SPOKEN);
            if (!hasLegacyJson && !hasLegacySpoken) return true;

            String currentJson = recent.getString(KEY_RECENT_NOTIF_JSON, null);
            String legacyJson = legacy.getString(KEY_RECENT_NOTIF_JSON, null);
            String currentSpoken = recent.getString(KEY_LAST_NOTIFICATION_SPOKEN, null);
            String legacySpoken = legacy.getString(KEY_LAST_NOTIFICATION_SPOKEN, null);

            if (!isValidRecentNotificationsJson(currentJson)) {
                String sourceJson = hasLegacyJson ? legacyJson : "[]";
                if (!isValidRecentNotificationsJson(sourceJson)) return false;
                SharedPreferences.Editor editor = recent.edit().putString(KEY_RECENT_NOTIF_JSON, sourceJson);
                if (hasLegacySpoken && legacySpoken != null) editor.putString(KEY_LAST_NOTIFICATION_SPOKEN, legacySpoken);
                if (!editor.commit()) return false;
                currentJson = recent.getString(KEY_RECENT_NOTIF_JSON, null);
                if (!sourceJson.equals(currentJson)) return false;
                if (hasLegacySpoken && legacySpoken != null
                        && !legacySpoken.equals(recent.getString(KEY_LAST_NOTIFICATION_SPOKEN, null))) {
                    return false;
                }
            } else if (hasLegacyJson && isValidRecentNotificationsJson(legacyJson)) {
                String mergedJson = mergeRecentNotificationJson(currentJson, legacyJson);
                if (!mergedJson.equals(currentJson)) {
                    if (!recent.edit().putString(KEY_RECENT_NOTIF_JSON, mergedJson).commit()) {
                        return false;
                    }
                    currentJson = recent.getString(KEY_RECENT_NOTIF_JSON, null);
                    if (!mergedJson.equals(currentJson)) return false;
                }
            }

            if (hasLegacySpoken && legacySpoken != null
                    && (currentSpoken == null || currentSpoken.isEmpty())) {
                if (!recent.edit().putString(KEY_LAST_NOTIFICATION_SPOKEN, legacySpoken).commit()) {
                    return false;
                }
                if (!legacySpoken.equals(recent.getString(KEY_LAST_NOTIFICATION_SPOKEN, null))) {
                    return false;
                }
            }

            if (!isValidRecentNotificationsJson(recent.getString(KEY_RECENT_NOTIF_JSON, null))) {
                return false;
            }

            // The new cache is authoritative now. A failed legacy cleanup is safe:
            // future writes continue in the private file and the cleanup is retried.
            SharedPreferences.Editor cleanup = legacy.edit();
            // A corrupt legacy JSON string is retained for recovery, but it must not
            // shadow a valid private cache on future reads.
            if (!hasLegacyJson || isValidRecentNotificationsJson(legacyJson)) {
                cleanup.remove(KEY_RECENT_NOTIF_JSON);
            }
            cleanup.remove(KEY_LAST_NOTIFICATION_SPOKEN);
            if (!cleanup.commit()) {
                Log.w(TAG, "Legacy notification cache cleanup deferred; verified private copy retained.");
            }
            return true;
        } catch (Exception ignored) {
            Log.w(TAG, "Legacy notification cache migration deferred; existing data retained.");
            return false;
        }
    }

    public static void replayLastNotificationTenTimes(
            Context context,
            String fallbackText
    ) {

        if (context == null) {
            return;
        }

        Context appCtx = context.getApplicationContext();

        boolean usePrivateRecentPrefs = migrateLegacyRecentNotificationPrefs(appCtx);
        SharedPreferences prefs = appCtx.getSharedPreferences(
                usePrivateRecentPrefs ? RECENT_PREFS_NAME : PREFS_NAME,
                Context.MODE_PRIVATE
        );

        String target = prefs.getString(
                KEY_LAST_NOTIFICATION_SPOKEN,
                ""
        );

        if (target == null || target.trim().isEmpty()) {

            target = (
                    fallbackText != null
                            && !fallbackText.trim().isEmpty()
            )
                    ? fallbackText.trim()
                    : "Thông báo từ Zalo. Khách hàng: Tin nhắn kiểm tra đọc thông báo.";
        }

        AudioCoordinator.getInstance(appCtx)
                .replayNotificationBatchTenTimes(target.trim());
    }

    // ---------------------------------------------------------------------
    // TTS CONFIGURATION
    // ---------------------------------------------------------------------

    public static void saveTtsConfig(
            Context context,
            boolean enabled,
            int volume,
            String persona
    ) {

        if (context == null) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        float existingRate = prefs.getFloat(
                KEY_TTS_SPEECH_RATE,
                1.0f
        );

        boolean existingShare = prefs.getBoolean(
                KEY_TTS_SHARE_RATE_NOTIF,
                true
        );

        boolean existingDnd = prefs.getBoolean(
                KEY_READ_DURING_DND,
                false
        );

        saveTtsConfig(
                context,
                enabled,
                volume,
                persona,
                existingRate,
                existingShare,
                existingDnd
        );
    }

    public static void saveTtsConfig(
            Context context,
            boolean enabled,
            int volume,
            String persona,
            float speechRate,
            boolean shareRateWithNotifications,
            boolean readDuringDnd
    ) {

        if (context == null) {
            return;
        }

        SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(
                        PREFS_NAME,
                        Context.MODE_PRIVATE
                );

        String existingMode = prefs.getString(
                KEY_READ_MODE,
                "selected"
        );

        saveTtsConfig(
                context,
                enabled,
                volume,
                persona,
                speechRate,
                shareRateWithNotifications,
                readDuringDnd,
                existingMode
        );
    }

    public static void saveTtsConfig(
            Context context,
            boolean enabled,
            int volume,
            String persona,
            float speechRate,
            boolean shareRateWithNotifications,
            boolean readDuringDnd,
            String readMode
    ) {

        if (context == null) {
            return;
        }

        SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(
                        PREFS_NAME,
                        Context.MODE_PRIVATE
                );

        float existingPitch = prefs.getFloat(
                KEY_TTS_CUSTOM_PITCH,
                0f
        );

        String existingVoice = prefs.getString(
                KEY_TTS_NATIVE_VOICE,
                ""
        );

        String existingEngine = prefs.getString(
                KEY_TTS_ENGINE,
                ""
        );

        saveTtsConfig(
                context,
                enabled,
                volume,
                persona,
                speechRate,
                shareRateWithNotifications,
                readDuringDnd,
                readMode,
                existingPitch,
                existingVoice,
                existingEngine
        );
    }

    public static void saveTtsConfig(
            Context context,
            boolean enabled,
            int volume,
            String persona,
            float speechRate,
            boolean shareRateWithNotifications,
            boolean readDuringDnd,
            String readMode,
            float customPitch,
            String nativeVoiceName,
            String ttsEngine
    ) {

        if (context == null) {
            return;
        }

        Context appCtx = context.getApplicationContext();

        int clampedVol = Math.max(
                0,
                Math.min(100, volume)
        );

        float clampedRate = Math.max(
                0.6f,
                Math.min(1.6f, speechRate)
        );

        float clampedPitch = customPitch > 0.1f
                ? Math.max(
                        0.6f,
                        Math.min(1.6f, customPitch)
                )
                : 0f;

        String safePersona = (
                persona != null
                        && !persona.trim().isEmpty()
        )
                ? persona.trim()
                : "gentle_girl";

        String safeMode = (
                "all".equals(readMode)
                        || "important".equals(readMode)
                        || "off".equals(readMode)
                        || "selected".equals(readMode)
        )
                ? readMode
                : "selected";

        String safeVoice = nativeVoiceName != null
                ? nativeVoiceName.trim()
                : "";

        String safeEngine = ttsEngine != null
                ? ttsEngine.trim()
                : "";

        SharedPreferences prefs = appCtx.getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        prefs.edit()

                .putBoolean(
                        KEY_TTS_ENABLED,
                        enabled
                )

                .putInt(
                        KEY_TTS_VOLUME,
                        clampedVol
                )

                .putString(
                        KEY_TTS_PERSONA,
                        safePersona
                )

                .putFloat(
                        KEY_TTS_SPEECH_RATE,
                        clampedRate
                )

                .putBoolean(
                        KEY_TTS_SHARE_RATE_NOTIF,
                        shareRateWithNotifications
                )

                .putBoolean(
                        KEY_READ_DURING_DND,
                        readDuringDnd
                )

                .putString(
                        KEY_READ_MODE,
                        safeMode
                )

                .putFloat(
                        KEY_TTS_CUSTOM_PITCH,
                        clampedPitch
                )

                .putString(
                        KEY_TTS_NATIVE_VOICE,
                        safeVoice
                )

                .putString(
                        KEY_TTS_ENGINE,
                        safeEngine
                )

                .commit();

        AudioCoordinator.getInstance(appCtx)
                .updateLiveTtsConfig(
                        enabled,
                        clampedVol,
                        safePersona,
                        clampedRate,
                        shareRateWithNotifications,
                        clampedPitch,
                        safeVoice,
                        safeEngine
                );
    }

    // ---------------------------------------------------------------------
    // DO NOT DISTURB
    // ---------------------------------------------------------------------

    public static boolean isDeviceInDoNotDisturb(Context context) {

        if (context == null
                || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {

            return false;
        }

        try {

            NotificationManager nm =
                    (NotificationManager) context.getSystemService(
                            Context.NOTIFICATION_SERVICE
                    );

            if (nm == null) {
                return false;
            }

            int filter = nm.getCurrentInterruptionFilter();

            return filter == NotificationManager.INTERRUPTION_FILTER_PRIORITY
                    || filter == NotificationManager.INTERRUPTION_FILTER_NONE
                    || filter == NotificationManager.INTERRUPTION_FILTER_ALARMS;

        } catch (Exception ignored) {

            return false;
        }
    }

    public static boolean shouldSuppressSpeechForDnd(Context context) {

        if (context == null) {
            return false;
        }

        SharedPreferences prefs = context.getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        boolean allowDuringDnd = prefs.getBoolean(
                KEY_READ_DURING_DND,
                false
        );

        if (allowDuringDnd) {
            return false;
        }

        return isDeviceInDoNotDisturb(context);
    }

    // ---------------------------------------------------------------------
    // MONITORED PACKAGES
    // ---------------------------------------------------------------------

    public static void saveMonitoredPackages(
            Context context,
            Set<String> packages,
            Set<String> disabledPackages
    ) {

        if (context == null || packages == null) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        SharedPreferences.Editor editor = prefs.edit()
                .putStringSet(
                        KEY_MONITORED_PACKAGES,
                        new HashSet<>(packages)
                );

        if (disabledPackages != null) {

            editor.putStringSet(
                    KEY_DISABLED_PACKAGES,
                    new HashSet<>(disabledPackages)
            );
        }

        editor.apply();
    }

    public static void saveMonitoredPackages(
            Context context,
            Set<String> packages
    ) {

        saveMonitoredPackages(
                context,
                packages,
                null
        );
    }

    private Set<String> loadMonitoredPackages() {

        SharedPreferences prefs = getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        if (prefs.contains(KEY_MONITORED_PACKAGES)) {

            Set<String> saved = prefs.getStringSet(
                    KEY_MONITORED_PACKAGES,
                    new HashSet<>()
            );

            return saved != null
                    ? new HashSet<>(saved)
                    : new HashSet<>();
        }

        return new HashSet<>(DEFAULT_IMPORTANT_PACKAGES);
    }

    private Set<String> loadDisabledPackages() {

        SharedPreferences prefs = getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        Set<String> disabled = prefs.getStringSet(
                KEY_DISABLED_PACKAGES,
                null
        );

        return disabled != null
                ? new HashSet<>(disabled)
                : new HashSet<>();
    }

    private int resolveProfileId(StatusBarNotification sbn) {
        int fallback = Math.max(0, android.os.Process.myUid() / 100000);
        if (sbn == null) return fallback;
        try {
            UserHandle user = sbn.getUser();
            if (user != null) {
                Matcher matcher = Pattern.compile("UserHandle\\{(-?\\d+)\\}").matcher(String.valueOf(user));
                if (matcher.find()) return Math.max(0, Integer.parseInt(matcher.group(1)));
            }
        } catch (Throwable ignored) {
        }
        return fallback;
    }

    private static String monitoredAppKey(int profileId, String packageName) {
        return String.valueOf(profileId) + ":" + (packageName == null ? "" : packageName.trim());
    }

    // ---------------------------------------------------------------------
    // IMPORTANT NOTIFICATION DETECTION
    // ---------------------------------------------------------------------

    private boolean isImportantPackageOrMessage(
            String pkg,
            String appName,
            String sender,
            String message
    ) {

        if (DEFAULT_IMPORTANT_PACKAGES.contains(pkg)) {
            return true;
        }

        String combined = stripAccentsLower(
                pkg + " " + appName + " " + sender + " " + message
        );

        return combined.contains("zalo")
                || combined.contains("messenger")
                || combined.contains("facebook.orca")
                || combined.contains("telegram")
                || combined.contains("bank")
                || combined.contains("vcb")
                || combined.contains("vietcombank")
                || combined.contains("mbmobile")
                || combined.contains("techcombank")
                || combined.contains("momo")
                || combined.contains("zalopay")
                || combined.contains("viettelpay")
                || combined.contains("viettel money")
                || combined.contains("bidv")
                || combined.contains("acb")
                || combined.contains("tpbank")
                || combined.contains("vpbank")
                || combined.contains("agribank")
                || combined.contains("sacombank")
                || combined.contains("myvib")
                || combined.contains("hdbank")
                || combined.contains("seabank")
                || combined.contains("ocb")
                || combined.contains("msb")
                || combined.contains("shb")
                || combined.contains("timo")
                || combined.contains("cake")
                || combined.contains("vietin")
                || combined.contains("chuyen khoan")
                || combined.contains("bien dong so du")
                || combined.contains("nhan duoc")
                || combined.contains("cong tien")
                || combined.contains("so du")
                || combined.contains("giao dich")
                || combined.contains("vnd")
                || combined.contains("cuoc goi nho")
                || combined.contains("missed call")
                || combined.contains("com.android.mms")
                || combined.contains("messaging")
                || combined.contains("dialer")
                || combined.contains("incallui");
    }

    private boolean postBackgroundProactiveReminder(
            String packageName,
            String appName,
            String sender,
            String message,
            boolean missedCall
    ) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_PROACTIVE_ASSISTANT_ENABLED, true)) return false;
        if (prefs.getBoolean(KEY_RESPECT_DEVICE_DND, false) && isDeviceInDoNotDisturb(this)) return false;
        boolean voiceEnabled = prefs.getBoolean(KEY_PROACTIVE_VOICE_ENABLED, true)
                && !isInProactiveQuietHours(prefs);
        AudioCoordinator coordinator = AudioCoordinator.getExistingInstance();
        boolean appForeground = coordinator != null && coordinator.isAppInForeground();
        KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        boolean locked = keyguard != null && keyguard.isKeyguardLocked();
        if (appForeground && !locked) return false;

        String cleanSender = sender == null ? "" : sender.trim();
        String cleanApp = appName == null || appName.trim().isEmpty() ? packageName : appName.trim();
        String eventType = missedCall ? "missed_call" : "unanswered_message";
        String dedupeSource = packageName + "|" + eventType + "|" + cleanSender + "|" + (message == null ? "" : message);
        String dedupeKey = "proactive_bg_" + sha256NotificationContent("", dedupeSource);
        long now = System.currentTimeMillis();
        long lastShown = prefs.getLong(dedupeKey, 0L);
        if (lastShown > 0L && now - lastShown < 10L * 60L * 1000L) return true;

        boolean notificationPosted = false;
        boolean voiceQueued = false;
        String title;
        String body;
        String speech;
        if (missedCall) {
            title = "Cuộc gọi nhỡ";
            body = cleanSender.isEmpty() ? cleanApp : cleanSender + " · " + cleanApp;
            speech = "Trợ lý AI Vĩ Lương Business phát hiện anh có cuộc gọi nhỡ "
                    + (cleanApp.toLowerCase(Locale.ROOT).contains("phone") || cleanApp.toLowerCase(Locale.ROOT).contains("điện thoại") ? "" : cleanApp + " ")
                    + (cleanSender.isEmpty() ? "nhưng chưa lấy được tên hoặc số người gọi" : "từ " + cleanSender)
                    + ". Anh kiểm tra lại giúp em nhé.";
        } else {
            title = "Tin nhắn mới · chưa xác nhận đã trả lời";
            body = (cleanSender.isEmpty() ? cleanApp : cleanSender) + " · " + cleanApp
                    + ". Mở ứng dụng để kiểm tra.";
            speech = "Trợ lý AI Vĩ Lương Business phát hiện anh có tin nhắn "
                    + cleanApp
                    + (cleanSender.isEmpty() ? "" : " từ " + cleanSender)
                    + " chưa đọc. Anh kiểm tra giúp em nhé.";
        }

        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                        PROACTIVE_CHANNEL_ID,
                        "Nhắc việc chủ động",
                        NotificationManager.IMPORTANCE_DEFAULT
                );
                channel.setDescription("Nhắc tin nhắn cần kiểm tra và cuộc gọi nhỡ");
                manager.createNotificationChannel(channel);
            }
            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (manager != null) {
                PendingIntent pendingIntent = PendingIntent.getActivity(
                        this,
                        Math.abs(dedupeKey.hashCode()),
                        openIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)
                );
                Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? new Notification.Builder(this, PROACTIVE_CHANNEL_ID)
                        : new Notification.Builder(this);
                builder.setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle(title)
                        .setContentText(body)
                        .setStyle(new Notification.BigTextStyle().bigText(body))
                        .setContentIntent(pendingIntent)
                        .setAutoCancel(true)
                        .setCategory(Notification.CATEGORY_MESSAGE)
                        .setOnlyAlertOnce(true);
                manager.notify(Math.abs(dedupeKey.hashCode()), builder.build());
                notificationPosted = true;
            }
        } catch (Throwable error) {
            Log.w(TAG, "PROACTIVE_BACKGROUND_NOTIFICATION_FAILED", error);
        }

        // Reuse the existing shared AudioCoordinator/TTS. Never create another
        // TTS engine or take the microphone. AudioCoordinator serializes this
        // prompt behind Notification Reader speech and pauses while Media3 plays.
        if (voiceEnabled) {
            AudioCoordinator audio = coordinator != null
                    ? coordinator
                    : AudioCoordinator.getInstance(getApplicationContext());
            audio.enqueueAssistantSpeech(speech, false, "proactive-bg-" + Math.abs(dedupeKey.hashCode()), null);
            voiceQueued = true;
        }
        boolean handled = notificationPosted || voiceQueued;
        if (handled) prefs.edit().putLong(dedupeKey, now).apply();
        return handled;
    }

    private String resolvePhoneContactName(String rawNumberOrName) {
        String value = rawNumberOrName == null ? "" : rawNumberOrName.trim();
        if (value.isEmpty() || !value.matches("^[+0-9][0-9 .()\\-]{6,}$")) return value;
        if (checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            return value;
        }
        android.database.Cursor cursor = null;
        try {
            Uri lookupUri = Uri.withAppendedPath(
                    ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                    Uri.encode(value)
            );
            cursor = getContentResolver().query(
                    lookupUri,
                    new String[]{ContactsContract.PhoneLookup.DISPLAY_NAME},
                    null, null, null
            );
            if (cursor != null && cursor.moveToFirst()) {
                String contactName = cursor.getString(0);
                if (contactName != null && !contactName.trim().isEmpty()) return contactName.trim();
            }
        } catch (Throwable error) {
            Log.w(TAG, "CONTACT_LOOKUP_FAILED", error);
        } finally {
            if (cursor != null) cursor.close();
        }
        return value;
    }

    private boolean isMissedCallNotification(
            String pkg, String appName, String sender, String message
    ) {
        String combined = stripAccentsLower(
                String.valueOf(pkg) + " " + String.valueOf(appName) + " "
                        + String.valueOf(sender) + " " + String.valueOf(message)
        );
        boolean callApp = combined.contains("com.zing.zalo")
                || combined.contains("zalo")
                || combined.contains("com.facebook.orca")
                || combined.contains("messenger")
                || combined.contains("org.telegram.messenger")
                || combined.contains("telegram")
                || combined.contains("com.whatsapp")
                || combined.contains("whatsapp")
                || combined.contains("com.viber.voip")
                || combined.contains("viber")
                || combined.contains("com.google.android.dialer")
                || combined.contains("com.android.dialer")
                || combined.contains("com.android.phone")
                || combined.contains("incallui")
                || combined.contains("dialer");
        boolean missed = combined.contains("cuoc goi nho")
                || combined.contains("cuoc goi bi nho")
                || combined.contains("bo lo cuoc goi")
                || combined.contains("bo lo mot cuoc goi")
                || combined.contains("ban da bo lo cuoc goi")
                || combined.contains("ban da bo lo mot cuoc goi")
                || combined.contains("missed call")
                || combined.contains("missed audio call")
                || combined.contains("missed voice call")
                || combined.contains("missed video call");
        return callApp && missed;
    }

    private static String stripAccentsLower(String input) {

        if (input == null) {
            return "";
        }

        String normalized = java.text.Normalizer.normalize(
                input,
                java.text.Normalizer.Form.NFD
        );

        return normalized
                .replaceAll("[\\p{InCombiningDiacriticalMarks}]", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT)
                .trim();
    }

    private boolean isPackageMonitored(
            String pkg,
            int profileId,
            Set<String> monitored,
            Set<String> disabled
    ) {
        String exactKey = monitoredAppKey(profileId, pkg);
        if (disabled.contains(exactKey) || disabled.contains(pkg)) {
            return false;
        }

        // New selections are profile-aware. Plain package names remain accepted
        // for preferences saved by older APK versions and are migrated on next Save.
        if (monitored.contains(exactKey) || monitored.contains(pkg)) {
            return true;
        }

        SharedPreferences prefs = getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        if (prefs.contains(KEY_MONITORED_PACKAGES)) {
            return false;
        }

        if (DEFAULT_IMPORTANT_PACKAGES.contains(pkg)) {
            return true;
        }

        String lower = pkg.toLowerCase(Locale.ROOT);

        return lower.contains("zalo")
                || lower.contains("facebook.orca")
                || lower.contains("facebook.mlite")
                || lower.contains("messenger")
                || lower.contains("telegram")
                || lower.contains("vcb")
                || lower.contains("vietcombank")
                || lower.contains("mbmobile")
                || lower.contains("techcombank")
                || lower.contains("momo")
                || lower.contains("zalopay")
                || lower.contains("viettelpay")
                || lower.contains("vtpay")
                || lower.contains("bidv")
                || lower.contains("acb")
                || lower.contains("tpb")
                || lower.contains("vpbank")
                || lower.contains("agribank")
                || lower.contains("sacombank")
                || lower.contains("myvib")
                || lower.contains("hdbank")
                || lower.contains("seabank")
                || lower.contains("ocb")
                || lower.contains("smartbank")
                || lower.contains("shb")
                || lower.contains("timo")
                || lower.contains("cake")
                || lower.contains("vietinbank")
                || lower.equals("com.android.mms")
                || lower.equals("com.samsung.android.messaging")
                || lower.equals("com.google.android.apps.messaging");
    }

    // ---------------------------------------------------------------------
    // NOTIFICATION DEDUPLICATION
    // ---------------------------------------------------------------------

    private void loadSpokenNotificationLedger() {
        if (spokenLedgerLoaded) return;
        synchronized (spokenLedgerLock) {
            if (spokenLedgerLoaded) return;
            try {
                SharedPreferences prefs = getSharedPreferences(RECENT_PREFS_NAME, Context.MODE_PRIVATE);
                JSONObject stored = new JSONObject(prefs.getString(KEY_SPOKEN_NOTIFICATION_KEYS, "{}"));
                long now = System.currentTimeMillis();
                Iterator<String> keys = stored.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    long timestamp = stored.optLong(key, 0L);
                    if (timestamp > 0L && now - timestamp < SPOKEN_NOTIFICATION_TTL_MS) {
                        spokenNotificationLedger.put(key, timestamp);
                    }
                }
            } catch (Exception error) {
                Log.w(TAG, "Unable to load read-once notification ledger", error);
            }
            spokenLedgerLoaded = true;
        }
    }

    private void persistSpokenNotificationLedgerLocked() {
        try {
            JSONObject stored = new JSONObject();
            for (Map.Entry<String, Long> entry : spokenNotificationLedger.entrySet()) {
                if (entry.getKey() != null && entry.getValue() != null) {
                    stored.put(entry.getKey(), entry.getValue());
                }
            }
            getSharedPreferences(RECENT_PREFS_NAME, Context.MODE_PRIVATE)
                    .edit().putString(KEY_SPOKEN_NOTIFICATION_KEYS, stored.toString()).apply();
        } catch (Exception error) {
            Log.w(TAG, "Unable to persist read-once notification ledger", error);
        }
    }

    private boolean markNotificationReadOnce(String key, long now) {
        loadSpokenNotificationLedger();
        synchronized (spokenLedgerLock) {
            Iterator<Map.Entry<String, Long>> it = spokenNotificationLedger.entrySet().iterator();
            while (it.hasNext()) {
                Map.Entry<String, Long> entry = it.next();
                if (entry.getValue() == null || now - entry.getValue() >= SPOKEN_NOTIFICATION_TTL_MS) it.remove();
            }
            if (spokenNotificationLedger.containsKey(key)) return false;
            spokenNotificationLedger.put(key, now);
            while (spokenNotificationLedger.size() > MAX_SPOKEN_NOTIFICATION_KEYS) {
                String oldestKey = null;
                long oldestAt = Long.MAX_VALUE;
                for (Map.Entry<String, Long> entry : spokenNotificationLedger.entrySet()) {
                    long at = entry.getValue() == null ? 0L : entry.getValue();
                    if (at < oldestAt) { oldestAt = at; oldestKey = entry.getKey(); }
                }
                if (oldestKey == null) break;
                spokenNotificationLedger.remove(oldestKey);
            }
            persistSpokenNotificationLedgerLocked();
            return true;
        }
    }

    private void clearSpokenNotificationKeysFor(StatusBarNotification sbn) {
        if (sbn == null) return;
        loadSpokenNotificationLedger();
        String prefix = notificationIdentityPrefix(sbn.getPackageName(), sbn.getTag(), sbn.getId()) + "|";
        synchronized (spokenLedgerLock) {
            boolean changed = false;
            Iterator<String> keys = spokenNotificationLedger.keySet().iterator();
            while (keys.hasNext()) {
                if (keys.next().startsWith(prefix)) { keys.remove(); changed = true; }
            }
            if (changed) persistSpokenNotificationLedgerLocked();
        }
    }

    private static String notificationIdentityPrefix(String packageName, String tag, int id) {
        return String.valueOf(packageName) + "|" + String.valueOf(tag == null ? "" : tag) + "|" + id;
    }

    private static String sha256NotificationContent(String sender, String message) {
        String normalized = (sender == null ? "" : sender.trim().toLowerCase(Locale.ROOT))
                + "\\n" + (message == null ? "" : message.replaceAll("\\\\s+", " ").trim().toLowerCase(Locale.ROOT));
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(normalized.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte value : digest) hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
            return hex.toString();
        } catch (Exception error) {
            return Integer.toHexString(normalized.hashCode());
        }
    }

    private void purgeExpiredDedupeEntries(long now) {

        Iterator<Map.Entry<String, Long>> it =
                recentMessageCache.entrySet().iterator();

        while (it.hasNext()) {

            Map.Entry<String, Long> entry = it.next();

            if (entry.getValue() == null
                    || (now - entry.getValue()) >= DEDUPE_WINDOW_MS) {

                it.remove();
            }
        }
    }

    // ---------------------------------------------------------------------
    // NOTIFICATION CONTENT EXTRACTION
    // ---------------------------------------------------------------------

    private static class ExtractedContent {

        String sender;

        String message;

        boolean hasConcreteMessage;
    }

    private boolean isProgressOnlyNotification(Notification notification) {
        if (notification == null || notification.extras == null) return false;
        Bundle extras = notification.extras;
        boolean hasProgress = extras.containsKey(Notification.EXTRA_PROGRESS)
                || extras.containsKey(Notification.EXTRA_PROGRESS_MAX)
                || extras.containsKey(Notification.EXTRA_PROGRESS_INDETERMINATE);
        if (!hasProgress) return false;
        // Messaging-style notifications may carry progress-like metadata; preserve
        // them. Ignore only progress/status cards with no actual message array.
        return !extras.containsKey(Notification.EXTRA_MESSAGES)
                && !extras.containsKey(Notification.EXTRA_BIG_TEXT);
    }

    private ExtractedContent extractNotificationContent(
            Notification notification
    ) {

        ExtractedContent out = new ExtractedContent();

        out.sender = "Thông báo";
        out.message = "";
        out.hasConcreteMessage = false;

        Bundle extras = notification.extras;

        if (extras == null) {

            if (notification.tickerText != null
                    && !notification.tickerText.toString().trim().isEmpty()) {

                out.message = notification.tickerText.toString().trim();

                out.hasConcreteMessage = true;
            }

            return out;
        }

        CharSequence titleSeq = extras.getCharSequence(
                Notification.EXTRA_TITLE
        );

        if (titleSeq == null) {

            titleSeq = extras.getCharSequence(
                    Notification.EXTRA_CONVERSATION_TITLE
            );
        }

        if (titleSeq != null
                && !titleSeq.toString().trim().isEmpty()) {

            out.sender = titleSeq.toString().trim();
        }

        // 1. MessagingStyle messages.
        try {

            Parcelable[] messages = extras.getParcelableArray(
                    Notification.EXTRA_MESSAGES
            );

            if (messages != null && messages.length > 0) {

                for (int i = messages.length - 1; i >= 0; i--) {

                    if (messages[i] instanceof Bundle) {

                        Bundle msgBundle = (Bundle) messages[i];

                        CharSequence msgText =
                                msgBundle.getCharSequence("text");

                        if (msgText != null
                                && !msgText.toString().trim().isEmpty()) {

                            out.message = msgText.toString().trim();

                            out.hasConcreteMessage = true;

                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {

                                Person person =
                                        msgBundle.getParcelable("sender_person");

                                if (person != null
                                        && person.getName() != null
                                        && !person.getName().toString().trim().isEmpty()) {

                                    out.sender = person.getName()
                                            .toString()
                                            .trim();
                                }
                            }

                            if ("Thông báo".equals(out.sender)) {

                                CharSequence senderSeq =
                                        msgBundle.getCharSequence("sender");

                                if (senderSeq != null
                                        && !senderSeq.toString().trim().isEmpty()) {

                                    out.sender = senderSeq.toString().trim();
                                }
                            }

                            break;
                        }
                    }
                }
            }

        } catch (Exception error) {

            Log.w(TAG, "Unable to extract MessagingStyle content", error);
        }

        // 2. Fallback to standard notification text fields.
        if (out.message.isEmpty()) {

            CharSequence bigTextSeq =
                    extras.getCharSequence(Notification.EXTRA_BIG_TEXT);

            CharSequence textSeq =
                    extras.getCharSequence(Notification.EXTRA_TEXT);

            CharSequence[] textLines =
                    extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);

            CharSequence subSeq =
                    extras.getCharSequence(Notification.EXTRA_SUB_TEXT);

            if (textLines != null && textLines.length > 0) {

                for (int i = textLines.length - 1; i >= 0; i--) {

                    if (textLines[i] != null
                            && !textLines[i].toString().trim().isEmpty()) {

                        out.message = textLines[i].toString().trim();

                        out.hasConcreteMessage = true;

                        break;
                    }
                }
            }

            if (out.message.isEmpty()
                    && bigTextSeq != null
                    && !bigTextSeq.toString().trim().isEmpty()) {

                out.message = bigTextSeq.toString().trim();

                out.hasConcreteMessage = true;

            } else if (out.message.isEmpty()
                    && textSeq != null
                    && !textSeq.toString().trim().isEmpty()) {

                out.message = textSeq.toString().trim();

                out.hasConcreteMessage = true;

            } else if (out.message.isEmpty()
                    && subSeq != null
                    && !subSeq.toString().trim().isEmpty()) {

                out.message = subSeq.toString().trim();

            } else if (out.message.isEmpty()
                    && notification.tickerText != null
                    && !notification.tickerText.toString().trim().isEmpty()) {

                out.message = notification.tickerText.toString().trim();

                out.hasConcreteMessage = true;
            }
        }

        return out;
    }

    // ---------------------------------------------------------------------
    // RECENT NOTIFICATION HISTORY
    // ---------------------------------------------------------------------

    private void recordRecentNotification(
            String uniqueKey,
            String profileId,
            int notifId,
            long postTime,
            String pkg,
            String appName,
            String sender,
            String message,
            String logLine,
            String spokenText,
            boolean dndSuppressedAtArrival
    ) {

        try {

            boolean usePrivateRecentPrefs = migrateLegacyRecentNotificationPrefs(this);
            SharedPreferences prefs = getSharedPreferences(
                    usePrivateRecentPrefs ? RECENT_PREFS_NAME : PREFS_NAME,
                    Context.MODE_PRIVATE
            );

            String existing = prefs.getString(
                    KEY_RECENT_NOTIF_JSON,
                    "[]"
            );

            JSONArray arr = new JSONArray(existing);

            JSONArray next = new JSONArray();

            JSONObject item = new JSONObject();

            item.put("uniqueKey", uniqueKey);
            item.put("id", uniqueKey);
            item.put("notifId", notifId);
            item.put("postTime", postTime);
            item.put("profileId", profileId != null ? profileId : "0");
            item.put("packageName", pkg);
            item.put("appName", appName);
            item.put("sender", sender);
            item.put("message", message);
            item.put("dndSuppressedAtArrival", dndSuppressedAtArrival);
            item.put("logLine", logLine);

            item.put(
                    "timestamp",
                    postTime > 0
                            ? postTime
                            : System.currentTimeMillis()
            );

            next.put(item);

            for (int i = 0;
                 i < arr.length() && next.length() < MAX_STORED_RECENT;
                 i++) {

                JSONObject prev = arr.optJSONObject(i);

                if (prev != null
                        && !uniqueKey.equals(
                                prev.optString("uniqueKey")
                        )) {

                    next.put(prev);
                }
            }

            prefs.edit()

                    .putString(
                            KEY_LAST_NOTIFICATION_SPOKEN,
                            spokenText
                    )

                    .putString(
                            KEY_RECENT_NOTIF_JSON,
                            next.toString()
                    )

                    .apply();

            // Keep the legacy cache for immediate UI reads, while persisting the same
            // canonical notification snapshot to encrypted, UID-partitioned Room.
            persistRecentNotificationsToRoom(next);

        } catch (Exception error) {

            Log.w(TAG, "Unable to save recent notification", error);
        }
    }

    private void persistRecentNotificationsToRoom(JSONArray notifications) {
        if (notifications == null) return;
        final String uid = NativeGoogleDriveTokenReader.currentFirebaseUid();
        if (uid == null || uid.trim().isEmpty()) {
            // Notifications continue to use the legacy device cache while signed out.
            return;
        }
        final Context appContext = getApplicationContext();
        final String payload = notifications.toString();
        NativeSalesRepository.sharedExecutor().execute(() -> {
            try {
                NativeBusinessDatabase database = NativeBusinessDatabase.getInstance(appContext);
                String[] encrypted = NativePayloadCipher.encryptForStore(
                        payload,
                        !database.hasEncryptedPayloadRows()
                );
                NativeRecordEntity record = new NativeRecordEntity();
                record.uid = uid;
                // Keep recent listener history separate from vl_notifications, which
                // stores read-aloud state in the notification inbox.
                record.recordKey = "vl_recent_notifications";
                record.payloadJson = "";
                record.payloadIv = encrypted[0];
                record.payloadCiphertext = encrypted[1];
                record.updatedAt = System.currentTimeMillis();

                database.runInTransaction(() ->
                        database.migrationDao().insertRecords(
                                java.util.Collections.singletonList(record)
                        )
                );
                // Schedule cloud backup only after the encrypted Room snapshot commits.
                NativeDriveSyncScheduler.requestSync(appContext);
            } catch (Exception error) {
                Log.w(TAG, "Unable to persist encrypted notification snapshot to Room", error);
            }
        });
    }

    private void markRecentNotificationAssistantWorkBackgroundHandled(String uniqueKey) {
        if (uniqueKey == null || uniqueKey.trim().isEmpty()) return;
        try {
            boolean usePrivateRecentPrefs = migrateLegacyRecentNotificationPrefs(this);
            SharedPreferences prefs = getSharedPreferences(
                    usePrivateRecentPrefs ? RECENT_PREFS_NAME : PREFS_NAME,
                    Context.MODE_PRIVATE
            );
            JSONArray recent = new JSONArray(prefs.getString(KEY_RECENT_NOTIF_JSON, "[]"));
            boolean changed = false;
            for (int i = 0; i < recent.length(); i++) {
                JSONObject item = recent.optJSONObject(i);
                if (item != null && uniqueKey.equals(item.optString("uniqueKey", ""))) {
                    item.put("assistantWorkBackgroundHandled", true);
                    changed = true;
                    break;
                }
            }
            if (changed) {
                prefs.edit().putString(KEY_RECENT_NOTIF_JSON, recent.toString()).apply();
                persistRecentNotificationsToRoom(recent);
            }
        } catch (Throwable error) {
            Log.w(TAG, "Could not persist background Assistant Work completion marker", error);
        }
    }

    public static List<JSONObject> getStoredRecentNotifications(
            Context context
    ) {

        List<JSONObject> list = new ArrayList<>();

        if (context == null) {
            return list;
        }

        try {

            boolean usePrivateRecentPrefs = migrateLegacyRecentNotificationPrefs(context);
            SharedPreferences prefs = context.getSharedPreferences(
                    usePrivateRecentPrefs ? RECENT_PREFS_NAME : PREFS_NAME,
                    Context.MODE_PRIVATE
            );

            String raw = prefs.getString(
                    KEY_RECENT_NOTIF_JSON,
                    "[]"
            );

            JSONArray arr = new JSONArray(raw);

            for (int i = 0; i < arr.length(); i++) {

                JSONObject obj = arr.optJSONObject(i);

                if (obj != null) {
                    list.add(obj);
                }
            }

        } catch (Exception error) {

            Log.w(TAG, "Unable to read recent notifications", error);
        }

        return list;
    }

    // ---------------------------------------------------------------------
    // PROACTIVE ASSISTANT CONFIGURATION
    // ---------------------------------------------------------------------

    public static void setProactiveAssistantEnabled(
            Context context,
            boolean enabled,
            boolean voiceEnabled,
            boolean quietEnabled,
            int quietStartHour,
            int quietEndHour
    ) {

        if (context == null) {
            return;
        }

        context.getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        ).edit()

                .putBoolean(
                        KEY_PROACTIVE_ASSISTANT_ENABLED,
                        enabled
                )

                .putBoolean(
                        KEY_PROACTIVE_VOICE_ENABLED,
                        voiceEnabled
                )

                .putBoolean(
                        KEY_PROACTIVE_QUIET_ENABLED,
                        quietEnabled
                )

                .putInt(
                        KEY_PROACTIVE_QUIET_START_HOUR,
                        Math.max(0, Math.min(23, quietStartHour))
                )

                .putInt(
                        KEY_PROACTIVE_QUIET_END_HOUR,
                        Math.max(0, Math.min(23, quietEndHour))
                )

                .apply();
        if (!enabled) {
            WorkManager.getInstance(context).cancelAllWorkByTag(
                    UnansweredMessageReminderWorker.WORK_TAG
            );
        }
    }

    public static void setProactiveAssistantGroupsEnabled(
            Context context,
            boolean bankTransferEnabled,
            boolean depositDebtEnabled
    ) {
        setProactiveAssistantGroupsEnabled(
                context, bankTransferEnabled, depositDebtEnabled, true, true,
                "com.zing.zalo,com.facebook.orca,com.facebook.mlite,com.google.android.apps.messaging"
        );
    }

    public static void setProactiveAssistantGroupsEnabled(
            Context context,
            boolean bankTransferEnabled,
            boolean depositDebtEnabled,
            boolean missedCallEnabled,
            boolean unansweredMessageEnabled,
            String messagePackagesCsv
    ) {
        if (context == null) return;
        Set<String> packages = new HashSet<>();
        if (messagePackagesCsv != null) {
            for (String raw : messagePackagesCsv.split(",")) {
                String value = raw == null ? "" : raw.trim();
                if (!value.isEmpty() && value.length() <= 180) packages.add(value);
            }
        }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
                .putBoolean(KEY_PROACTIVE_BANK_TRANSFER_ENABLED, bankTransferEnabled)
                .putBoolean(KEY_PROACTIVE_DEPOSIT_DEBT_ENABLED, depositDebtEnabled)
                .putBoolean(KEY_PROACTIVE_MISSED_CALL_ENABLED, missedCallEnabled)
                .putBoolean(KEY_PROACTIVE_UNANSWERED_MESSAGE_ENABLED, unansweredMessageEnabled)
                .putStringSet(KEY_PROACTIVE_MESSAGE_PACKAGES, packages)
                .apply();
        if (!unansweredMessageEnabled || packages.isEmpty()) {
            WorkManager.getInstance(context).cancelAllWorkByTag(
                    UnansweredMessageReminderWorker.WORK_TAG
            );
        }
    }

    public static void setUnansweredMessageReminderConfig(
            Context context,
            boolean enabled,
            boolean repeatEnabled
    ) {
        if (context == null) return;
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
                .putBoolean(KEY_UNANSWERED_MESSAGE_REMINDER_ENABLED, enabled)
                .putBoolean(KEY_REPEAT_UNANSWERED_MESSAGE_REMINDER_ENABLED, repeatEnabled)
                .apply();
        WorkManager manager = WorkManager.getInstance(context);
        if (!enabled) {
            manager.cancelAllWorkByTag(UnansweredMessageReminderWorker.WORK_TAG);
            manager.cancelAllWorkByTag(UnansweredMessageReminderWorker.PERIODIC_WORK_TAG);
        } else if (!repeatEnabled) {
            // Keep each pending 10-minute first reminder; cancel only recurring jobs.
            manager.cancelAllWorkByTag(UnansweredMessageReminderWorker.PERIODIC_WORK_TAG);
        }
    }

    private static String unansweredBatchStorageKey(String notificationKey) {
        String key = notificationKey == null ? "" : notificationKey.trim();
        return "unanswered_batch_" + Integer.toHexString(key.hashCode());
    }

    /**
     * Counts distinct notification events in a sender/conversation batch.
     * The set and count live in the existing private preference store so the
     * count survives listener/process/device restarts. Notification updates
     * with the same stable event key are counted only once.
     */
    private static int addUnansweredMessageToBatch(
            Context context, String conversationKey, String notificationEventKey
    ) {
        if (context == null || conversationKey == null || conversationKey.trim().isEmpty()) return 1;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String storageKey = unansweredBatchStorageKey(conversationKey);
        String idsKey = storageKey + "_ids";
        Set<String> stored = prefs.getStringSet(idsKey, new HashSet<>());
        Set<String> ids = stored == null ? new HashSet<>() : new HashSet<>(stored);
        String eventId = sha256NotificationContent("", notificationEventKey == null ? "" : notificationEventKey);
        if (ids.add(eventId)) {
            // Bound the dedupe ledger while retaining the durable aggregate count.
            if (ids.size() > 1000) {
                Iterator<String> iterator = ids.iterator();
                while (ids.size() > 800 && iterator.hasNext()) {
                    iterator.next();
                    iterator.remove();
                }
            }
            int count = prefs.getInt(storageKey + "_count", 0) + 1;
            prefs.edit().putStringSet(idsKey, ids).putInt(storageKey + "_count", count).commit();
            return count;
        }
        return Math.max(1, prefs.getInt(storageKey + "_count", ids.size()));
    }

    public static int getUnansweredMessageBatchCount(Context context, String conversationKey) {
        if (context == null || conversationKey == null || conversationKey.trim().isEmpty()) return 0;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return Math.max(0, prefs.getInt(unansweredBatchStorageKey(conversationKey) + "_count", 0));
    }

    public static void cancelUnansweredMessageReminder(Context context, String notificationKey) {
        if (context == null || notificationKey == null || notificationKey.trim().isEmpty()) return;
        WorkManager manager = WorkManager.getInstance(context);
        manager.cancelUniqueWork(UnansweredMessageReminderWorker.uniqueWorkName(notificationKey));
        manager.cancelUniqueWork(UnansweredMessageReminderWorker.uniquePeriodicWorkName(notificationKey));
        String storageKey = unansweredBatchStorageKey(notificationKey);
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
                .remove(storageKey + "_count")
                .remove(storageKey + "_ids")
                .commit();
    }

    private boolean isProactiveMessagePackage(String packageName, int profileId, SharedPreferences prefs) {
        // This is an intake allowlist for Assistant Work notifications, not the
        // unanswered-message reminder switch. Keep Zalo/Messenger events available
        // for independent payment/deposit and customer-inquiry classification even
        // when unanswered-message reminders are disabled. The unanswered-message
        // feature is gated later by its own group/config before scheduling reminders.
        if (!prefs.getBoolean(KEY_PROACTIVE_ASSISTANT_ENABLED, true)
                || packageName == null) return false;
        Set<String> configured;
        if (!prefs.contains(KEY_PROACTIVE_MESSAGE_PACKAGES)) {
            configured = new HashSet<>(Arrays.asList(
                    "com.zing.zalo", "com.facebook.orca", "com.facebook.mlite",
                    "com.google.android.apps.messaging"
            ));
        } else {
            configured = prefs.getStringSet(KEY_PROACTIVE_MESSAGE_PACKAGES, new HashSet<>());
        }
        int currentProfileId = Math.max(0, android.os.Process.myUid() / 100000);
        return configured != null && (configured.contains(monitoredAppKey(profileId, packageName))
                || (profileId == currentProfileId && configured.contains(packageName)));
    }

    private boolean isInProactiveQuietHours(
            SharedPreferences prefs
    ) {

        if (!prefs.getBoolean(
                KEY_PROACTIVE_QUIET_ENABLED,
                false
        )) {
            return false;
        }

        java.util.Calendar now =
                java.util.Calendar.getInstance();

        int hour = now.get(
                java.util.Calendar.HOUR_OF_DAY
        );

        int start = Math.max(
                0,
                Math.min(
                        23,
                        prefs.getInt(
                                KEY_PROACTIVE_QUIET_START_HOUR,
                                22
                        )
                )
        );

        int end = Math.max(
                0,
                Math.min(
                        23,
                        prefs.getInt(
                                KEY_PROACTIVE_QUIET_END_HOUR,
                                7
                        )
                )
        );

        if (start == end) {
            return false;
        }

        return start < end
                ? hour >= start && hour < end
                : hour >= start || hour < end;
    }

    // ---------------------------------------------------------------------
    // STRICT MACHINE PAYMENT DETECTION (ASSISTANT WORK ONLY)
    // ---------------------------------------------------------------------

    /**
     * Notification Reader itself never asks to create an order.
     * This classifier is used only by Assistant Work and requires both
     * machine context and a real money-movement signal.
     */
    private boolean isBankSourceNotification(String appName, String sender) {
        String source = stripAccentsLower(
                (appName == null ? "" : appName) + " " + (sender == null ? "" : sender)
        );
        return Pattern.compile(
                "(?s).*(\\bacb\\b|vietcombank|\\bvcb\\b|\\bmb\\b|mb bank|mbbank|mbmobile|techcombank|\\bbidv\\b|vietinbank|tpbank|vpbank|sacombank|agribank|momo|zalopay|viettel money|ngan hang|bien dong so du).*"
        ).matcher(source).matches();
    }

    private boolean isSmsBankTransactionNotification(
            String appName,
            String sender,
            String message
    ) {
        String source = stripAccentsLower(
                (appName == null ? "" : appName) + " "
                        + (sender == null ? "" : sender)
        );
        boolean smsSource = Pattern.compile(
                "(?s).*(com\\.google\\.android\\.apps\\.messaging|com\\.android\\.messaging|com\\.samsung\\.android\\.messaging|com\\.miui\\.sms|com\\.coloros\\.sms|com\\.oppo\\.messaging|sms|tin nhan|messages).*"
        ).matcher(source).matches();
        if (!smsSource) return false;

        String normalized = stripAccentsLower(message == null ? "" : message);
        boolean incoming = Pattern.compile(
                "(\\+\\s*\\d|ghi co|bao co|nhan duoc|tien vao|tien den|chuyen den|cong tien|credit)"
        ).matcher(normalized).find();
        boolean bankMarker = Pattern.compile(
                "(vcb|vietcombank|acb|mbbank|mb bank|techcombank|bidv|vietinbank|tpbank|vpbank|sacombank|agribank|bien dong so du|thong bao giao dich|bao co|ghi co|tai khoan)"
        ).matcher(normalized).find()
                || Pattern.compile(
                "(vcb|vietcombank|acb|mbbank|techcombank|bidv|vietinbank|tpbank|vpbank|sacombank|agribank)"
        ).matcher(source).find();
        Matcher amountMatcher = Pattern.compile("\\d{1,3}(?:[.,]\\d{3})+|\\d{5,}").matcher(message == null ? "" : message);
        long amount = 0L;
        while (amountMatcher.find()) {
            try {
                long parsed = Long.parseLong(amountMatcher.group().replaceAll("[^0-9]", ""));
                if (parsed > amount) amount = parsed;
            } catch (Exception ignored) {}
        }
        return incoming && bankMarker && amount >= 50000L
                && !Pattern.compile("(-\\s*\\d|tru tien|rut tien atm|phi thuong nien|phi dich vu)")
                        .matcher(normalized).find();
    }

    private boolean isStrictMachinePaymentNotification(
            String appName,
            String sender,
            String message
    ) {
        String rawMessage = message == null ? "" : message;
        String normalizedMessage = stripAccentsLower(rawMessage);
        String normalizedSource = stripAccentsLower(
                (appName == null ? "" : appName) + " "
                        + (sender == null ? "" : sender)
        );

        boolean bankSource = Pattern.compile(
                "(?s).*(\\bacb\\b|vietcombank|\\bvcb\\b|\\bmb\\b|mb bank|mbbank|mbmobile|techcombank|\\bbidv\\b|vietinbank|tpbank|vpbank|sacombank|agribank|momo|zalopay|viettel money|ngan hang|bien dong so du).*"
        ).matcher(normalizedSource).matches();
        // Vietnamese bank transfer memos are often short and unaccented.
        // Treat "coc", "mua" and "tien may" as strong payment context only
        // when the notification is from a bank source.
        boolean hasStrongPaymentMemo = Pattern.compile(
                "(?s).*(\\bcoc\\b|\\bmua\\b|tien may).*"
        ).matcher(normalizedMessage).matches();

        boolean hasMachineContext = Pattern.compile(
                "(?s).*(may may|may 1 kim|may 2 kim|may tru|may lang|may chat|may vat so|may ep|may go|may cat|may moc|may ba lo|mua may|tien may|coc may).*"
        ).matcher(normalizedMessage).matches() || (bankSource && hasStrongPaymentMemo);
        if (!hasMachineContext) return false;

        boolean hasExplicitPaymentAction = Pattern.compile(
                "(?s).*(chuyen khoan|chuyen tien|\\bck\\b|gui tien|gui coc|nhan tien|tien coc|dat coc|coc may|thanh toan|tra no|tra not|cong no).*"
        ).matcher(normalizedMessage).matches();

        if (!bankSource) {
            // Chat/SMS: only an explicit transfer/deposit/payment phrase qualifies.
            return hasExplicitPaymentAction;
        }

        long incomingAmount = 0L;
        // Prefer the explicit credited amount (+5,000,000 or "so tien: ...")
        // so a long account number elsewhere in the alert is never treated as
        // the transfer amount.
        Matcher amountMatcher = Pattern.compile(
                "(?:\\+\\s*|(?:so tien|amount|gd|giao dich)\\s*[:=]?\\s*)(\\d{1,3}(?:[.,]\\d{3})+|\\d{5,})",
                Pattern.CASE_INSENSITIVE
        ).matcher(rawMessage);
        if (amountMatcher.find()) {
            try {
                incomingAmount = Long.parseLong(amountMatcher.group(1).replaceAll("[^0-9]", ""));
            } catch (Exception ignored) {
            }
        }
        if (incomingAmount == 0L) {
            Matcher currencyAmountMatcher = Pattern.compile(
                    "(\\d{1,3}(?:[.,]\\d{3})+|\\d{5,})\\s*(?:vnd|vnđ|đ|dong|đồng)",
                    Pattern.CASE_INSENSITIVE
            ).matcher(rawMessage);
            if (currencyAmountMatcher.find()) {
                try {
                    incomingAmount = Long.parseLong(currencyAmountMatcher.group(1).replaceAll("[^0-9]", ""));
                } catch (Exception ignored) {
                }
            }
        }
        boolean hasMinimumAmount = incomingAmount >= 50_000L;

        boolean hasIncomingMoneySignal = Pattern.compile(
                "(\\+\\s*\\d|ghi co|bao co|nhan duoc|nhan tien|tien vao|tien den|chuyen den|cong tien|credit)"
        ).matcher(normalizedMessage).find();

        // An incoming bank credit plus a strong short memo is sufficient,
        // even if the memo does not repeat "chuyển khoản/đặt cọc".
        return hasMinimumAmount && hasIncomingMoneySignal;
    }

    // ---------------------------------------------------------------------
    // MAIN NOTIFICATION CALLBACK
    // ---------------------------------------------------------------------

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {

        if (sbn == null || sbn.getNotification() == null) {
            Log.w(TAG, "NOTIFICATION_IGNORED: null StatusBarNotification or Notification");
            return;
        }

        // Never infer a live bind from a notification callback or a cached setting.
        // Only onListenerConnected() may set listenerConnected=true.
        if (!isListenerConnected()) {
            Log.w(TAG, "NOTIFICATION_IGNORED: listener callback arrived outside connected lifecycle");
            return;
        }

        String pkg = sbn.getPackageName();
        int profileId = resolveProfileId(sbn);
        String profilePackageKey = monitoredAppKey(profileId, pkg);

        if (pkg == null || pkg.equals(getPackageName())) {
            return;
        }

        Notification notification = sbn.getNotification();

        if (isProgressOnlyNotification(notification)) {
            Log.d(TAG, "NOTIFICATION_IGNORED: progress-only status package=" + pkg + ", id=" + sbn.getId());
            return;
        }

        // Skip persistent foreground-service and ongoing notifications.
        if ((notification.flags & Notification.FLAG_ONGOING_EVENT) != 0) {
            return;
        }

        if ((notification.flags & Notification.FLAG_FOREGROUND_SERVICE) != 0) {
            return;
        }

        ExtractedContent content =
                extractNotificationContent(notification);

        String message = content.message;

        String sender = content.sender;

        if (message.isEmpty()) {
            Log.d(TAG, "NOTIFICATION_IGNORED: no readable text package=" + pkg + ", id=" + sbn.getId() + ", reason=empty_or_redacted_content");
            return;
        }

        // Skip bare group summary headers without concrete message content.
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0
                && !content.hasConcreteMessage) {

            return;
        }

        Set<String> monitored = loadMonitoredPackages();

        Set<String> disabled = loadDisabledPackages();

        SharedPreferences prefs = getSharedPreferences(
                PREFS_NAME,
                Context.MODE_PRIVATE
        );

        String readMode = prefs.getString(
                KEY_READ_MODE,
                "selected"
        );

        String appName = pkg;

        try {
            PackageManager pm = getPackageManager();
            appName = pm.getApplicationLabel(
                    pm.getApplicationInfo(pkg, 0)
            ).toString();
        } catch (Exception ignored) {
        }

        // Assistant Work payment classification is independent from Notification
        // Reader's app allowlist. A bank/Zalo source can be disabled for ordinary
        // read-aloud and still be checked for an explicitly identified machine
        // payment when its corresponding proactive category is enabled.
        boolean proactiveAssistantEnabled =
                prefs.getBoolean(KEY_PROACTIVE_ASSISTANT_ENABLED, true);
        String paymentSourceIdentity = appName + " " + pkg;
        boolean smsBankTransaction = isSmsBankTransactionNotification(paymentSourceIdentity, sender, message);
        boolean bankSourceNotification = isBankSourceNotification(paymentSourceIdentity, sender)
                || smsBankTransaction;
        boolean strictMachinePayment = proactiveAssistantEnabled
                && (isStrictMachinePaymentNotification(paymentSourceIdentity, sender, message)
                    || smsBankTransaction);
        boolean proactiveMachinePaymentNotification = strictMachinePayment
                && (bankSourceNotification
                    ? prefs.getBoolean(KEY_PROACTIVE_BANK_TRANSFER_ENABLED, true)
                    : prefs.getBoolean(KEY_PROACTIVE_DEPOSIT_DEBT_ENABLED, true));

        // Assistant Work has its own allowlist and category switches. Turning
        // an app OFF in Notification Reader must not silently turn off a
        // separately enabled message/call/payment reminder for that package.
        boolean proactiveMessageAllowed = isProactiveMessagePackage(pkg, profileId, prefs);
        boolean proactiveMissedCallAllowed =
                isMissedCallNotification(pkg, appName, sender, message)
                && proactiveAssistantEnabled
                && prefs.getBoolean(KEY_PROACTIVE_MISSED_CALL_ENABLED, true);
        if ((disabled.contains(profilePackageKey) || disabled.contains(pkg))
                && !proactiveMessageAllowed
                && !proactiveMissedCallAllowed
                && !proactiveMachinePaymentNotification) {
            return;
        }

        boolean matchesMode;

        if ("all".equals(readMode)) {

            matchesMode = true;

        } else if ("important".equals(readMode)) {

            matchesMode = isImportantPackageOrMessage(
                    pkg,
                    appName,
                    sender,
                    message
            );

        } else if ("off".equals(readMode)) {

            matchesMode =
                    isPackageMonitored(
                            pkg,
                            profileId,
                            monitored,
                            disabled
                    )
                            || isImportantPackageOrMessage(
                                    pkg,
                                    appName,
                                    sender,
                                    message
                            );

        } else {

            matchesMode = isPackageMonitored(
                    pkg,
                    profileId,
                    monitored,
                    disabled
            );
        }

        // Notification Reader is deliberately limited to reading notifications
        // from the user's selected sources. Assistant Work has a separate History
        // workflow and must never create an order prompt from this listener.
        boolean missedCallNotification = isMissedCallNotification(pkg, appName, sender, message)
                && prefs.getBoolean(KEY_PROACTIVE_ASSISTANT_ENABLED, true)
                && prefs.getBoolean(KEY_PROACTIVE_MISSED_CALL_ENABLED, true);
        boolean proactiveMessageNotification = isProactiveMessagePackage(pkg, profileId, prefs);
        if (!matchesMode && !missedCallNotification
                && !proactiveMessageNotification
                && !proactiveMachinePaymentNotification) {
            return;
        }

        // Determine whether this event will actually enter the native TTS queue.
        // Do not mark it as read when the reader is disabled or DND suppresses speech.
        boolean globalTtsEnabled = prefs.getBoolean(KEY_TTS_ENABLED, true) && !"off".equals(readMode);
        boolean readerTileEnabled = isReaderEnabled(this);
        boolean dndSuppressed = shouldSuppressSpeechForDnd(this);
        // Admission to Assistant Work must not implicitly opt a package into
        // Notification Reader speech. Reader TTS only speaks sources that
        // independently match its own selected/important/all mode.
        boolean willSpeakNative = matchesMode && globalTtsEnabled && readerTileEnabled && !dndSuppressed;

        long now = System.currentTimeMillis();

        int notifId = sbn.getId();

        long postTime = sbn.getPostTime() > 0
                ? sbn.getPostTime()
                : now;

        // Remove expired dedupe entries.
        purgeExpiredDedupeEntries(now);

        // Read-once identity survives listener callbacks and process restarts.
        // Include the notification tag as well as ID so apps reusing IDs remain distinct.
        String contentHash = sha256NotificationContent(sender, message);
        String readOnceKey = notificationIdentityPrefix(pkg, sbn.getTag(), notifId)
                + "|" + contentHash;
        if (willSpeakNative && !markNotificationReadOnce(readOnceKey, now)) {
            Log.d(TAG, "NOTIFICATION_TTS_DEDUPED: package=" + pkg + ", id=" + notifId);
            return;
        }

        // Keep foreground service alive.
        ensureForegroundServiceAlive(this);

        // Each notification has its own unique key.
        String uniqueKey =
                profilePackageKey + "|" + notifId + "|" + postTime + "|" + message;

        String displayContent = (
                !sender.isEmpty()
                        && !"Thông báo".equals(sender)
                        && !sender.equals(appName)
        )
                ? sender + ": " + message
                : message;

        String timeStr = new SimpleDateFormat(
                "HH:mm:ss",
                Locale.getDefault()
        ).format(new Date(postTime));

        String logLine =
                "Đã nhận thông báo: "
                        + appName
                        + " - "
                        + displayContent
                        + " - "
                        + timeStr;

        // Notification bodies may contain bank balances, phone numbers or private messages.
        // Keep Logcat useful for diagnostics without writing sender/message content.
        Log.i(TAG, "NOTIFICATION_HISTORY_CAPTURED: package=" + pkg
                + ", profileId=" + profileId
                + ", notificationId=" + notifId
                + ", messageLength=" + message.length()
                + ", hasSender=" + !sender.isEmpty());

        String cleanApp = appName != null
                ? appName.trim()
                : "Thông báo";

        String cleanSender = sender != null
                ? sender.trim()
                : "";
        if (isMissedCallNotification(pkg, cleanApp, cleanSender, message)) {
            cleanSender = resolvePhoneContactName(cleanSender);
        }

        String cleanMsg = message
                .replaceAll("\\s+", " ")
                .trim();

        String spoken = (
                !cleanSender.isEmpty()
                        && !"Thông báo".equals(cleanSender)
                        && !cleanSender.equalsIgnoreCase(cleanApp)
        )
                ? (
                        "Thông báo từ "
                                + cleanApp
                                + ". "
                                + cleanSender
                                + ": "
                                + cleanMsg
                )
                : (
                        "Thông báo từ "
                                + cleanApp
                                + ". "
                                + cleanMsg
                );

        recordRecentNotification(
                uniqueKey,
                String.valueOf(profileId),
                notifId,
                postTime,
                pkg,
                cleanApp,
                cleanSender,
                cleanMsg,
                logLine,
                spoken,
                prefs.getBoolean(KEY_RESPECT_DEVICE_DND, false) && isDeviceInDoNotDisturb(this)
        );

        // Notification Reader only speaks the selected notification text.
        // It does not ask to create orders or launch the Assistant Work bubble.

        Log.i(
                TAG,
                "Notification Reader route:"
                        + " globalTtsEnabled=" + globalTtsEnabled
                        + ", readerTileEnabled=" + readerTileEnabled
                        + ", willSpeakNative=" + willSpeakNative
        );

        // Notification Reader only performs TTS. Assistant Work independently scans
        // History and owns every create-order confirmation prompt.
        if (willSpeakNative) {
            AudioCoordinator coordinator = AudioCoordinator.getExistingInstance();
            if (coordinator != null && coordinator.isReplayBatchActive()) {
                coordinator.stopNotificationTtsOnly();
            }
            // Dedicated NotificationTtsQueue engine: no Assistant queue, no order workflow.
            NotificationTtsQueue.enqueue(this, spoken);
        } else if (globalTtsEnabled
                && readerTileEnabled
                && dndSuppressed) {
            Log.i(
                    TAG,
                    "Skipped notification TTS because Android Do Not Disturb is active and override toggle is OFF."
            );
        } else if (!readerTileEnabled ) {
            Log.i(
                    TAG,
                    "Skipped normal notification TTS because Quick Settings reader Tile is OFF."
            );
        }

        // Queue the proactive voice after the reader's own utterance has entered
        // its queue. AudioCoordinator and NotificationTtsQueue share a speech
        // turn gate, so the prompt follows the read-out rather than talking over it.
        // Assistant Work message reminders are history-driven and delayed.
        // Never speak/post a second message alert from the notification callback:
        // Notification Reader alone owns the immediate original-message TTS.
        if (missedCallNotification) {
            boolean handledInBackground = postBackgroundProactiveReminder(
                    pkg, cleanApp, cleanSender, cleanMsg, true
            );
            if (handledInBackground) {
                markRecentNotificationAssistantWorkBackgroundHandled(uniqueKey);
            }
        }
        boolean paymentOverlayShown = false;
        if (proactiveMachinePaymentNotification) {
            paymentOverlayShown = postBackgroundMachinePaymentReminder(
                    pkg, cleanApp, cleanSender, cleanMsg, bankSourceNotification,
                    uniqueKey, String.valueOf(profileId)
            );
            if (paymentOverlayShown) {
                markRecentNotificationAssistantWorkBackgroundHandled(uniqueKey);
            }
        }

        // Keep the original notification in History. Avoid a second Assistant
        // Work prompt when the native overlay actually appeared.
        ViLuongBridgePlugin.emitNotificationEvent(
                uniqueKey,
                notifId,
                postTime,
                pkg,
                appName,
                sender,
                message,
                logLine,
                willSpeakNative,
                String.valueOf(profileId),
                paymentOverlayShown
        );

        if (proactiveMessageNotification) {
            scheduleUnansweredMessageRepeat(
                    sbn.getKey(), uniqueKey, pkg, profileId, cleanApp, cleanSender, cleanMsg
            );
        }
    }

    /**
     * Background/lock-screen payment prompts belong to Assistant Work, not
     * Notification Reader. Reuse the existing AudioCoordinator and its shared
     * TTS queues; this method never creates a second TTS engine or microphone.
     */
    private boolean postBackgroundMachinePaymentReminder(
            String packageName,
            String appName,
            String sender,
            String message,
            boolean bankSource,
            String notificationId,
            String profileId
    ) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_PROACTIVE_ASSISTANT_ENABLED, true)) return false;
        // Respect the user's device-DND preference for payment prompts as well
        // as speech. The notification remains captured in History by the caller.
        if (prefs.getBoolean(KEY_RESPECT_DEVICE_DND, false)
                && isDeviceInDoNotDisturb(this)) {
            Log.i(TAG, "PROACTIVE_MACHINE_PAYMENT_SUPPRESSED_BY_DND");
            return false;
        }

        boolean voiceEnabled = prefs.getBoolean(KEY_PROACTIVE_VOICE_ENABLED, true)
                && !isInProactiveQuietHours(prefs);
        AudioCoordinator coordinator = AudioCoordinator.getExistingInstance();
        boolean appForeground = coordinator != null && coordinator.isAppInForeground();
        KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        boolean locked = keyguard != null && keyguard.isKeyguardLocked();
        // Show above every foreground app, including Vĩ Lương Business itself.

        String cleanSender = sender == null ? "" : sender.trim();
        String cleanApp = appName == null || appName.trim().isEmpty()
                ? (packageName == null ? "ứng dụng" : packageName)
                : appName.trim();
        String eventType = bankSource ? "bank_transfer_machine" : "deposit_debt_machine";
        String dedupeSource = String.valueOf(packageName) + "|" + eventType + "|"
                + cleanSender + "|" + (message == null ? "" : message);
        String dedupeKey = "proactive_bg_" + sha256NotificationContent("", dedupeSource);
        long now = System.currentTimeMillis();
        long lastHandled = prefs.getLong(dedupeKey, 0L);
        if (lastHandled > 0L && now - lastHandled < 10L * 60L * 1000L) {
            return prefs.getBoolean(dedupeKey + "_overlay_shown", false);
        }

        String title = bankSource ? "Có chuyển khoản liên quan tiền máy" : "Khách báo cọc/thanh toán tiền máy";
        String who = cleanSender.isEmpty() ? "khách hàng" : cleanSender;
        // Do not expose account numbers, balances or full private message text
        // on the lock screen or through spoken reminders.
        String body = who + " · " + cleanApp + " · Có nội dung liên quan thanh toán máy.";
        String speech = bankSource
                ? "Anh Lương ơi, có thông báo ngân hàng liên quan đến thanh toán máy. "
                    + "Anh mở lịch sử thông báo để kiểm tra giao dịch và xác nhận giúp em nhé."
                : "Anh Lương ơi, khách " + who
                    + " vừa nhắn xác nhận nội dung liên quan đến đặt cọc hoặc thanh toán tiền máy. "
                    + "Anh có muốn mở trợ lý để xử lý đơn hàng không ạ?";

        // Assistant Work payment prompts use the existing FloatingBubbleService.
        // The original Messenger/Zalo/SMS/bank notification is not modified.
        boolean overlayPosted = FloatingBubbleService.showMachinePaymentAlert(
                getApplicationContext(), notificationId, profileId, packageName,
                cleanApp, cleanSender, message, bankSource
        );
        if (!overlayPosted) {
            Log.w(TAG, "PROACTIVE_MACHINE_PAYMENT_OVERLAY_NOT_SHOWN: overlay permission/service unavailable");
            postMachinePaymentHeadsUpFallback(title, body, notificationId);
        }

        boolean voiceQueued = false;
        if (voiceEnabled) {
            AudioCoordinator audio = coordinator != null
                    ? coordinator
                    : AudioCoordinator.getInstance(getApplicationContext());
            audio.enqueueAssistantSpeech(
                    speech,
                    false,
                    "proactive-machine-payment-" + (dedupeKey.hashCode() & 0x7fffffff),
                    null
            );
            voiceQueued = true;
        }
        boolean handled = overlayPosted || voiceQueued;
        if (handled) {
            prefs.edit().putLong(dedupeKey, now)
                    .putBoolean(dedupeKey + "_overlay_shown", overlayPosted).apply();
            Log.i(TAG, "PROACTIVE_MACHINE_PAYMENT_HANDLED: source="
                    + (bankSource ? "bank" : "customer_message")
                    + ", overlayPosted=" + overlayPosted
                    + ", voiceQueued=" + voiceQueued
                    + ", appForeground=" + appForeground
                    + ", locked=" + locked);
        }
        return overlayPosted;
    }

    /**
     * If Android cannot attach the existing assistant overlay, use a dedicated
     * high-importance heads-up notification as a visible fallback. Keep lock-screen
     * text privacy-safe; opening it takes the user into the existing app.
     */
    private void postMachinePaymentHeadsUpFallback(String title, String body, String notificationId) {
        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                        MACHINE_PAYMENT_CHANNEL_ID,
                        "Cảnh báo thanh toán tiền máy",
                        NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Cảnh báo chuyển khoản, đặt cọc hoặc thanh toán liên quan đến đơn máy.");
                channel.setShowBadge(true);
                manager.createNotificationChannel(channel);
            }
            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pendingIntent = PendingIntent.getActivity(
                    this,
                    Math.abs(String.valueOf(notificationId).hashCode()),
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT
                            | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)
            );
            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, MACHINE_PAYMENT_CHANNEL_ID)
                    : new Notification.Builder(this);
            Notification notification = builder
                    .setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new Notification.BigTextStyle().bigText(body))
                    .setContentIntent(pendingIntent)
                    .setAutoCancel(true)
                    .setCategory(Notification.CATEGORY_REMINDER)
                    .setPriority(Notification.PRIORITY_HIGH)
                    .setDefaults(Notification.DEFAULT_ALL)
                    .build();
            manager.notify(0x564c0000 | (String.valueOf(notificationId).hashCode() & 0x0000ffff), notification);
        } catch (Throwable error) {
            Log.w(TAG, "Could not post machine-payment heads-up fallback", error);
        }
    }

    private void scheduleUnansweredMessageRepeat(
            String systemNotificationKey,
            String notificationKey,
            String packageName,
            int profileId,
            String appName,
            String sender,
            String message
    ) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_UNANSWERED_MESSAGE_REMINDER_ENABLED, true)
                || (prefs.getBoolean(KEY_RESPECT_DEVICE_DND, false) && isDeviceInDoNotDisturb(this))
                || !prefs.getBoolean(KEY_PROACTIVE_ASSISTANT_ENABLED, true)
                || !prefs.getBoolean(KEY_PROACTIVE_UNANSWERED_MESSAGE_ENABLED, true)) {
            return;
        }
        // One delayed reminder per conversation, not one per notification.
        // A new message from the same sender replaces the pending timer and updates
        // the batch payload while preserving app/profile separation.
        String normalizedSender = sender == null ? "" : sender.trim().toLowerCase(java.util.Locale.ROOT)
                .replaceAll("\\s+", " ");
        String safeKey = "unanswered|" + profileId + "|" + packageName + "|" + normalizedSender;
        if (normalizedSender.isEmpty()) {
            safeKey = notificationKey == null ? safeKey + "|" + message : notificationKey;
        }
        if (systemNotificationKey != null && !systemNotificationKey.trim().isEmpty()) {
            prefs.edit().putString("unanswered_repeat_map_" + systemNotificationKey, safeKey).apply();
        }
        int pendingMessageCount = addUnansweredMessageToBatch(
                getApplicationContext(), safeKey,
                notificationKey == null ? systemNotificationKey + "|" + message : notificationKey
        );
        String workName = UnansweredMessageReminderWorker.uniqueWorkName(safeKey);
        Data input = new Data.Builder()
                .putString(UnansweredMessageReminderWorker.KEY_NOTIFICATION_KEY, safeKey)
                .putString(UnansweredMessageReminderWorker.KEY_PACKAGE_NAME, packageName)
                .putString(UnansweredMessageReminderWorker.KEY_PROFILE_ID, String.valueOf(profileId))
                .putString(UnansweredMessageReminderWorker.KEY_APP_NAME, appName)
                .putString(UnansweredMessageReminderWorker.KEY_SENDER, sender)
                .putString(UnansweredMessageReminderWorker.KEY_MESSAGE, message)
                .putInt(UnansweredMessageReminderWorker.KEY_MESSAGE_COUNT, pendingMessageCount)
                .putBoolean(UnansweredMessageReminderWorker.KEY_START_REPEAT, true)
                .build();
        androidx.work.OneTimeWorkRequest firstReminder =
                new androidx.work.OneTimeWorkRequest.Builder(UnansweredMessageReminderWorker.class)
                        .setInitialDelay(10L, TimeUnit.MINUTES)
                        .setInputData(input)
                        .addTag(UnansweredMessageReminderWorker.WORK_TAG)
                        .build();
        WorkManager.getInstance(getApplicationContext()).enqueueUniqueWork(
                workName, androidx.work.ExistingWorkPolicy.REPLACE, firstReminder
        );
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        super.onNotificationRemoved(sbn);
        // The legacy callback has no removal reason.
        // Never clear the read-once ledger on dismissal, click, timeout or repost.
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn, RankingMap rankingMap, int reason) {
        super.onNotificationRemoved(sbn, rankingMap, reason);
        if (sbn == null) return;
        // Opening/reading a source notification is NOT equivalent to replying.
        // Keep the 15-minute reminder active until the user explicitly marks the
        // conversation as handled from History. Dismissals and app-side clears
        // must never erase the unanswered-message batch either.
    }

    // ---------------------------------------------------------------------
    // DESTROY
    // ---------------------------------------------------------------------

    @Override
    public void onDestroy() {

        listenerConnected = false;

        activeInstance = null;

        speechCoordinatorInitScheduled = false;
        if (mainHandler != null) {
            mainHandler.removeCallbacksAndMessages(null);
        }

        recentMessageCache.clear();

        NotificationTtsQueue.shutdown();
        NotificationReaderTileService.requestTileSync(this);

        Log.i(TAG, "NotificationReaderService destroyed");

        super.onDestroy();
    }
}
