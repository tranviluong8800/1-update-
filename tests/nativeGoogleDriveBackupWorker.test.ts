import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const worker = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeGoogleDriveBackupWorker.kt',
  'utf8',
);
const main = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const login = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeLoginActivity.kt', 'utf8');
const router = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeShellActionRouter.kt', 'utf8');

assert.ok(worker.includes('NativeSalesRepository.sharedExecutor()'));
assert.ok(worker.includes('NativeShellActionRouter.buildNativeBackupSnapshot(applicationContext)'));
assert.ok(worker.includes('val local = NativeLocalBackupArchive.save(applicationContext, snapshot)'));
assert.ok(worker.includes('NativeGoogleDriveClient.uploadBackup(applicationContext, snapshot.toString(), local.fileName)'));
assert.ok(worker.includes('setRequiredNetworkType(NetworkType.CONNECTED)'));
assert.ok(worker.includes('PeriodicWorkRequestBuilder<NativeGoogleDriveBackupWorker>(24, TimeUnit.HOURS)'));
assert.ok(worker.includes('ExistingPeriodicWorkPolicy.UPDATE'));
assert.ok(worker.includes('setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL'));
assert.ok(worker.includes('autoBackupEnabled'));
assert.ok(worker.includes('lastAutoBackupDate'));
assert.ok(main.includes('NativeDriveBackupScheduler.schedule(getApplicationContext())'));
assert.ok(login.includes('NativeDriveBackupScheduler.schedule(applicationContext)'));
assert.ok(router.includes('NativeDriveBackupScheduler.schedule(appContext)'));
console.log('Native Google Drive WorkManager backup contracts passed.');
