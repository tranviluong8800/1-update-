package com.viluong.ai.business;

import android.content.Context;
import android.util.Log;

import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import java.util.concurrent.TimeUnit;

/** Coalesces native Room changes into a network-constrained Google Drive backup. */
public final class NativeDriveSyncScheduler {
    private static final String TAG = "ViLuongDriveSync";
    private static final String UNIQUE_ONCE = "vl-native-drive-backup-once";
    private static final String UNIQUE_PERIODIC = "vl-native-drive-backup-periodic";

    private NativeDriveSyncScheduler() {}

    public static void requestSync(Context context) {
        if (context == null) return;
        try {
            Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
            OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(NativeDriveBackupWorker.class)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .addTag(UNIQUE_ONCE)
                .build();
            // REPLACE coalesces rapid CRUD changes into one latest-Room snapshot.
            WorkManager.getInstance(context.getApplicationContext())
                .enqueueUniqueWork(UNIQUE_ONCE, ExistingWorkPolicy.REPLACE, request);
        } catch (Throwable error) {
            // A local Room save must never fail because background scheduling is unavailable.
            Log.w(TAG, "Could not enqueue native Drive backup; periodic scheduling will retry.", error);
        }
    }

    public static void schedulePeriodic(Context context) {
        if (context == null) return;
        try {
            Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
            PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
                NativeDriveBackupWorker.class, 6, TimeUnit.HOURS
            ).setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .addTag(UNIQUE_PERIODIC)
                .build();
            WorkManager.getInstance(context.getApplicationContext())
                .enqueueUniquePeriodicWork(
                    UNIQUE_PERIODIC,
                    ExistingPeriodicWorkPolicy.KEEP,
                    request
                );
        } catch (Throwable error) {
            Log.w(TAG, "Could not schedule periodic native Drive backup.", error);
        }
    }
}
