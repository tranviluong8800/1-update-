package com.viluong.ai.business

import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Opens direct video playback through the single native Media3 service.
 * The existing Capacitor bridge and native Compose shell share the same service.
 */
internal object NativeMediaLauncher {
    private const val ACTION_START_VIDEO = "vl.media.START_VIDEO"

    fun openDirectVideo(context: Context, rawUrl: String, title: String): String? {
        val url = rawUrl.trim()
        if (!NativeDirectVideoSource.isAllowedHttpUrl(url)) {
            return "Video cần URL HTTP/HTTPS trực tiếp hợp lệ."
        }

        val mimeType = NativeDirectVideoSource.mimeTypeForUrl(url)
        val serviceIntent = Intent(context, NativeMusicPlaybackService::class.java).apply {
            action = ACTION_START_VIDEO
            putExtra("url", url)
            putExtra("title", title.trim().ifBlank { "Video" })
            putExtra("artist", "Vĩ Lương Business")
            putExtra("mimeType", mimeType)
        }

        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent)
            } else {
                context.startService(serviceIntent)
            }

            val playerIntent = Intent(context, NativeVideoPlayerActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            context.startActivity(playerIntent)
            null
        } catch (error: Throwable) {
            // Do not leave audio/video running invisibly when the player UI
            // could not be opened after the service accepted the request.
            try {
                context.startService(
                    Intent(context, NativeMusicPlaybackService::class.java)
                        .putExtra("control", "stop")
                        .putExtra("byUser", false)
                )
            } catch (_: Throwable) {
            }
            "Không mở được trình phát Media3: ${error.message ?: "lỗi Android"}"
        }
    }
}
