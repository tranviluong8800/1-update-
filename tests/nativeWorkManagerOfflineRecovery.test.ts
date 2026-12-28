import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workerPath = 'android/app/src/main/java/com/viluong/ai/business/NativeFirebaseSyncWorker.kt';
const worker = readFileSync(workerPath, 'utf8');
const start = worker.indexOf('internal class NativeFirebaseSyncWorker');
const schedulerStart = worker.indexOf('internal object NativeCloudSyncScheduler');
assert.ok(start >= 0 && schedulerStart > start, 'Native Firebase worker and scheduler must remain in the canonical Android source');

const doWork = worker.slice(worker.indexOf('override fun doWork(): Result'), worker.indexOf('private fun reconcile'));
assert.ok(doWork.includes('return try {'), 'Worker must catch transient Firebase/network failures');
assert.ok(doWork.includes('Result.retry()'), 'Transient failures must be retried by WorkManager');
assert.ok(!doWork.includes('runAttemptCount <'), 'Retries must not stop after an arbitrary attempt cap');
assert.ok(doWork.indexOf('uid = FirebaseAuth.getInstance().currentUser?.uid?.trim().orEmpty()') >
  doWork.indexOf('return try {'), 'Firebase initialization and auth lookup must be retryable');
assert.ok(doWork.includes('NativeSalesRepository.sharedExecutor()'), 'Cloud sync must serialize with native Room writes');

const scheduler = worker.slice(schedulerStart);
const periodicStart = scheduler.indexOf('PeriodicWorkRequestBuilder<NativeFirebaseSyncWorker>');
const immediateStart = scheduler.indexOf('OneTimeWorkRequestBuilder<NativeFirebaseSyncWorker>');
assert.ok(periodicStart >= 0 && immediateStart > periodicStart, 'Both periodic and immediate sync work must be scheduled');
const periodic = scheduler.slice(periodicStart, immediateStart);
const immediate = scheduler.slice(immediateStart);
const sharedConstraintsStart = scheduler.indexOf('val constraints = Constraints.Builder()');
const sharedConstraintsEnd = scheduler.indexOf('val periodic =', sharedConstraintsStart);
const sharedConstraints = scheduler.slice(sharedConstraintsStart, sharedConstraintsEnd);
assert.ok(sharedConstraints.includes('setRequiredNetworkType(NetworkType.CONNECTED)')
  && periodic.includes('.setConstraints(constraints)'),
  'Periodic sync must wait until Android reports a connected network');
assert.ok(immediate.includes('.setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())'),
  'Immediate sync must remain pending while offline and resume when connectivity returns');
assert.ok(periodic.includes('BackoffPolicy.EXPONENTIAL'), 'Periodic failures must use backoff');
assert.ok(immediate.includes('BackoffPolicy.EXPONENTIAL'), 'Immediate failures must use backoff');
assert.ok(scheduler.includes('enqueueUniquePeriodicWork('), 'Periodic recovery must survive app process death');
assert.ok(scheduler.includes('ExistingPeriodicWorkPolicy.KEEP'), 'Repeated app starts must not duplicate periodic schedules');
assert.ok(scheduler.includes('enqueueUniqueWork(UNIQUE_NOW, ExistingWorkPolicy.APPEND_OR_REPLACE, request)'),
  'CRUD-triggered sync requests must queue behind active sync rather than being discarded');

const main = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const repository = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java', 'utf8');
const login = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeLoginActivity.kt', 'utf8');
assert.ok(main.includes('NativeCloudSyncScheduler.schedule'), 'App startup must restore durable periodic sync');
assert.ok(repository.includes('NativeCloudSyncScheduler.syncNow'), 'Native CRUD commits must enqueue cloud sync');
assert.ok(login.includes('NativeCloudSyncScheduler.syncNow'), 'Successful sign-in must enqueue an immediate sync');

console.log('Native WorkManager offline/reconnect recovery contracts passed.');
