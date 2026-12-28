package com.viluong.ai.business;

import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.webkit.WebView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

/**
 * Boots the actual launcher Activity on the GitHub Actions Android emulator
 * and verifies that the production Capacitor WebView renders a non-empty page.
 */
@RunWith(AndroidJUnit4.class)
public final class AppLaunchSmokeInstrumentedTest {
    @Test
    public void launcherOpensAndRendersTheRealBusinessApp() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            AtomicReference<WebView> webViewRef = new AtomicReference<>();
            long deadline = SystemClock.elapsedRealtime() + 25_000L;

            while (SystemClock.elapsedRealtime() < deadline && webViewRef.get() == null) {
                scenario.onActivity(activity -> {
                    assertTrue("Launcher Activity must remain alive after opening", !activity.isFinishing());
                    assertTrue("Launcher Activity must not be destroyed", !activity.isDestroyed());
                    if (activity.getBridge() != null) {
                        WebView webView = activity.getBridge().getWebView();
                        if (webView != null && webView.getVisibility() == View.VISIBLE
                                && webView.isAttachedToWindow()
                                && webView.getWidth() > 0 && webView.getHeight() > 0) {
                            webViewRef.set(webView);
                        }
                    }
                });
                if (webViewRef.get() == null) Thread.sleep(200L);
            }

            WebView webView = webViewRef.get();
            assertNotNull("MainActivity must attach and display the production Capacitor WebView", webView);

            String readyState = awaitJavascriptValue(webView, "document.readyState", 20_000L);
            assertEquals("Capacitor page must finish loading", "\\"complete\\"", readyState);

            String childCount = awaitJavascriptValue(
                webView, "String(document.body ? document.body.children.length : 0)", 5_000L);
            int bodyChildren = Integer.parseInt(childCount.replace("\\"", ""));
            assertTrue("Production app page must render visible body content", bodyChildren > 0);

            String title = awaitJavascriptValue(webView, "document.title || ''", 5_000L);
            Log.i("ViLuongAppLaunchSmoke",
                "PASS: MainActivity resumed; Capacitor WebView visible; document.readyState="
                    + readyState + "; bodyChildren=" + bodyChildren + "; title=" + title);
        }
    }

    private static String awaitJavascriptValue(WebView webView, String script, long timeoutMs)
            throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        String lastValue = null;
        while (SystemClock.elapsedRealtime() < deadline) {
            AtomicReference<String> result = new AtomicReference<>();
            CountDownLatch latch = new CountDownLatch(1);
            webView.post(() -> webView.evaluateJavascript(script, value -> {
                result.set(value);
                latch.countDown();
            }));
            if (latch.await(2, TimeUnit.SECONDS)) {
                lastValue = result.get();
                if (lastValue != null && !"null".equals(lastValue)) return lastValue;
            }
            Thread.sleep(100L);
        }
        throw new AssertionError("WebView JavaScript did not return within " + timeoutMs
            + "ms. Last value=" + lastValue + ", script=" + script);
    }
}
