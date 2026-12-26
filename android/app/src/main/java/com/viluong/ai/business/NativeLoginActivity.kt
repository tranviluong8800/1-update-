package com.viluong.ai.business

import android.content.Intent
import android.os.Bundle
import android.util.Log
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
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import kotlinx.coroutines.launch

/**
 * Native Google/Firebase sign-in entry, prepared for the native-only launcher.
 * It does not create a WebView or depend on the Capacitor bridge.
 */
class NativeLoginActivity : ComponentActivity() {
    private lateinit var credentialManager: CredentialManager
    private lateinit var firebaseAuth: FirebaseAuth

    private var busy by mutableStateOf(false)
    private var status by mutableStateOf("Đăng nhập bằng tài khoản Google để mở VĨ LƯƠNG BUSINESS.")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        credentialManager = CredentialManager.create(applicationContext)
        firebaseAuth = FirebaseAuth.getInstance()

        val currentUser = firebaseAuth.currentUser
        if (currentUser != null && currentUser.uid.isNotBlank()) {
            openNativeShell(currentUser.uid)
            return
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
                        openNativeShell(uid)
                    } else {
                        status = "Firebase đăng nhập thành công nhưng không trả về UID."
                    }
                } else {
                    Log.w(TAG, "Native Firebase Google sign-in failed", task.exception)
                    status = "Firebase từ chối đăng nhập. Kiểm tra Google provider, SHA-1/SHA-256 và google-services.json."
                }
            }
    }

    private fun openNativeShell(uid: String) {
        if (uid.isBlank()) {
            status = "Không có UID Firebase hợp lệ."
            busy = false
            return
        }
        startActivity(
            Intent(this, NativeShellActivity::class.java)
                .putExtra(NativeShellActivity.EXTRA_FIREBASE_UID, uid)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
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
