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
    private static final long AUDIO_RECOVERY_BASE_DELAY_MS = 2000L;
    private static final long AUDIO_RECOVERY_MAX_DELAY_MS = 60000L;
    private static final long AUDIO_RECOVERY_STABLE_RESET_MS = 300000L;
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
    private static volatile boolean forceNoiseGateFallbackAfterUncleanExit = false;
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
    private volatile boolean audioRecoveryRequested = false;
    private volatile boolean audioRecoveryScheduled = false;
    private volatile int audioRecoveryAttempts = 0;
    private volatile long audioRecoveryDelayMs = AUDIO_RECOVERY_BASE_DELAY_MS;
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
            // hardware still fails, recoverAudioRecordEngine() will latch it again;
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
                    // The prior process ended while capture was active. Do not turn the
                    // user's listening switch OFF. Recover once through the Java noise
                    // gate and skip native Vosk initialization for this first restart.
                    audioRecordDisabled = false;
                    forceNoiseGateFallbackAfterUncleanExit = true;
                    lastAudioRecordError = "Phát hiện phiên mic trước bị hệ thống/driver ngắt. Đang tự khôi phục bằng bộ lọc giọng nói an toàn.";
                    try {
                        prefs.edit()
                            .putBoolean(KEY_AUDIO_RECORD_DISABLED, false)
                            .putString(KEY_AUDIO_RECORD_ERROR, lastAudioRecordError)
                            .remove(KEY_AUDIO_ENGINE_ACTIVE)
                            .commit();
                    } catch (Throwable persistError) {
                        Log.w(TAG, "Could not persist guarded AudioRecord recovery state", persistError);
                    }
                    Log.w(TAG, "Unclean AudioRecord/KWS shutdown detected; restarting with the Java noise-gate fallback.");
                    AdaptiveVoiceDiagnosticProbe.recordTransition(
                        AdaptiveVoiceDiagnosticProbe.MODE_NOISE_GATE_FALLBACK,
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
            // Migrate the old permanent hardware-error latch. A recoverable recorder
            // fault must never silently rewrite the user's enabled wake-word preference.
            if (audioRecordDisabled && assistantMasterEnabled && wakeWordMasterEnabled && !micManuallyPaused) {
                audioRecordDisabled = false;
                audioRecordHealthy = false;
                forceNoiseGateFallbackAfterUncleanExit = true;
                lastAudioRecordError = "Đang tự khôi phục mic nền sau lỗi AudioRecord trước đó.";
                prefs.edit()
                    .putBoolean(KEY_AUDIO_RECORD_DISABLED, false)
                    .putString(KEY_AUDIO_RECORD_ERROR, lastAudioRecordError)
                    .remove(KEY_AUDIO_ENGINE_ACTIVE)
                    .commit();
                Log.w(TAG, "Cleared legacy AudioRecord failure latch; saved assistant listening preference remains enabled.");
            }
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

    /**
     * AudioRecord can lose its driver stream after long screen-off sessions
     * (for example ERROR_DEAD_OBJECT or a run of zero-length reads). Treat that
     * as a recoverable capture interruption: close the one recorder, back off,
     * then reopen the same single microphone engine. Never flip the user's
     * assistant switch or persist a permanent disabled latch for a transient read error.
     */
    private void recoverAudioRecordEngine(String reason) {
        lastCaptureStopReason = "audio_recovery_requested: " + (reason != null ? reason : "unknown");
        lastAudioRecordError = "AudioRecord bị gián đoạn; đang tự kết nối lại mic nền. "
            + (reason == null ? "" : reason);
        audioRecordHealthy = false;
        audioRecordDisabled = false;
        monitoringAudio = false;
        audioRecoveryRequested = isWakeWordListeningActive()
            && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;

        int attempt = Math.min(8, audioRecoveryAttempts + 1);
        audioRecoveryAttempts = attempt;
        long multiplier = 1L << Math.min(5, attempt - 1);
        audioRecoveryDelayMs = Math.min(AUDIO_RECOVERY_MAX_DELAY_MS,
            AUDIO_RECOVERY_BASE_DELAY_MS * multiplier);

        Log.w(TAG, "AUDIO_CAPTURE_RECOVERY reason=" + lastCaptureStopReason
            + " attempt=" + attempt + " retryInMs=" + audioRecoveryDelayMs
            + " micFgs=" + micFgsActive
            + " appForeground=" + ViLuongBridgePlugin.isAppInForeground());

        // The capture worker remains the sole owner of AudioRecord.release().
        // stop() is only an unblock signal for its current read().
        AudioRecord recorder = activeWakeRecorder.get();
        if (recorder != null) {
            try {
                if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop();
            } catch (Throwable stopError) {
                Log.w(TAG, "AudioRecord stop before recovery was rejected", stopError);
            }
        }
        OfflineKwsEngine kws = OfflineKwsEngine.getExistingInstance();
        if (kws != null) {
            try { kws.release(); } catch (Throwable releaseError) {
                Log.w(TAG, "Could not release offline KWS before AudioRecord recovery", releaseError);
            }
        }

        try {
            getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
                .putBoolean(KEY_AUDIO_RECORD_DISABLED, false)
                .putString(KEY_AUDIO_RECORD_ERROR, lastAudioRecordError)
                .remove(KEY_AUDIO_ENGINE_ACTIVE)
                .commit();
        } catch (Throwable persistError) {
            Log.w(TAG, "Could not persist AudioRecord recovery state", persistError);
        }

        audioRecordActiveSource = "Đang tự khôi phục";
        AdaptiveVoiceDiagnosticProbe.recordTransition(
            AdaptiveVoiceDiagnosticProbe.MODE_ERROR,
            lastAudioRecordError + " Thử lại sau " + (audioRecoveryDelayMs / 1000L) + " giây."
        );
        try {
            ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, "audiorecord_recovering");
        } catch (Throwable ignored) { }

        Thread worker = audioMonitorThread;
        if (worker != null && worker != Thread.currentThread()) worker.interrupt();
        scheduleAudioRecoveryAfterWorkerExit(audioRecoveryDelayMs);
    }

    /** Wait until the old capture worker has exited before opening the one replacement recorder. */
    private void scheduleAudioRecoveryAfterWorkerExit(long delayMs) {
        if (!audioRecoveryRequested || mainHandler == null) return;
        synchronized (this) {
            if (audioRecoveryScheduled) return;
            audioRecoveryScheduled = true;
        }
        final Runnable[] recovery = new Runnable[1];
        recovery[0] = () -> {
            if (mainHandler == null) return;
            if (monitoringAudio) {
                // Activity resume or another valid system trigger already restored the mic.
                audioRecoveryRequested = false;
                synchronized (AiForegroundService.this) { audioRecoveryScheduled = false; }
                return;
            }
            Thread worker = audioMonitorThread;
            if (worker != null && worker.isAlive()) {
                mainHandler.postDelayed(recovery[0], 500L);
                return;
            }
            synchronized (AiForegroundService.this) { audioRecoveryScheduled = false; }
            audioMonitorThread = null;
            if (!audioRecoveryRequested || activeService != AiForegroundService.this
                    || !isWakeWordListeningActive()) {
                audioRecoveryRequested = false;
                return;
            }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                audioRecoveryRequested = false;
                lastAudioRecordError = "Thiếu quyền Micro (RECORD_AUDIO); chưa thể tự khôi phục.";
                return;
            }
            // startLowPowerNoiseGateLoop keeps the Android 14+ microphone-FGS gate
            // and its single-recorder atomic ownership check.
            audioRecoveryRequested = false;
            startLowPowerNoiseGateLoop();
        };
        mainHandler.postDelayed(recovery[0], Math.max(1000L, delayMs));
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
                        || svc.micFgsActive
                        || ViLuongBridgePlugin.isAppInForeground();
                    if (isWakeWordListeningActive() && mayCaptureMic) {
                        svc.startLowPowerNoiseGateLoop();
                    } else if (isWakeWordListeningActive()) {
                        audioRecordHealthy = false;
                        lastAudioRecordError = "Đang chờ Android cấp microphone FGS sau khi cấp quyền.";
                        AdaptiveVoiceDiagnosticProbe.recordTransition(
                            AdaptiveVoiceDiagnosticProbe.MODE_ERROR,
                            lastAudioRecordError
                        );
                    }
                    svc.refreshPersistentNotificationOnMain();
                });
            }
        } else {
            try {
                Intent serviceIntent = new Intent(appCtx, AiForegroundService.class);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    appCtx.startForegroundService(serviceIntent);
                } else {
                    appCtx.startService(serviceIntent);
                }
            } catch (Exception ignored) {
            }
        }
    }

    public static void showOverlayBubble(Context context) {
        if (context == null) return;
        loadConfig(context);
        KeyguardManager km = (KeyguardManager) context.getSystemService(KEYGUARD_SERVICE);
        boolean locked = km != null && km.isKeyguardLocked();
        if (locked && (!assistantMasterEnabled || !lockScreenAssistantEnabled)) {
            return;
        }
        FloatingBubbleService.startWakeSession(context, "", locked, "manual_bubble");
    }

    public static void hideOverlayBubble(Context context) {
        FloatingBubbleService.dismissSession(context, 0L);
        syncWakePauseFromSavedState();
    }

    public static boolean isOverlayBubbleVisible() {
        return FloatingBubbleService.isOverlayVisible();
    }

    public static void updateMediaSessionState(
        Context context,
        String title,
        String artist,
        boolean playing,
        long positionMs,
        long durationMs
    ) {
        boolean active = title != null && !title.trim().isEmpty();
        updateMediaSessionState(context, active, playing, false, title, artist, positionMs, durationMs, true, true);
    }

    public static void updateMediaSessionState(
        Context context,
        boolean active,
        boolean playing,
        boolean video,
        String title,
        String artist,
        long positionMs,
        long durationMs
    ) {
        updateMediaSessionState(context, active, playing, video, title, artist, positionMs, durationMs, true, true);
    }

    public static void updateMediaSessionState(
        Context context,
        boolean active,
        boolean playing,
        boolean video,
        String title,
        String artist,
        long positionMs,
        long durationMs,
        boolean hasNext,
        boolean hasPrevious
    ) {
        updateMediaSessionState(context, active, playing, false, video, title, artist, positionMs, durationMs, hasNext, hasPrevious);
    }

    public static void updateMediaSessionState(
        Context context,
        boolean active,
        boolean playing,
        boolean buffering,
        boolean video,
        String title,
        String artist,
        long positionMs,
        long durationMs,
        boolean hasNext,
        boolean hasPrevious
    ) {
        updateMediaSessionState(context, active, playing, buffering, video, title, artist,
            positionMs, durationMs, hasNext, hasPrevious, "");
    }

    public static void updateMediaSessionState(
        Context context,
        boolean active,
        boolean playing,
        boolean buffering,
        boolean video,
        String title,
        String artist,
        long positionMs,
        long durationMs,
        boolean hasNext,
        boolean hasPrevious,
        String artworkUrl
    ) {
        mediaActive = active && title != null && !title.trim().isEmpty();
        mediaPlaying = mediaActive && playing;
        mediaBuffering = mediaActive && buffering;
        mediaVideo = mediaActive && video;
        mediaBrowser = false;
        mediaTitle = mediaActive ? title.trim() : "";
        mediaArtist = artist == null ? "" : artist.trim();
        String safeArtworkUrl = artworkUrl == null ? "" : artworkUrl.trim();
        mediaArtworkUrl = mediaActive
            && (safeArtworkUrl.startsWith("https://") || safeArtworkUrl.startsWith("http://"))
            ? safeArtworkUrl : "";
        mediaPositionMs = Math.max(0L, positionMs);
        mediaDurationMs = Math.max(0L, durationMs);
        mediaHasNext = hasNext;
        mediaHasPrevious = hasPrevious;
        videoPipEligible = false;
        AiForegroundService svc = activeService;
        if (!mediaActive) {
            if (svc != null && svc.mainHandler != null) svc.mainHandler.post(svc::clearMediaSessionOnMain);
            else if (context != null) {
                try {
                    NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null) nm.cancel(MEDIA_NOTIF_ID);
                } catch (Exception ignored) { }
            }
            return;
        }
        if (svc != null && svc.mainHandler != null) {
            svc.mainHandler.post(svc::syncMediaSessionOnMain);
            return;
        }
        if (context != null) {
            try {
                Intent intent = new Intent(context.getApplicationContext(), AiForegroundService.class);
                intent.setAction(ACTION_KEEP_NOTIF_ALIVE);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.getApplicationContext().startForegroundService(intent);
                else context.getApplicationContext().startService(intent);
            } catch (Throwable error) {
                Log.e(TAG, "Could not start media-session foreground owner", error);
            }
        }
    }

    /** True only while an in-app video is actively playing and may enter system PiP. */
    public static void setVideoPictureInPictureEligible(boolean eligible) {
        videoPipEligible = eligible;
    }

    public static boolean shouldAutoEnterVideoPictureInPicture() {
        return mediaActive && mediaPlaying && mediaVideo && videoPipEligible;
    }

    /**
     * Publishes media owned by the embedded browser. The browser WebView remains the
     * decoder; this service owns only Android's transport controls and notification.
     */
    public static void updateBrowserMediaSessionState(
        Context context, boolean active, boolean playing, boolean buffering,
        boolean video, String title, String artist, long positionMs, long durationMs
    ) {
        updateBrowserMediaSessionState(context, active, playing, buffering, video, title, artist,
            positionMs, durationMs, "");
    }

    public static void updateBrowserMediaSessionState(
        Context context, boolean active, boolean playing, boolean buffering,
        boolean video, String title, String artist, long positionMs, long durationMs,
        String artworkUrl
    ) {
        updateBrowserMediaSessionState(context, active, playing, buffering, video, title, artist,
            positionMs, durationMs, false, false, artworkUrl);
    }

    public static void updateBrowserMediaSessionState(
        Context context, boolean active, boolean playing, boolean buffering,
        boolean video, String title, String artist, long positionMs, long durationMs,
        boolean hasNext, boolean hasPrevious
    ) {
        updateBrowserMediaSessionState(context, active, playing, buffering, video, title, artist,
            positionMs, durationMs, hasNext, hasPrevious, "");
    }

    public static void updateBrowserMediaSessionState(
        Context context, boolean active, boolean playing, boolean buffering,
        boolean video, String title, String artist, long positionMs, long durationMs,
        boolean hasNext, boolean hasPrevious, String artworkUrl
    ) {
        updateMediaSessionState(context, active, playing, buffering, video, title, artist,
            positionMs, durationMs, hasNext, hasPrevious, artworkUrl);
        mediaBrowser = active;
    }

    /** Channel snapshot attached to transport actions so JS never guesses ownership. */
    public static String getMediaSessionChannel() {
        if (mediaBrowser) return "browser";
        return mediaVideo ? "video" : "music";
    }

    public static void clearMediaSessionState() {
        clearMediaSessionState(activeService);
    }

    public static void clearMediaSessionState(Context context) {
        mediaActive = false;
        mediaPlaying = false;
        mediaBuffering = false;
        mediaVideo = false;
        mediaBrowser = false;
        videoPipEligible = false;
        mediaTitle = "";
        mediaArtist = "";
        mediaArtworkUrl = "";
        mediaPositionMs = 0L;
        mediaDurationMs = 0L;
        mediaHasNext = false;
        mediaHasPrevious = false;
        AiForegroundService svc = activeService;
        if (svc != null && svc.mainHandler != null) {
            svc.mainHandler.post(svc::clearMediaSessionOnMain);
        } else if (context != null) {
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.cancel(MEDIA_NOTIF_ID);
            } catch (Exception ignored) {
            }
        }
    }

    public static boolean isExactWakeWord(String transcript) {
        if (transcript == null) return false;
        String norm = transcript
            .toLowerCase(Locale.ROOT)
            .replaceAll("[,.!?;:]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
        if (norm.isEmpty()) return false;

        String noAccent = stripAccentsLower(transcript)
            .replaceAll("[,.!?;:]+", " ")
            .replaceAll("\\s+", " ")
            .trim();

        String customNoAccent = stripAccentsLower(customWakeWord != null ? customWakeWord : "")
            .replaceAll("[,.!?;:]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
        if (customNoAccent.length() >= 2
            && (noAccent.equals(customNoAccent) || noAccent.startsWith(customNoAccent + " "))) {
            return true;
        }

        return norm.equals("ok trợ lý")
            || norm.startsWith("ok trợ lý ")
            || noAccent.equals("ok tro ly")
            || noAccent.startsWith("ok tro ly ")
            || noAccent.equals("o ke tro ly")
            || noAccent.startsWith("o ke tro ly ")
            || noAccent.equals("o ky tro ly")
            || noAccent.startsWith("o ky tro ly ")
            || noAccent.equals("oke tro ly")
            || noAccent.startsWith("oke tro ly ")
            || noAccent.equals("okay tro ly")
            || noAccent.startsWith("okay tro ly ")
            || noAccent.equals("okie tro ly")
            || noAccent.startsWith("okie tro ly ")
            // Vosk's Vietnamese small model sometimes decodes the spoken "OK"
            // as "kê" and drops the final "lý". Accept this short, uncommon
            // two-token wake alias only at the beginning of a final transcript.
            || noAccent.equals("ke tro")
            || noAccent.startsWith("ke tro ")
            || norm.equals("hey vĩ lương")
            || norm.startsWith("hey vĩ lương ")
            || norm.equals("hây vĩ lương")
            || norm.startsWith("hây vĩ lương ")
            || noAccent.equals("hey vi luong")
            || noAccent.startsWith("hey vi luong ")
            || noAccent.equals("hay vi luong")
            || noAccent.startsWith("hay vi luong ")
            || noAccent.equals("ay vi luong")
            || noAccent.startsWith("ay vi luong ")
            ;
    }

    public static String extractAfterWakeWord(String transcript) {
        if (transcript == null) return "";
        String trimmed = transcript.trim();
        if (trimmed.isEmpty()) return "";
        String customNoAccent = stripAccentsLower(customWakeWord != null ? customWakeWord : "")
            .replaceAll("[,.!?;:]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
        if (customNoAccent.length() >= 2) {
            String[] customTokens = customNoAccent.split(" ");
            String[] rawTokens = trimmed.split("\\s+");
            if (rawTokens.length >= customTokens.length) {
                StringBuilder head = new StringBuilder();
                for (int i = 0; i < customTokens.length; i++) {
                    if (i > 0) head.append(' ');
                    head.append(rawTokens[i]);
                }
                String headNorm = stripAccentsLower(head.toString())
                    .replaceAll("[,.!?;:]+", " ")
                    .replaceAll("\\s+", " ")
                    .trim();
                if (headNorm.equals(customNoAccent)) {
                    StringBuilder rest = new StringBuilder();
                    for (int i = customTokens.length; i < rawTokens.length; i++) {
                        if (rest.length() > 0) rest.append(' ');
                        rest.append(rawTokens[i]);
                    }
                    return sanitizeWakeRemainder(rest.toString());
                }
            }
        }
        String withoutWake = trimmed
            .replaceFirst("(?i)^\\s*(?:(?:ok|okay|okie|oke|o\\s*kê|ô\\s*kê|o\\s*ky)\\s+(?:trợ\\s+lý|tro\\s+ly)|(?:kê\\s+trợ(?:\\s+lý)?|ke\\s+tro(?:\\s+ly)?)|(?:hey|hây|hay|ây)\\s+(?:vĩ\\s+lương|vi\\s+luong))(?:[,\\.\\s!?;:]+|$)", "")
            .trim();
        return withoutWake.equals(trimmed) ? trimmed : sanitizeWakeRemainder(withoutWake);
    }

    /** Strip a standalone polite filler after the wake word without touching a real command. */
    private static String sanitizeWakeRemainder(String remainder) {
        if (remainder == null || remainder.trim().isEmpty()) return "";
        String clean = remainder.trim()
            .replaceFirst("(?iu)^(?:(?:ơi|oi|à|a|ạ|dạ|da|vâng|vang)[,\\.\\s!?;:]+)+", "")
            .trim();
        String normalized = stripAccentsLower(clean)
            .replaceAll("[,.!?;:]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
        if (normalized.matches("^(?:oi|a|ah|da|vang)$")) return "";
        return clean;
    }

    public static boolean isEndConversationCommand(String transcript) {
        if (transcript == null) return false;
        String clean = stripAccentsLower(transcript)
            .replaceAll("[,.!?;:]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
        if (clean.isEmpty()) return false;
        return clean.equals("ket thuc")
            || clean.equals("ket thuc cuoc tro chuyen")
            || clean.equals("dong")
            || clean.equals("dong tro ly")
            || clean.equals("dong bong bong")
            || clean.equals("tat")
            || clean.equals("tat tro ly")
            || clean.equals("tam biet")
            || clean.equals("huy")
            || clean.equals("thoi")
            || clean.equals("xong roi")
            || clean.equals("ngung")
            || clean.equals("dung lai")
            || clean.startsWith("ket thuc ")
            || clean.startsWith("tat tro ly ")
            || clean.startsWith("dong tro ly ");
    }

    private static String stripAccentsLower(String input) {
        String normalized = Normalizer.normalize(input, Normalizer.Form.NFD);
        return normalized
            .replaceAll("[\\p{InCombiningDiacriticalMarks}]", "")
            .replace('đ', 'd')
            .replace('Đ', 'D')
            .toLowerCase(Locale.ROOT)
            .trim();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeService = this;
        loadConfig(this);
        // Keep onCreate limited to lightweight service bookkeeping. AudioCoordinator/TTS,
        // sensors and microphone capture are activated only after foreground promotion.
        mainHandler = new Handler(Looper.getMainLooper());
        try {
            createNotificationChannel();
        } catch (Exception ignored) {
        }
        // WakeLock and sensor work are deferred until onStartCommand promotes
        // this service and the persisted feature switches have been loaded.
        if (mediaActive) {
            syncMediaSessionOnMain();
        }
    }

    private void syncProximitySensorRegistrationOnMain() {
        try {
            if (sensorManager == null) {
                sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
                if (sensorManager != null) {
                    proximitySensor = sensorManager.getDefaultSensor(Sensor.TYPE_PROXIMITY);
                }
            }
            if (sensorManager == null || proximitySensor == null) {
                inPocketPaused = false;
                proximityListenerRegistered = false;
                return;
            }
            boolean shouldListen = pocketDetectionEnabled && assistantMasterEnabled;
            if (shouldListen && !proximityListenerRegistered) {
                sensorManager.registerListener(this, proximitySensor, SensorManager.SENSOR_DELAY_NORMAL);
                proximityListenerRegistered = true;
            } else if (!shouldListen && proximityListenerRegistered) {
                sensorManager.unregisterListener(this);
                proximityListenerRegistered = false;
                inPocketPaused = false;
                micWasEnabledBeforePocket = false;
                ViLuongBridgePlugin.emitPocketStateChanged(false, false);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event == null || event.sensor == null || event.sensor.getType() != Sensor.TYPE_PROXIMITY) {
            return;
        }
        if (!pocketDetectionEnabled || !assistantMasterEnabled) {
            return;
        }
        float distance = (event.values != null && event.values.length > 0) ? event.values[0] : 5.0f;
        float threshold = Math.min(event.sensor.getMaximumRange(), 3.0f);
        if (threshold <= 0f) threshold = 1.0f;
        boolean nearPocket = distance < threshold;
        if (nearPocket && !inPocketPaused) {
            micWasEnabledBeforePocket = assistantMasterEnabled && wakeWordMasterEnabled && !micManuallyPaused;
            inPocketPaused = true;
            wakeCheckInProgress = false;
            syncWakePauseFromSavedState();
            ViLuongBridgePlugin.emitPocketStateChanged(true, true);
        } else if (!nearPocket && inPocketPaused) {
            inPocketPaused = false;
            boolean shouldRestore = micWasEnabledBeforePocket && assistantMasterEnabled && wakeWordMasterEnabled && !micManuallyPaused;
            micWasEnabledBeforePocket = false;
            syncWakePauseFromSavedState();
            if (shouldRestore) {
                startLowPowerNoiseGateLoop();
            }
            ViLuongBridgePlugin.emitPocketStateChanged(true, false);
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
        // Not used
    }

    private Notification buildPersistentNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
            this,
            100,
            openIntent,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                : PendingIntent.FLAG_UPDATE_CURRENT
        );

        Intent wakeIntent = new Intent(this, AiForegroundService.class);
        wakeIntent.setAction(ACTION_SHOW_BUBBLE);
        PendingIntent wakePi = PendingIntent.getService(
            this,
            101,
            wakeIntent,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                : PendingIntent.FLAG_UPDATE_CURRENT
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        String subtitle;
        if (inPocketPaused) {
            subtitle = "Đang tạm nghỉ mic trong túi (Vẫn đọc thông báo quan trọng)";
        } else if (isWakeWordListeningActive()) {
            subtitle = "Đang chờ \"" + customWakeWord + "\" (Lọc ồn " + minNoiseDb + "dB)";
        } else {
            subtitle = "Đang chạy nền đọc thông báo (Mic trợ lý đang tắt)";
        }

        builder
            .setContentTitle("VĨ LƯƠNG AI BUSINESS")
            .setContentText(subtitle)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentIntent(openPi)
            .setOngoing(true)
            .addAction(new Notification.Action.Builder(
                null,
                "Gọi trợ lý",
                wakePi
            ).build());

        return builder.build();
    }

    private void refreshPersistentNotificationOnMain() {
        if (!foregroundStarted) return;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(1001, buildPersistentNotification());
            }
        } catch (Exception ignored) {
        }
    }

    // Browser media is controlled natively: the app's web layer may be asleep in the background.
    private static void dispatchTransport(String action, long positionMs) {
        if (mediaBrowser) {
            if (!GeckoViewEngine.handleMediaSessionAction(action, positionMs)) {
                EmbeddedBrowserManager.getInstance().handleMediaSessionAction(action, positionMs);
            }
        } else if ("seek".equals(action)) {
            ViLuongBridgePlugin.emitMediaSessionAction(action, positionMs);
        } else {
            ViLuongBridgePlugin.emitMediaSessionAction(action);
        }
    }

    private synchronized void syncMediaSessionOnMain() {
        if (!mediaActive) {
            clearMediaSessionOnMain();
            return;
        }
        try {
            if (mediaSession == null) {
                mediaSession = new MediaSession(getApplicationContext(), "ViLuongBusinessMedia");
                mediaSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
                mediaSession.setCallback(new MediaSession.Callback() {
                    @Override public void onPlay() { dispatchTransport("play", 0L); }
                    @Override public void onPause() { dispatchTransport("pause", 0L); }
                    @Override public void onSkipToNext() { ViLuongBridgePlugin.emitMediaSessionAction("next"); }
                    @Override public void onSkipToPrevious() { ViLuongBridgePlugin.emitMediaSessionAction("prev"); }
                    @Override public void onStop() { ViLuongBridgePlugin.emitMediaSessionAction("close"); }
                    @Override public void onSeekTo(long position) { dispatchTransport("seek", position); }
                }, mainHandler);
            }
            MediaMetadata.Builder metadataBuilder = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, mediaTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, mediaArtist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "Vĩ Lương BUSINESS")
                .putLong(MediaMetadata.METADATA_KEY_DURATION, mediaDurationMs);
            // Android System UI reads album-art metadata from the MediaSession for
            // embedded/YouTube playback, just as Media3 does for direct native tracks.
            if (!mediaArtworkUrl.isEmpty()) {
                metadataBuilder
                    .putString(MediaMetadata.METADATA_KEY_ALBUM_ART_URI, mediaArtworkUrl)
                    .putString(MediaMetadata.METADATA_KEY_ART_URI, mediaArtworkUrl);
            }
            mediaSession.setMetadata(metadataBuilder.build());
            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                | PlaybackState.ACTION_SEEK_TO;
            if (mediaHasNext) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
            if (mediaHasPrevious) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
            int state = mediaBuffering ? PlaybackState.STATE_BUFFERING
                : mediaPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(state, mediaPositionMs, 1.0f)
                .build());
            mediaSession.setActive(true);
            Intent openIntent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent openPi = PendingIntent.getActivity(this, 1002, openIntent,
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT);
            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, MEDIA_CHANNEL_ID)
                : new Notification.Builder(this);
            builder.setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(mediaTitle)
                .setContentText(mediaArtist.isEmpty() ? "Vĩ Lương BUSINESS" : mediaArtist)
                .setContentIntent(openPi)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setOnlyAlertOnce(true)
                .setOngoing(mediaPlaying)
                .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, "Trước",
                    mediaActionPendingIntent(ACTION_MEDIA_PREV, 1003)).build())
                .addAction(new Notification.Action.Builder(
                    mediaPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                    mediaPlaying ? "Tạm dừng" : "Phát",
                    mediaActionPendingIntent(ACTION_MEDIA_PLAY_PAUSE, 1004)).build())
                .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, "Tiếp",
                    mediaActionPendingIntent(ACTION_MEDIA_NEXT, 1005)).build())
                .setStyle(new Notification.MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2));
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(MEDIA_NOTIF_ID, builder.build());
        } catch (Throwable error) {
            Log.e(TAG, "MediaSession publish failed", error);
        }
    }

    private PendingIntent mediaActionPendingIntent(String action, int requestCode) {
        Intent intent = new Intent(this, AiForegroundService.class).setAction(action);
        return PendingIntent.getService(this, requestCode, intent,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private synchronized void clearMediaSessionOnMain() {
        try {
            if (mediaSession != null) {
                mediaSession.setActive(false);
                mediaSession.release();
                mediaSession = null;
            }
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(MEDIA_NOTIF_ID);
            }
        } catch (Exception ignored) {
        }
    }

    /**
     * Clear only stale "waiting for microphone FGS" diagnostics after Android has
     * actually promoted this service with the microphone type. Do not clear recorder
     * or Vosk failures; those have their own explicit recovery path.
     */
    private void clearMicFgsWaitingErrorAfterPromotion() {
        lastMicFgsFailureAtMs = 0L;
        String error = lastAudioRecordError == null ? "" : lastAudioRecordError;
        if (error.contains("foregroundServiceType microphone")
                || error.contains("chờ quyền microphone FGS")
                || error.contains("cấp microphone FGS")) {
            lastAudioRecordError = "";
        }
    }

    private synchronized void ensureForegroundStartedSafely(boolean fromBoot, String action) {
        ensureForegroundStartedSafely(fromBoot, action, false);
    }

    /**
     * Android may recreate a START_STICKY foreground service with a null Intent.
     * That is a system-initiated restart, which is a permitted microphone-FGS
     * start path. Treating it like an ordinary app background start silently
     * downgraded the service to mediaPlayback and left wake-word capture stopped.
     */
    private synchronized void ensureForegroundStartedSafely(
        boolean fromBoot,
        String action,
        boolean systemStickyRestart
    ) {
        boolean hasMic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        boolean inForeground = ViLuongBridgePlugin.isAppInForeground();
        long nowMs = System.currentTimeMillis();
        boolean inMicCooldown = lastMicFgsFailureAtMs > 0L && (nowMs - lastMicFgsFailureAtMs) < MIC_FGS_RETRY_COOLDOWN_MS;

        boolean startedByVoiceInteraction = ACTION_START_MIC_FROM_VOICE_INTERACTION.equals(action);
        // An explicit Android assistant invocation is a foreground voice-interaction
        // session, not continuous wake-word listening. It may use the existing single
        // microphone engine even when background wake-word listening is disabled.
        // Still honor the master assistant switch, manual mic pause and pocket pause.
        boolean wakeEligible = hasMic
            && assistantMasterEnabled
            && !micManuallyPaused
            && !inPocketPaused
            && (wakeWordMasterEnabled || startedByVoiceInteraction);
        boolean wantMicFgs = wakeEligible && !inMicCooldown && (
            micFgsActive
                || startedByVoiceInteraction
                || systemStickyRestart
                || (!fromBoot
                    && (inForeground
                        || (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                            && !ACTION_KEEP_NOTIF_ALIVE.equals(action))))
        );

        if (foregroundStarted && micFgsActive == wantMicFgs && ACTION_KEEP_NOTIF_ALIVE.equals(action)) {
            return;
        }

        Notification notification = buildPersistentNotification();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                int fgsType = wantMicFgs
                    ? (ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK | ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
                    : ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                startForeground(1001, notification, fgsType);
                foregroundStarted = true;
                micFgsActive = wantMicFgs;
                if (wantMicFgs) clearMicFgsWaitingErrorAfterPromotion();
            } else {
                startForeground(1001, notification);
                foregroundStarted = true;
                micFgsActive = wantMicFgs;
                if (wantMicFgs) clearMicFgsWaitingErrorAfterPromotion();
            }
        } catch (Exception e) {
            Log.w(TAG, "Primary startForeground failed (" + e.getMessage() + "), retrying mediaPlayback type");
            if (wantMicFgs) {
                lastMicFgsFailureAtMs = System.currentTimeMillis();
                lastAudioRecordError = "Không thể giữ FGS Microphone: " + e.getMessage();
                AdaptiveVoiceDiagnosticProbe.recordTransition(
                    AdaptiveVoiceDiagnosticProbe.MODE_ERROR,
                    lastAudioRecordError
                );
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(1001, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(1001, notification);
                }
                foregroundStarted = true;
                micFgsActive = false;
            } catch (Throwable fallbackError) {
                foregroundStarted = false;
                micFgsActive = false;
                Log.e(TAG, "Both microphone and mediaPlayback foreground promotion failed; service will stop instead of entering a sticky crash loop.", fallbackError);
            }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            activeService = this;
            loadConfig(this);
            boolean fromBoot = intent != null && intent.getBooleanExtra(EXTRA_FROM_BOOT, false);
            String action = intent != null ? intent.getAction() : null;

            boolean systemStickyRestart = intent == null;
            if (systemStickyRestart) {
                Log.i(TAG, "SYSTEM_STICKY_RESTART: restoring the previously enabled microphone foreground-service type.");
            }
            ensureForegroundStartedSafely(fromBoot, action, systemStickyRestart);
            if (!foregroundStarted) {
                Log.e(TAG, "Foreground promotion failed; stopping this startId to prevent Android's foreground-service timeout crash.");
                try { stopForeground(true); } catch (Throwable ignored) { }
                stopSelf(startId);
                return START_NOT_STICKY;
            }
            ensureKeepAliveWakeLockHeld();
            if (ACTION_START_MIC_FROM_VOICE_INTERACTION.equals(action)
                    && intent != null
                    && intent.getBooleanExtra(EXTRA_VOICE_WAKE_START_BUBBLE, false)) {
                // This call now runs only after ensureForegroundStartedSafely promoted this
                // service, so Android no longer sees it as an unqualified background service start.
                setWakeListenerPaused(true);
                boolean lockedForWake = intent.getBooleanExtra(EXTRA_VOICE_WAKE_LOCKED, false);
                String remainderForWake = intent.getStringExtra(EXTRA_VOICE_WAKE_REMAINDER);
                String triggerForWake = intent.getStringExtra(EXTRA_VOICE_WAKE_TRIGGER);
                String safeRemainder = remainderForWake == null ? "" : remainderForWake;
                if (micFgsActive) {
                    // Match the native wake-word greeting, then hand the single microphone
                    // owner to the floating bubble only after TTS completes.
                    AudioCoordinator.getInstance(this).enqueueAssistantSpeech(
                        "Trợ lý AI Vĩ Lương Business xin nghe",
                        true,
                        () -> {
                            long bubbleSessionId = FloatingBubbleService.startWakeSession(
                                AiForegroundService.this,
                                safeRemainder,
                                lockedForWake,
                                triggerForWake == null ? "system_assist" : triggerForWake
                            );
                            Log.i(TAG, "VOICE_INTERACTION_BUBBLE_QUEUED_AFTER_GREETING session="
                                + bubbleSessionId + " locked=" + lockedForWake);
                        }
                    );
                } else {
                    // Do not let a bubble create a second mic owner when Android only
                    // granted the mediaPlayback fallback. Keep a visible, honest tap path.
                    FloatingBubbleService.postWakeTapNotification(
                        this,
                        safeRemainder,
                        "Chưa bật được micro nền. Chạm để mở Trợ lý Vĩ Lương."
                    );
                    Log.e(TAG, "VOICE_INTERACTION_BUBBLE_DEFERRED: microphone foreground type is unavailable.");
                }
            }
            if (isBackgroundAssistantToggleActive()
                    && isWakeWordListeningActive()
                    && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                    && !micFgsActive
                    && !ViLuongBridgePlugin.isAppInForeground()) {
                Log.w(TAG, "BACKGROUND_MIC_NOT_ACTIVE: Android did not grant microphone foreground-service type while app is background; notification listener remains independent");
                AdaptiveVoiceDiagnosticProbe.recordTransition(
                    AdaptiveVoiceDiagnosticProbe.MODE_ERROR,
                    "Không thể khôi phục nghe câu gọi khi ứng dụng đang nền: thiếu trạng thái foregroundServiceType microphone. Mở ứng dụng để khởi động lại quyền nghe nền."
                );
            }
            syncProximitySensorRegistrationOnMain();

            if (ACTION_SHOW_BUBBLE.equals(action)) {
                boolean locked = isDeviceLocked();
                if (!locked || (assistantMasterEnabled && lockScreenAssistantEnabled)) {
                    FloatingBubbleService.startWakeSession(this, "", locked, "notification_action");
                }
            } else if (ACTION_HIDE_BUBBLE.equals(action)) {
                FloatingBubbleService.dismissSession(this, 0L);
            } else if (ACTION_MEDIA_PREV.equals(action)) {
                ViLuongBridgePlugin.emitMediaSessionAction("prev");
            } else if (ACTION_MEDIA_PLAY_PAUSE.equals(action)) {
                dispatchTransport(mediaPlaying ? "pause" : "play", 0L);
            } else if (ACTION_MEDIA_NEXT.equals(action)) {
                ViLuongBridgePlugin.emitMediaSessionAction("next");
            } else if (ACTION_MEDIA_CLOSE.equals(action)) {
                // Clear the authoritative native snapshot as well as the UI session.
                // Otherwise START_STICKY could recreate a stale media card after service restart.
                ViLuongBridgePlugin.emitMediaSessionAction("close");
                mediaActive = false;
                mediaPlaying = false;
                mediaBuffering = false;
                mediaTitle = "";
                mediaArtist = "";
                mediaPositionMs = 0L;
                mediaDurationMs = 0L;
                clearMediaSessionOnMain();
            } else {
                syncWakePauseFromSavedState();
            }

            NotificationReaderService.ensureRebindIfPermitted(this);
            scheduleNotificationListenerKeepAlive();
            // onStartCommand has already attempted foreground promotion above.
            // On Android 14+, do not start AudioRecord unless microphone FGS was
            // actually granted (boot starts may only receive mediaPlayback).
            boolean mayCaptureMic = Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                || micFgsActive
                || ViLuongBridgePlugin.isAppInForeground();
            if (isWakeWordListeningActive() && mayCaptureMic) {
                startLowPowerNoiseGateLoop();
            } else if (isWakeWordListeningActive()) {
                audioRecordHealthy = false;
                lastAudioRecordError = "Service đang chờ quyền microphone FGS; chưa mở AudioRecord.";
                AdaptiveVoiceDiagnosticProbe.recordTransition(
                    AdaptiveVoiceDiagnosticProbe.MODE_ERROR,
                    lastAudioRecordError
                );
                Log.w(TAG, "WAKE_CAPTURE_DEFERRED: foreground service is running without microphone type.");
            }
            refreshPersistentNotificationOnMain();
        } catch (Throwable e) {
            Log.e(TAG, "onStartCommand aborted safely", e);
            if (!foregroundStarted) {
                try { stopForeground(true); } catch (Throwable ignored) { }
                stopSelf(startId);
                return START_NOT_STICKY;
            }
        }
        return START_STICKY;
    }

    private void ensureKeepAliveWakeLockHeld() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ViLuongAI::KeepAliveWakeLock");
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(12 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {
        }
    }

    private void scheduleNotificationListenerKeepAlive() {
        if (notifKeepAliveScheduled || mainHandler == null) return;
        notifKeepAliveScheduled = true;
        Runnable keepAliveTick = new Runnable() {
            @Override
            public void run() {
                if (activeService == null) {
                    notifKeepAliveScheduled = false;
                    return;
                }
                ensureKeepAliveWakeLockHeld();
                NotificationReaderService.ensureRebindIfPermitted(AiForegroundService.this);
                if (mainHandler != null) {
                    mainHandler.postDelayed(this, 30000L);
                }
            }
        };
        mainHandler.postDelayed(keepAliveTick, 30000L);
    }

    private boolean isDeviceLocked() {
        try {
            KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
            return km != null && km.isKeyguardLocked();
        } catch (Exception ignored) {
            return false;
        }
    }

    /** Prefer the Android speech-recognition capture path, then fall back safely for vendor ROMs. */
    private AudioRecord createStartedWakeRecorder(int rate, int minBufferBytes) {
        // VOICE_RECOGNITION is the capture source intended for speech input and may
        // provide the device's speech-oriented processing. Some HONOR/EMUI builds
        // reject it for third-party apps, so retain MIC and UNPROCESSED fallbacks.
        int[] sources = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
            ? new int[]{MediaRecorder.AudioSource.VOICE_RECOGNITION, MediaRecorder.AudioSource.MIC, MediaRecorder.AudioSource.UNPROCESSED}
            : new int[]{MediaRecorder.AudioSource.VOICE_RECOGNITION, MediaRecorder.AudioSource.MIC};
        StringBuilder failures = new StringBuilder();
        for (int source : sources) {
            AudioRecord candidate = null;
            try {
                candidate = new AudioRecord(source, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(minBufferBytes * 2, 8192));
                if (candidate.getState() != AudioRecord.STATE_INITIALIZED) {
                    failures.append("source=").append(source).append(" state=").append(candidate.getState()).append("; ");
                } else {
                    candidate.startRecording();
                    if (candidate.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                        lastAudioRecordError = "";
                        audioRecordOpenCount++;
                        audioRecordActiveSource = source == MediaRecorder.AudioSource.MIC
                            ? "MIC"
                            : source == MediaRecorder.AudioSource.VOICE_RECOGNITION
                                ? "VOICE_RECOGNITION"
                                : source == MediaRecorder.AudioSource.UNPROCESSED ? "UNPROCESSED" : String.valueOf(source);
                        Log.i(TAG, "AUDIO_RECORD_OPEN_OK source=" + audioRecordActiveSource
                            + " sampleRate=" + rate + " minBufferBytes=" + minBufferBytes
                            + " bufferBytes=" + Math.max(minBufferBytes * 2, 8192));
                        return candidate;
                    }
                    failures.append("source=").append(source).append(" không vào RECORDING; ");
                }
            } catch (Throwable t) {
                failures.append("source=").append(source).append(" ").append(t.getClass().getSimpleName()).append(": ").append(t.getMessage()).append("; ");
            }
            Log.w(TAG, "AUDIO_RECORD_SOURCE_REJECTED source=" + source);
            if (candidate != null) {
                try { candidate.stop(); } catch (Exception ignored) {}
                try { candidate.release(); } catch (Exception ignored) {}
            }
        }
        Log.e(TAG, "AUDIO_RECORD_OPEN_FAILED " + failures);
        throw new IllegalStateException("Không khởi tạo được AudioRecord với VOICE_RECOGNITION/MIC/UNPROCESSED. " + failures);
    }


    private String describeWakeCaptureStopReason(boolean locked, AudioCoordinator coordinator) {
        if (!isWakeWordListeningActive()) return "assistant_disabled_or_mic_paused";
        if (locked && !lockScreenAssistantEnabled) return "lock_screen_assistant_disabled";
        if (wakeCheckInProgress) return "speech_recognition_window_requested";
        if (FloatingBubbleService.isSessionActive()) return "floating_bubble_session_active";
        if (coordinator != null && coordinator.shouldSuppressWakeAudio()) return "audio_coordinator_suppression_or_tts";
        return "capture_yield_requested";
    }

    private synchronized void startLowPowerNoiseGateLoop() {
        // Atomic check+claim prevents concurrent config, resume and tile callbacks
        // from opening more than one AudioRecord capture worker.
        if (monitoringAudio || (audioMonitorThread != null && audioMonitorThread.isAlive())
                || audioRecordDisabled || !isWakeWordListeningActive()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                && !micFgsActive
                && !ViLuongBridgePlugin.isAppInForeground()) {
            audioRecordHealthy = false;
            lastAudioRecordError = "Android chưa cấp foreground service loại microphone khi ứng dụng ở nền. Hãy gọi trợ lý qua VoiceInteractionService hoặc mở ứng dụng để khởi động mic hợp lệ.";
            AdaptiveVoiceDiagnosticProbe.recordTransition(AdaptiveVoiceDiagnosticProbe.MODE_ERROR, lastAudioRecordError);
            Log.w(TAG, "BACKGROUND_AUDIO_RECORD_BLOCKED: microphone FGS is not active; refusing illegal background mic capture.");
            ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, "background_mic_fgs_not_active");
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            audioRecordHealthy = false;
            lastAudioRecordError = "Chưa cấp quyền Micro (RECORD_AUDIO).";
            AdaptiveVoiceDiagnosticProbe.recordTransition(
                AdaptiveVoiceDiagnosticProbe.MODE_PERMISSION_MISSING,
                lastAudioRecordError
            );
            ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, "mic_permission_missing");
            return;
        }
        monitoringAudio = true;
        lastCaptureStopReason = "capture_worker_started";
        Log.i(TAG, "AUDIO_CAPTURE_WORKER_START micFgs=" + micFgsActive
            + " appForeground=" + ViLuongBridgePlugin.isAppInForeground()
            + " locked=" + isDeviceLocked() + " sdk=" + Build.VERSION.SDK_INT);
        audioMonitorThread = new Thread(() -> {
            try {
            // Persist before calling AudioRecord/JNI. If a vendor driver or Vosk
            // crashes the process instead of throwing, the next launch will not retry.
            markAudioEngineActiveForCrashGuard();
            int sampleRate = 16000;
            int minBuf = AudioRecord.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );
            if (minBuf <= 0) {
                recoverAudioRecordEngine("AudioRecord.getMinBufferSize trả về " + minBuf + ".");
                return;
            }

            // Vosk/JNI model extraction and loading are intentionally deferred until
            // AudioRecord has opened and entered RECORDING successfully. This avoids
            // loading a large native model during service/activity startup on fragile ROMs.
            OfflineKwsEngine kwsEngine = OfflineKwsEngine.getInstance();
            boolean kwsReady = false;
            boolean kwsInitAttempted = forceNoiseGateFallbackAfterUncleanExit;
            if (kwsInitAttempted) {
                forceNoiseGateFallbackAfterUncleanExit = false;
                AdaptiveVoiceDiagnosticProbe.recordTransition(
                    AdaptiveVoiceDiagnosticProbe.MODE_NOISE_GATE_FALLBACK,
                    "Phiên AudioRecord trước bị ngắt bất thường; lần khởi động này bỏ qua Vosk/JNI và dùng Pre-VAD Noise Gate."
                );
            }
            AudioCoordinator coordinator = AudioCoordinator.getInstance(this);
            double ambientNoiseFloorDb = 28.0;

            while (monitoringAudio && !Thread.currentThread().isInterrupted()) {
                boolean locked = isDeviceLocked();
                boolean shouldYieldMic = !isWakeWordListeningActive()
                    || (locked && !lockScreenAssistantEnabled)
                    || wakeCheckInProgress
                    || FloatingBubbleService.isSessionActive()
                    || coordinator.shouldSuppressWakeAudio();

                if (shouldYieldMic) {
                    lastCaptureStopReason = describeWakeCaptureStopReason(locked, coordinator);
                    if (!isWakeWordListeningActive()) {
                        break;
                    }
                    try {
                        Thread.sleep(260);
                    } catch (InterruptedException ignored) {
                        break;
                    }
                    continue;
                }

                AudioRecord recorder = null;
                long captureSessionId = captureSessionSequence.incrementAndGet();
                String captureStopReason = "capture_cycle_finished";
                boolean triggeredVoiceGate = false;
                String kwsMatchedTranscript = "";
                String kwsMatchedRemainder = "";
                try {
                    recorder = createStartedWakeRecorder(sampleRate, minBuf);
                    activeWakeRecorder.set(recorder);
                    Log.i(TAG, "AUDIO_CAPTURE_SESSION_OPEN id=" + captureSessionId
                        + " source=" + audioRecordActiveSource + " micFgs=" + micFgsActive
                        + " appForeground=" + ViLuongBridgePlugin.isAppInForeground()
                        + " locked=" + isDeviceLocked() + " thread=" + Thread.currentThread().getName());

                    audioRecordHealthy = true;
                    lastAudioRecordError = "";
                    final long captureHealthySinceMs = System.currentTimeMillis();
                    coordinator.setWakeAudioRecordActive(true);
                    ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, "wake_loop_recording");

                    if (!kwsInitAttempted) {
                        kwsInitAttempted = true;
                        try {
                            AdaptiveVoiceDiagnosticProbe.DspProbeResult dspProbe =
                                AdaptiveVoiceDiagnosticProbe.probeDspCapability(this);
                            kwsReady = kwsEngine.ensureInitialized(this, customWakeWord);
                            if (dspProbe.dspHotwordUsableByThisApp && kwsReady) {
                                AdaptiveVoiceDiagnosticProbe.recordTransition(
                                    AdaptiveVoiceDiagnosticProbe.MODE_SOFTWARE_KWS,
                                    "SoundTrigger hiện diện nhưng ưu tiên KWS an toàn (" + kwsEngine.getStatusReason() + ")"
                                );
                            } else if (kwsReady) {
                                AdaptiveVoiceDiagnosticProbe.recordTransition(
                                    AdaptiveVoiceDiagnosticProbe.MODE_SOFTWARE_KWS,
                                    dspProbe.detailReason + " → " + kwsEngine.getStatusReason()
                                );
                            } else {
                                AdaptiveVoiceDiagnosticProbe.recordTransition(
                                    AdaptiveVoiceDiagnosticProbe.MODE_NOISE_GATE_FALLBACK,
                                    "KWS offline chưa khả dụng (" + kwsEngine.getStatusReason() + ") → chuyển sang Pre-VAD Noise Gate."
                                );
                            }
                        } catch (Throwable kwsError) {
                            kwsReady = false;
                            try { kwsEngine.release(); } catch (Throwable ignored) { }
                            AdaptiveVoiceDiagnosticProbe.recordTransition(
                                AdaptiveVoiceDiagnosticProbe.MODE_NOISE_GATE_FALLBACK,
                                "KWS/JNI không an toàn trên thiết bị này; dùng Pre-VAD Noise Gate: "
                                    + (kwsError.getMessage() != null ? kwsError.getMessage() : kwsError.getClass().getSimpleName())
                            );
                            Log.w(TAG, "Offline KWS disabled; retaining the existing AudioRecord noise-gate fallback.", kwsError);
                        }
                    }
                    if (kwsReady) kwsEngine.reset();

                    short[] buf = new short[1600];
                    int hotFrames = 0;
                    int zeroReadStreak = 0;
                    boolean musicGated = false;

                    while (monitoringAudio && !Thread.currentThread().isInterrupted()) {
                        boolean currentLocked = isDeviceLocked();
                        if (!isWakeWordListeningActive()
                            || (currentLocked && !lockScreenAssistantEnabled)
                            || wakeCheckInProgress
                            || FloatingBubbleService.isSessionActive()
                            || coordinator.shouldSuppressWakeAudio()) {
                            captureStopReason = describeWakeCaptureStopReason(currentLocked, coordinator);
                            break;
                        }
                        int read = recorder.read(buf, 0, buf.length);
                        if (read > 0) {
                            zeroReadStreak = 0;
                            audioRecordReadSuccessCount++;
                            if (audioRecoveryAttempts > 0
                                    && System.currentTimeMillis() - captureHealthySinceMs >= AUDIO_RECOVERY_STABLE_RESET_MS) {
                                audioRecoveryAttempts = 0;
                                audioRecoveryDelayMs = AUDIO_RECOVERY_BASE_DELAY_MS;
                                lastAudioRecordError = "";
                                Log.i(TAG, "AUDIO_CAPTURE_RECOVERY_STABLE: recorder remained healthy; retry backoff reset.");
                            }
                            // Speaker music is picked up by the mic: ignore audio while any media plays.
                            android.media.AudioManager am = (android.media.AudioManager) getSystemService(Context.AUDIO_SERVICE);
                            if (am != null && am.isMusicActive()) {
                                if (!musicGated && kwsReady) kwsEngine.reset();
                                musicGated = true;
                                hotFrames = 0;
                                continue;
                            }
                            musicGated = false;
                            double sumSq = 0;
                            for (int i = 0; i < read; i++) {
                                sumSq += buf[i] * buf[i];
                            }
                            double rms = Math.sqrt(sumSq / read);
                            double db = rms > 1 ? 20.0 * Math.log10(rms) : 0;
                            double effectiveThreshold = Math.max(26.0, minNoiseDb - (sensitivityBoostPercent * 0.45));
                            double speechGateDb = Math.min(72.0, Math.max(effectiveThreshold, ambientNoiseFloorDb + 8.0));
                            long nowMs = System.currentTimeMillis();

                            if (db >= speechGateDb) {
                                hotFrames++;
                                if (kwsReady) {
                                    if (hotFrames == 3) {
                                        ViLuongBridgePlugin.emitAmbientDbLevel(db, currentLocked);
                                    }
                                } else if (hotFrames >= 8) {
                                    ViLuongBridgePlugin.emitAmbientDbLevel(db, currentLocked);
                                    triggeredVoiceGate = true;
                                    break;
                                }
                            } else {
                                hotFrames = 0;
                                if (db > 10.0) {
                                    ambientNoiseFloorDb = Math.max(18.0, Math.min(54.0, (ambientNoiseFloorDb * 0.96) + (db * 0.04)));
                                }
                            }

                            // Feed every captured PCM frame to Vosk. Do not gate KWS behind
                            // an RMS/noise threshold: quiet wake words were being discarded.
                            if (kwsReady) {
                                // Boost speech up to 2x; do not amplify near-silence/noise.
                                int peak = 1;
                                for (int i = 0; i < read; i++) peak = Math.max(peak, Math.abs((int) buf[i]));
                                float gain = peak < 1500 ? 1f : Math.max(1f, Math.min(2f, 24000f / peak));
                                for (int i = 0; i < read; i++) buf[i] = (short) (buf[i] * gain);
                                OfflineKwsEngine.KwsMatchResult kwsRes = kwsEngine.feedAudio(buf, read, customWakeWord);
                                if (kwsRes.matched) {
                                    kwsMatchedTranscript = kwsRes.transcript;
                                    kwsMatchedRemainder = kwsRes.remainder;
                                    lastWakeTriggerAtMs = nowMs;
                                    lastWakeTranscript = kwsMatchedTranscript;
                                    triggeredVoiceGate = true;
                                    break;
                                }
                                if (!kwsEngine.isAvailable()) {
                                    // Stop using the failed native recognizer immediately.
                                    // The same open AudioRecord now continues with the
                                    // existing Pre-VAD noise gate; no Vosk retry loop.
                                    kwsReady = false;
                                    AdaptiveVoiceDiagnosticProbe.recordTransition(
                                        AdaptiveVoiceDiagnosticProbe.MODE_NOISE_GATE_FALLBACK,
                                        kwsEngine.getStatusReason()
                                    );
                                    Log.w(TAG, "Offline KWS disabled after runtime failure; continuing with noise gate.");
                                }
                            }
                        } else if (read == 0) {
                            audioRecordZeroReadCount++;
                            zeroReadStreak++;
                            if (zeroReadStreak >= 50) {
                                recoverAudioRecordEngine("AudioRecord liên tục trả về 0 trong khoảng 1 giây.");
                                break;
                            }
                            try { Thread.sleep(20); } catch (InterruptedException interrupted) { break; }
                        } else if (read < 0) {
                            audioRecordReadErrorCount++;
                            recoverAudioRecordEngine("Lỗi đọc luồng AudioRecord (code=" + read + ").");
                            break;
                        }
                    }
                } catch (Throwable ex) {
                    if (monitoringAudio && !Thread.currentThread().isInterrupted()) {
                        recoverAudioRecordEngine("AudioRecord/KWS gặp lỗi khi khởi tạo hoặc đọc: "
                            + (ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName()));
                        Log.e(TAG, "AudioRecord runtime failure; scheduling guarded recovery.", ex);
                    } else {
                        Log.i(TAG, "Audio capture stopped by lifecycle/user request; not classified as hardware failure.");
                    }
                } finally {
                    if (recorder != null && activeWakeRecorder.compareAndSet(recorder, null)) {
                        Log.i(TAG, "AUDIO_CAPTURE_SESSION_CLOSE id=" + captureSessionId
                            + " reason=" + captureStopReason + " recordingState=" + recorder.getRecordingState()
                            + " monitoring=" + monitoringAudio + " interrupted=" + Thread.currentThread().isInterrupted()
                            + " micFgs=" + micFgsActive + " appForeground=" + ViLuongBridgePlugin.isAppInForeground());
                        releaseAudioRecordSafely(recorder);
                    }
                    coordinator.setWakeAudioRecordActive(false);
                }

                if (triggeredVoiceGate && monitoringAudio && isWakeWordListeningActive()) {
                    if (!kwsMatchedTranscript.isEmpty()) {
                        wakeCheckInProgress = false;
                        onNativeWakeWordConfirmed(kwsMatchedRemainder);
                    } else {
                        runWakeWordRecognitionWindow();
                        while (monitoringAudio && wakeCheckInProgress) {
                            try {
                                Thread.sleep(120);
                            } catch (InterruptedException ignored) {
                                break;
                            }
                        }
                    }
                }
            }
            monitoringAudio = false;
            audioRecordHealthy = false;
            if (!isBackgroundAssistantToggleActive()) {
                AdaptiveVoiceDiagnosticProbe.recordTransition(
                    AdaptiveVoiceDiagnosticProbe.MODE_PAUSED,
                    "Vòng lặp mic nền đã dừng và giải phóng AudioRecord."
                );
            }
            QuickAssistantTileService.requestTileSync(this);
            ViLuongBridgePlugin.emitAssistantBackgroundStateChanged(this, audioRecordDisabled ? "audiorecord_disabled" : "wake_loop_stopped");
            } catch (Throwable fatal) {
                if (monitoringAudio && !Thread.currentThread().isInterrupted()) {
                    recoverAudioRecordEngine("Không thể khởi tạo voice engine: "
                        + (fatal.getMessage() != null ? fatal.getMessage() : fatal.getClass().getSimpleName()));
                    Log.e(TAG, "Voice/KWS initialization failed; scheduling guarded microphone recovery.", fatal);
                } else {
                    Log.i(TAG, "Voice engine worker stopped during lifecycle cleanup.", fatal);
                }
                // Do not instantiate AudioCoordinator/KWS from the failure handler.
                try { QuickAssistantTileService.requestTileSync(this); } catch (Throwable ignored) {}
            } finally {
                monitoringAudio = false;
                if (audioRecordDisabled) audioRecordHealthy = false;
                // This executes on a normal stop/failure path. A process-level native
                // crash skips finally and deliberately leaves the marker for next boot.
                clearAudioEngineActiveCrashGuard();
            }
        }, "ViLuongAdaptiveWakeKws");
        audioMonitorThread.setDaemon(true);
        try {
            audioMonitorThread.start();
        } catch (Throwable startError) {
            monitoringAudio = false;
            audioMonitorThread = null;
            recoverAudioRecordEngine("Không thể tạo worker AudioRecord/KWS: "
                + (startError.getMessage() != null ? startError.getMessage() : startError.getClass().getSimpleName()));
        }
    }

    private void runWakeWordRecognitionWindow() {
        AudioCoordinator coordinator = AudioCoordinator.getInstance(this);
        boolean locked = isDeviceLocked();
        if (wakeCheckInProgress
            || !isWakeWordListeningActive()
            || (locked && !lockScreenAssistantEnabled)
            || FloatingBubbleService.isSessionActive()
            || coordinator.shouldSuppressWakeAudio()) {
            return;
        }
        wakeCheckInProgress = true;

        try {
            coordinator.startWakeRecognitionWindow(6500L, new AudioCoordinator.WakeWordCallback() {
                @Override
                public void onWakeConfirmed(String transcript, String remainder) {
                    wakeCheckInProgress = false;
                    onNativeWakeWordConfirmed(remainder);
                }

                @Override
                public void onFinishedWithoutWake() {
                    wakeCheckInProgress = false;
                }
            });
        } catch (Throwable ignored) {
            wakeCheckInProgress = false;
        }
    }

    @SuppressLint("InvalidWakeLockTag")
    @SuppressWarnings("deprecation")
    private void onNativeWakeWordConfirmed(String remainder) {
        if (!assistantMasterEnabled || !wakeWordMasterEnabled || micManuallyPaused || inPocketPaused) return;
        boolean locked = isDeviceLocked();
        if (locked && !lockScreenAssistantEnabled) return;
        final String cleanRem = remainder != null ? remainder.trim() : "";

        // Acknowledge every genuine wake phrase before reopening the microphone.
        // The native queue callback prevents the assistant from listening over its own acknowledgement.
        wakeListenerPaused = true;
        AudioCoordinator.getInstance(this).enqueueAssistantSpeech("Trợ lý AI Vĩ Lương Business xin nghe", true, () -> {
            if (!locked && ViLuongBridgePlugin.isAppInForeground() && ViLuongBridgePlugin.isWebViewBridgeAlive()) {
                if (!cleanRem.isEmpty() && isEndConversationCommand(cleanRem)) {
                    syncWakePauseFromSavedState();
                    return;
                }

                // When the app is already open, the old fast path sent the transcript
                // directly to React with sessionId=0. The assistant could answer, but
                // there was no native bubble session to show LISTENING/THINKING/SPEAKING.
                // Create the native overlay session first so the same single recognizer
                // and command event update the visible bubble as they do on the lock screen.
                boolean canShowBubble = FloatingBubbleService.canDrawOverlaySafely(
                    AiForegroundService.this
                );
                if (canShowBubble) {
                    long bubbleSessionId = FloatingBubbleService.startWakeSession(
                        AiForegroundService.this,
                        cleanRem,
                        false,
                        "wake_word"
                    );
                    Log.i(TAG, "FOREGROUND_WAKE_BUBBLE_QUEUED session=" + bubbleSessionId
                        + " hasCommand=" + !cleanRem.isEmpty());
                    if (cleanRem.isEmpty()) {
                        // FloatingBubbleService owns the command microphone for this wake.
                        // React only selects the Assistant tab; it must not start another mic.
                        setWakeListenerPaused(true);
                        ViLuongBridgePlugin.emitLockScreenWakeEvent(false, true, "", "wake_word");
                    }
                    return;
                }

                // Without overlay permission, preserve the existing in-app fallback.
                // Do not attach a fake bubble session ID: React owns the fallback mic.
                if (!cleanRem.isEmpty()) {
                    syncWakePauseFromSavedState();
                    ViLuongBridgePlugin.emitNativeVoiceCommand(0L, cleanRem, false, "wake_word");
                    return;
                }
                setWakeListenerPaused(true);
                ViLuongBridgePlugin.emitLockScreenWakeEvent(false, true, "", "wake_word");
                if (mainHandler != null) {
                    mainHandler.postDelayed(() -> {
                        AudioCoordinator coord = AudioCoordinator.getInstance(AiForegroundService.this);
                        if (wakeListenerPaused && !coord.isCommandMicBusy() && !FloatingBubbleService.isSessionActive()) {
                            syncWakePauseFromSavedState();
                        }
                    }, 2500L);
                }
                return;
            }

            wakeListenerPaused = true;
            if (locked) {
                try {
                    PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                    if (pm != null && !pm.isInteractive()) {
                        PowerManager.WakeLock screenWake = pm.newWakeLock(
                            PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                            "ViLuongAI::LockScreenWake"
                        );
                        screenWake.acquire(4500L);
                    }
                } catch (Exception ignored) { }
            }

            boolean hasOverlay = FloatingBubbleService.canDrawOverlaySafely(AiForegroundService.this);
            long sessionId = FloatingBubbleService.startWakeSession(AiForegroundService.this, cleanRem, locked, "wake_word");
            if (locked) {
                // A background Service cannot reliably launch an Activity over
                // keyguard on modern Android. Hand the launch to the selected
                // VoiceInteractionService, which uses startVoiceActivity() under
                // Android's system-owned voice-session privileges.
                boolean handedToSystemSession =
                    ViLuongVoiceInteractionService.showLockScreenWakeSession(cleanRem, sessionId);
                if (!handedToSystemSession) {
                    launchAssistantActivityForWake(true, cleanRem, sessionId, hasOverlay);
                }
            } else if (!hasOverlay) {
                launchAssistantActivityForWake(false, cleanRem, sessionId, false);
            }
        });
    }

    private void launchAssistantActivityForWake(
        boolean locked,
        String remainder,
        long sessionId,
        boolean skipAutoListen
    ) {
        try {
            Intent wakeIntent = new Intent(this, MainActivity.class);
            wakeIntent.putExtra(MainActivity.EXTRA_LOCK_SCREEN_WAKE, true);
            wakeIntent.putExtra(MainActivity.EXTRA_WAKE_WORD_DETECTED, !skipAutoListen);
            wakeIntent.putExtra(MainActivity.EXTRA_SKIP_AUTO_LISTEN, skipAutoListen);
            wakeIntent.putExtra(MainActivity.EXTRA_WAKE_SESSION_ID, sessionId);
            if (remainder != null && !remainder.isEmpty()) {
                wakeIntent.putExtra(MainActivity.EXTRA_WAKE_REMAINDER, remainder);
            }
            wakeIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            MainActivity.authorizeInternalWakeIntent(wakeIntent);
            startActivity(wakeIntent);
        } catch (Exception e) {
            Log.w(TAG, "MainActivity launch blocked in background: " + e.getMessage());
            FloatingBubbleService.postWakeTapNotification(
                this,
                remainder,
                "Chạm để mở giao diện Trợ lý Vĩ Lương"
            );
        }
        ViLuongBridgePlugin.emitLockScreenWakeEvent(locked, !skipAutoListen, remainder, "wake_word");
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Trợ lý Vĩ Lương 24/7",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Duy trì nghe câu đánh thức OK Trợ lý và kết nối đọc thông báo.");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            NotificationChannel mediaChannel = new NotificationChannel(
                MEDIA_CHANNEL_ID, "Điều khiển phát media", NotificationManager.IMPORTANCE_LOW);
            mediaChannel.setDescription("Điều khiển nhạc và video đang phát của Vĩ Lương BUSINESS.");
            mediaChannel.setShowBadge(false);
            manager.createNotificationChannel(mediaChannel);
            }
        }
    }

    @Override
    public void onDestroy() {
        activeService = null;
        foregroundStarted = false;
        micFgsActive = false;
        notifKeepAliveScheduled = false;
        stopWakeAudioLoopAndReleaseMic();
        inPocketPaused = false;
        micWasEnabledBeforePocket = false;
        if (sensorManager != null && proximityListenerRegistered) {
            try {
                sensorManager.unregisterListener(this);
            } catch (Exception ignored) {
            }
            proximityListenerRegistered = false;
        }
        clearMediaSessionOnMain();
        if (audioMonitorThread != null) {
            audioMonitorThread.interrupt();
            audioMonitorThread = null;
        }
        if (mainHandler != null) {
            mainHandler.removeCallbacksAndMessages(null);
        }
        setWakeListenerPaused(true);
        FloatingBubbleService.dismissSession(this, 0L);
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {
            }
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
                }