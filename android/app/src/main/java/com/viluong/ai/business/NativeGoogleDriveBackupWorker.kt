package com.viluong.ai.business

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.google.firebase.auth.FirebaseAuth
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

/** Native daily Drive backup; Android WorkManager replaces the former WebView timer. */
internal class NativeGoogleDriveBackupWorker(
    context: Context,
    params: WorkerParameters
) : Worker(context, params) {
    override fun doWork(): Result {
        var uid = ""
        return try {
            uid = FirebaseAuth.getInstance().currentUser?.uid?.trim().orEmpty()
            if (uid.isBlank()) return Result.success()
            if (!NativeSettingsStore.getJson(applicationContext, "vl_settings").optBoolean("autoBackupEnabled", true)) {
                return Result.success()
            }
            NativeSalesRepository.sharedExecutor()
                .submit {
                    if (FirebaseAuth.getInstance().currentUser?.uid != uid) {
                        throw IllegalStateException("Tài khoản Firebase đã thay đổi; hủy sao lưu.")
                    }
                    val snapshot = NativeShellActionRouter.buildNativeBackupSnapshot(applicationContext)
                    val local = NativeLocalBackupArchive.save(applicationContext, snapshot)
                    val uploaded = NativeGoogleDriveClient.uploadBackup(applicationContext, snapshot.toString(), local.fileName)
                    val fileName = uploaded.optJSONObject("file")?.optString("name").orEmpty()
                    val now = Calendar.getInstance(VIETNAM)
                    val dateKey = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = VIETNAM }.format(now.time)
                    val timeLabel = SimpleDateFormat("HH:mm", Locale.US).apply { timeZone = VIETNAM }.format(now.time)
                    NativeSettingsStore.mergeJson(applicationContext, "vl_settings",
                        JSONObject()
                            .put("lastAutoBackupDate", dateKey)
                            .put("lastAutoBackupAttemptDate", dateKey)
                            .put("lastBackupFileName", fileName)
                            .put("lastBackupTime", timeLabel)
                            .put("lastSyncedAt", now.timeInMillis)
                    )
                    NativeSettingsStore.putJson(applicationContext, "vl_native_settings_drive_result",
                        JSONObject().put("ok", true).put("updatedAt", now.timeInMillis)
                            .put("message", "Đã lưu bản sao cục bộ và đồng bộ Google Drive lúc $timeLabel."))
                }
                .get(120, TimeUnit.SECONDS)
            Result.success()
        } catch (error: Throwable) {
            val message = error.cause?.message ?: error.message ?: "Lỗi sao lưu Google Drive."
            Log.w(TAG, "Native scheduled Google Drive backup failed.", error)
            if (uid.isNotBlank()) {
                NativeSettingsStore.putJson(applicationContext, "vl_native_settings_drive_result",
                    JSONObject().put("ok", false).put("updatedAt", System.currentTimeMillis())
                        .put("message", "Sao lưu Google Drive tự động chưa thành công: $message"))
            }
            if (message.contains("401") || message.contains("403") ||
                message.contains("chưa được cấp quyền", true) ||
                message.contains("token đã hết hạn", true)
            ) {
                val dateKey = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = VIETNAM }
                    .format(Calendar.getInstance(VIETNAM).time)
                NativeSettingsStore.mergeJson(applicationContext, "vl_settings",
                    JSONObject().put("lastAutoBackupAttemptDate", dateKey))
                Result.success()
            } else {
                Result.retry()
            }
        }
    }

    companion object {
        private const val TAG = "ViluongDriveBackup"
        private val VIETNAM: TimeZone = TimeZone.getTimeZone("Asia/Ho_Chi_Minh")
    }
}

internal object NativeDriveBackupScheduler {
    private const val UNIQUE_BACKUP = "viluong-native-google-drive-daily-backup"
    private val VIETNAM: TimeZone = TimeZone.getTimeZone("Asia/Ho_Chi_Minh")

    @JvmStatic
    fun schedule(context: Context) {
        val appContext = context.applicationContext
        val settings = NativeSettingsStore.getJson(appContext, "vl_settings")
        val workManager = WorkManager.getInstance(appContext)
        if (!settings.optBoolean("autoBackupEnabled", true)) {
            workManager.cancelUniqueWork(UNIQUE_BACKUP)
            return
        }
        val hour = settings.optInt("autoBackupHour", 23).coerceIn(0, 23)
        val now = Calendar.getInstance(VIETNAM)
        val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = VIETNAM }.format(now.time)
        val lastBackupDate = settings.optString("lastAutoBackupDate", "")
        val lastAttemptDate = settings.optString("lastAutoBackupAttemptDate", "")
        val shouldRunCatchUp = now.get(Calendar.HOUR_OF_DAY) >= hour &&
            lastBackupDate != today && lastAttemptDate != today
        val delay = if (shouldRunCatchUp) {
            5_000L
        } else {
            val target = (now.clone() as Calendar).apply {
                set(Calendar.HOUR_OF_DAY, hour)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
                if (!after(now)) add(Calendar.DAY_OF_YEAR, 1)
            }
            (target.timeInMillis - now.timeInMillis).coerceAtLeast(0L)
        }
        val request = PeriodicWorkRequestBuilder<NativeGoogleDriveBackupWorker>(24, TimeUnit.HOURS)
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        workManager.enqueueUniquePeriodicWork(UNIQUE_BACKUP, ExistingPeriodicWorkPolicy.UPDATE, request)
    }
}
