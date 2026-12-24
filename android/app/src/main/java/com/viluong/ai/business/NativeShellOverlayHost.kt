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
            EmbeddedBrowserManager.getInstance().setNativeShellOverlaySuppressed(true)
            val existing = root.findViewWithTag<ComposeView>(OVERLAY_TAG)
            if (existing != null) {
                existing.visibility = View.VISIBLE
                return@runOnUiThread
            }

            val overlay = ComposeView(activity).apply {
                tag = OVERLAY_TAG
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
            val root = activity.findViewById<ViewGroup>(android.R.id.content) ?: return@runOnUiThread
            val overlay = root.findViewWithTag<ComposeView>(OVERLAY_TAG) ?: return@runOnUiThread
            root.removeView(overlay)
            EmbeddedBrowserManager.getInstance().setNativeShellOverlaySuppressed(false)
        }
    }
}
