package com.viluong.ai.business;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.PowerManager;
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

    public static boolean isServiceConnected() {
        return serviceConnected;
    }

    @Override
    public void onReady() {
        super.onReady();
        serviceConnected = true;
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
            // Background wake listening and lock-screen invocation are separate
            // user controls. Disabling lock-screen display must not silently stop
            // the microphone service while the user still wants wake-word listening.
            boolean assistantNeedsService = hasMic
                && AiForegroundService.isBackgroundAssistantToggleActive();
            boolean notificationReaderNeedsService = NotificationReaderService.isReaderEnabled(this)
                && NotificationReaderService.isNotificationAccessGranted(this);
            boolean shouldRun = assistantNeedsService || notificationReaderNeedsService;
            if (shouldRun) {
                Intent svc = new Intent(this, AiForegroundService.class);
                svc.setAction(AiForegroundService.ACTION_KEEP_NOTIF_ALIVE);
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

        AiForegroundService.loadConfig(context);
        AiForegroundService.startMicForegroundFromVoiceInteraction(context);
        AiForegroundService.setWakeListenerPaused(true);
        boolean hasOverlay = FloatingBubbleService.canDrawOverlaySafely(context);
        String cleanRem = remainder != null ? remainder.trim() : "";
        String cleanTrig = (triggerSource != null && !triggerSource.isEmpty()) ? triggerSource : "system_assist";
        // Always route through the existing overlay service. It owns the one
        // shared recognition session and posts a tap-to-open fallback if overlay
        // permission is unavailable or Android rejects the background service start.
        long sessionId = FloatingBubbleService.startWakeSession(
            context, cleanRem, locked, cleanTrig
        );

        // With a working overlay, never foreground MainActivity: the caller may be
        // ChatGPT, Zalo, Chrome, or any other app and must remain visible underneath.
        // If overlay permission is missing, only use the Activity fallback while
        // unlocked; never expose app content over the device's secure lock screen.
        if (!hasOverlay && !locked) {
            NativeWakeRouter.launch(
                context, cleanRem, false, cleanTrig, sessionId, true
            );
        }
        ViLuongBridgePlugin.emitLockScreenWakeEvent(
            locked,
            !hasOverlay,
            cleanRem,
            cleanTrig
        );
    }
}
