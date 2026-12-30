package com.viluong.ai.business;

import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoView;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

/**
 * Isolated GeckoView engine trial. This test-only implementation does not replace
 * EmbeddedBrowserManager's production WebView and is not included in the shipping APK.
 */
@RunWith(AndroidJUnit4.class)
public final class GeckoViewEngineTrialInstrumentedTest {
    @Test
    public void geckoViewCanOpenRenderAndCompleteAWebDocument() throws Exception {
        CountDownLatch pageStopped = new CountDownLatch(1);
        AtomicBoolean pageSucceeded = new AtomicBoolean(false);
        AtomicReference<GeckoView> viewRef = new AtomicReference<>();
        AtomicReference<GeckoSession> sessionRef = new AtomicReference<>();

        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                FrameLayout root = activity.findViewById(android.R.id.content);
                assertNotNull("Activity content root is required for GeckoView trial", root);

                GeckoRuntime runtime = GeckoRuntime.create(activity);
                GeckoSession session = new GeckoSession();
                session.setContentDelegate(new GeckoSession.ContentDelegate() { });
                session.setProgressDelegate(new GeckoSession.ProgressDelegate() {
                    @Override
                    public void onPageStop(GeckoSession currentSession, boolean success) {
                        pageSucceeded.set(success);
                        pageStopped.countDown();
                    }
                });
                session.open(runtime);

                GeckoView geckoView = new GeckoView(activity);
                geckoView.setSession(session);
                root.addView(geckoView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT));
                viewRef.set(geckoView);
                sessionRef.set(session);

                // A self-contained document verifies Gecko initialization and rendering
                // without depending on an external website or network availability.
                session.loadUri("data:text/html,%3Chtml%3E%3Chead%3E%3Ctitle%3EVL-Gecko-Trial%3C%2Ftitle%3E%3C%2Fhead%3E%3Cbody%3E%3Ch1%3EGeckoView%20engine%20trial%3C%2Fh1%3E%3C%2Fbody%3E%3C%2Fhtml%3E");
            });

            assertTrue("GeckoView did not finish loading its local test document",
                pageStopped.await(25, TimeUnit.SECONDS));
            assertTrue("GeckoView reported a failed document load", pageSucceeded.get());
            assertNotNull("GeckoView instance was not attached", viewRef.get());
            assertNotNull("GeckoSession instance was not opened", sessionRef.get());

            scenario.onActivity(activity -> {
                GeckoView view = viewRef.get();
                if (view != null && view.getParent() instanceof ViewGroup) {
                    ((ViewGroup) view.getParent()).removeView(view);
                }
                GeckoSession session = sessionRef.get();
                if (session != null) {
                    session.close();
                }
            });
        }
    }
}
