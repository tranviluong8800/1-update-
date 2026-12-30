package com.viluong.ai.business;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.PixelCopy;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.lang.ref.WeakReference;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.assertTrue;

/**
 * A/B diagnostic for the production WebChromeClient custom-view handoff.
 *
 * A/B diagnostic for Chromium's synthetic SurfaceView composition.
 * Both explicit and unspecified WebChromeClient callbacks must enter landscape;
 * the unspecified callback represents the common HTML5/YouTube custom-view path.
 * The two composition trials differ only in SurfaceView media-overlay Z ordering.
 */
@RunWith(AndroidJUnit4.class)
public final class WebViewFullscreenRotationCompositionInstrumentedTest {
    @Test
    public void portraitToLandscapeFullscreenDefaultSurfaceZOrder() throws Exception {
        runRotationCompositionTrial(false);
    }

    @Test
    public void unspecifiedFullscreenForcesLandscapeAndRestoresPreviousOrientation() throws Exception {
        EmbeddedBrowserManager manager = EmbeddedBrowserManager.getInstance();
        AtomicReference<SurfaceView> surfaceRef = new AtomicReference<>();
        AtomicInteger createdCount = new AtomicInteger();
        AtomicInteger changedCount = new AtomicInteger();
        AtomicInteger callbackCount = new AtomicInteger();

        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                setField(manager, "activityRef", new WeakReference<Activity>(activity));
            });
            awaitOrientation(scenario, Configuration.ORIENTATION_PORTRAIT, 8_000L);

            scenario.onActivity(activity -> {
                FrameLayout customView = new FrameLayout(activity);
                customView.setBackgroundColor(Color.BLACK);
                SurfaceView surface = new SurfaceView(activity);
                surface.getHolder().addCallback(new SurfaceHolder.Callback() {
                    @Override public void surfaceCreated(SurfaceHolder holder) {
                        createdCount.incrementAndGet();
                        drawDiagnosticFrame(holder);
                    }
                    @Override public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
                        changedCount.incrementAndGet();
                        drawDiagnosticFrame(holder);
                    }
                    @Override public void surfaceDestroyed(SurfaceHolder holder) { }
                });
                customView.addView(surface, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT));
                surfaceRef.set(surface);
                invokeShowCustomView(manager, customView,
                    ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, callbackCount);
            });

            // The production one-argument WebChromeClient callback carries no
            // orientation hint. It must still rotate the fullscreen video into
            // landscape rather than leave a tall portrait black viewport.
            awaitOrientation(scenario, Configuration.ORIENTATION_LANDSCAPE, 10_000L);
            await(() -> {
                SurfaceView surface = surfaceRef.get();
                return surface != null && surface.isAttachedToWindow()
                    && surface.getWidth() > 300 && surface.getHeight() > 150
                    && surface.getWidth() > surface.getHeight()
                    && createdCount.get() > 0 && changedCount.get() > 0;
            }, 10_000L, "Unspecified fullscreen callback did not create a landscape SurfaceView");

            Thread.sleep(350L);
            Bitmap screenshot = captureWindow(scenario);
            try {
                int greenRatioPermille = greenCoveragePermille(screenshot);
                assertTrue("Unspecified fullscreen must paint the landscape SurfaceView over the viewport; "
                    + "surface=" + surfaceRef.get().getWidth() + "x" + surfaceRef.get().getHeight()
                    + ", created=" + createdCount.get() + ", changed=" + changedCount.get()
                    + ", greenPermille=" + greenRatioPermille, greenRatioPermille >= 850);
            } finally {
                screenshot.recycle();
            }

            scenario.onActivity(activity -> invokeExitCustomView(manager));
            await(() -> callbackCount.get() == 1, 4_000L,
                "Fullscreen exit must notify Chromium's CustomViewCallback exactly once");
            awaitOrientation(scenario, Configuration.ORIENTATION_PORTRAIT, 10_000L);
        } finally {
            try { scenarioCleanup(manager); } catch (Throwable ignored) { }
        }
    }

    private static void runRotationCompositionTrial(boolean mediaOverlay) throws Exception {
        EmbeddedBrowserManager manager = EmbeddedBrowserManager.getInstance();
        AtomicReference<SurfaceView> surfaceRef = new AtomicReference<>();
        AtomicInteger createdCount = new AtomicInteger();
        AtomicInteger changedCount = new AtomicInteger();
        AtomicInteger destroyedCount = new AtomicInteger();
        AtomicInteger lastChangedWidth = new AtomicInteger();
        AtomicInteger lastChangedHeight = new AtomicInteger();
        AtomicInteger callbackCount = new AtomicInteger();
        AtomicReference<String> geometry = new AtomicReference<>("not measured");

        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                setField(manager, "activityRef", new WeakReference<Activity>(activity));
            });
            awaitOrientation(scenario, Configuration.ORIENTATION_PORTRAIT, 8_000L);

            scenario.onActivity(activity -> {
                FrameLayout customView = new FrameLayout(activity);
                customView.setBackgroundColor(Color.BLACK);
                SurfaceView surface = new SurfaceView(activity);
                if (mediaOverlay) surface.setZOrderMediaOverlay(true);
                surface.getHolder().addCallback(new SurfaceHolder.Callback() {
                    @Override public void surfaceCreated(SurfaceHolder holder) {
                        createdCount.incrementAndGet();
                        drawDiagnosticFrame(holder);
                    }
                    @Override public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
                        changedCount.incrementAndGet();
                        lastChangedWidth.set(width);
                        lastChangedHeight.set(height);
                        drawDiagnosticFrame(holder);
                    }
                    @Override public void surfaceDestroyed(SurfaceHolder holder) {
                        destroyedCount.incrementAndGet();
                    }
                });
                customView.addView(surface, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT));
                surfaceRef.set(surface);
                invokeShowCustomView(manager, customView, ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE,
                    callbackCount);
            });

            awaitOrientation(scenario, Configuration.ORIENTATION_LANDSCAPE, 10_000L);
            await(() -> {
                SurfaceView surface = surfaceRef.get();
                return surface != null && surface.isAttachedToWindow()
                    && surface.getWidth() > 300 && surface.getHeight() > 150
                    && surface.getWidth() > surface.getHeight()
                    && createdCount.get() > 0 && changedCount.get() > 0
                    && lastChangedWidth.get() > lastChangedHeight.get();
            }, 10_000L, "SurfaceView did not recreate and receive landscape bounds after rotation");

            Thread.sleep(350L);
            Bitmap screenshot = captureWindow(scenario);
            try {
                int greenRatioPermille = greenCoveragePermille(screenshot);
                scenario.onActivity(activity -> {
                    View root = activity.findViewById(android.R.id.content);
                    SurfaceView surface = surfaceRef.get();
                    geometry.set("decor=" + activity.getWindow().getDecorView().getWidth()
                        + "x" + activity.getWindow().getDecorView().getHeight()
                        + ", root=" + root.getWidth() + "x" + root.getHeight()
                        + ", surface=" + (surface == null ? "null"
                            : surface.getWidth() + "x" + surface.getHeight())
                        + ", created=" + createdCount.get()
                        + ", changed=" + changedCount.get()
                        + ", lastChanged=" + lastChangedWidth.get() + "x" + lastChangedHeight.get()
                        + ", destroyed=" + destroyedCount.get()
                        + ", greenPermille=" + greenRatioPermille
                        + ", mediaOverlay=" + mediaOverlay);
                });
                assertTrue("Landscape SurfaceView must paint over the complete fullscreen viewport; "
                    + geometry.get(), greenRatioPermille >= 850);
            } finally {
                screenshot.recycle();
            }

            scenario.onActivity(activity -> invokeExitCustomView(manager));
            await(() -> callbackCount.get() == 1, 4_000L,
                "Fullscreen exit must notify Chromium's CustomViewCallback exactly once");
            awaitOrientation(scenario, Configuration.ORIENTATION_PORTRAIT, 10_000L);
        } finally {
            try { scenarioCleanup(manager); } catch (Throwable ignored) { }
        }
    }

    private static void drawDiagnosticFrame(SurfaceHolder holder) {
        Canvas canvas = null;
        try {
            canvas = holder.lockCanvas();
            if (canvas != null) {
                canvas.drawColor(Color.rgb(20, 230, 70));
                android.graphics.Paint paint = new android.graphics.Paint(
                    android.graphics.Paint.ANTI_ALIAS_FLAG);
                paint.setColor(Color.WHITE);
                paint.setStrokeWidth(6f);
                canvas.drawRect(12, 12, canvas.getWidth() - 12, canvas.getHeight() - 12, paint);
                canvas.drawLine(0, canvas.getHeight() / 2f,
                    canvas.getWidth(), canvas.getHeight() / 2f, paint);
            }
        } catch (Throwable ignored) {
        } finally {
            if (canvas != null) {
                try { holder.unlockCanvasAndPost(canvas); } catch (Throwable ignored) { }
            }
        }
    }

    private static int greenCoveragePermille(Bitmap bitmap) {
        int green = 0;
        int samples = 0;
        int left = bitmap.getWidth() / 10;
        int right = bitmap.getWidth() * 9 / 10;
        int top = bitmap.getHeight() / 10;
        int bottom = bitmap.getHeight() * 9 / 10;
        int stepX = Math.max(1, (right - left) / 100);
        int stepY = Math.max(1, (bottom - top) / 100);
        for (int y = top; y < bottom; y += stepY) {
            for (int x = left; x < right; x += stepX) {
                int pixel = bitmap.getPixel(x, y);
                samples++;
                if (Color.green(pixel) > 170 && Color.red(pixel) < 90 && Color.blue(pixel) < 140) {
                    green++;
                }
            }
        }
        return samples == 0 ? 0 : green * 1000 / samples;
    }

    private static Bitmap captureWindow(ActivityScenario<MainActivity> scenario) throws Exception {
        AtomicReference<Bitmap> result = new AtomicReference<>();
        AtomicReference<android.view.Window> windowRef = new AtomicReference<>();
        scenario.onActivity(activity -> windowRef.set(activity.getWindow()));
        android.view.Window window = windowRef.get();
        if (window == null) throw new AssertionError("Activity window is unavailable");
        int width = window.getDecorView().getWidth();
        int height = window.getDecorView().getHeight();
        if (width <= 0 || height <= 0) {
            throw new AssertionError("Activity window has no measured size: " + width + "x" + height);
        }
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        CountDownLatch latch = new CountDownLatch(1);
        PixelCopy.request(window, bitmap, copyResult -> {
            if (copyResult == PixelCopy.SUCCESS) result.set(bitmap);
            latch.countDown();
        }, new Handler(Looper.getMainLooper()));
        if (!latch.await(6, TimeUnit.SECONDS)) {
            bitmap.recycle();
            throw new AssertionError("PixelCopy timed out while capturing fullscreen SurfaceView");
        }
        if (result.get() == null) {
            bitmap.recycle();
            throw new AssertionError("PixelCopy could not capture the composed fullscreen Activity window");
        }
        return result.get();
    }

    private static void invokeShowCustomView(EmbeddedBrowserManager manager, View view,
            int orientation, AtomicInteger callbackCount) {
        try {
            Method method = EmbeddedBrowserManager.class.getDeclaredMethod(
                "showCustomViewInternal", View.class, int.class,
                android.webkit.WebChromeClient.CustomViewCallback.class);
            method.setAccessible(true);
            method.invoke(manager, view, orientation,
                new android.webkit.WebChromeClient.CustomViewCallback() {
                    @Override public void onCustomViewHidden() { callbackCount.incrementAndGet(); }
                });
        } catch (Throwable error) {
            throw new AssertionError("Could not invoke production custom-view fullscreen handoff", error);
        }
    }

    private static void invokeExitCustomView(EmbeddedBrowserManager manager) {
        try {
            Method method = EmbeddedBrowserManager.class.getDeclaredMethod("exitCustomViewInternal");
            method.setAccessible(true);
            method.invoke(manager);
        } catch (Throwable error) {
            throw new AssertionError("Could not invoke production custom-view fullscreen exit", error);
        }
    }

    private static void setField(Object target, String name, Object value) {
        try {
            Field field = target.getClass().getDeclaredField(name);
            field.setAccessible(true);
            field.set(target, value);
        } catch (Throwable error) {
            throw new AssertionError("Could not set diagnostic field " + name, error);
        }
    }

    private static void awaitOrientation(ActivityScenario<MainActivity> scenario,
            int expected, long timeoutMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        AtomicReference<Integer> observed = new AtomicReference<>(-1);
        while (SystemClock.elapsedRealtime() < deadline) {
            scenario.onActivity(activity ->
                observed.set(activity.getResources().getConfiguration().orientation));
            if (observed.get() == expected) return;
            Thread.sleep(100L);
        }
        throw new AssertionError("Expected orientation " + expected + " but got " + observed.get());
    }

    private interface Condition { boolean ready() throws Exception; }

    private static void await(Condition condition, long timeoutMs, String message) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        while (SystemClock.elapsedRealtime() < deadline) {
            if (condition.ready()) return;
            Thread.sleep(50L);
        }
        throw new AssertionError(message);
    }

    private static void scenarioCleanup(EmbeddedBrowserManager manager) throws Exception {
        Method method = EmbeddedBrowserManager.class.getDeclaredMethod("exitCustomViewInternal");
        method.setAccessible(true);
        method.invoke(manager);
    }
}
