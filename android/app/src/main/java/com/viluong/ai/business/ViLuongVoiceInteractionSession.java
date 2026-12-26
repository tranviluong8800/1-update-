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
        KeyguardManager km = (KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
        boolean locked = km != null && km.isKeyguardLocked();

        if (locked && !AiForegroundService.lockScreenAssistantEnabled) {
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

        AiForegroundService.loadConfig(ctx);
        AiForegroundService.startMicForegroundFromVoiceInteraction(ctx);
        AiForegroundService.setWakeListenerPaused(true);
        boolean hasOverlay = FloatingBubbleService.canDrawOverlaySafely(ctx);
        long sessionId = hasOverlay
            ? FloatingBubbleService.startWakeSession(ctx, prefilledQuery, locked, "system_assist")
            : 0L;

        // When unlocked and overlay permission exists, keep the user's current app visible.
        // startWakeSession starts the overlay service asynchronously, so checking isServiceActive()
        // immediately here races onCreate/onStartCommand and can incorrectly foreground MainActivity.
        // If Android rejects the background service start, startWakeSession already posts a safe
        // tap-to-open notification instead of stealing focus from the current app.
        if (locked || !hasOverlay) {
            NativeWakeRouter.launch(
                ctx,
                prefilledQuery,
                locked,
                "system_assist",
                sessionId,
                !hasOverlay
            );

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
