package com.viluong.ai.business;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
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

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

/**
 * Exercises the exact native custom-view handoff used by WebChromeClient.onShowCustomView.
 * A real SurfaceView paints a known color; PixelCopy verifies that the Activity window
 * actually composites the surface across the fullscreen viewport (not merely that its
 * View reports MATCH_PARENT bounds).
 */
@RunWith(AndroidJUnit4.class)
public final class WebViewCustomFullscreenSurfaceInstrumentedTest {
    @Test
    public void customFullscreenSurfaceIsVisibleAcrossWholeWindowAndRestoresOnExit() throws Exception {
        EmbeddedBrowserManager manager = EmbeddedBrowserManager.getInstance();
        AtomicReference<SurfaceView> surfaceRef = new AtomicReference<>();
        AtomicInteger surfaceReady = new AtomicInteger(0);
        AtomicInteger callbackCount = new AtomicInteger(0);

        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
                setField(manager, "activityRef", new WeakReference<Activity>(activity));

                FrameLayout customView = new FrameLayout(activity);
                customView.setBackgroundColor(Color.BLACK);
                SurfaceView surface = new SurfaceView(activity);
                surface.getHolder().addCallback(new SurfaceHolder.Callback() {
                    @Override public void surfaceCreated(SurfaceHolder holder) {
                        drawDiagnosticFrame(holder);
                        surfaceReady.incrementAndGet();
                    }
                    @Override public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
                        drawDiagnosticFrame(holder);
                    }
                    @Override public void surfaceDestroyed(SurfaceHolder holder) { }
                });
                customView.addView(surface, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                surfaceRef.set(surface);

                invokeShowCustomView(manager, customView, ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE,
                    callbackCount);
            });

            await(() -> surfaceReady.get() > 0, 8_000L, "Diagnostic SurfaceView never became ready");
            await(() -> {
                SurfaceView surface = surfaceRef.get();
                return surface != null && surface.getWidth() > 100 && surface.getHeight() > 100
                    && surface.getParent() != null;
            }, 8_000L, "WebView custom fullscreen surface did not receive measured bounds");

            AtomicReference<String> geometry = new AtomicReference<>("not measured");
            scenario.onActivity(activity -> {
                ViewGroup root = activity.findViewById(android.R.id.content);
                SurfaceView surface = surfaceRef.get();
                geometry.set("root=" + root.getWidth() + "x" + root.getHeight()
                    + ", surface=" + surface.getWidth() + "x" + surface.getHeight()
                    + ", location=" + location(surface));
                assertTrue("Fullscreen content root must be larger than a thumbnail",
                    root.getWidth() > 300 && root.getHeight() > 200);
                assertEquals("Fullscreen SurfaceView width must match its custom-view parent",
                    surface.getParent() instanceof View ? ((View) surface.getParent()).getWidth() : -1,
                    surface.getWidth());
                assertEquals("Fullscreen SurfaceView height must match its custom-view parent",
                    surface.getParent() instanceof View ? ((View) surface.getParent()).getHeight() : -1,
                    surface.getHeight());
            });

            Bitmap screenshot = captureWindow(scenario);
            try {
                int greenPixels = countGreenPixels(screenshot);
                assertTrue("SurfaceView frame must be visible in the composed Activity window; "
                    + geometry.get() + ", greenPixels=" + greenPixels, greenPixels > 500);
                assertGreenCoverageAcrossViewport(screenshot, geometry.get());
            } finally {
                screenshot.recycle();
            }

            scenario.onActivity(activity -> invokeExitCustomView(manager));
            await(() -> callbackCount.get() == 1, 3_000L,
                "Fullscreen exit must notify Chromium's CustomViewCallback exactly once");
        }
    }

    private static void drawDiagnosticFrame(SurfaceHolder holder) {
        Canvas canvas = null;
        try {
            canvas = holder.lockCanvas();
            if (canvas != null) {
                canvas.drawColor(Color.rgb(20, 230, 70));
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
                paint.setColor(Color.WHITE);
                canvas.drawRect(canvas.getWidth() * 0.25f, canvas.getHeight() * 0.25f,
                    canvas.getWidth() * 0.75f, canvas.getHeight() * 0.75f, paint);
            }
        } catch (Throwable ignored) {
        } finally {
            if (canvas != null) {
                try { holder.unlockCanvasAndPost(canvas); } catch (Throwable ignored) { }
            }
        }
    }

    private static Bitmap captureWindow(ActivityScenario<MainActivity> scenario) throws Exception {
        AtomicReference<Bitmap> result = new AtomicReference<>();
        AtomicReference<android.view.Window> windowRef = new AtomicReference<>();
        scenario.onActivity(activity -> windowRef.set(activity.getWindow()));
        android.view.Window window = windowRef.get();
        assertNotNull("Activity window must exist for PixelCopy", window);
        int width = window.getDecorView().getWidth();
        int height = window.getDecorView().getHeight();
        assertTrue("Window must be laid out before PixelCopy: " + width + "x" + height,
            width > 0 && height > 0);
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        CountDownLatch latch = new CountDownLatch(1);
        PixelCopy.request(window, bitmap, copyResult -> {
            if (copyResult == PixelCopy.SUCCESS) result.set(bitmap);
            latch.countDown();
        }, new Handler(Looper.getMainLooper()));
        assertTrue("PixelCopy did not finish", latch.await(5, TimeUnit.SECONDS));
        assertNotNull("PixelCopy could not capture composed fullscreen window", result.get());
        return result.get();
    }

    private static int countGreenPixels(Bitmap bitmap) {
        int count = 0;
        int step = Math.max(1, Math.min(bitmap.getWidth(), bitmap.getHeight()) / 120);
        for (int y = step; y < bitmap.getHeight() - step; y += step) {
            for (int x = step; x < bitmap.getWidth() - step; x += step) {
                int pixel = bitmap.getPixel(x, y);
                if (Color.green(pixel) > 170 && Color.red(pixel) < 90 && Color.blue(pixel) < 140) {
                    count++;
                }
            }
        }
        return count;
    }

    /**
     * Sample four points near each corner, outside the diagnostic white center marker.
     * A large black compositor band across the fullscreen video must fail this check,
     * even when a small surviving strip still makes the aggregate green-pixel count pass.
     */
    private static void assertGreenCoverageAcrossViewport(Bitmap bitmap, String geometry) {
        float[] fractions = new float[] { 0.08f, 0.18f, 0.82f, 0.92f };
        for (float yFraction : fractions) {
            for (float xFraction : fractions) {
                int x = Math.min(bitmap.getWidth() - 1, Math.max(0,
                    Math.round(bitmap.getWidth() * xFraction)));
                int y = Math.min(bitmap.getHeight() - 1, Math.max(0,
                    Math.round(bitmap.getHeight() * yFraction)));
                int pixel = bitmap.getPixel(x, y);
                boolean green = Color.green(pixel) > 170
                    && Color.red(pixel) < 90 && Color.blue(pixel) < 140;
                assertTrue("Fullscreen SurfaceView is obscured at sample "
                    + xFraction + "," + yFraction + " (pixel=0x"
                    + Integer.toHexString(pixel) + "); " + geometry, green);
            }
        }
    }

    private static String location(View view) {
        int[] xy = new int[2];
        view.getLocationOnScreen(xy);
        return xy[0] + "," + xy[1];
    }

    private static void invokeShowCustomView(EmbeddedBrowserManager manager, View view,
            int orientation, AtomicInteger callbackCount) {
        try {
            Method method = EmbeddedBrowserManager.class.getDeclaredMethod(
                "showCustomViewInternal", View.class, int.class,
                android.webkit.WebChromeClient.CustomViewCallback.class);
            method.setAccessible(true);
            method.invoke(manager, view, orientation, new android.webkit.WebChromeClient.CustomViewCallback() {
                @Override public void onCustomViewHidden() { callbackCount.incrementAndGet(); }
            });
        } catch (Throwable error) {
            throw new AssertionError("Could not invoke production WebView custom-view fullscreen handoff", error);
        }
    }

    private static void invokeExitCustomView(EmbeddedBrowserManager manager) {
        try {
            Method method = EmbeddedBrowserManager.class.getDeclaredMethod("exitCustomViewInternal");
            method.setAccessible(true);
            method.invoke(manager);
        } catch (Throwable error) {
            throw new AssertionError("Could not invoke production WebView fullscreen exit", error);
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

    private interface Condition { boolean ready() throws Exception; }

    private static void await(Condition condition, long timeoutMs, String message) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        while (SystemClock.elapsedRealtime() < deadline) {
            if (condition.ready()) return;
            Thread.sleep(50L);
        }
        throw new AssertionError(message);
    }
}
