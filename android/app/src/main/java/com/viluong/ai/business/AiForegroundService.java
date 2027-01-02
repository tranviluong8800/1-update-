package com.viluong.ai.business;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaMetadata;
import android.media.MediaRecorder;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;

import org.json.JSONObject;

import java.text.Normalizer;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Persistent 24/7 Foreground Service for background wake-word listening ("OK trợ lý" / "Hey Vĩ Lương"),
 * NotificationListenerService keep-alive, hardware Proximity pocket detection, and MediaSession controls.
 */
public class AiForegroundService extends Service implements SensorEventListener {
    private static final String TAG = "AiForegroundService";
    private static final String CHANNEL_ID = "viluong_ai_247";
    private static final String MEDIA_CHANNEL_ID = "viluong_media_playback";
    private static final int MEDIA_NOTIF_ID = 1002;
    private static final long MIC_FGS_RETRY_COOLDOWN_MS = 15000L;
    private static final String PREFS_NAME = "vl_wake_service_prefs";
    private static final String KEY_ASSISTANT_ENABLED = "assistant_master_enabled";
    private static final String KEY_LOCK_ENABLED = "lock_screen_assistant_enabled";
    private static final String KEY_WAKE_WORD_ENABLED = "assistant_enabled";
    // Preserve the previous key while existing installs migrate to assistant_enabled.
    private static final String KEY_WAKE_WORD_ENABLED_LEGACY = "wake_word_master_enabled";
    private static final String KEY_MIC_PAUSED = "assistant_mic_manually_paused";
    private static final String KEY_TING_SOUND_ENABLED = "ting_sound_enabled";
    private static final String KEY_POCKET_DETECTION_ENABLED = "pocket_detection_enabled";
    private static final String KEY_SENSITIVITY_BOOST = "sensitivity_boost_percent";
    private static final String KEY_MIN_NOISE_DB = "min_noise_db";
    private static final String KEY_BUBBLE_TIMEOUT_MS = "bubble_silence_timeout_ms";
    private static final String KEY_CUSTOM_WAKE_WORD = "custom_wake_word";
    private static final String KEY_AUDIO_RECORD_DISABLED = "audio_record_disabled_after_hardware_error";
    private static final String KEY_AUDIO_RECORD_ERROR = "audio_record_last_hardware_error";
    // A leftover marker means the process died while native mic/KWS code was active.
    private static final String KEY_AUDIO_ENGINE_ACTIVE = "audio_engine_active_on_unclean_exit";
    public static volatile String customWakeWord = "OK trợ lý";

    public static final String EXTRA_FROM_BOOT = "vl_from_boot";
    public static final String ACTION_SHOW_BUBBLE = "com.viluong.ai.business.ACTION_SHOW_BUBBLE";
    public static final String ACTION_HIDE_BUBBLE = "com.viluong.ai.business.ACTION_HIDE_BUBBLE";
    public static final String ACTION_KEEP_NOTIF_ALIVE = "com.viluong.ai.business.ACTION_KEEP_NOTIF_ALIVE";
    public static final String ACTION_START_MIC_FROM_VOICE_INTERACTION = "com.viluong.ai.business.ACTION_START_MIC_FROM_VOICE_INTERACTION";
    private static final String EXTRA_VOICE_WAKE_START_BUBBLE = "vl_voice_wake_start_bubble";
    private static final String EXTRA_VOICE_WAKE_LOCKED = "vl_voice_wake_locked";
    private static final String EXTRA_VOICE_WAKE_REMAINDER = "vl_voice_wake_remainder";
    private static final String EXTRA_VOICE_WAKE_TRIGGER = "vl_voice_wake_trigger";
    public static final String ACTION_MEDIA_PREV = "com.viluong.ai.business.ACTION_MEDIA_PREV";
    public static final String ACTION_MEDIA_PLAY_PAUSE = "com.viluong.ai.business.ACTION_MEDIA_PLAY_PAUSE";
    public static final String ACTION_MEDIA_NEXT = "com.viluong.ai.business.ACTION_MEDIA_NEXT";
    public static final String ACTION_MEDIA_CLOSE = "com.viluong.ai.business.ACTION_MEDIA_CLOSE";

    public static volatile boolean assistantMasterEnabled = true;
    public static volatile boolean lockScreenAssistantEnabled = true;
    public static volatile boolean wakeWordMasterEnabled = true;
    public static volatile boolean micManuallyPaused = false;
    public static volatile boolean tingSoundEnabled = true;
    public static volatile boolean pocketDetectionEnabled = false;
    public static volatile boolean inPocketPaused = false;
    public static volatile int sensitivityBoostPercent = 0;
    public static volatile int minNoiseDb = 40;
    public static volatile long bubbleSilenceTimeoutMs = FloatingBubbleService.DEFAULT_SILENCE_TIMEOUT_MS;

    private static volatile boolean wakeListenerPaused = false;
    private static volatile boolean micWasEnabledBeforePocket = false;
    private static volatile AiForegroundService activeService;

    private static volatile boolean mediaActive = false;
    private static volatile boolean mediaPlaying = false;
    private static volatile boolean mediaBuffering = false;
    private static volatile boolean mediaVideo = false;
    private static volatile boolean mediaBrowser = false;
    private static volatile boolean videoPipEligible = false;
    private static volatile String mediaTitle = "";
    private static volatile String mediaArtist = "";
    private static volatile String mediaArtworkUrl = "";
    private static volatile long mediaPositionMs = 0L;
    private static volatile long mediaDurationMs = 0L;
    private static volatile boolean mediaHasNext = false;
    private static volatile boolean mediaHasPrevious = false;

    private volatile boolean foregroundStarted = false;
    private volatile boolean micFgsActive = false;
    private volatile long lastMicFgsFailureAtMs = 0L;
    private boolean notifKeepAliveScheduled = false;

    private static volatile boolean audioRecordHealthy = false;
    private static volatile boolean audioRecordDisabled = false;
    private static volatile boolean audioStartupGuardChecked = false;
    private static volatile String lastAudioRecordError = "";
    private static volatile long lastWakeTriggerAtMs = 0L;
    private static volatile String lastWakeTranscript = "";
    private static volatile long audioRecordReadSuccessCount = 0L;
    private static volatile long audioRecordZeroReadCount = 0L;
    private static volatile long audioRecordReadErrorCount = 0L;
    private static volatile long audioRecordOpenCount = 0L;
    private static volatile String audioRecordActiveSource = "Chưa mở";

    private PowerManager.WakeLock wakeLock;
    private Handler mainHandler;
    private volatile boolean monitoringAudio = false;
    private volatile boolean wakeCheckInProgress = false;
    private Thread audioMonitorThread;
    private final AtomicReference<AudioRecord> activeWakeRecorder = new AtomicReference<>();
    private static final AtomicLong captureSessionSequence = new AtomicLong(0L);
    private volatile String lastCaptureStopReason = "Chưa có phiên thu âm";

    private SensorManager sensorManager;
    private Sensor proximitySensor;
    private boolean proximityListenerRegistered = false;
    private MediaSession mediaSession;

    public static boolean isWakeWordListeningActive() {
        return assistantMasterEnabled
            && wakeWordMasterEnabled
            && !micManuallyPaused
            && !wakeListenerPaused
            && !inPocketPaused;
    }

    public static boolean isBackgroundAssistantToggleActive() {
        return assistantMasterEnabled
            && wakeWordMasterEnabled
            && !micManuallyPaused;
    }

    public static boolean isAudioRecordHealthy() {
        return audioRecordHealthy;
    }

    public static boolean isAudioRecordDisabled() {
        return audioRecordDisabled;
    }

    public static String getLastAudioRecordError() {
        return lastAudioRecordError != null ? lastAudioRecordError : "";
    }
    public static long getAudioRecordReadSuccessCount() { return audioRecordReadSuccessCount; }
    public static long getAudioRecordZeroReadCount() { return audioRecordZeroReadCount; }
    public static long getAudioRecordReadErrorCount() { return audioRecordReadErrorCount; }
    public static long getAudioRecordOpenCount() { return audioRecordOpenCount; }
    public static String getAudioRecordActiveSource() { return audioRecordActiveSource; }

    public static boolean isMonitoringAudioActive() {
        AiForegroundService svc = activeService;
        return svc != null && svc.monitoringAudio;
    }

    /** True while the single capture worker is still exiting or actively running. */
    public static boolean isAudioMonitorThreadAlive() {
        AiForegroundService svc = activeService;
        Thread worker = svc != null ? svc.audioMonitorThread : null;
        return worker != null && worker.isAlive();
    }

    public static boolean isWakeAudioRecordActive() {
        AiForegroundService svc = activeService;
        return svc != null && svc.activeWakeRecorder.get() != null;
    }

    public static long getLastWakeTriggerAtMs() {
        return lastWakeTriggerAtMs;
    }

    public static String getLastWakeTranscript() {
        return lastWakeTranscript != null ? lastWakeTranscript : "";
    }

    public static boolean isWaitingForWakeWordNow(Context context) {
        if (context == null) return false;
        boolean hasMic = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        return hasMic
            && isWakeWordListeningActive()
            && activeService != null
            && activeService.monitoringAudio
            && audioRecordHealthy;
    }

    public static boolean shouldRunForegroundServiceOnBoot(Context context) {
        loadConfig(context);
        // The lock-screen switch controls only lock-screen UI. It must not gate
        // restoration of the background wake-word service after APK replacement
        // or reboot; the user's background-mic switches are authoritative here.
        boolean assistantWakeNeedsService = isBackgroundAssistantToggleActive()
            && context != null
            && context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        return assistantWakeNeedsService
            || NotificationReaderService.isNotificationAccessGranted(context);
    }

    /**
     * Starts the existing single microphone foreground service from the Android
     * VoiceInteractionService entry point. Android explicitly permits this
     * while-in-use microphone path when it is started by the current assistant.
     */
    public static boolean startMicForegroundFromVoiceInteraction(Context context) {
        return startMicForegroundFromVoiceInteraction(context, "", false, "system_assist", false);
    }

    /**
     * Queue the lock-screen bubble on the already-promoted microphone foreground service.
     * Starting FloatingBubbleService directly from VoiceInteractionSession can race Android's
     * background-service restrictions before the microphone FGS has entered foreground state.
     */
    public static boolean startMicForegroundFromVoiceInteraction(
        Context context, String remainder, boolean locked, String trigger, boolean startBubble
    ) {
        if (context == null) return false;
        Context app = context.getApplicationContext();
        loadConfig(app);
        if (app.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            lastAudioRecordError = "Chưa cấp quyền Micro (RECORD_AUDIO).";
            AdaptiveVoiceDiagnosticProbe.recordTransition(AdaptiveVoiceDiagnosticProbe.MODE_PERMISSION_MISSING, lastAudioRecordError);
            return false;
        }
        try {
            Intent intent = new Intent(app, AiForegroundService.class);
            intent.setAction(ACTION_START_MIC_FROM_VOICE_INTERACTION);
            intent.putExtra(EXTRA_VOICE_WAKE_START_BUBBLE, startBubble);
            intent.putExtra(EXTRA_VOICE_WAKE_LOCKED, locked);
            intent.putExtra(EXTRA_VOICE_WAKE_REMAINDER, remainder == null ? "" : remainder.trim());
            intent.putExtra(EXTRA_VOICE_WAKE_TRIGGER,
                trigger == null || trigger.trim().isEmpty() ? "system_assist" : trigger.trim());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) app.startForegroundService(intent);
            else app.startService(intent);
            return true;
        } catch (Exception error) {
            lastAudioRecordError = "Không khởi động được dịch vụ mic từ VoiceInteractionService: "
                + (error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName());
            AdaptiveVoiceDiagnosticProbe.recordTransition(AdaptiveVoiceDiagnosticProbe.MODE_ERROR, lastAudioRecordError);
            Log.e(TAG, "VOICE_INTERACTION_MIC_FGS_START_FAILED", error);
            return false;
        }
    }

    public static boolean isProximitySensorAvailable(Context context) {
        if (context == null) return false;
        try {
            SensorManager sm = (SensorManager) context.getApplicationContext().getSystemService(Context.SENSOR_SERVICE);
            return sm != null && sm.getDefaultSensor(Sensor.TYPE_PROXIMITY) != null;
        } catch (Exception ignored) {
            return false;
        }
    }

    /**
     * Package replacement terminates the old process without running the normal AudioRecord
     * worker cleanup. Clear only that stale in-use marker so an app update is not mistaken
     * for a native crash. Preserve the user's assistant switches, permissions and real hardware
     * failure latch; only undo the synthetic unclean-shutdown error created from this marker.
     */
    public static void prepareForPackageReplacement(Context context) {
        if (context == null) return;
        try {
            Context app = context.getApplicationContext();
            SharedPreferences prefs = app.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String savedError = prefs.getString(KEY_AUDIO_RECORD_ERROR, "");
            boolean hadActiveMarker = prefs.getBoolean(KEY_AUDIO_ENGINE_ACTIVE, false);
            boolean hadFailureLatch = prefs.getBoolean(KEY_AUDIO_RECORD_DISABLED, false);
            // An in-place APK replacement kills the old process and invalidates the
            // AudioRecord/KWS worker. Give the updated native engine exactly one fresh
            // startup attempt, regardless of whether the previous latch came from an
            // unclean process exit or a recoverable recorder/driver error. If the
            // hardware still fails, disableAudioRecordEngine() will latch it again;
            // this does not create an automatic retry loop.
            SharedPreferences.Editor editor = prefs.edit()
                .remove(KEY_AUDIO_ENGINE_ACTIVE)
                .putBoolean(KEY_AUDIO_RECORD_DISABLED, false)
                .putString(KEY_AUDIO_RECORD_ERROR, "");
            editor.commit();
            audioRecordDisabled = false;
            audioRecordHealthy = false;
            lastAudioRecordError = "";
            OfflineKwsEngine existingKws = OfflineKwsEngine.getExistingInstance();
            if (existingKws != null) existingKws.resetFailedInitialization();
            // A concurrent component may already have called loadConfig before this receiver.
            // Force the next read to use the repaired persisted state.
            audioStartupGuardChecked = false;
            Log.i(TAG, "Package replacement recovery: staleAudioMarker=" + hadActiveMarker
                + " previousFailureLatch=" + hadFailureLatch
                + " previousError=" + (savedError == null ? "" : savedError)
                + "; one guarded AudioRecord restart is now allowed; user assistant preferences preserved.");
        } catch (Throwable error) {
            Log.w(TAG, "Could not prepare assistant state after package replacement", error);
        }
    }

    public static void loadConfig(Context context) {
        if (context == null) return;
        try {
            SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            audioRecordDisabled = prefs.getBoolean(KEY_AUDIO_RECORD_DISABLED, false);
            lastAudioRecordError = prefs.getString(KEY_AUDIO_RECORD_ERROR, "");
            if (!audioStartupGuardChecked) {
                audioStartupGuardChecked = true;
                if (prefs.getBoolean(KEY_AUDIO_ENGINE_ACTIVE, false)) {
                    audioRecordDisabled = true;
                    lastAudioRecordError = "Lần chạy trước kết thúc bất thường khi AudioRecord/KWS đang hoạt động. Đã khóa mic nền để ngăn crash lặp; hãy tắt rồi bật lại Trợ lý nghe nền để thử lại.";
                    try {
                        prefs.edit()
                            .putBoolean(KEY_AUDIO_RECORD_DISABLED, true)
                            .putString(KEY_AUDIO_RECORD_ERROR, lastAudioRecordError)
                            .remove(KEY_AUDIO_ENGINE_ACTIVE)
                            .commit();
                    } catch (Throwable persistError) {
                        Log.w(TAG, "Could not persist unclean audio shutdown guard", persistError);
                    }
                    Log.e(TAG, "Unclean AudioRecord/KWS shutdown detected; automatic microphone restart is disabled.");
                    AdaptiveVoiceDiagnosticProbe.recordTransition(
                        AdaptiveVoiceDiagnosticProbe.MODE_PAUSED,
                        lastAudioRecordError
                    );
                }
            }
            assistantMasterEnabled = prefs.getBoolean(KEY_ASSISTANT_ENABLED, true);
            lockScreenAssistantEnabled = prefs.getBoolean(KEY_LOCK_ENABLED, true);
            wakeWordMasterEnabled = prefs.getBoolean(
                KEY_WAKE_WORD_ENABLED,
                prefs.getBoolean(KEY_WAKE_WORD_ENABLED_LEGACY, lockScreenAssistantEnabled)
            );
            micManuallyPaused = prefs.getBoolean(KEY_MIC_PAUSED, false);
            tingSoundEnabled = prefs.getBoolean(KEY_TING_SOUND_ENABLED, true);
            pocketDetectionEnabled = prefs.getBoolean(KEY_POCKET_DETECTION_ENABLED, false);
            sensitivityBoostPercent = prefs.getInt(KEY_SENSITIVITY_BOOST, 0);
            minNoiseDb = prefs.getInt(KEY_MIN_NOISE_DB, 40);
            bubbleSilenceTimeoutMs = FloatingBubbleService.clampSilenceTimeout(
                prefs.getLong(KEY_BUBBLE_TIMEOUT_MS, FloatingBubbleService.DEFAULT_SILENCE_TIMEOUT_MS)
            );
            String savedWake = prefs.getString(KEY_CUSTOM_WAKE_WORD, "OK trợ lý");
            if (savedWake != null && savedWake.trim().length() >= 2 && savedWake.trim().length() <= 40) {
                customWakeWord = savedWake.trim();
            } else {
                customWakeWord = "OK trợ lý";
            }
            if (!pocketDetectionEnabled) {
                inPocketPaused = false;
                micWasEnabledBeforePocket = false;
            }
            wakeListenerPaused = !assistantMasterEnabled || !wakeWordMasterEnabled || micManuallyPaused || inPocketPaused;
        } catch (Exception ignored) {
        }
    }

    public static void saveConfig(
        Context context,
        boolean enabled,
        int sensitivityBoost,
        int noiseDb,
        long silenceTimeoutMs
    ) {
        saveConfig(context, enabled, sensitivityBoost, noiseDb, silenceTimeoutMs, null, enabled);
    }

    public static void saveConfig(
        Context context,
        boolean enabled,
        int sensitivityBoost,
        int noiseDb,
        long silenceTimeoutMs,
        String wakeWord
    ) {
        saveConfig(context, enabled, sensitivityBoost, noiseDb, silenceTimeoutMs, wakeWord, enabled);
    }

    public static void saveConfig(
        Context context,
        boolean lockEnabled,
        int sensitivityBoost,
        int noiseDb,
        long silenceTimeoutMs,
        String wakeWord,
        boolean wakeMasterEnabled
    ) {
        saveFullConfig(
            context,
            assistantMasterEnabled,
            lockEnabled,
            wakeMasterEnabled,
            micManuallyPaused,
            tingSoundEnabled,
            pocketDetectionEnabled,
            sensitivityBoost,
            noiseDb,
            silenceTimeoutMs,
            wakeWord
        );
    }

    public static void saveFullConfig(
        Context context,
        boolean masterEnabled,
        boolean lockEnabled,
        boolean wakeMasterEnabled,
        boolean micPaused,
        boolean tingEnabled,
        boolean pocketEnabled,
        int sensitivityBoost,
        int noiseDb,
        long silenceTimeoutMs,
        String wakeWord
    ) {
        boolean wasWakeFeatureActive = assistantMasterEnabled && wakeWordMasterEnabled && !micManuallyPaused;
        boolean willWakeFeatureBeActive = masterEnabled && wakeMasterEnabled && !micPaused;
        assistantMasterEnabled = masterEnabled;
        lockScreenAssistantEnabled = lockEnabled;
        wakeWordMasterEnabled = wakeMasterEnabled;
        micManuallyPaused = micPaused;
        tingSoundEnabled = tingEnabled;
        pocketDetectionEnabled = pocketEnabled;
        if (!pocketEnabled) {
            inPocketPaused = false;
            micWasEnabledBeforePocket = false;
        }
        sensitivityBoostPercent = Math.max(-40, Math.min(80, sensitivityBoost));
        minNoiseDb = Math.max(20, Math.min(75, noiseDb));
        if (silenceTimeoutMs > 0L) {
            bubbleSilenceTimeoutMs = FloatingBubbleService.clampSilenceTimeout(silenceTimeoutMs);
        }
        if (wakeWord != null) {
            String cleaned = wakeWord.replaceAll("\\s+", " ").trim();
            customWakeWord = (cleaned.length() >= 2 && cleaned.length() <= 40) ? cleaned : "OK trợ lý";
        }
        if (wasWakeFeatureActive && !willWakeFeatureBeActive) {
            // An explicit user OFF is the supported recovery gesture after an
            // unclean AudioRecord/KWS exit. Clear the crash latch here as well as
            // in the Quick Settings path so the in-app switch behaves identically.
            audioRecordDisabled = false;
            audioRecordHealthy = false;
            lastAudioRecordError = "";
            OfflineKwsEngine existingKws = OfflineKwsEngine.getExistingInstance();
            if (existingKws != null) existingKws.resetFailedInitialization();
            if (context != null) {
                try {
                    context.getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
                        .putBoolean(KEY_AUDIO_RECORD_DISABLED, false)
                        .putString(KEY_AUDIO_RECORD_ERROR, "")
                        .remove(KEY_AUDIO_ENGINE_ACTIVE)
                        .commit();
                } catch (Throwable resetError) {
                    Log.w(TAG, "Could not clear audio crash latch after explicit user OFF", resetError);
                }
            }
        }
        if (context != null) {
            try {
                SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                prefs.edit()
                    .putBoolean(KEY_ASSISTANT_ENABLED, assistantMasterEnabled)
                    .putBoolean(KEY_LOCK_ENABLED, lockScreenAssistantEnabled)
                    .putBoolean(KEY_WAKE_WORD_ENABLED, wakeWordMasterEnabled)
                    .putBoolean(KEY_WAKE_WORD_ENABLED_LEGACY, wakeWordMasterEnabled)
                    .putBoolean(KEY_MIC_PAUSED, micManuallyPaused)
                    .putBoolean(KEY_TING_SOUND_ENABLED, tingSoundEnabled)
                    .putBoolean(KEY_POCKET_DETECTION_ENABLED, pocketDetectionEnabled)
                    .putInt(KEY_SENSITIVITY_BOOST, sensitivityBoostPercent)
                    .putInt(KEY_MIN_NOISE_DB, minNoiseDb)
                    .putLong(KEY_BUBBLE_TIMEOUT_MS, bubbleSilenceTimeoutMs)
                    .putString(KEY_CUSTOM_WAKE_WORD, customWakeWord)
                    .commit();
            } catch (Exception ignored) {
            }
        }
        syncWakePauseFromSavedState();
        AiForegroundService svc = activeService;
        if (svc != null && svc.mainHandler != null) {
            svc.mainHandler.post(() -> {
                svc.syncProximitySensorRegistrationOnMain();
                if (isWakeWordListeningActive()) {
                    svc.startLowPowerNoiseGateLoop();
                }
                svc.refreshPersistentNotificationOnMain();
            });
        }
    }

    public static void setPocketDetectionEnabled(Context context, boolean enabled) {
        pocketDetectionEnabled = enabled;
        if (!enabled) {
            inPocketPaused = false;
            micWasEnabledBeforePocket = false;
        }
        if (context != null) {
            try {
                SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                prefs.edit().putBoolean(KEY_POCKET_DETECTION_ENABLED, enabled).commit();
            } catch (Exception ignored) {
            }
        }
        syncWakePauseFromSavedState();
        AiForegroundService svc = activeService;
        if (svc != null && svc.mainHandler != null) {
            svc.mainHandler.post(svc::syncProximitySensorRegistrationOnMain);
        }
    }

    public static void syncWakePauseFromSavedState() {
        boolean shouldPause = !assistantMasterEnabled
            || !wakeWordMasterEnabled
            || micManuallyPaused
            || inPocketPaused
            || FloatingBubbleService.isSessionActive();
        wakeListenerPaused = shouldPause;
        AiForegroundService svc = activeService;
        if (svc != null) {
            AudioCoordinator coord = AudioCoordinator.getInstance(svc);
            coord.setWakeListenerPaused(shouldPause);
            if (shouldPause) {
                svc.wakeCheckInProgress = false;
                if (micManuallyPaused || !assistantMasterEnabled || !wakeWordMasterEnabled
                        || FloatingBubbleService.isSessionActive()) {
                    // A command bubble takes over the one microphone from the wake-word
                    // AudioRecord loop. Pausing the wake listener alone leaves that recorder
                    // open, so SpeechRecognizer waits until it times out and the bubble appears
                    // to listen without actually receiving speech.
                    if (micManuallyPaused || !assistantMasterEnabled || !wakeWordMasterEnabled) {
                        coord.stopCommandRecognition();
                    }
                    svc.stopWakeAudioLoopAndReleaseMic();
                }
                if (!assistantMasterEnabled || !wakeWordMasterEnabled) {
                    AdaptiveVoiceDiagnosticProbe.recordTransition(
                        AdaptiveVoiceDiagnosticProbe.MODE_PAUSED,
                        !assistantMasterEnabled ? "Trợ lý đang tắt" : "Người dùng đã tắt Trợ lý chạy nền"
                    );
                } else if (micManuallyPaused) {
                    AdaptiveVoiceDiagnosticProbe.recordTransition(
                        AdaptiveVoiceDiagnosticProbe.MODE_PAUSED,
                        "Micro đang tạm dừng"
                    );
                } else if (inPocketPaused) {
                    AdaptiveVoiceDiagnosticProbe.recordTransition(
                        AdaptiveVoiceDiagnosticProbe.MODE_PAUSED,
                        "Đang tạm nghỉ trong túi (cảm biến tiệm cận)"
                    );
                }
            } else {
                // Promote the service before touching AudioRecord. Android 14+
                // rejects microphone capture from a background process unless the
                // microphone FGS type is already active. Never reverse this order.
                if (svc.mainHandler != null) {
                    svc.mainHandler.post(() -> {
                        svc.ensureForegroundStartedSafely(false, null);
                        boolean mayCaptureMic = Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                            || svc.micFgsActive
                            || ViLuongBridgePlugin.isAppInForeground();
                        if (isWakeWordListeningActive() && mayCaptureMic) {
                            svc.startLowPowerNoiseGateLoop();
                        } else if (isWakeWordListeningActive()) {
                            audioRecordHealthy = false;
                            lastAudioRecordError = "Đang chờ Android cấp microphone FGS. Gọi trợ lý qua VoiceInteractionService hoặc mở ứng dụng để tiếp tục nghe nền.";
                            AdaptiveVoiceDiagnosticProbe.recordTransition(
                                AdaptiveVoiceDiagnosticProbe.MODE_ERROR,
                                lastAudioRecordError
                            );
                        }
                        svc.refreshPersistentNotificationOnMain();
                    });
                }
            }
        }
    }

    private void markAudioEngineActiveForCrashGuard() {
        Log.i(TAG, "AUDIO_CRASH_GUARD_MARK active=true wallTimeMs=" + System.currentTimeMillis()
            + " uptimeMs=" + android.os.SystemClock.elapsedRealtime()
            + " monitoring=" + monitoringAudio + " micFgs=" + micFgsActive
            + " appForeground=" + ViLuongBridgePlugin.isAppInForeground());
        try {
            getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
                .putBoolean(KEY_AUDIO_ENGINE_ACTIVE, true)
                .commit();
        } catch (Throwable error) {
            // If the crash guard cannot be persisted, still allow the normal guarded
            // Java failure path; never let a preference failure crash microphone startup.
            Log.w(TAG, "Could not persist audio-engine active marker", error);
        }
    }

    private void clearAudioEngineActiveCrashGuard() {
        Log.i(TAG, "AUDIO_CRASH_GUARD_MARK active=false wallTimeMs=" + System.currentTimeMillis()
            + " uptimeMs=" + android.os.SystemClock.elapsedRealtime()
            + " stopReason=" + lastCaptureStopReason);
        try {
            getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
                .remove(KEY_AUDIO_ENGINE_ACTIVE)
                .commit();
        } catch (Throwable error) {
            Log.w(TAG, "Could not clear audio-engine active marker", error);
        }
    }

    private void disableAudioRecordEngine(String reason) {
        lastCaptureStopReason = "hardware_or_runtime_failure: " + (reason != null ? reason : "unknown");
        Log.e(TAG, "AUDIO_CAPTURE_FAILURE reason=" + lastCaptureStopReason
            + " wallTimeMs=" + System.currentTimeMillis() + " micFgs=" + micFgsActive
            + " appForeground=" + ViLuongBridgePlugin.isAppInForeground());
        audioRecordHealthy = false;
        audioRecordDisabled = true;
        monitoringAudio = false;
        // A recorder/driver failure disables both capture and its dependent KWS
        // native model for this process/session. The worker's finally block will
        // observe the cleared reference and will not release the recorder twice.
        // The worker owns the AudioRecord object and releases it in its finally
        // block. Stop only to unblock read(); never release a recorder from a
        // different thread while its read() call may still be in progress.
        AudioRecord recorder = activeWakeRecorder.get();
        if (recorder != null) {
            try {
                if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop();
            } catch (Throwable stopError) {
                Log.w(TAG, "AudioRecord stop after hardware failure was rejected", stopError);
            }
        }
        OfflineKwsEngine kws = OfflineKwsEngine.getExistingInstance();
        if (kws != null) {
            try { kws.release(); } catch (Throwable releaseError) {
                Log.w(TAG, "Could not release offline KWS after AudioRecord failure", releaseError);
            }
        }
        Thread worker = audioMonitorThread;
        if (worker != null && worker != Thread.currentThread()) worker.interrupt();
        lastAudioRecordError = reason != null ? reason : "AudioRecord gặp lỗi phần cứng không xác định.";
        audioRecordActiveSource = "Đã tắt do lỗi phần cứng";
        try {
            getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
                .putBoolean(KEY_AUDIO_RECORD_DISABLED, true)
                .putString(KEY_AUDIO_RECORD_ERROR, lastAudioRecordError)
                .remove(KEY_AUDIO_ENGINE_ACTIVE)
                .commit();
        } catch (Throwable persistError) {
            Log.w(TAG, "Could not persist AudioRecord disabled state", persistError);
        }
        AdaptiveVoiceDiagnosticProbe.recordTransition(
            AdaptiveVoiceDiagnosticProbe.MODE_PAUSED,
            lastAudioRecordError + " — engine đã tắt sạch, không tự thử lại."
        );
        Log.e(TAG, "AudioRecord engine disabled until the user explicitly toggles background listening OFF then ON: " + lastAudioRecordError);
        try { ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, "audiorecord_disabled"); }
        catch (Throwable ignored) { }
    }

    private static void releaseAudioRecordSafely(AudioRecord recorder) {
        if (recorder == null) return;
        try {
            if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop();
        } catch (Throwable ignored) { }
        try { recorder.release(); } catch (Throwable ignored) { }
    }

    private void stopWakeAudioLoopAndReleaseMic() {
        stopWakeAudioLoopAndReleaseMic("caller_unspecified");
    }

    private void stopWakeAudioLoopAndReleaseMic(String reason) {
        lastCaptureStopReason = reason != null ? reason : "caller_unspecified";
        Log.i(TAG, "AUDIO_CAPTURE_STOP_REQUEST reason=" + lastCaptureStopReason
            + " monitoring=" + monitoringAudio + " workerAlive=" + (audioMonitorThread != null && audioMonitorThread.isAlive())
            + " recorderActive=" + (activeWakeRecorder.get() != null)
            + " micFgs=" + micFgsActive + " appForeground=" + ViLuongBridgePlugin.isAppInForeground());
        monitoringAudio = false;
        audioRecordHealthy = false;
        Thread t = audioMonitorThread;
        if (t != null) t.interrupt();

        // AudioRecord has exactly one release owner: the capture worker's finally.
        // stop() is thread-safe as an unblock signal, while release() from this
        // caller could race the worker's blocking read() and crash vendor drivers.
        AudioRecord recorder = activeWakeRecorder.get();
        if (recorder != null) {
            try {
                if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop();
            } catch (Throwable stopError) {
                Log.w(TAG, "AudioRecord stop during worker shutdown was rejected", stopError);
            }
            if (t == null || !t.isAlive()) {
                if (activeWakeRecorder.compareAndSet(recorder, null)) {
                    releaseAudioRecordSafely(recorder);
                }
            }
        }
    }

    public static boolean setBackgroundAssistantEnabled(Context context, boolean enabled, String reason) {
        if (context == null) return false;
        Context appCtx = context.getApplicationContext();
        loadConfig(appCtx);

        boolean nextMicPaused = enabled ? false : micManuallyPaused;
        saveFullConfig(
            appCtx,
            assistantMasterEnabled,
            lockScreenAssistantEnabled,
            enabled,
            nextMicPaused,
            tingSoundEnabled,
            pocketDetectionEnabled,
            sensitivityBoostPercent,
            minNoiseDb,
            bubbleSilenceTimeoutMs,
            customWakeWord
        );

        String safeReason = (reason != null && !reason.trim().isEmpty()) ? reason.trim() : (enabled ? "toggle_on" : "toggle_off");

        if (!enabled) {
            // Explicit user OFF -> ON is the only retry path after a hardware init failure.
            audioRecordDisabled = false;
            try {
                appCtx.getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
                    .putBoolean(KEY_AUDIO_RECORD_DISABLED, false)
                    .putString(KEY_AUDIO_RECORD_ERROR, "")
                    .remove(KEY_AUDIO_ENGINE_ACTIVE)
                    .commit();
            } catch (Exception ignored) { }
            OfflineKwsEngine existingKws = OfflineKwsEngine.getExistingInstance();
            if (existingKws != null) existingKws.resetFailedInitialization();
            wakeListenerPaused = true;
            AiForegroundService activeSvc = activeService;
            if (activeSvc != null) {
                activeSvc.wakeCheckInProgress = false;
            }
            audioRecordHealthy = false;
            lastAudioRecordError = "";
            AdaptiveVoiceDiagnosticProbe.recordTransition(
                AdaptiveVoiceDiagnosticProbe.MODE_PAUSED,
                "Đã tắt chế độ nghe câu gọi nền (" + safeReason + "). Đọc thông báo vẫn hoạt động độc lập."
            );

            AiForegroundService svc = activeService;
            if (svc != null) {
                svc.stopWakeAudioLoopAndReleaseMic();
                boolean keepForNotifOrMedia = NotificationReaderService.isListenerConnected()
                    || NotificationReaderService.isNotificationAccessGranted(appCtx)
                    || mediaActive;
                if (keepForNotifOrMedia) {
                    if (svc.mainHandler != null) {
                        svc.mainHandler.post(() -> {
                            svc.ensureForegroundStartedSafely(false, ACTION_KEEP_NOTIF_ALIVE);
                            svc.refreshPersistentNotificationOnMain();
                        });
                    }
                } else {
                    try {
                        appCtx.stopService(new Intent(appCtx, AiForegroundService.class));
                    } catch (Exception ignored) {
                    }
                }
            }
            FloatingBubbleService.dismissSession(appCtx, 0L);
            QuickAssistantTileService.requestTileSync(appCtx);
            ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(appCtx, safeReason);
            return true;
        }

        boolean hasMic = appCtx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        if (!hasMic) {
            audioRecordHealthy = false;
            lastAudioRecordError = "Chưa cấp quyền Micro (RECORD_AUDIO).";
            AdaptiveVoiceDiagnosticProbe.recordTransition(
                AdaptiveVoiceDiagnosticProbe.MODE_PERMISSION_MISSING,
                "Không thể bật nghe câu gọi nền: thiếu quyền RECORD_AUDIO (" + safeReason + ")"
            );
            QuickAssistantTileService.requestTileSync(appCtx);
            ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(appCtx, safeReason);
            return false;
        }

        boolean startedOk = true;
        AiForegroundService svc = activeService;
        if (svc != null) {
            if (svc.mainHandler != null) {
                // Android 14+ only permits microphone-FGS promotion while the app is
                // visible (or when an already-active microphone FGS is being retained).
                // A Quick Settings tile click from the background must bring MainActivity
                // forward; reporting success here would leave the assistant silently on
                // MEDIA_PLAYBACK and prevent the tile from opening the app for promotion.
                boolean canPromoteMicNow = Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                    || ViLuongBridgePlugin.isAppInForeground()
                    || svc.micFgsActive;
                if (!canPromoteMicNow) {
                    startedOk = false;
                    lastAudioRecordError = "Cần mở ứng dụng để Android cấp quyền chạy dịch vụ Microphone nền. Hãy mở Vĩ Lương rồi bật lại Trợ lý chạy nền.";
                    AdaptiveVoiceDiagnosticProbe.recordTransition(
                        AdaptiveVoiceDiagnosticProbe.MODE_ERROR,
                        lastAudioRecordError
                    );
                } else {
                    svc.mainHandler.post(() -> {
                        svc.ensureForegroundStartedSafely(false, null);
                        svc.syncProximitySensorRegistrationOnMain();
                        if (isWakeWordListeningActive()) {
                            svc.startLowPowerNoiseGateLoop();
                        }
                        svc.refreshPersistentNotificationOnMain();
                    });
                }
            } else {
                startedOk = false;
                lastAudioRecordError = "Dịch vụ trợ lý chưa sẵn sàng để khởi động microphone. Hãy mở lại ứng dụng.";
            }
        } else {
            try {
                Intent serviceIntent = new Intent(appCtx, AiForegroundService.class);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    appCtx.startForegroundService(serviceIntent);
                } else {
                    appCtx.startService(serviceIntent);
                }
            } catch (Exception e) {
                startedOk = false;
                lastAudioRecordError = "Hệ thống Android hạn chế khởi chạy mic nền khi app đang đóng: " + e.getMessage();
                AdaptiveVoiceDiagnosticProbe.recordTransition(
                    AdaptiveVoiceDiagnosticProbe.MODE_ERROR,
                    lastAudioRecordError
                );
            }
        }

        QuickAssistantTileService.requestTileSync(appCtx);
        ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(appCtx, safeReason);
        return startedOk;
    }

    public static void reconcileBackgroundService(Context context, String reason) {
        if (context == null) return;
        Context app = context.getApplicationContext();
        loadConfig(app);
        boolean assistantOn = isBackgroundAssistantToggleActive();
        boolean readerEnabled = NotificationReaderService.isReaderEnabled(app);
        boolean readerReady = readerEnabled && (NotificationReaderService.isListenerConnected()
            || NotificationReaderService.isNotificationAccessGranted(app));
        boolean keepForMedia = mediaActive;
        AiForegroundService service = activeService;
        if (!assistantOn && !readerEnabled && !keepForMedia) {
            try {
                app.stopService(new Intent(app, AiForegroundService.class));
            } catch (Exception ignored) { }
        } else if (service != null && service.mainHandler != null) {
            service.mainHandler.post(() -> {
                if (!assistantOn) service.stopWakeAudioLoopAndReleaseMic();
                service.ensureForegroundStartedSafely(false, assistantOn ? null : ACTION_KEEP_NOTIF_ALIVE);
                service.syncProximitySensorRegistrationOnMain();
                if (assistantOn && isWakeWordListeningActive()
                    && (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                        || service.micFgsActive || ViLuongBridgePlugin.isAppInForeground())) {
                    service.startLowPowerNoiseGateLoop();
                } else {
                    service.stopWakeAudioLoopAndReleaseMic();
                }
                service.refreshPersistentNotificationOnMain();
            });
        } else if (assistantOn || readerReady || keepForMedia) {
            try {
                Intent serviceIntent = new Intent(app, AiForegroundService.class);
                serviceIntent.setAction(assistantOn ? null : ACTION_KEEP_NOTIF_ALIVE);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) app.startForegroundService(serviceIntent);
                else app.startService(serviceIntent);
            } catch (Exception e) {
                Log.w(TAG, "reconcileBackgroundService blocked: " + e.getMessage());
            }
        }
        QuickAssistantTileService.requestTileSync(app);
        NotificationReaderTileService.requestTileSync(app);
        ViLuongBridgePlugin.emitQuickSettingsFeatureStateChanged(app, reason);
    }

    public static JSONObject getBackgroundAssistantStatusJson(Context context) {
        JSONObject obj = new JSONObject();
        if (context == null) return obj;
        Context appCtx = context.getApplicationContext();
        loadConfig(appCtx);
        boolean micGranted = appCtx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        boolean notifPerm = NotificationReaderService.isNotificationAccessGranted(appCtx);
        boolean notifConnected = NotificationReaderService.isListenerConnected();
        boolean waitingActually = isWaitingForWakeWordNow(appCtx);
        // Status polling is read-only: never instantiate Vosk/KWS from settings or diagnostics.
        OfflineKwsEngine kws = OfflineKwsEngine.getExistingInstance();
        JSONObject kwsSnapshot = kws != null ? kws.getDiagnosticsJson() : new JSONObject();

        try {
            obj.put("enabled", isBackgroundAssistantToggleActive());
            obj.put("assistantEnabled", assistantMasterEnabled);
            obj.put("wakeMicEnabled", wakeWordMasterEnabled);
            obj.put("lockScreenEnabled", lockScreenAssistantEnabled);
            obj.put("micPaused", micManuallyPaused);
            obj.put("inPocketPaused", inPocketPaused);
            obj.put("micPermissionGranted", micGranted);
            obj.put("serviceRunning", isServiceRunning());
            obj.put("micFgsActive", isMicForegroundTypeActive());
            obj.put("audioRecordHealthy", audioRecordHealthy);
            obj.put("audioRecordError", getLastAudioRecordError());
            obj.put("audioRecordReadSuccessCount", audioRecordReadSuccessCount);
            obj.put("audioRecordZeroReadCount", audioRecordZeroReadCount);
            obj.put("audioRecordReadErrorCount", audioRecordReadErrorCount);
            obj.put("audioRecordOpenCount", audioRecordOpenCount);
            obj.put("audioRecordActiveSource", audioRecordActiveSource);
            obj.put("wakeLoopMonitoring", isMonitoringAudioActive());
            obj.put("audioMonitorThreadAlive", isAudioMonitorThreadAlive());
            obj.put("offlineKwsDiagnostics", kwsSnapshot);
            obj.put("waitingForWakeWord", waitingActually);
            obj.put("activeEngineMode", micGranted ? AdaptiveVoiceDiagnosticProbe.getCurrentMode() : AdaptiveVoiceDiagnosticProbe.MODE_PERMISSION_MISSING);
            obj.put("activeEngineReason", micGranted ? AdaptiveVoiceDiagnosticProbe.getCurrentModeReason() : "Ứng dụng chưa được cấp quyền sử dụng Micro (RECORD_AUDIO).");
            obj.put("offlineKwsAvailable", kws != null && kws.isAvailable());
            obj.put("offlineKwsEngineDetail", kws != null ? kws.getEngineDetail() : "KWS chưa được khởi tạo.");
            obj.put("offlineKwsStatusReason", kws != null ? kws.getStatusReason() : "Chẩn đoán chỉ đọc trạng thái; không tự khởi tạo KWS.");
            obj.put("notificationListenerGranted", notifPerm);
            obj.put("notificationListenerConnected", notifConnected);
            obj.put("customWakeWord", customWakeWord);
            obj.put("lastWakeTriggerAtMs", lastWakeTriggerAtMs);
            obj.put("lastWakeTranscript", getLastWakeTranscript());
        } catch (Exception ignored) {
        }
        return obj;
    }

    public static boolean isServiceRunning() {
        return activeService != null;
    }

    public static boolean isMicForegroundTypeActive() {
        AiForegroundService svc = activeService;
        return svc != null && svc.micFgsActive;
    }

    public static void setWakeListenerPaused(boolean paused) {
        boolean effectivePaused = paused || !assistantMasterEnabled || !wakeWordMasterEnabled || micManuallyPaused || inPocketPaused;
        wakeListenerPaused = effectivePaused;
        AiForegroundService svc = activeService;
        if (svc != null) {
            AudioCoordinator.getInstance(svc).setWakeListenerPaused(effectivePaused);
            if (effectivePaused) {
                svc.wakeCheckInProgress = false;
                // Every command-recognition entry point (in-app mic, floating bubble,
                // or system VoiceInteraction) must take exclusive ownership of the
                // physical microphone. Do not gate release on bubble visibility:
                // in-app speech requests do not create a FloatingBubbleService session.
                // The AudioRecord worker remains the sole owner of release in its finally
                // block; this method only stops capture so SpeechRecognizer can acquire it.
                svc.stopWakeAudioLoopAndReleaseMic();
            }
        }
    }

    public static void refreshAfterPermissionGrant(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        loadConfig(appCtx);
        boolean shouldRunService = shouldRunForegroundServiceOnBoot(appCtx);
        if (!shouldRunService) {
            syncWakePauseFromSavedState();
            return;
        }
        if (appCtx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
            && !NotificationReaderService.isNotificationAccessGranted(appCtx)) {
            return;
        }
        boolean canWake = assistantMasterEnabled && wakeWordMasterEnabled && !micManuallyPaused && !inPocketPaused;
        if (!FloatingBubbleService.isSessionActive()) {
            wakeListenerPaused = !canWake;
        }
        AudioCoordinator.getInstance(appCtx).setWakeListenerPaused(wakeListenerPaused || !canWake);
        AiForegroundService svc = activeService;
        if (svc != null) {
            if (svc.mainHandler != null) {
                svc.mainHandler.post(() -> {
                    // Permission refresh can arrive while the app is backgrounded.
                    // Promote first, then verify the actual FGS type before opening mic.
                    svc.ensureForegroundStartedSafely(false, null);
                    svc.syncProximitySensorRegistrationOnMain();
                    boolean mayCaptureMic = Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE