package com.viluong.ai.business;

import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.os.SystemClock;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.concurrent.atomic.AtomicReference;

/**
 * Exercises the production MainActivity fullscreen/insets path on a real Android emulator.
 * Repeats landscape -> portrait -> exit to catch stale consumed insets and hidden system bars.
 */
@RunWith(AndroidJUnit4.class)
public final class WindowInsetsFullscreenInstrumentedTest {
    @Test
    public void immersiveVideoRestoresViewportAndSystemBarsAfterRepeatedRotations() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            for (int cycle = 1; cycle <= 3; cycle++) {
                scenario.onActivity(activity -> {
                    // Same two native fullscreen owners used by VideoPlayerSurface + TabWeb.
                    activity.setImmersiveVideoMode(true, ignored -> {});
                    EmbeddedBrowserManager.getInstance()
                        .setUnifiedMediaFullscreenWindowState(activity, true);
                    activity.setVideoOrientationMode("landscape", ignored -> {});
                });
                awaitOrientation(scenario, Configuration.ORIENTATION_LANDSCAPE, 8_000L);

                // Simulate the sensor switching the app to portrait while fullscreen still owns the window.
                scenario.onActivity(activity ->
                    activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT));
                awaitOrientation(scenario, Configuration.ORIENTATION_PORTRAIT, 8_000L);

                // Match the production exit order: restore the immersive window, then release orientation.
                scenario.onActivity(activity -> {
                    activity.setImmersiveVideoMode(false, ignored -> {});
                    EmbeddedBrowserManager.getInstance()
                        .setUnifiedMediaFullscreenWindowState(activity, false);
                    activity.setVideoOrientationMode("auto", ignored -> {});
                });
                awaitRestoredInsets(scenario, cycle, 8_000L);
                awaitOrientation(scenario, Configuration.ORIENTATION_PORTRAIT, 8_000L);
            }
        }
    }

    private static void awaitOrientation(
            ActivityScenario<MainActivity> scenario, int expected, long timeoutMs) throws Exception {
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

    private static void awaitRestoredInsets(
            ActivityScenario<MainActivity> scenario, int cycle, long timeoutMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        AtomicReference<String> lastState = new AtomicReference<>("insets unavailable");
        while (SystemClock.elapsedRealtime() < deadline) {
            AtomicReference<Boolean> restored = new AtomicReference<>(false);
            scenario.onActivity(activity -> {
                View decor = activity.getWindow().getDecorView();
                View content = activity.findViewById(android.R.id.content);
                WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(decor);
                if (insets == null || content == null) {
                    lastState.set("rootInsets=" + (insets != null) + ", content=" + (content != null));
                    return;
                }
                boolean statusVisible = insets.isVisible(WindowInsetsCompat.Type.statusBars());
                boolean navigationVisible = insets.isVisible(WindowInsetsCompat.Type.navigationBars());
                Insets system = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                int expectedBottom = Math.max(system.bottom, ime.bottom);
                boolean paddingMatches = content.getPaddingLeft() == system.left
                    && content.getPaddingTop() == 0
                    && content.getPaddingRight() == system.right
                    && content.getPaddingBottom() == expectedBottom;
                lastState.set("statusVisible=" + statusVisible
                    + ", navigationVisible=" + navigationVisible
                    + ", insets=" + system.left + "," + system.top + "," + system.right + "," + system.bottom
                    + ", padding=" + content.getPaddingLeft() + "," + content.getPaddingTop()
                    + "," + content.getPaddingRight() + "," + content.getPaddingBottom()
                    + ", size=" + content.getWidth() + "x" + content.getHeight());
                restored.set(statusVisible && navigationVisible && paddingMatches
                    && content.getWidth() > 0 && content.getHeight() > 0);
            });
            if (restored.get()) return;
            Thread.sleep(100L);
        }
        throw new AssertionError("Fullscreen exit did not restore WindowInsets on cycle "
            + cycle + ": " + lastState.get());
    }
}
