import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const worker = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeFirebaseSyncWorker.kt',
  'utf8',
);
const gradle = readFileSync('android/app/build.gradle', 'utf8');
const main = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const rules = readFileSync('firestore.rules', 'utf8');
const nativeSettings = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt', 'utf8');
const driveWorker = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeGoogleDriveBackupWorker.kt', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const routerSource = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeShellActionRouter.kt', 'utf8');
const firebase = JSON.parse(readFileSync('firebase.json', 'utf8'));

assert.ok(gradle.includes("implementation 'com.google.firebase:firebase-firestore'"));
assert.ok(gradle.includes("implementation 'androidx.work:work-runtime:2.10.5'"));
assert.ok(worker.includes('FirebaseAuth.getInstance().currentUser?.uid'));
assert.ok(worker.includes('.collection("users").document(uid)'));
assert.ok(worker.includes('.collection("native_sync").document("business_snapshot")'));
assert.ok(worker.includes('localChanged && remoteChanged'));
assert.ok(worker.includes('runTransaction'));
assert.ok(worker.includes('actualRemoteUpdatedAt == expectedRemoteUpdatedAt'));
assert.ok(worker.includes('remote.getString("uid") == uid'));
assert.ok(worker.includes('remote.get("orders") is List<*>'));
assert.ok(worker.includes('tạm dừng để tránh mất dữ liệu'));
assert.ok(worker.includes('MAX_DOCUMENT_BYTES = 700 * 1024'));
assert.ok(worker.includes('repository.restoreSnapshot(uid, orders, customers, inventory)'));
assert.ok(worker.includes('Tasks.await(transaction, 60, TimeUnit.SECONDS)'));
assert.ok(worker.includes('tx.set(document, payload)'));
assert.ok(worker.includes('submit { synchronized(SYNC_LOCK) { reconcile(uid) } }'));
assert.ok(worker.includes('last_sync_'));
assert.ok(worker.includes('PeriodicWorkRequestBuilder<NativeFirebaseSyncWorker>(15, TimeUnit.MINUTES)'));
assert.ok(main.includes('NativeCloudSyncScheduler.schedule'));
assert.ok(main.includes('NativeDriveBackupScheduler.schedule'));
assert.ok(driveWorker.includes('Asia/Ho_Chi_Minh'));
assert.ok(driveWorker.includes('autoBackupEnabled'));
assert.ok(driveWorker.includes('NativeGoogleDriveClient.uploadBackup'));
assert.ok(driveWorker.includes('NativeShellActionRouter.buildNativeBackupSnapshot'));
assert.ok(driveWorker.includes('PeriodicWorkRequestBuilder<NativeGoogleDriveBackupWorker>(24, TimeUnit.HOURS)'));
assert.ok(driveWorker.includes('ExistingPeriodicWorkPolicy.UPDATE'));
assert.ok(driveWorker.includes('setInitialDelay(delay, TimeUnit.MILLISECONDS)'));
assert.ok(driveWorker.includes('BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS'));
assert.ok(app.includes('isNativeAndroid() || settings.autoBackupEnabled === false'));
assert.ok(routerSource.includes('internal fun buildNativeBackupSnapshot(context: Context)'));
assert.ok(routerSource.includes('NativeDriveBackupScheduler.schedule(appContext)'));
assert.ok(worker.includes('@JvmStatic\n    fun schedule(context: Context)'));
const router = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeShellActionRouter.kt', 'utf8');
assert.ok(router.includes('settings:syncFirebaseNow'));
assert.ok(router.includes('NativeCloudSyncScheduler.syncNow(context)'));
assert.ok(router.includes('settings:getFirebaseSyncStatus'));
assert.ok(nativeSettings.includes('settings:syncFirebaseNow'));
assert.ok(nativeSettings.includes('Đồng bộ ngay'));
assert.ok(nativeSettings.includes('vl_native_firebase_sync_status'));
assert.equal(firebase.firestore.rules, 'firestore.rules');
assert.ok(rules.includes('request.auth.uid == userId'));
assert.ok(rules.includes('allow read, write: if false'));

const salesRepository = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java', 'utf8');
const database = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeBusinessDatabase.java', 'utf8');
const login = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeLoginActivity.kt', 'utf8');
const migrationPlugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java', 'utf8');
assert.ok(worker.includes('NativeSalesRepository.sharedExecutor()'));
assert.ok(worker.includes('val uploadedAt = upload(document, uid, localOrders, localCustomers, localInventory, remoteUpdatedAt)'));
assert.ok(worker.includes('markSynced(uid, uploadedAt'));
assert.ok(worker.includes('return uploadedAt'));
assert.ok(!worker.includes('runAttemptCount < 5'));
assert.ok(worker.includes('ExistingWorkPolicy.APPEND_OR_REPLACE'));
assert.ok(worker.includes('setRequiredNetworkType(NetworkType.CONNECTED)'));
assert.ok(worker.includes('BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS'));
assert.ok(salesRepository.includes('NativeCloudSyncScheduler.syncNow(NativeBusinessDatabase.getApplicationContext())'));
assert.ok(salesRepository.includes('persist(safeUid, nextOrders, nextCustomers, nextInventory, false)'));
assert.ok(database.includes('public static Context getApplicationContext()'));
assert.ok(login.includes('NativeCloudSyncScheduler.syncNow(applicationContext)'));
assert.ok(migrationPlugin.includes('NativeCloudSyncScheduler.syncNow(getContext().getApplicationContext())'));

console.log('Native Firebase Room sync guard contracts passed.');
