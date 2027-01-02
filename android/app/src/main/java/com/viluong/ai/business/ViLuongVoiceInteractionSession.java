package com.viluong.ai.business;

import android.app.KeyguardManager;
import android.app.SearchManager;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.service.voice.VoiceInteractionSession;

/**
 * Routes system Digital Assistant session launches directly into MainActivity's
 * existing Liquid 3D Assistant UI (including Privacy Lock-Screen mode without bypassing PIN/biometrics).
 */
public class ViLuongVoiceInteractionSession extends VoiceInteractionSession {

    public ViLuongVoiceInteractionSession(Context context) {
        super(context);
    }

    @Override
    public void onShow(Bundle args, int showFlags) {
        super.onShow(args, showFlags);

        Context ctx = getContext();
        // VoiceInteractionSession can be recreated in a cold app process.
        // Load persisted switches before evaluating either lock-screen gate.
        AiForegroundService.loadConfig(ctx);
        if (!AiForegroundService.assistantMasterEnabled) {
            finish();
            return;
        }

        KeyguardManager km = (KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
        boolean locked = km != null && km.isKeyguardLocked();

        if (locked && !AiForegroundService.lockScreenAssistantEnabled) {
            finish();
            return;
        }

        // Launch the requested YouTube watch page using Android's privileged
        // VoiceInteractionSession path, so the user does not have to unlock first.
        if (args != null && args.getBoolean("vl_launch_youtube_media", false)) {
            String videoId = args.getString("vl_youtube_video_id", "").trim();
            String query = args.getString("vl_youtube_query", "").trim();
            try {
                Intent youtubeIntent;
                if (videoId.matches("^[A-Za-z0-9_-]{11}$")) {
                    youtubeIntent = new Intent(
                        Intent.ACTION_VIEW,
                        android.net.Uri.parse("https://www.youtube.com/watch?v=" + android.net.Uri.encode(videoId))
                    );
                } else {
                    youtubeIntent = new Intent(Intent.ACTION_SEARCH);
                    youtubeIntent.putExtra("query", query);
                }
                youtubeIntent.setPackage("com.google.android.youtube");
                youtubeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                android.content.ComponentName youtubeTarget =
                    youtubeIntent.resolveActivity(ctx.getPackageManager());
                if (youtubeTarget != null) {
                    // startVoiceActivity() adds CATEGORY_VOICE. Resolve the normal YouTube
                    // VIEW/SEARCH target first, then pin that target explicitly so the newly
                    // added voice category cannot make Android reject YouTube's normal filter.
                    youtubeIntent.setComponent(youtubeTarget);
                    startVoiceActivity(youtubeIntent);
                    android.util.Log.i("ViLuongVoiceSession",
                        "LOCK_SCREEN_YOUTUBE_LAUNCHED exactVideo=" + videoId.matches("^[A-Za-z0-9_-]{11}$")
                            + " target=" + youtubeTarget.flattenToShortString());
                } else {
                    android.util.Log.w("ViLuongVoiceSession",
                        "YouTube app activity not resolved for lock-screen playback; action="
                            + youtubeIntent.getAction());
                }
            } catch (Throwable error) {
                android.util.Log.e("ViLuongVoiceSession", "Lock-screen YouTube launch failed", error);
            }
            finish();
            return;
        }

        // A native KWS wake has already stopped the wake-word recorder, spoken
        // the greeting and started the single floating-bubble command session.
        // Re-enter through this system-owned session so Android permits the
        // lock-screen Activity launch; do not start another microphone/TTS session.
        if (args != null && args.getBoolean("vl_native_wake_session_handoff", false)) {
            long sessionId = args.getLong(MainActivity.EXTRA_WAKE_SESSION_ID, 0L);
            String remainder = args.getString(MainActivity.EXTRA_WAKE_REMAINDER, "");
            Intent wakeIntent = new Intent(ctx, MainActivity.class);
            wakeIntent.putExtra(MainActivity.EXTRA_LOCK_SCREEN_WAKE, true);
            wakeIntent.putExtra(MainActivity.EXTRA_WAKE_WORD_DETECTED, false);
            wakeIntent.putExtra(MainActivity.EXTRA_SKIP_AUTO_LISTEN, true);
            wakeIntent.putExtra(MainActivity.EXTRA_WAKE_SESSION_ID, sessionId);
            wakeIntent.putExtra(MainActivity.EXTRA_ASSISTANT_TRIGGER, "wake_word");
            if (remainder != null && !remainder.trim().isEmpty()) {
                wakeIntent.putExtra(MainActivity.EXTRA_WAKE_REMAINDER, remainder.trim());
            }
            wakeIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            MainActivity.authorizeInternalWakeIntent(wakeIntent);
            try {
                startVoiceActivity(wakeIntent);
                ViLuongBridgePlugin.emitLockScreenWakeEvent(true, false, remainder, "wake_word");
            } catch (Throwable error) {
                android.util.Log.w("ViLuongVoiceSession", "System lock-screen Activity handoff failed", error);
                FloatingBubbleService.postWakeTapNotification(
                    ctx, remainder, "Chạm để mở giao diện Trợ lý Vĩ Lương"
                );
            }
            finish();
            return;
        }

        String prefilledQuery = "";
        if (args != null) {
            String q = args.getString(SearchManager.QUERY);
            if (q == null || q.trim().isEmpty()) {
                q = args.getString(Intent.EXTRA_TEXT);
            }
            if (q == null || q.trim().isEmpty()) {
                q = args.getString("query");
            }
            if (q != null) {
                prefilledQuery = q.trim();
            }
        }

        boolean hasOverlay = FloatingBubbleService.canDrawOverlaySafely(ctx);
        AiForegroundService.setWakeListenerPaused(true);
        boolean micServiceQueued = AiForegroundService.startMicForegroundFromVoiceInteraction(
            ctx, prefilledQuery, locked, "system_assist", hasOverlay
        );
        // If Android refuses the mic foreground service, let MainActivity own the
        // fallback listen path instead of waiting for a bubble that cannot start.
        if (!micServiceQueued) hasOverlay = false;
        long sessionId = 0L;

        // When unlocked and overlay permission exists, keep the user's current app visible.
        // startWakeSession starts the overlay service asynchronously, so checking isServiceActive()
        // immediately here races onCreate/onStartCommand and can incorrectly foreground MainActivity.
        // If Android rejects the background service start, startWakeSession already posts a safe
        // tap-to-open notification instead of stealing focus from the current app.
        if (locked || !hasOverlay) {
            Intent wakeIntent = new Intent(ctx, MainActivity.class);
            wakeIntent.putExtra(MainActivity.EXTRA_LOCK_SCREEN_WAKE, true);
            wakeIntent.putExtra(MainActivity.EXTRA_WAKE_WORD_DETECTED, !hasOverlay);
            wakeIntent.putExtra(MainActivity.EXTRA_SKIP_AUTO_LISTEN, hasOverlay);
            wakeIntent.putExtra(MainActivity.EXTRA_WAKE_SESSION_ID, sessionId);
            wakeIntent.putExtra(MainActivity.EXTRA_ASSISTANT_TRIGGER, "system_assist");
            if (!prefilledQuery.isEmpty()) {
                wakeIntent.putExtra(MainActivity.EXTRA_WAKE_REMAINDER, prefilledQuery);
            }
            wakeIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            // MainActivity accepts lock-screen wake intents only when signed by
            // the native assistant entry point. Sign this VoiceInteractionSession
            // route too, otherwise the Activity opens but silently ignores the wake.
            MainActivity.authorizeInternalWakeIntent(wakeIntent);

            boolean launched = false;
            try {
                if (locked) {
                    startVoiceActivity(wakeIntent);
                } else {
                    startAssistantActivity(wakeIntent);
                }
                launched = true;
            } catch (Throwable ignored) {
                launched = false;
            }

            if (!launched) {
                try {
                    ctx.startActivity(wakeIntent);
                } catch (Exception ignored) {
                }
            }

            ViLuongBridgePlugin.emitLockScreenWakeEvent(
                locked,
                !hasOverlay,
                prefilledQuery,
                "system_assist"
            );
        }

        // Close the empty VoiceInteractionSession scrim so the bubble or MainActivity receives all touches.
        finish();
    }

    @Override
    public void onHandleAssist(AssistState state) {
        // Privacy-first: do NOT read or store third-party app screen contents or private messages.
    }
}
