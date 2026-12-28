import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'android/app/src/main/java/com/viluong/ai/business/';
const scheduler = readFileSync(root + 'NativeDriveSyncScheduler.java', 'utf8');
const worker = readFileSync(root + 'NativeDriveBackupWorker.java', 'utf8');
const tokenReader = readFileSync(root + 'NativeGoogleDriveTokenReader.java', 'utf8');
const database = readFileSync(root + 'NativeBusinessDatabase.java', 'utf8');
const repository = readFileSync(root + 'NativeSalesRepository.java', 'utf8');
const drivePlugin = readFileSync(root + 'NativeGoogleDrivePlugin.java', 'utf8');
const migration = readFileSync(root + 'NativeDataMigrationPlugin.java', 'utf8');
const gradle = readFileSync('android/app/build.gradle', 'utf8');

assert.ok(gradle.includes('androidx.work:work-runtime:2.11.1'),
  'Android app must include the WorkManager runtime.');
assert.ok(scheduler.includes('NetworkType.CONNECTED'),
  'Background Drive backup must wait for a connected network.');
assert.ok(scheduler.includes('setBackoffCriteria(BackoffPolicy.EXPONENTIAL'),
  'Transient background sync failures must use exponential backoff.');
assert.ok(scheduler.includes('ExistingWorkPolicy.REPLACE'),
  'Rapid Room mutations must coalesce into a latest-snapshot one-time worker.');
assert.ok(scheduler.includes('6, TimeUnit.HOURS'),
  'A periodic background backup must be registered.');
assert.ok(scheduler.includes('ExistingPeriodicWorkPolicy.KEEP'),
  'Periodic backup registration must not create duplicate schedules.');
assert.ok(worker.includes('NativeGoogleDriveTokenReader.currentFirebaseUid()'),
  'Worker must derive the authenticated Firebase UID natively.');
assert.ok(worker.includes('NativeGoogleDriveTokenReader.readValidToken(getApplicationContext(), uid)'),
  'Worker must use the existing UID-bound encrypted Google token vault.');
assert.ok(worker.includes('database.runInTransaction') && worker.includes('snapshotHolder[0] = buildSnapshot'),
  'All Room datasets must be read inside one transaction for a consistent backup snapshot.');
assert.ok(worker.includes('NativeSalesRepository repository = new NativeSalesRepository(database)'),
  'Worker must build its snapshot from the canonical Room repository.');
assert.ok(worker.includes('repository.orders(uid)') && worker.includes('repository.customers(uid)')
  && worker.includes('repository.inventory(uid)'),
  'Worker must back up all three native business datasets.');
assert.ok(worker.includes('dao.getRecords(uid)'),
  'Worker must include the encrypted generic Room snapshot records.');
assert.ok(worker.includes('NativePayloadCipher.decrypt'),
  'Worker must decrypt Room payloads only through the existing Keystore cipher.');
assert.ok(worker.includes('if (!uid.equals(NativeGoogleDriveTokenReader.currentFirebaseUid()))'),
  'Worker must reject an account switch before every Google API request.');
assert.ok(worker.includes('if (status == 401 || status == 403) throw new AuthRequiredException()'),
  'Expired or unauthorized Google credentials must stop until reauthorization.');
assert.ok(worker.includes('status == 408 || status == 429 || status >= 500'),
  'Temporary server and throttling responses must be retried.');
assert.ok(worker.includes('return Result.retry()'),
  'Transient network failures must be handed back to WorkManager retry.');
assert.ok(worker.includes('X-HTTP-Method-Override') && worker.includes('overridePatch'),
  'Drive media updates must not rely on HttpURLConnection accepting PATCH directly.');
assert.ok(worker.includes('getTags().contains("vl-native-drive-backup-periodic")')
  && worker.includes('return Result.retry()'),
  'Periodic backup must remain retryable when the short-lived Google access token expires.');
assert.ok(worker.includes('ViLuongBUSINESS backup ') && worker.includes('localBackupDate()'),
  'Native background backup must use the existing daily filename recognized by the restore UI.');
assert.ok(worker.includes('DRIVE_UPLOAD + "/"') && worker.includes('uploadType=media'),
  'Worker must upload the JSON snapshot to the Drive backup file.');
assert.ok(worker.includes('private Object sanitize(Object value)'),
  'Native Drive backup must recursively sanitize nested JSON credentials.');
assert.ok(worker.includes('normalized.contains("apikey")') && worker.includes('normalized.endsWith("token")')
  && worker.includes('normalized.endsWith("password")'),
  'Native Drive backup must strip API keys, tokens, and passwords.');
assert.ok(worker.includes('googlepasswordmasked') && worker.includes('passwordmasked'),
  'Masked password display fields must remain compatible with the existing backup contract.');
assert.ok(!worker.includes('insertOrders(') && !worker.includes('clearOrders(')
  && !worker.includes('deleteOrderById('),
  'Background backup must never write, clear, or delete Room business data.');
assert.ok(tokenReader.includes('viluong_google_drive_auth_v1')
  && tokenReader.includes('viluong_google_drive_token_v1'),
  'Worker token reader must use the existing encrypted Google Drive vault.');
assert.ok(tokenReader.includes('if (!store.containsAlias(KEY_ALIAS))')
  && !tokenReader.includes('KeyGenerator'),
  'Worker token reads must fail closed and never recreate a missing Keystore key.');
assert.ok(database.includes('APP_CONTEXT = context.getApplicationContext()'),
  'Room singleton must retain application context for safe worker scheduling.');
assert.ok(repository.includes('NativeDriveSyncScheduler.requestSync(NativeBusinessDatabase.applicationContext())'),
  'Successful native CRUD persistence must enqueue a Drive backup.');
assert.ok(drivePlugin.includes('NativeDriveSyncScheduler.requestSync(getContext())'),
  'Restoring a valid existing token must queue the current Room snapshot immediately after upgrade.');
assert.ok(drivePlugin.includes('if (!token.isEmpty())') && drivePlugin.includes('NativeDriveSyncScheduler.schedulePeriodic(getContext())'),
  'Existing users with a restored valid Keystore token must receive periodic sync after upgrade.');
assert.ok(drivePlugin.includes('NativeDriveSyncScheduler.schedulePeriodic(getContext())')
  && drivePlugin.includes('NativeDriveSyncScheduler.requestSync(getContext())'),
  'Saving a fresh Google token must enable periodic and immediate background backup.');
assert.ok(migration.includes('NativeDriveSyncScheduler.requestSync(getContext())'),
  'Successful legacy Room migration and localStorage-to-Room sync must enqueue backup.');

console.log('Native WorkManager Drive backup: 33 assertions passed.');

const backupRun = worker.slice(
  worker.indexOf('private Result runBackup()'),
  worker.indexOf('private Result authRequiredResult()'),
);
const readiness = worker.slice(
  worker.indexOf('private boolean hasCompleteBusinessSnapshot('),
  worker.indexOf('private JSONObject buildSnapshot('),
);
assert.ok(backupRun.includes('database.runInTransaction') && backupRun.includes('dao.getRecords(uid)')
  && backupRun.includes('hasCompleteBusinessSnapshot(records, dao, uid)'),
  'Drive backup readiness and snapshot creation must use the same Room transaction.');
assert.ok(readiness.includes('hasSnapshotRecord(records, "vl_orders")')
  && readiness.includes('hasSnapshotRecord(records, "vl_customers")')
  && readiness.includes('hasSnapshotRecord(records, "vl_inventory")')
  && readiness.includes('dao.countOrders(uid) > 0')
  && readiness.includes('dao.countCustomers(uid) > 0')
  && readiness.includes('dao.countInventory(uid) > 0'),
  'A missing raw business snapshot may only fall back to non-empty typed Room rows.');
assert.ok(backupRun.includes('if (snapshotNotReady[0])')
  && backupRun.includes('return Result.retry();')
  && backupRun.indexOf('if (snapshotNotReady[0])') < backupRun.indexOf('byte[] bytes = snapshot.toString()'),
  'Side-record-only Room writes must defer Drive upload and retry instead of publishing a partial backup.');

assert.ok(worker.includes('validatedBusinessArray(rawRecords, "vl_orders"')
  && worker.includes('validatedBusinessArray(rawRecords, "vl_customers"')
  && worker.includes('validatedBusinessArray(rawRecords, "vl_inventory"'),
  'Native backup must require complete canonical snapshots for all three business datasets.');
assert.ok(worker.includes('typedRows.size() != source.length()')
  && worker.includes('ids.add(id)'),
  'Native backup must reject typed/raw count mismatches and missing or duplicate business IDs.');
assert.ok(worker.includes('private static final ReentrantLock BACKUP_LOCK')
  && worker.includes('if (!BACKUP_LOCK.tryLock()) return Result.retry()'),
  'One-time and periodic workers must not race to create duplicate same-day Drive files.');
assert.ok(worker.includes('selectedSize') && worker.includes('pageSize=100'),
  'When same-day duplicates already exist, native backup must reuse the largest file and leave duplicates untouched.');
assert.ok(worker.includes('vl_proactive_suggestions') && worker.includes('proactiveSuggestions'),
  'Native backup must preserve proactive notification suggestions when present in the Room snapshot.');
const proactiveSnapshot = worker.slice(
  worker.indexOf('Object canonicalProactiveSuggestions = null;'),
  worker.indexOf('private JSONArray validatedBusinessArray'),
);
assert.ok(proactiveSnapshot.includes('"vl_proactive_notifs_v1".equals(row.recordKey)'),
  'Native History canonical key must be recognized independently from its legacy alias.');
assert.ok(proactiveSnapshot.includes('if (hasCanonicalProactiveSuggestions) {')
  && proactiveSnapshot.includes('root.put("proactiveSuggestions", canonicalProactiveSuggestions);')
  && proactiveSnapshot.includes('} else if (hasLegacyProactiveSuggestions) {')
  && proactiveSnapshot.includes('root.put("proactiveSuggestions", legacyProactiveSuggestions);'),
  'Canonical Native History data must take precedence over the legacy alias in backup snapshots.');
const canonicalPublish = proactiveSnapshot.indexOf('if (hasCanonicalProactiveSuggestions) {');
const legacyPublish = proactiveSnapshot.indexOf('} else if (hasLegacyProactiveSuggestions) {');
assert.ok(canonicalPublish > proactiveSnapshot.indexOf('for (NativeRecordEntity row : records) {')
  && legacyPublish > canonicalPublish,
  'Proactive History aliases must be resolved after collecting both records, with canonical data taking precedence.');

assert.ok(worker.includes('existingSize > bytes.length')
  && worker.includes('new snapshot is smaller than the existing same-day Drive backup'),
  'Native backup must never overwrite a larger existing same-day Drive file with a smaller snapshot.');
assert.ok(worker.includes('root.put("orders", sanitize(validatedBusinessArray')
  && worker.includes('root.put("customers", sanitize(validatedBusinessArray')
  && worker.includes('root.put("inventory", sanitize(validatedBusinessArray'),
  'Business arrays in the exported JSON must pass through recursive credential sanitization.');
