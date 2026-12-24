package com.viluong.ai.business

import android.view.View
import android.view.ViewGroup
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy

/**
 * Hosts the parallel Compose UI above the existing Capacitor activity.
 * This keeps one Activity, one Capacitor bridge and the existing embedded WebView.
 */
object NativeShellOverlayHost {
    private const val OVERLAY_TAG = "vl_native_shell_compose_overlay"

    @JvmStatic
    fun show(activity: MainActivity, firebaseUid: String) {
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed || firebaseUid.isBlank()) return@runOnUiThread
            val root = activity.findViewById<ViewGroup>(android.R.id.content) ?: return@runOnUiThread
            try {
                activity.getBridge()?.getWebView()?.evaluateJavascript(
                    "window.dispatchEvent(new Event('vl:native-shell-open'));window.dispatchEvent(new Event('vl:pause-external-media'));",
                    null
                )
            } catch (_: Throwable) {
            }
            EmbeddedBrowserManager.getInstance().setNativeShellOverlaySuppressed(true)
            val existing = root.findViewWithTag<ComposeView>(OVERLAY_TAG)
            if (existing != null && existing.contentDescription == firebaseUid) {
                existing.visibility = View.VISIBLE
                return@runOnUiThread
            }
            if (existing != null) {
                root.removeView(existing)
                existing.disposeComposition()
            }

            val overlay = ComposeView(activity).apply {
                tag = OVERLAY_TAG
                contentDescription = firebaseUid
                setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
                setContent {
                    ViluongNativeTheme {
                        ViluongNativeShell(firebaseUid)
                    }
                }
            }
            root.addView(
                overlay,
                ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
        }
    }

    @JvmStatic
    fun hide(activity: MainActivity) {
        activity.runOnUiThread {
            EmbeddedBrowserManager.getInstance().detachFromNativeShellBrowser(activity)
            val root = activity.findViewById<ViewGroup>(android.R.id.content) ?: return@runOnUiThread
            val overlay = root.findViewWithTag<ComposeView>(OVERLAY_TAG)
            if (overlay != null) {
                root.removeView(overlay)
                overlay.disposeComposition()
            }
            // Always release browser suppression, even if the overlay was already
            // detached by Activity recreation or an earlier back-navigation path.
            EmbeddedBrowserManager.getInstance().setNativeShellOverlaySuppressed(false)
        }
    }
}
