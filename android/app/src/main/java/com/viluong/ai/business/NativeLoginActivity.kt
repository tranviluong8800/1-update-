package com.viluong.ai.business

import android.content.Intent
import android.os.Bundle
import android.util.Log
import android.app.Activity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.credentials.Credential
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialException
import androidx.lifecycle.lifecycleScope
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import com.google.firebase.auth.FirebaseAuth
import org.json.JSONObject
import com.google.firebase.auth.GoogleAuthProvider
import kotlinx.coroutines.launch

/**
 * Native Google/Firebase sign-in entry, prepared for the native-only launcher.
 * It does not create a WebView or depend on the Capacitor bridge.
 */
class NativeLoginActivity : ComponentActivity() {
    private lateinit var credentialManager: CredentialManager
    private lateinit var firebaseAuth: FirebaseAuth
    private lateinit var googleAuthorizationLauncher: ActivityResultLauncher<IntentSenderRequest>
    private var pendingAuthorizationUid: String = ""
    private var authorizationOnly: Boolean = false

    private var busy by mutableStateOf(false)
    private var status by mutableStateOf("Đăng nhập bằng tài khoản Google để mở VĨ LƯƠNG BUSINESS.")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        credentialManager = CredentialManager.create(applicationContext)
        firebaseAuth = FirebaseAuth.getInstance()
        authorizationOnly = intent.getBooleanExtra(EXTRA_AUTH_ONLY, false)
        googleAuthorizationLauncher = registerForActivityResult(
            ActivityResultContracts.StartIntentSenderForResult()
        ) { result ->
            if (result.resultCode != Activity.RESULT_OK || result.data == null) {
                busy = false
                status = "Chưa cấp quyền truy cập Google Drive. Hãy thử kết nối lại để dùng sao lưu Google Drive."
                publishGoogleAuthFailure(status)
                return@registerForActivityResult
            }
            try {
                val authorization = Identity.getAuthorizationClient(this)
                    .getAuthorizationResultFromIntent(result.data)
                finishGoogleAuthorization(authorization, pendingAuthorizationUid)
            } catch (error: Throwable) {
                Log.w(TAG, "Google API authorization result could not be read", error)
                busy = false
                status = "Không đọc được quyền Google đã cấp. Hãy thử lại."
                publishGoogleAuthFailure(status)
            }
        }

        setContent {
            ViluongNativeTheme {
                NativeLoginScreen(
                    busy = busy,
                    status = status,
                    onGoogleSignIn = ::beginGoogleSignIn,
                    onCompatibilityMode = ::openCompatibilityLogin
                )
            }
        }

        val currentUser = firebaseAuth.currentUser
        if (currentUser != null && currentUser.uid.isNotBlank()) {
            continueAfterFirebaseSignIn(currentUser.uid)
        }
    }

    private fun beginGoogleSignIn() {
        if (busy) return
        busy = true
        status = "Đang mở đăng nhập Google…"

        lifecycleScope.launch {
            try {
                val googleOption = GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(getString(R.string.default_web_client_id))
                    .setAutoSelectEnabled(false)
                    .build()
                val request = GetCredentialRequest.Builder()
                    .addCredentialOption(googleOption)
                    .build()
                val response = credentialManager.getCredential(
                    context = this@NativeLoginActivity,
                    request = request
                )
                authenticateFirebase(response.credential)
            } catch (error: GetCredentialException) {
                Log.w(TAG, "Native Google credential request failed", error)
                busy = false
                status = "Không lấy được tài khoản Google. Kiểm tra Google Play services và thử lại."
            } catch (error: Throwable) {
                Log.e(TAG, "Native Google sign-in could not start", error)
                busy = false
                status = "Không thể đăng nhập Google trên thiết bị này. Anh có thể mở chế độ tương thích."
            }
        }
    }

    private fun authenticateFirebase(credential: Credential) {
        if (credential !is CustomCredential ||
            credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
            busy = false
            status = "Google không trả về thông tin đăng nhập hợp lệ. Vui lòng thử lại."
            return
        }

        val googleToken = try {
            GoogleIdTokenCredential.createFrom(credential.data).idToken
        } catch (error: Throwable) {
            Log.w(TAG, "Could not parse native Google ID token", error)
            busy = false
            status = "Không đọc được thông tin tài khoản Google."
            return
        }

        if (googleToken.isBlank()) {
            busy = false
            status = "Google không cấp ID token. Kiểm tra cấu hình OAuth của Firebase."
            return
        }

        val firebaseCredential = GoogleAuthProvider.getCredential(googleToken, null)
        firebaseAuth.signInWithCredential(firebaseCredential)
            .addOnCompleteListener(this) { task ->
                busy = false
                if (task.isSuccessful) {
                    val uid = firebaseAuth.currentUser?.uid.orEmpty()
                    if (uid.isNotBlank()) {
                        continueAfterFirebaseSignIn(uid)
                    } else {
                        status = "Firebase đăng nhập thành công nhưng không trả về UID."
                    }
                } else {
                    Log.w(TAG, "Native Firebase Google sign-in failed", task.exception)
                    status = "Firebase từ chối đăng nhập. Kiểm tra Google provider, SHA-1/SHA-256 và google-services.json."
                }
            }
    }

    /**
     * Firebase is the only requirement for opening the offline-first Native app.
     * Drive/Calendar/Contacts OAuth is an optional integration and can be connected
     * later from Native Settings. The settings-only authorization flow still asks
     * for those scopes and reports its result to the open Native shell.
     */
    private fun continueAfterFirebaseSignIn(uid: String) {
        if (uid.isBlank() || uid != firebaseAuth.currentUser?.uid) {
            busy = false
            status = "Phiên Firebase đã thay đổi. Hãy đăng nhập lại."
            return
        }
        // A newly authenticated account should not wait for the next periodic
        // interval; the worker still enforces UID-scoped Room/Firestore safety.
        NativeCloudSyncScheduler.syncNow(applicationContext)
        if (authorizationOnly) {
            busy = true
            status = "Đang kết nối Google Drive, Lịch và Danh bạ…"
            ensureGoogleApiScopes(uid)
        } else {
            openNativeShell(uid)
        }
    }

    private fun ensureGoogleApiScopes(uid: String) {
        if (uid.isBlank() || uid != firebaseAuth.currentUser?.uid) {
            busy = false
            status = "Phiên Firebase đã thay đổi. Hãy đăng nhập lại."
            return
        }
        pendingAuthorizationUid = uid
        try {
            val saved = NativeGoogleDriveTokenVault.get(this)
            if (saved.optBoolean("valid", false) && saved.optString("accountUid") == uid) {
                completeNativeGoogleConnection(uid)
                return
            }
        } catch (error: Throwable) {
            Log.w(TAG, "Could not read Google Drive access token vault", error)
        }

        val scopes = listOf(
            Scope("https://www.googleapis.com/auth/drive.file"),
            Scope("https://www.googleapis.com/auth/calendar.events"),
            Scope("https://www.googleapis.com/auth/contacts"),
            Scope("https://www.googleapis.com/auth/userinfo.email"),
            Scope("https://www.googleapis.com/auth/userinfo.profile")
        )
        val request = AuthorizationRequest.builder()
            .setRequestedScopes(scopes)
            .build()

        Identity.getAuthorizationClient(this)
            .authorize(request)
            .addOnSuccessListener { authorization ->
                if (authorization.hasResolution()) {
                    val pendingIntent = authorization.pendingIntent
                    if (pendingIntent == null) {
                        busy = false
                        status = "Google yêu cầu cấp quyền nhưng không trả về màn hình xác nhận."
                        publishGoogleAuthFailure(status)
                    } else {
                        try {
                            googleAuthorizationLauncher.launch(
                                IntentSenderRequest.Builder(pendingIntent.intentSender).build()
                            )
                        } catch (error: Throwable) {
                            Log.e(TAG, "Could not launch Google authorization UI", error)
                            busy = false
                            status = "Không mở được màn hình cấp quyền Google."
                            publishGoogleAuthFailure(status)
                        }
                    }
                } else {
                    finishGoogleAuthorization(authorization, uid)
                }
            }
            .addOnFailureListener { error ->
                Log.e(TAG, "Google OAuth scopes authorization failed", error)
                busy = false
                status = "Không lấy được quyền Google Drive. Kiểm tra Google Play services, OAuth client và thử lại."
                publishGoogleAuthFailure(status)
            }
    }

    private fun finishGoogleAuthorization(authorization: AuthorizationResult, expectedUid: String) {
        val currentUid = firebaseAuth.currentUser?.uid.orEmpty()
        if (expectedUid.isBlank() || expectedUid != currentUid) {
            busy = false
            status = "Tài khoản Firebase thay đổi trong lúc cấp quyền Google. Token không được lưu."
            publishGoogleAuthFailure(status)
            return
        }
        val accessToken = authorization.accessToken.orEmpty()
        if (accessToken.isBlank()) {
            busy = false
            status = "Google không trả access token cho Drive/Lịch/Danh bạ. Hãy cấp đủ quyền rồi thử lại."
            publishGoogleAuthFailure(status)
            return
        }
        try {
            NativeGoogleDriveTokenVault.save(this, accessToken, expectedUid, 3500)
            googleEmailFromFirebase()
            busy = false
            status = "Đã kết nối Google Drive và cấp quyền cần thiết."
            completeNativeGoogleConnection(expectedUid)
        } catch (error: Throwable) {
            Log.e(TAG, "Could not persist Google API access token", error)
            busy = false
            status = "Không lưu được token Google vào Android Keystore. Không mở ứng dụng khi Drive chưa sẵn sàng."
            publishGoogleAuthFailure(status)
        }
    }

    private fun publishGoogleAuthFailure(message: String) {
        if (!authorizationOnly) return
        try {
            NativeSettingsStore.putJson(this, "vl_native_settings_google_auth_result",
                JSONObject()
                    .put("updatedAt", java.time.Instant.now().toString())
                    .put("email", firebaseAuth.currentUser?.email.orEmpty())
                    .put("ok", false)
                    .put("message", message)
            )
        } catch (error: Throwable) {
            Log.e(TAG, "Could not return Google authorization result to Native Settings.", error)
        }
        finish()
    }

    private fun completeNativeGoogleConnection(uid: String) {
        // A refreshed Drive OAuth token can unblock a backup that previously waited
        // for authorization. Preserve today's successful backup marker to avoid duplicates.
        val backupSettings = NativeSettingsStore.getJson(this, "vl_settings")
        backupSettings.remove("lastAutoBackupAttemptDate")
        NativeSettingsStore.putJson(this, "vl_settings", backupSettings)
        NativeDriveBackupScheduler.schedule(applicationContext)
        if (authorizationOnly) {
            val email = firebaseAuth.currentUser?.email.orEmpty()
            NativeSettingsStore.putJson(this, "vl_native_settings_google_auth_result",
                JSONObject()
                    .put("updatedAt", java.time.Instant.now().toString())
                    .put("email", email)
                    .put("ok", true)
                    .put("message", "Đã kết nối Google Drive bằng tài khoản ${email.ifBlank { "Google hiện tại" }}.")
            )
            finish()
        } else {
            openNativeShell(uid)
        }
    }

    private fun googleEmailFromFirebase() {
        val email = firebaseAuth.currentUser?.email.orEmpty()
        if (email.isNotBlank()) {
            NativeSettingsStore.mergeJson(this, "vl_settings", org.json.JSONObject().put("googleEmail", email))
        }
    }

    private fun openNativeShell(uid: String) {
        if (uid.isBlank()) {
            status = "Không có UID Firebase hợp lệ."
            busy = false
            return
        }
        val migrationComplete = getSharedPreferences("vl_legacy_data_migration_v1", MODE_PRIVATE)
            .getBoolean("complete", false)
        val destination = if (migrationComplete) NativeShellActivity::class.java
            else NativeDataMigrationActivity::class.java
        startActivity(
            Intent(this, destination)
                .putExtra(NativeShellActivity.EXTRA_FIREBASE_UID, uid)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)
        )
        finish()
    }

    private fun openCompatibilityLogin() {
        startActivity(
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        finish()
    }

    companion object {
        const val EXTRA_AUTH_ONLY = "com.viluong.ai.business.EXTRA_AUTH_ONLY"
        private const val TAG = "ViluongNativeLogin"
    }
}

@Composable
private fun NativeLoginScreen(
    busy: Boolean,
    status: String,
    onGoogleSignIn: () -> Unit,
    onCompatibilityMode: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.linearGradient(
                    listOf(Color(0xFF102C55), Color(0xFF244B82), Color(0xFF543A91))
                )
            ),
        contentAlignment = Alignment.Center
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp),
            shape = RoundedCornerShape(28.dp),
            color = Color.White.copy(alpha = 0.94f),
            shadowElevation = 18.dp
        ) {
            Column(
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 30.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                Text(
                    "VĨ LƯƠNG",
                    color = Color(0xFF173C70),
                    fontSize = 29.sp,
                    fontWeight = FontWeight.Black
                )
                Text(
                    "BUSINESS",
                    color = Color(0xFF7850B5),
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    "Đăng nhập an toàn",
                    color = Color(0xFF24384F),
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    status,
                    color = Color(0xFF52677D),
                    fontSize = 12.sp,
                    textAlign = TextAlign.Center
                )
                Spacer(Modifier.height(4.dp))
                Button(
                    onClick = onGoogleSignIn,
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF244D83))
                ) {
                    if (busy) {
                        CircularProgressIndicator(
                            color = Color.White,
                            strokeWidth = 2.dp,
                            modifier = Modifier.height(20.dp)
                        )
                    } else {
                        Text("Tiếp tục với Google", fontWeight = FontWeight.Bold)
                    }
                }
                OutlinedButton(
                    onClick = onCompatibilityMode,
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth().height(46.dp),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Text("Mở chế độ tương thích")
                }
            }
        }
    }
}
