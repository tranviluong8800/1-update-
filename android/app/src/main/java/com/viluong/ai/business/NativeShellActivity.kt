package com.viluong.ai.business

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Parallel Native UI entry point.
 * MainActivity remains the launcher until every business screen is migrated and verified.
 */
class NativeShellActivity : ComponentActivity() {
    companion object {
        const val EXTRA_FIREBASE_UID = "com.viluong.ai.business.EXTRA_FIREBASE_UID"
        private const val NAV_PREFS = "vl_native_shell_navigation"
        private const val NAV_KEY = "pending_tab"

        fun openMainAppTab(context: Context, tab: String) {
            val allowed = setOf("orders", "web", "assistant", "notifications", "history", "settings")
            if (tab !in allowed) return
            context.getSharedPreferences(NAV_PREFS, Context.MODE_PRIVATE)
                .edit().putString(NAV_KEY, tab).commit()

            // The Native Shell now lives over the existing MainActivity. Hide only
            // the Compose layer and let the already-running Capacitor UI consume the
            // pending tab request; do not launch a second MainActivity instance.
            if (context is MainActivity) {
                NativeShellOverlayHost.hide(context)
                context.runOnUiThread {
                    try {
                        context.getBridge()?.getWebView()?.evaluateJavascript(
                            "window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));",
                            null
                        )
                    } catch (_: Throwable) {
                    }
                }
                return
            }

            // Compatibility fallback for any older entry point that still uses
            // the dedicated NativeShellActivity.
            val intent = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            context.startActivity(intent)
        }
    }
    override fun onResume() {
        super.onResume()
        // Keep the shared assistant coordinator aware that the native shell is
        // the foreground UI. Reuse the existing single mic/TTS owner; do not
        // create or initialize a second audio engine here.
        ViLuongBridgePlugin.setAppInForeground(true)
        AudioCoordinator.getExistingInstance()?.setAppInForeground(true)
    }

    override fun onPause() {
        ViLuongBridgePlugin.setAppInForeground(false)
        AudioCoordinator.getExistingInstance()?.setAppInForeground(false)
        super.onPause()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val firebaseUid = intent.getStringExtra(EXTRA_FIREBASE_UID)?.trim().orEmpty()
        val migrationMessage = intent.getStringExtra(NativeDataMigrationActivity.EXTRA_MIGRATION_MESSAGE).orEmpty()
        if (migrationMessage.startsWith("Không")) {
            Toast.makeText(this, migrationMessage, Toast.LENGTH_LONG).show()
        }
        if (firebaseUid.isEmpty()) {
            Toast.makeText(this, "Chưa có phiên Firebase đang đăng nhập. Không thể mở Native Shell.", Toast.LENGTH_LONG).show()
            finish(); return
        }
        val authenticatedUid = try {
            val authClass = Class.forName("com.google.firebase.auth.FirebaseAuth")
            val auth = authClass.getMethod("getInstance").invoke(null)
            val user = authClass.getMethod("getCurrentUser").invoke(auth)
            user?.javaClass?.getMethod("getUid")?.invoke(user) as? String
        } catch (_: Throwable) { null }?.trim().orEmpty()
        if (authenticatedUid.isEmpty() || authenticatedUid != firebaseUid) {
            Toast.makeText(this, "Phiên Firebase không hợp lệ hoặc đã thay đổi. Native Shell không ghi dữ liệu.", Toast.LENGTH_LONG).show()
            finish(); return
        }
        // Migrate existing encrypted API/service keys from the previous Capacitor
        // installation before Native AI or Settings screens read their native vault.
        try {
            val migration = NativeLegacySecureVaultMigration.migrate(this)
            android.util.Log.i(
                "ViluongNativeShell",
                "Legacy secure vault migration: migrated=${migration.optInt("migratedCount")}, preserved=${migration.optInt("preservedCount")}"
            )
        } catch (error: Throwable) {
            android.util.Log.e("ViluongNativeShell", "Legacy secure vault migration failed; source vaults remain untouched.", error)
        }

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        setContent {
            ViluongNativeTheme {
                ViluongNativeShell(firebaseUid)
            }
        }
    }
}
