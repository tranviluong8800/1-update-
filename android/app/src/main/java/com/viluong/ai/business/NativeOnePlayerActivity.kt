package com.viluong.ai.business

import android.content.ComponentName
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.widget.Toast
import android.os.Build
import android.os.Bundle
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.delay
import java.util.Locale
import kotlin.math.max

/**
 * Native OnePlayer-inspired video surface for Vĩ Lương Business.
 *
 * Uses the existing NativeMusicPlaybackService MediaSession as the only
 * ExoPlayer owner. No second player engine or separate application is created.
 * Gesture and compact-control concepts are adapted from OnePlayer (Apache-2.0);
 * see the third-party notice added with this integration.
 */
class NativeOnePlayerActivity : ComponentActivity() {
    private var controller by mutableStateOf<MediaController?>(null)
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var playerView: PlayerView? = null
    private var requestedTitle: String = "Video"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getSystemService(android.app.NotificationManager::class.java)
                ?.createNotificationChannel(
                    android.app.NotificationChannel(
                        id.silu.browser.SiluApp.CH_WEB,
                        "Website notifications",
                        android.app.NotificationManager.IMPORTANCE_DEFAULT
                    )
                )
        }
        requestedTitle = intent.getStringExtra("title")?.takeIf { it.isNotBlank() } ?: "Video"
        volumeControlStream = AudioManager.STREAM_MUSIC
        startIncomingVideoPlayback(intent)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        hideSystemBars()

        setContent {
            MaterialTheme(colorScheme = darkColorScheme(
                background = Color(0xFF050914),
                surface = Color(0xE6162238),
                primary = Color(0xFF477DFF),
                onPrimary = Color.White,
                onBackground = Color.White,
                onSurface = Color.White
            )) {
                OnePlayerScreen(
                    controller = controller,
                    fallbackTitle = requestedTitle,
                    onClose = ::stopAndClose,
                    onPictureInPicture = ::enterPictureInPicture
                )
            }
        }
        connectSession()
    }

    /**
     * Forward Gallery / Files / Share intents to the one shared Media3 service.
     * The Activity is only a surface; it never constructs its own ExoPlayer.
     */
    private fun startIncomingVideoPlayback(incoming: Intent?) {
        if (incoming == null) return
        val action = incoming.action
        if (action != Intent.ACTION_VIEW && action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return

        var videoUri: Uri? = incoming.data
        if (videoUri == null && (action == Intent.ACTION_SEND || action == Intent.ACTION_SEND_MULTIPLE)) {
            try {
                videoUri = if (Build.VERSION.SDK_INT >= 33) {
                    incoming.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    incoming.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri
                }
            } catch (_: Throwable) { }
        }
        if (videoUri == null) {
            try {
                if (incoming.clipData != null && incoming.clipData!!.itemCount > 0) {
                    videoUri = incoming.clipData!!.getItemAt(0).uri
                }
            } catch (_: Throwable) { }
        }
        val source = videoUri ?: run {
            Toast.makeText(this, "Không nhận được tệp video.", Toast.LENGTH_SHORT).show()
            finish()
            return
        }
        val scheme = source.scheme?.lowercase(Locale.ROOT) ?: ""
        if (scheme !in setOf("content", "file", "http", "https")) {
            Toast.makeText(this, "Định dạng video không được hỗ trợ.", Toast.LENGTH_SHORT).show()
            finish()
            return
        }

        val grantFlags = incoming.flags and
            (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        if ((incoming.flags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0 &&
            (grantFlags and Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0 && scheme == "content") {
            try { contentResolver.takePersistableUriPermission(source, grantFlags) } catch (_: Throwable) { }
        }

        val mimeType = incoming.type?.takeIf { it.isNotBlank() } ?: try {
            contentResolver.getType(source)
        } catch (_: Throwable) { null }
        requestedTitle = incoming.getStringExtra(Intent.EXTRA_TITLE)?.takeIf { it.isNotBlank() }
            ?: source.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() }
            ?: "Video"

        try {
            val serviceIntent = Intent(this, NativeMusicPlaybackService::class.java).apply {
                this.action = "vl.media.START_VIDEO"
                putExtra("uri", source.toString())
                putExtra("title", requestedTitle)
                putExtra("artist", "Vĩ Lương Business")
                if (!mimeType.isNullOrBlank()) putExtra("mimeType", mimeType)
                setDataAndType(source, mimeType)
                if ((grantFlags and Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0) {
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(serviceIntent)
            else startService(serviceIntent)
        } catch (error: Throwable) {
            android.util.Log.e("VLOnePlayer", "Cannot start shared Media3 for incoming video", error)
            Toast.makeText(this, "Không mở được video bằng Media3.", Toast.LENGTH_SHORT).show()
            finish()
        }
    }

    private fun hideSystemBars() {
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    private fun connectSession() {
        val token = SessionToken(this, ComponentName(this, NativeMusicPlaybackService::class.java))
        controllerFuture = MediaController.Builder(this, token).buildAsync()
        controllerFuture?.addListener({
            if (isFinishing || isDestroyed) {
                controllerFuture?.let { MediaController.releaseFuture(it) }
                controllerFuture = null
                return@addListener
            }
            try {
                controller = controllerFuture?.get()
                playerView?.player = controller
            } catch (error: Throwable) {
                android.util.Log.e("VLOnePlayer", "Cannot connect to shared Media3 session", error)
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun stopAndClose() {
        try {
            startService(Intent(this, NativeMusicPlaybackService::class.java).apply {
                putExtra("control", "stop")
                putExtra("byUser", true)
            })
        } catch (error: Throwable) {
            android.util.Log.w("VLOnePlayer", "Could not stop shared Media3 session", error)
        }
        finish()
    }

    private fun enterPictureInPicture() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isFinishing || isInPictureInPictureMode) return
        try {
            enterPictureInPictureMode(
                android.app.PictureInPictureParams.Builder()
                    .setAspectRatio(Rational(16, 9))
                    .build()
            )
        } catch (error: Throwable) {
            android.util.Log.w("VLOnePlayer", "Picture-in-picture unavailable", error)
        }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (controller?.isPlaying == true) enterPictureInPicture()
    }

    override fun onStart() {
        super.onStart()
        ViLuongBridgePlugin.emitNativeVideoActivityActive(true)
        playerView?.player = controller
        hideSystemBars()
    }

    override fun onStop() {
        playerView?.player = null
        ViLuongBridgePlugin.emitNativeVideoActivityActive(false)
        super.onStop()
    }

    override fun onDestroy() {
        playerView?.player = null
        playerView = null
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        controller = null
        super.onDestroy()
    }

    @Composable
    private fun OnePlayerScreen(
        controller: MediaController?,
        fallbackTitle: String,
        onClose: () -> Unit,
        onPictureInPicture: () -> Unit
    ) {
        var controlsVisible by remember { mutableStateOf(true) }
        var currentPosition by remember { mutableStateOf(0L) }
        var duration by remember { mutableStateOf(0L) }
        var isPlaying by remember { mutableStateOf(controller?.isPlaying == true) }
        var resizeMode by remember { mutableStateOf(AspectRatioFrameLayout.RESIZE_MODE_FIT) }
        var playbackSpeed by remember { mutableStateOf(1f) }
        var speedMenuExpanded by remember { mutableStateOf(false) }
        var title by remember { mutableStateOf(fallbackTitle) }

        LaunchedEffect(controller) {
            while (controller != null) {
                currentPosition = controller.currentPosition.coerceAtLeast(0L)
                duration = controller.duration.takeIf { it != C.TIME_UNSET }?.coerceAtLeast(0L) ?: 0L
                isPlaying = controller.isPlaying
                controller.mediaMetadata.title?.toString()?.takeIf { it.isNotBlank() }?.let { title = it }
                delay(250)
            }
        }

        Box(Modifier.fillMaxSize().background(Color.Black)) {
            AndroidView(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(controller) {
                        detectTapGestures(
                            onTap = { controlsVisible = !controlsVisible },
                            onDoubleTap = { point ->
                                val length = controller?.duration?.takeIf { it != C.TIME_UNSET } ?: Long.MAX_VALUE
                                val offset = if (point.x < size.width / 2f) -10_000L else 10_000L
                                val target = (controller?.currentPosition ?: 0L) + offset
                                controller?.seekTo(target.coerceIn(0L, length.coerceAtLeast(0L)))
                                controlsVisible = true
                            },
                            onLongPress = {
                                val player = controller
                                if (player != null && player.isCommandAvailable(Player.COMMAND_SET_SPEED_AND_PITCH)) {
                                    val oldSpeed = player.playbackParameters.speed
                                    player.setPlaybackSpeed(2f)
                                    android.os.Handler(mainLooper).postDelayed({
                                        if (!isFinishing && !isDestroyed && player.isCommandAvailable(Player.COMMAND_SET_SPEED_AND_PITCH)) {
                                            player.setPlaybackSpeed(oldSpeed)
                                        }
                                    }, 1800L)
                                }
                            }
                        )
                    },
                factory = { context ->
                    PlayerView(context).apply {
                        useController = false
                        setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
                        setResizeMode(resizeMode)
                        player = controller
                        this@NativeOnePlayerActivity.playerView = this
                    }
                },
                update = { view ->
                    view.player = controller
                    view.setResizeMode(resizeMode)
                    this@NativeOnePlayerActivity.playerView = view
                }
            )

            if (controlsVisible) {
                Column(
                    Modifier
                        .align(Alignment.TopCenter)
                        .fillMaxWidth()
                        .background(Brush.verticalGradient(listOf(Color(0xF2000718), Color.Transparent)))
                        .padding(start = 18.dp, end = 18.dp, top = 22.dp, bottom = 34.dp)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Button(
                            onClick = onClose,
                            shape = RoundedCornerShape(24.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0x662C3A58)),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 14.dp, vertical = 7.dp)
                        ) { Text("‹  Đóng", color = Color.White) }
                        Spacer(Modifier.size(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text("VĨ LƯƠNG  ·  ONE PLAYER", color = Color(0xFFB8C9F8), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                            Text(title, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Button(
                            onClick = onPictureInPicture,
                            shape = RoundedCornerShape(18.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0x662C3A58)),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 7.dp)
                        ) { Text("Nổi", color = Color.White) }
                    }
                }

                Column(
                    Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xF2000718))))
                        .padding(horizontal = 20.dp, vertical = 20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(formatMediaTime(currentPosition), color = Color.White, fontSize = 12.sp)
                        Slider(
                            modifier = Modifier.weight(1f).padding(horizontal = 8.dp),
                            value = if (duration > 0) currentPosition.coerceIn(0L, duration).toFloat() else 0f,
                            onValueChange = { value -> if (duration > 0) controller?.seekTo(value.toLong()) },
                            valueRange = 0f..max(1f, duration.toFloat())
                        )
                        Text(formatMediaTime(duration), color = Color.White, fontSize = 12.sp)
                    }

                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Button(
                            onClick = { controller?.let { it.seekTo((it.currentPosition - 10_000L).coerceAtLeast(0L)) } },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0x55364B72)),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 17.dp, vertical = 11.dp)
                        ) { Text("−10", color = Color.White, fontSize = 15.sp) }
                        Spacer(Modifier.size(18.dp))
                        Button(
                            onClick = { controller?.let { if (it.isPlaying) it.pause() else it.play() } },
                            shape = RoundedCornerShape(50),
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF286CEB)),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 25.dp, vertical = 15.dp)
                        ) { Text(if (isPlaying) "Ⅱ" else "▶", color = Color.White, fontSize = 21.sp) }
                        Spacer(Modifier.size(18.dp))
                        Button(
                            onClick = { controller?.let { player ->
                                val length = player.duration.takeIf { it != C.TIME_UNSET } ?: Long.MAX_VALUE
                                player.seekTo((player.currentPosition + 10_000L).coerceAtMost(length))
                            } },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0x55364B72)),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 17.dp, vertical = 11.dp)
                        ) { Text("+10", color = Color.White, fontSize = 15.sp) }
                    }

                    Spacer(Modifier.height(12.dp))
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Button(
                            onClick = {
                                resizeMode = when (resizeMode) {
                                    AspectRatioFrameLayout.RESIZE_MODE_FIT -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                                    else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0x55364B72)),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 14.dp, vertical = 7.dp)
                        ) { Text(if (resizeMode == AspectRatioFrameLayout.RESIZE_MODE_FIT) "Vừa khung" else "Phóng đầy", color = Color.White, fontSize = 12.sp) }

                        Spacer(Modifier.size(12.dp))
                        Box {
                            Button(
                                onClick = { speedMenuExpanded = true },
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0x55364B72)),
                                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 14.dp, vertical = 7.dp)
                            ) { Text(String.format(Locale.US, "%.2gx", playbackSpeed), color = Color.White, fontSize = 12.sp) }
                            DropdownMenu(expanded = speedMenuExpanded, onDismissRequest = { speedMenuExpanded = false }) {
                                listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f).forEach { speed ->
                                    DropdownMenuItem(
                                        text = { Text(String.format(Locale.US, "%.2gx", speed)) },
                                        onClick = {
                                            if (controller?.isCommandAvailable(Player.COMMAND_SET_SPEED_AND_PITCH) == true) {
                                                controller?.setPlaybackSpeed(speed)
                                                playbackSpeed = speed
                                            }
                                            speedMenuExpanded = false
                                        }
                                    )
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(6.dp))
                    Text("Chạm màn hình để ẩn điều khiển  ·  Chạm đúp hai bên để tua 10 giây", color = Color(0xFFB9C6DD), fontSize = 10.sp)
                }
            }
        }
    }

    private fun formatMediaTime(positionMs: Long): String {
        val seconds = (positionMs.coerceAtLeast(0L) / 1000L)
        return String.format(Locale.US, "%02d:%02d", seconds / 60L, seconds % 60L)
    }
}
