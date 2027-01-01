package com.viluong.ai.business;

import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.lang.reflect.Field;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

/** Exercises the real EmbeddedBrowserManager WebView touch dispatcher using local HTML. */
@RunWith(AndroidJUnit4.class)
public final class WebTabGestureInstrumentedTest {
    @Test
    public void webViewVerticalHorizontalScrollableAndBackGestures() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            EmbeddedBrowserManager manager = EmbeddedBrowserManager.getInstance();
            AtomicReference<WebView> browserRef = new AtomicReference<>();
            scenario.onActivity(activity -> {
                android.util.DisplayMetrics metrics = activity.getResources().getDisplayMetrics();
                manager.open(activity, "https://vl-web-gesture.test/", 0, 0,
                    metrics.widthPixels, metrics.heightPixels, metrics.density);
            });
            awaitCondition(() -> {
                WebView view = readBrowserView(manager);
                if (view != null && view.getWidth() > 0 && view.getHeight() > 0) {
                    browserRef.set(view);
                    return true;
                }
                return false;
            }, 8_000L, "Embedded WebView was not attached and measured");
            WebView webView = browserRef.get();
            assertNotNull(webView);
            String html = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>body{margin:0;height:2600px}#carousel{width:100%;height:90px;overflow-x:auto;white-space:nowrap}"
                + "#carousel span{display:inline-block;width:220px;height:70px}</style></head><body>"
                + "<div id='carousel'><span>one</span><span>two</span><span>three</span><span>four</span></div>"
                + "<p>Local Web tab gesture fixture</p></body></html>";
            scenario.onActivity(activity -> webView.loadDataWithBaseURL(
                "https://vl-web-gesture.test/first", html, "text/html", "UTF-8", null));
            awaitJavascript(webView, "typeof window.__vlCanSwitchTab === 'function'", 8_000L);

            resetDispatched(manager);
            dispatchSwipe(scenario, webView, 180, 620, 180, 120);
            awaitCondition(() -> webView.getScrollY() > 0, 3_000L, "Vertical swipe did not scroll the website");
            assertFalse("Vertical swipe must not dispatch app-tab navigation", wasDispatched(manager));

            setPageSwipeTarget(webView, "document.body");
            resetDispatched(manager);
            dispatchSwipe(scenario, webView, 260, 340, 110, 340);
            awaitCondition(() -> wasDispatched(manager), 3_000L,
                "Horizontal swipe on non-scrollable Web content did not reach app navigation");

            setPageSwipeTarget(webView, "document.getElementById('carousel')");
            evaluate(webView, "document.getElementById('carousel').scrollLeft=0;true");
            assertJavascriptBoolean(webView, "window.__vlCanSwitchTab(-160)", false);
            resetDispatched(manager);
            dispatchSwipe(scenario, webView, 260, 90, 110, 90);
            SystemClock.sleep(500L);
            assertFalse("Scrollable carousel must retain its horizontal swipe", wasDispatched(manager));

            evaluate(webView, "var c=document.getElementById('carousel');c.scrollLeft=c.scrollWidth-c.clientWidth;true");
            assertJavascriptBoolean(webView, "window.__vlCanSwitchTab(-160)", true);
            resetDispatched(manager);
            dispatchSwipe(scenario, webView, 260, 90, 110, 90);
            awaitCondition(() -> wasDispatched(manager), 3_000L,
                "Horizontal swipe at carousel boundary did not reach app navigation");

            setPageSwipeTarget(webView, "document.body");
            resetDispatched(manager);
            dispatchSwipe(scenario, webView, 8, 360, 150, 360);
            SystemClock.sleep(500L);
            assertFalse("System edge gesture must not be converted into app-tab swipe", wasDispatched(manager));

            AtomicBoolean activityFinishing = new AtomicBoolean(true);
            scenario.onActivity(activity -> {
                activity.onBackPressed();
                activityFinishing.set(activity.isFinishing());
            });
            assertFalse("Back on the first Web page must not close the app", activityFinishing.get());

            scenario.onActivity(activity -> webView.loadDataWithBaseURL(
                "https://vl-web-gesture.test/second", html, "text/html", "UTF-8",
                "https://vl-web-gesture.test/first"));
            awaitCondition(() -> webView.getUrl() != null && webView.getUrl().contains("/second"),
                5_000L, "Second local Web history entry did not load");
            assertTrue("WebView must retain a back history entry", webView.canGoBack());
            assertTrue("Native Back must route to WebView history", manager.goBackSyncState());
            awaitCondition(() -> webView.getUrl() != null && webView.getUrl().contains("/first"),
                5_000L, "Native Back did not return to the previous Web page");
            manager.close();
        }
    }

    private static WebView readBrowserView(EmbeddedBrowserManager manager) {
        try {
            Field field = EmbeddedBrowserManager.class.getDeclaredField("webView");
            field.setAccessible(true);
            return (WebView) field.get(manager);
        } catch (Throwable error) {
            throw new AssertionError("Cannot inspect active embedded WebView", error);
        }
    }
    private static boolean wasDispatched(EmbeddedBrowserManager manager) {
        try {
            Field field = EmbeddedBrowserManager.class.getDeclaredField("tabSwipeDispatched");
            field.setAccessible(true);
            return field.getBoolean(manager);
        } catch (Throwable error) {
            throw new AssertionError("Cannot inspect native tab-swipe result", error);
        }
    }
    private static void resetDispatched(EmbeddedBrowserManager manager) throws Exception {
        Field field = EmbeddedBrowserManager.class.getDeclaredField("tabSwipeDispatched");
        field.setAccessible(true);
        field.setBoolean(manager, false);
    }
    private static void setPageSwipeTarget(WebView view, String target) throws Exception {
        evaluate(view, "window.__vlTabSwipeTarget=" + target + ";true");
    }
    private static void assertJavascriptBoolean(WebView view, String expression, boolean expected)
            throws Exception {
        AtomicReference<String> result = new AtomicReference<>();
        evaluate(view, expression, result);
        assertTrue("JavaScript result timed out: " + expression, result.get() != null);
        assertTrue("Unexpected result for " + expression + ": " + result.get(),
            Boolean.toString(expected).equals(result.get()));
    }
    private static void evaluate(WebView view, String expression) throws Exception {
        evaluate(view, expression, new AtomicReference<>());
    }
    private static void evaluate(WebView view, String expression, AtomicReference<String> result)
            throws Exception {
        java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
        view.post(() -> view.evaluateJavascript(expression, value -> {
            result.set(value);
            latch.countDown();
        }));
        assertTrue("WebView JavaScript timed out: " + expression,
            latch.await(5, java.util.concurrent.TimeUnit.SECONDS));
    }
    private static void awaitJavascript(WebView view, String expression, long timeoutMs) throws Exception {
        awaitCondition(() -> {
            AtomicReference<String> value = new AtomicReference<>();
            try {
                evaluate(view, expression, value);
                return "true".equals(value.get());
            } catch (Throwable ignored) { return false; }
        }, timeoutMs, "Expected JavaScript condition: " + expression);
    }
    private static void dispatchSwipe(ActivityScenario<MainActivity> scenario, WebView view,
            float startXDp, float startYDp, float endXDp, float endYDp) throws Exception {
        float density = view.getResources().getDisplayMetrics().density;
        float sx = startXDp * density, sy = startYDp * density;
        float ex = endXDp * density, ey = endYDp * density;
        long down = SystemClock.uptimeMillis();
        scenario.onActivity(activity -> {
            send(view, MotionEvent.obtain(down, down, MotionEvent.ACTION_DOWN, sx, sy, 0));
            for (int i = 1; i <= 6; i++) {
                float f = i / 6f;
                send(view, MotionEvent.obtain(down, down + i * 18L, MotionEvent.ACTION_MOVE,
                    sx + (ex - sx) * f, sy + (ey - sy) * f, 0));
            }
            send(view, MotionEvent.obtain(down, down + 126L, MotionEvent.ACTION_UP, ex, ey, 0));
        });
    }
    private static void send(WebView view, MotionEvent event) {
        try { view.dispatchTouchEvent(event); } finally { event.recycle(); }
    }
    private interface Condition { boolean isTrue() throws Exception; }
    private static void awaitCondition(Condition condition, long timeoutMs, String message) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        while (SystemClock.elapsedRealtime() < deadline) {
            if (condition.isTrue()) return;
            Thread.sleep(50L);
        }
        throw new AssertionError(message);
    }
}
