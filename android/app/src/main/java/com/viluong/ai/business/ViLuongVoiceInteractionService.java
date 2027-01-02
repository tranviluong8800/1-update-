package com.viluong.ai.business;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.PowerManager;
import android.os.Bundle;
import android.service.voice.VoiceInteractionService;
import android.util.Log;

/**
 * Android Default Digital Assistant Service for VĨ LƯƠNG Ai BUSINESS.
 *
 * Runs in the main application process so it cleanly shares AudioCoordinator,
 * AiForegroundService, and NotificationReaderService without duplicating
 * SpeechRecognizer, TextToSpeech, or AudioRecord instances.
 */
public class ViLuongVoiceInteractionService extends VoiceInteractionService {
    private static final String TAG = "ViLuongVoiceInteract";
    private static volatile boolean serviceConnected = false;
    private static volatile ViLuongVoiceInteractionService activeInstance;

    /**
     * Route a lock-screen wake from the background microphone worker through
     * Android's active VoiceInteractionSession. This avoids a blocked
     * background startActivity() while preserving the existing bubble session
     * and single microphone owner.
     */
    public static boolean showLockScreenWakeSession(
        String remainder,
        long sessionId
    ) {
        ViLuongVoiceInteractionService service = activeInstance;
        if (service == null || !serviceConnected) return false;
        try {
            Bundle args = new Bundle();
            args.putBoolean("vl_native_wake_session_handoff", true);
            args.putLong(MainActivity.EXTRA_WAKE_SESSION_ID, sessionId);
            args.putString(MainActivity.EXTRA_ASSISTANT_TRIGGER, "wake_word");
            args.putString(MainActivity.EXTRA_WAKE_REMAINDER, remainder == null ? "" : remainder.trim());
            service.showSession(args, 0);
            Log.i(TAG, "LOCK_SCREEN_WAKE_SESSION_REQUESTED session=" + sessionId);
            return true;
        } catch (Throwable error) {
            Log.w(TAG, "Could not request system lock-screen voice session", error);
            return false;
        }
    }

    /**
     * Launch an exact YouTube watch target through Android's system-owned voice session.
     * This is the lock-screen-safe route; a normal background startActivity is blocked by keyguard.
     */
    public static boolean showLockScreenYouTubeMedia(String videoId, String query) {
        ViLuongVoiceInteractionService service = activeInstance;
        if (service == null || !serviceConnected) return false;
        try {
            Bundle args = new Bundle();
            args.putBoolean("vl_launch_youtube_media", true);
            args.putString("vl_youtube_video_id", videoId == null ? "" : videoId.trim());
            args.putString("vl_youtube_query", query == null ? "" : query.trim());
            service.showSession(args, 0);
            Log.i(TAG, "LOCK_SCREEN_YOUTUBE_SESSION_REQUESTED hasVideoId="
                + (videoId != null && !videoId.trim().isEmpty()));
            return true;
        } catch (Throwable error) {
            Log.w(TAG, "Could not request lock-screen YouTube voice session", error);
            return false;
        }
    }

    public static boolean isServiceConnected() {
        return serviceConnected;
    }

    @Override
    public void onReady() {
        super.onReady();
        serviceConnected = true;
        activeInstance = this;
        Log.i(TAG, "VoiceInteractionService ready as Android Digital Assistant");

        // Keep existing NotificationListenerService bound cleanly without touching mic or TTS queues.
        try {
            NotificationReaderService.ensureRebindIfPermitted(this);
        } catch (Exception ignored) {
        }

        // Reuse the existing single AiForegroundService ONLY when config says background should run;
        // NEVER start a duplicate SpeechRecognizer or AudioRecord loop here.
        try {
            AiForegroundService.loadConfig(this);
            boolean hasMic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            // Keep the wake microphone independent from the lock-screen bubble preference.
            boolean assistantNeedsService = hasMic
                && AiForegroundService.isBackgroundAssistantToggleActive();
            boolean notificationReaderNeedsService = NotificationReaderService.isReaderEnabled(this)
                && NotificationReaderService.isNotificationAccessGranted(this);
            boolean shouldRun = assistantNeedsService || notificationReaderNeedsService;
            if (shouldRun) {
                Intent svc = new Intent(this, AiForegroundService.class);
                if (assistantNeedsService) {
                    // onReady() is invoked by Android for the currently selected VoiceInteractionService.
                    // Use this system-authorized path only when the assistant mic is enabled, so
                    // Android 14+ can grant the microphone FGS while-in-use exemption.
                    svc.setAction(AiForegroundService.ACTION_START_MIC_FROM_VOICE_INTERACTION);
                    svc.putExtra("vl_voice_wake_start_bubble", false);
                } else {
                    // Notification reading remains independent and must never start the mic.
                    svc.setAction(AiForegroundService.ACTION_KEEP_NOTIF_ALIVE);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(svc);
                } else {
                    startService(svc);
                }
            }
        } catch (Throwable error) {
            Log.w(TAG, "Deferred background-service reconciliation skipped safely", error);
        }
    }

    @Override
    public void onShutdown() {
        serviceConnected = false;
        if (activeInstance == this) activeInstance = null;
        super.onShutdown();
    }

    @Override
    public void onLaunchVoiceAssistFromKeyguard() {
        super.onLaunchVoiceAssistFromKeyguard();
        launchAssistantUi(this, "keyguard_assist", "");
    }

    @SuppressLint("InvalidWakeLockTag")
    @SuppressWarnings("deprecation")
    public static void launchAssistantUi(Context context, String triggerSource, String remainder) {
        if (context == null) return;
        // Load persisted switches before evaluating a cold-start keyguard launch.
        // Static defaults are not authoritative after Android recreates this process.
        AiForegroundService.loadConfig(context);
        if (!AiForegroundService.assistantMasterEnabled) {
            return;
        }
        KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        boolean locked = km != null && km.isKeyguardLocked();

        if (locked && !AiForegroundService.lockScreenAssistantEnabled) {
            return;
        }

        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                PowerManager.WakeLock screenWake = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                    "ViLuongAI::AssistKeyguardWake"
                );
                screenWake.acquire(4500L);
            }
        } catch (Exception ignored) {
        }

        boolean hasOverlay = FloatingBubbleService.canDrawOverlaySafely(context);
        String cleanRem = remainder != null ? remainder.trim() : "";
        String cleanTrig = (triggerSource != null && !triggerSource.isEmpty()) ? triggerSource : "system_assist";
        AiForegroundService.setWakeListenerPaused(true);
        boolean micServiceQueued = AiForegroundService.startMicForegroundFromVoiceInteraction(
            context, cleanRem, locked, cleanTrig, hasOverlay
        );
        if (!micServiceQueued) hasOverlay = false;
        long sessionId = 0L;

        Intent wakeIntent = new Intent(context, MainActivity.class);
        wakeIntent.putExtra(MainActivity.EXTRA_LOCK_SCREEN_WAKE, true);
        wakeIntent.putExtra(MainActivity.EXTRA_WAKE_WORD_DETECTED, !hasOverlay);
        wakeIntent.putExtra(MainActivity.EXTRA_SKIP_AUTO_LISTEN, hasOverlay);
        wakeIntent.putExtra(MainActivity.EXTRA_WAKE_SESSION_ID, sessionId);
        wakeIntent.putExtra(MainActivity.EXTRA_ASSISTANT_TRIGGER, cleanTrig);
        if (!cleanRem.isEmpty()) {
            wakeIntent.putExtra(MainActivity.EXTRA_WAKE_REMAINDER, cleanRem);
        }
        wakeIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );

        try {
            MainActivity.authorizeInternalWakeIntent(wakeIntent);
            context.startActivity(wakeIntent);
        } catch (Exception ignored) {
        }
        ViLuongBridgePlugin.emitLockScreenWakeEvent(
            locked,
            !hasOverlay,
            cleanRem,
            cleanTrig
        );
    }
}
