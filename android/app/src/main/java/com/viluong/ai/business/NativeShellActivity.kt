package com.viluong.ai.business

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.google.firebase.auth.FirebaseAuth
import java.util.function.Consumer

/** Route in-app intents to the active Compose shell without starting the old WebView app. */
internal object NativeShellNavigation {
    @Volatile private var handler: ((String) -> Unit)? = null
    @Volatile private var pendingTab: String? = null

    fun setHandler(next: (String) -> Unit) {
        handler = next
        val pending = pendingTab
        if (!pending.isNullOrBlank()) {
            pendingTab = null
            next(pending)
        }
    }
    fun clearHandler() { handler = null }
    fun navigate(tab: String): Boolean {
        val current = handler
        if (current == null) {
            pendingTab = tab
            return false
        }
        current(tab)
        pendingTab = null
        return true
    }
}

/** Standalone Android Compose entry. No Capacitor bridge or React WebView is created here. */
class NativeShellActivity : ComponentActivity(), NativeEmbeddedBrowserHost {
    companion object {
        const val EXTRA_FIREBASE_UID = "com.viluong.ai.business.EXTRA_FIREBASE_UID"
        const val EXTRA_WAKE_FROM_ASSISTANT = "com.viluong.ai.business.EXTRA_WAKE_FROM_ASSISTANT"
        const val EXTRA_WAKE_LOCKED = "com.viluong.ai.business.EXTRA_WAKE_LOCKED"
        private const val NAV_PREFS = "vl_native_shell_navigation"
        private const val NAV_KEY = "pending_tab"

        fun openMainAppTab(context: Context, tab: String) {
            val allowed = setOf("orders", "web", "assistant", "notifications", "history", "settings")
            if (tab !in allowed) return
            context.getSharedPreferences(NAV_PREFS, Context.MODE_PRIVATE)
                .edit().putString(NAV_KEY, tab).commit()

            // All external requests converge on the standalone Compose Activity.
            // The legacy Capacitor MainActivity is never mounted or queried here.
            if (context is NativeShellActivity && NativeShellNavigation.navigate(tab)) return

            val uid = try { FirebaseAuth.getInstance().currentUser?.uid.orEmpty() } catch (_: Throwable) { "" }
            val destination = if (uid.isNotBlank()) NativeShellActivity::class.java else NativeLoginActivity::class.java
            val intent = Intent(context, destination)
            if (uid.isNotBlank()) intent.putExtra(EXTRA_FIREBASE_UID, uid)
            intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }
    }

    private lateinit var browserPermissionLauncher: ActivityResultLauncher<Array<String>>
    private lateinit var browserFileChooserLauncher: ActivityResultLauncher<Intent>
    private var pendingBrowserPermissionCallback: Consumer<Boolean>? = null
    private var pendingBrowserFileChooser: ValueCallback<Array<Uri>>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        browserPermissionLauncher = registerForActivityResult(
            ActivityResultContracts.RequestMultiplePermissions()
        ) { results ->
            val callback = pendingBrowserPermissionCallback
            pendingBrowserPermissionCallback = null
            callback?.accept(results.isNotEmpty() && results.values.all { it })
        }
        browserFileChooserLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            val callback = pendingBrowserFileChooser
            pendingBrowserFileChooser = null
            if (callback != null) {
                callback.onReceiveValue(
                    if (result.resultCode == RESULT_OK) parseFileChooserResult(result.data) else null
                )
            }
        }

        val firebaseUid = intent.getStringExtra(EXTRA_FIREBASE_UID)?.trim().orEmpty()
        val migrationMessage = intent.getStringExtra(NativeDataMigrationActivity.EXTRA_MIGRATION_MESSAGE).orEmpty()
        if (firebaseUid.isEmpty()) {
            Toast.makeText(this, "Chưa có phiên Firebase đang đăng nhập. Không thể mở Native Shell.", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        val authenticatedUid = FirebaseAuth.getInstance().currentUser?.uid.orEmpty().trim()
        if (authenticatedUid.isEmpty() || authenticatedUid != firebaseUid) {
            Toast.makeText(this, "Phiên Firebase không hợp lệ hoặc đã thay đổi. Native Shell không ghi dữ liệu.", Toast.LENGTH_LONG).show()
            finish()
            return
        }

        // Snapshot capture and encrypted legacy-vault migration can touch large
        // files/Keystore. Complete both off the UI thread before Compose opens Room.
        val appContext = applicationContext
        NativeSalesRepository.sharedExecutor().execute {
            try {
                NativeDatabaseBackupPlugin.captureBeforeRoomOpen(appContext)
            } catch (error: Throwable) {
                android.util.Log.e("ViluongNativeShell", "Pre-Room database capture failed.", error)
            }
            try {
                val migration = NativeLegacySecureVaultMigration.migrate(appContext)
                android.util.Log.i(
                    "ViluongNativeShell",
                    "Legacy secure vault migration: migrated=${migration.optInt("migratedCount")}, preserved=${migration.optInt("preservedCount")}"
                )
            } catch (error: Throwable) {
                android.util.Log.e("ViluongNativeShell", "Legacy secure vault migration failed; source vaults remain untouched.", error)
            }
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    startNativeShell(firebaseUid, migrationMessage)
                }
            }
        }
    }

    private fun startNativeShell(firebaseUid: String, migrationMessage: String) {
        if (migrationMessage.startsWith("Không")) {
            Toast.makeText(this, migrationMessage, Toast.LENGTH_LONG).show()
        }
        // Bring a voice-wake request into the native assistant after capture/migration,
        // before Compose first reads the account-scoped Room repositories.
        dispatchPendingAssistantWake()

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

    private fun dispatchPendingAssistantWake() {
        val wake = try { NativeWakeRouter.consume(this) } catch (error: Throwable) {
            android.util.Log.e("ViluongNativeShell", "Could not consume native assistant wake.", error)
            null
        } ?: return
        val locked = wake.optBoolean("locked", false)
        if (locked) {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(true)
                setTurnScreenOn(true)
            } else {
                @Suppress("DEPRECATION")
                window.addFlags(
                    android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                        android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                )
            }
        }
        NativeShellNavigation.navigate("assistant")
        NativeAssistantWakeBus.deliver(wake)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra(EXTRA_WAKE_FROM_ASSISTANT, false) || NativeWakeRouter.hasPending(this)) {
            dispatchPendingAssistantWake()
        }
    }

    override fun requestEmbeddedBrowserPermissions(permissions: Array<String>, callback: Consumer<Boolean>) {
        if (isFinishing || isDestroyed || permissions.isEmpty()) {
            callback.accept(false)
            return
        }
        val allGranted = permissions.all {
            ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED
        }
        if (allGranted) {
            callback.accept(true)
            return
        }
        val previous = pendingBrowserPermissionCallback
        pendingBrowserPermissionCallback = callback
        previous?.accept(false)
        try {
            browserPermissionLauncher.launch(permissions)
        } catch (error: Throwable) {
            pendingBrowserPermissionCallback = null
            callback.accept(false)
            android.util.Log.w("ViluongNativeShell", "Could not request embedded browser permission.", error)
        }
    }

    override fun launchEmbeddedBrowserFileChooser(
        callback: ValueCallback<Array<Uri>>,
        params: WebChromeClient.FileChooserParams?
    ): Boolean {
        if (isFinishing || isDestroyed) {
            callback.onReceiveValue(null)
            return false
        }
        val previous = pendingBrowserFileChooser
        pendingBrowserFileChooser = callback
        previous?.onReceiveValue(null)
        return try {
            val intent = params?.createIntent()
                ?: Intent(Intent.ACTION_GET_CONTENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE)
            browserFileChooserLauncher.launch(intent)
            true
        } catch (error: Throwable) {
            pendingBrowserFileChooser = null
            callback.onReceiveValue(null)
            android.util.Log.w("ViluongNativeShell", "Could not open native browser file picker.", error)
            false
        }
    }

    override fun setVideoOrientationMode(mode: String) {
        runOnUiThread {
            requestedOrientation = if (mode.equals("landscape", true)) {
                ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
            } else {
                ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }
        }
    }

    private fun parseFileChooserResult(data: Intent?): Array<Uri>? {
        if (data == null) return null
        val result = ArrayList<Uri>()
        val clip: ClipData? = data.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let(result::add)
        }
        if (result.isEmpty()) data.data?.let(result::add)
        return result.takeIf { it.isNotEmpty() }?.toTypedArray()
    }

    override fun onResume() {
        super.onResume()
        ViLuongBridgePlugin.setAppInForeground(true)
        AudioCoordinator.getExistingInstance()?.setAppInForeground(true)
        // The legacy MainActivity no longer boots the foreground services.
        // Reconcile the single shared mic/TTS/media service from its preserved
        // Android preferences after the native UI is actually visible.
        AiForegroundService.reconcileBackgroundService(this, "native_shell_resume")
    }

    override fun onPause() {
        ViLuongBridgePlugin.setAppInForeground(false)
        AudioCoordinator.getExistingInstance()?.setAppInForeground(false)
        super.onPause()
    }

    override fun onDestroy() {
        pendingBrowserPermissionCallback?.accept(false)
        pendingBrowserPermissionCallback = null
        pendingBrowserFileChooser?.onReceiveValue(null)
        pendingBrowserFileChooser = null
        super.onDestroy()
    }
}
