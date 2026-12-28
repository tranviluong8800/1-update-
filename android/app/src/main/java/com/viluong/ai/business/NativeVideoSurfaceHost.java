package com.viluong.ai.business;

import android.app.Activity;
import android.content.ComponentName;
import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.core.content.ContextCompat;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import com.google.common.util.concurrent.ListenableFuture;

/**
 * Hosts only the Media3 video surface over the existing React video viewport.
 * The React/WebView UI remains the owner of all playback controls. The shared
 * ExoPlayer and MediaSession remain owned by NativeMusicPlaybackService.
 */
@UnstableApi
final class NativeVideoSurfaceHost {
    private static final String TAG = "VLVideoSurface";
    private final MainActivity activity;
    private final FrameLayout decor;
    private final PlayerView playerView;
    private ListenableFuture<MediaController> controllerFuture;
    private MediaController controller;
    private boolean released;
    private boolean hasLastRect;
    private float lastCssLeft;
    private float lastCssTop;
    private float lastCssWidth;
    private float lastCssHeight;

    NativeVideoSurfaceHost(MainActivity activity) {
        this.activity = activity;
        View decorView = activity.getWindow().getDecorView();
        if (!(decorView instanceof FrameLayout)) {
            throw new IllegalStateException("Activity decor is not a FrameLayout");
        }
        decor = (FrameLayout) decorView;

        playerView = new PlayerView(activity);
        playerView.setUseController(false);
        playerView.setSurfaceType(PlayerView.SURFACE_TYPE_TEXTURE_VIEW);
        playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        playerView.setKeepContentOnPlayerReset(true);
        playerView.setShutterBackgroundColor(Color.TRANSPARENT);
        playerView.setBackgroundColor(Color.TRANSPARENT);
        playerView.setClickable(false);
        playerView.setFocusable(false);
        playerView.setFocusableInTouchMode(false);
        View surface = playerView.getVideoSurfaceView();
        if (surface instanceof android.view.TextureView) {
            ((android.view.TextureView) surface).setOpaque(false);
            surface.setClickable(false);
            surface.setFocusable(false);
        }

        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(1, 1);
        params.leftMargin = 0;
        params.topMargin = 0;
        decor.addView(playerView, params);
        playerView.setVisibility(View.GONE);
        connectSession();
    }

    private void connectSession() {
        try {
            SessionToken token = new SessionToken(
                activity, new ComponentName(activity, NativeMusicPlaybackService.class)
            );
            controllerFuture = new MediaController.Builder(activity, token).buildAsync();
            controllerFuture.addListener(() -> {
                if (released || activity.isFinishing() || activity.isDestroyed()) {
                    releaseFuture();
                    return;
                }
                try {
                    controller = controllerFuture.get();
                    playerView.setPlayer(controller);
                } catch (Throwable error) {
                    android.util.Log.e(TAG, "Could not connect inline Media3 surface", error);
                    playerView.setVisibility(View.GONE);
                }
            }, ContextCompat.getMainExecutor(activity));
        } catch (Throwable error) {
            android.util.Log.e(TAG, "Could not create Media3 session controller", error);
        }
    }

    void update(float cssLeft, float cssTop, float cssWidth, float cssHeight, boolean visible) {
        if (released) return;
        if (!visible || cssWidth <= 0f || cssHeight <= 0f) {
            hide();
            return;
        }
        lastCssLeft = cssLeft;
        lastCssTop = cssTop;
        lastCssWidth = cssWidth;
        lastCssHeight = cssHeight;
        hasLastRect = true;
        WebView webView = activity.getBridge() == null ? null : activity.getBridge().getWebView();
        if (webView == null || webView.getVisibility() != View.VISIBLE) {
            hide();
            return;
        }

        float scale = activity.getResources().getDisplayMetrics().density * webView.getScale();
        int[] webLocation = new int[2];
        int[] decorLocation = new int[2];
        webView.getLocationOnScreen(webLocation);
        decor.getLocationOnScreen(decorLocation);

        int left = webLocation[0] - decorLocation[0] + Math.round(cssLeft * scale);
        int top = webLocation[1] - decorLocation[1] + Math.round(cssTop * scale);
        int width = Math.max(1, Math.round(cssWidth * scale));
        int height = Math.max(1, Math.round(cssHeight * scale));

        ViewGroup.LayoutParams raw = playerView.getLayoutParams();
        FrameLayout.LayoutParams params = raw instanceof FrameLayout.LayoutParams
            ? (FrameLayout.LayoutParams) raw
            : new FrameLayout.LayoutParams(width, height);
        boolean changed = params.leftMargin != left || params.topMargin != top
            || params.width != width || params.height != height;
        if (changed) {
            params.width = width;
            params.height = height;
            params.leftMargin = left;
            params.topMargin = top;
            playerView.setLayoutParams(params);
        }
        if (playerView.getVisibility() != View.VISIBLE) {
            playerView.setVisibility(View.VISIBLE);
        }
        playerView.bringToFront();
    }

    void hide() {
        hasLastRect = false;
        hideTemporarily();
    }

    void hideTemporarily() {
        if (!released && playerView.getVisibility() != View.GONE) {
            playerView.setVisibility(View.GONE);
        }
    }

    void refreshLastPosition() {
        if (!released && hasLastRect) {
            update(lastCssLeft, lastCssTop, lastCssWidth, lastCssHeight, true);
        }
    }

    void release() {
        if (released) return;
        released = true;
        try {
            playerView.setPlayer(null);
            controller = null;
        } catch (Throwable error) {
            android.util.Log.w(TAG, "Could not detach inline Media3 surface", error);
        }
        releaseFuture();
        try {
            decor.removeView(playerView);
        } catch (Throwable ignored) { }
    }

    private void releaseFuture() {
        ListenableFuture<MediaController> future = controllerFuture;
        controllerFuture = null;
        if (future != null) {
            try { MediaController.releaseFuture(future); }
            catch (Throwable ignored) { }
        }
    }
}
