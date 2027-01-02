package com.viluong.ai.business;

import android.content.Context;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoView;

/**
 * Isolated GeckoView adapter for staged browser-engine evaluation.
 *
 * This class is intentionally not wired into EmbeddedBrowserManager yet:
 * the existing hardened WebView remains the production browser until parity
 * checks for tabs, downloads, file chooser, permissions, fullscreen and media
 * lifecycle have passed. It does not own or create any audio playback service.
 */
public final class GeckoViewEngine {
    private static volatile GeckoRuntime sharedRuntime;

    private final GeckoSession session;
    private final GeckoView view;
    private boolean opened;

    public GeckoViewEngine(Context context) {
        Context appContext = context.getApplicationContext();
        synchronized (GeckoViewEngine.class) {
            if (sharedRuntime == null) {
                sharedRuntime = GeckoRuntime.create(appContext);
            }
        }
        session = new GeckoSession();
        view = new GeckoView(context);
        view.setSession(session);
    }

    /** Attach this isolated browser surface to a caller-owned container. */
    public void attachTo(FrameLayout container) {
        if (view.getParent() instanceof ViewGroup) {
            ((ViewGroup) view.getParent()).removeView(view);
        }
        if (view.getParent() == null) {
            container.addView(view, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
        }
        if (!opened) {
            session.open(sharedRuntime);
            opened = true;
        }
    }

    /** Load only a caller-validated HTTP(S) URL. */
    public void loadUri(String url) {
        if (opened && url != null && (url.startsWith("https://") || url.startsWith("http://"))) {
            session.loadUri(url);
        }
    }

    public boolean canGoBack() {
        return opened && session.getHistoryDelegate() != null;
    }

    public void goBack() {
        if (opened) {
            session.goBack();
        }
    }

    /** Close only this Gecko session; the shared runtime is retained for reuse. */
    public void close() {
        if (view.getParent() instanceof ViewGroup) {
            ((ViewGroup) view.getParent()).removeView(view);
        }
        if (opened) {
            session.close();
            opened = false;
        }
    }

    public GeckoSession getSessionForMediaEvaluation() {
        return session;
    }
}
