import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sourcePath = resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/NativeBusinessDatabase.java',
);
const source = readFileSync(sourcePath, 'utf8');
const migrationPlugin = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java',
), 'utf8');
const migrationDao = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/NativeMigrationDao.java',
), 'utf8');
let assertions = 0;

function check(condition: boolean, label: string): void {
  assert.ok(condition, label);
  assertions += 1;
}

function between(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  assert.notEqual(from, -1, `Missing source section: ${start}`);
  const to = text.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `Missing end marker: ${end}`);
  return text.slice(from, to);
}

check(/version\s*=\s*3\s*,/.test(source), 'Room schema must advance only with the explicit additive browser-state migration');
for (const entity of [
  'NativeRecordEntity.class',
  'NativeStagingRecordEntity.class',
  'NativeOrderEntity.class',
  'NativeCustomerEntity.class',
  'NativeInventoryEntity.class',
  'NativeMigrationStateEntity.class',
  'NativeBrowserStateEntity.class',
]) {
  check(source.includes(entity), `Room database must register ${entity}`);
}

const migration = between(
  source,
  'private static final Migration MIGRATION_1_2',
  'public static NativeBusinessDatabase getInstance',
);
check(migration.includes('new Migration(1, 2)'),
  'Schema v1 to v2 migration must remain explicitly declared');
for (const step of [
  'rebuildRecords(db)',
  'rebuildStaging(db)',
  'rebuildOrders(db)',
  'rebuildCustomers(db)',
  'rebuildInventory(db)',
  'UPDATE native_migration_state SET schemaVersion = 2',
]) {
  check(migration.includes(step), `Migration must retain ${step}`);
}

const builder = between(
  source,
  'public static NativeBusinessDatabase getInstance',
  'private static boolean hasColumn',
);
check(builder.includes('Room.databaseBuilder('),
  'Room must be opened through the existing named database builder');
check(builder.includes('.addMigrations(MIGRATION_1_2, MIGRATION_2_3)'),
  'Database builder must register both explicit non-destructive Room migrations');
check(builder.includes('"viluong_business_native.db"'),
  'Existing Native DB filename must remain unchanged');
const browserMigration = between(source, 'private static final Migration MIGRATION_2_3', 'public static NativeBusinessDatabase getInstance');
check(browserMigration.includes('new Migration(2, 3)'), 'Browser persistence must declare the v2 to v3 migration.');
check(browserMigration.includes('CREATE TABLE IF NOT EXISTS native_browser_state'), 'Browser state must be added without rebuilding business tables.');
check(!builder.includes('fallbackToDestructiveMigration'),
  'Database opening must not use destructive migration fallback');

check(source.includes('db.query("PRAGMA table_info(" + table + ")")'),
  'Migration must inspect old table columns before selecting them');
check(source.includes('return hasColumn(db, table, column) ? column : fallback;'),
  'Optional legacy columns must use a compatible fallback when absent');

const tables = [
  { method: 'rebuildRecords', table: 'native_records', pk: 'PRIMARY KEY(uid, recordKey)' },
  { method: 'rebuildStaging', table: 'native_staging_records', pk: 'PRIMARY KEY(uid, recordKey, chunkIndex)' },
  { method: 'rebuildOrders', table: 'native_orders', pk: 'PRIMARY KEY(uid, id)' },
  { method: 'rebuildCustomers', table: 'native_customers', pk: 'PRIMARY KEY(uid, id)' },
  { method: 'rebuildInventory', table: 'native_inventory', pk: 'PRIMARY KEY(uid, id)' },
];

for (const { method, table, pk } of tables) {
  const body = between(
    source,
    `private static void ${method}(`,
    method === 'rebuildInventory' ? '\n}' : '\n    private static void ',
  );
  const nextTable = `${table}_new`;
  const orderedSteps = [
    `DROP TABLE IF EXISTS ${nextTable}`,
    `CREATE TABLE ${nextTable}`,
    `INSERT INTO ${nextTable}`,
    `FROM ${table}`,
    `DROP TABLE ${table}`,
    `ALTER TABLE ${nextTable} RENAME TO ${table}`,
  ];
  let previous = -1;
  for (const step of orderedSteps) {
    const index = body.indexOf(step);
    check(index >= 0 && index > previous,
      `${method} must preserve the copy-before-drop migration sequence: ${step}`);
    previous = index;
  }
  check(body.includes(pk), `${method} must retain the scoped primary key ${pk}`);
  check(body.includes(`source(db, "${table}",`),
    `${method} must account for legacy column variants while copying rows`);
}

assert.ok(source.includes('.addCallback(new RoomDatabase.Callback()'),
  'Room must run PII summary cleanup after its database is opened.');
assert.ok(source.includes('redactVerifiedPiiSummaries(database)'),
  'Room open callback must invoke the verified PII summary cleanup.');
assert.ok(source.includes('NativePayloadCipher.decrypt(iv, ciphertext)'),
  'PII summary cleanup must authenticate the encrypted payload before redacting old summary values.');


assert.ok(migrationPlugin.includes('verifyPublishedSnapshot(uid, dao, migrationRecordCount, orders.size()'),
  'Migration must read back every business snapshot record before setting verified=true.');
assert.ok(migrationDao.includes("recordKey NOT IN ('vl_notifications', 'vl_notification_logs', 'vl_proactive_notifs_v1', 'vl_proactive_suggestions', 'vl_recent_notifications')")
  && migrationDao.includes('int countMigrationRecords(String uid)'),
  'Only explicitly allowlisted Native side records may coexist with the initial business migration.');
assert.ok(migrationPlugin.includes('dao.countMigrationRecords(uid)')
  && migrationPlugin.includes('result.put("roomTotalRecordCount", roomTotalRecordCount)'),
  'Migration preflight must ignore side records for business overwrite detection while still reporting total Room rows.');
assert.ok(migrationPlugin.includes('retainedSideRecords.add(existing)')
  && migrationPlugin.includes('dao.insertRecords(retainedSideRecords)'),
  'Existing encrypted notification/history records must survive the initial snapshot publication.');
assert.ok(migrationPlugin.includes('NativePayloadCipher.decrypt(existing.payloadIv, existing.payloadCiphertext)')
  && migrationPlugin.includes('catch (Exception cryptoError)')
  && migrationPlugin.includes('Cannot authenticate retained Native side record before migration.'),
  'Retained encrypted side records must authenticate before migration publication.');
assert.ok(migrationPlugin.includes('!isPreMigrationSideRecordKey(key)')
  && migrationPlugin.includes('!isPreMigrationSideRecordKey(row.recordKey)'),
  'Migration checksum and read-back counts must exclude only the explicitly retained side-record keys.');
assert.ok(migrationPlugin.includes('"vl_notifications".equals(key)')
  && migrationPlugin.includes('"vl_notification_logs".equals(key)')
  && migrationPlugin.includes('"vl_proactive_notifs_v1".equals(key)')
  && migrationPlugin.includes('"vl_proactive_suggestions".equals(key)')
  && migrationPlugin.includes('"vl_recent_notifications".equals(key)'),
  'The side-record allowlist must remain narrowly scoped to Native Notification Reader and History.');
assert.ok(migrationPlugin.includes('state.verified = true;'),
  'Migration verified state must be assigned only after read-back succeeds.');
const publishIndex = migrationPlugin.indexOf('verifyPublishedSnapshot(uid, dao, migrationRecordCount, orders.size()');
const verifiedIndex = migrationPlugin.indexOf('state.verified = true;', publishIndex);
const saveStateIndex = migrationPlugin.indexOf('dao.saveMigrationState(state);', publishIndex);
assert.ok(publishIndex >= 0 && verifiedIndex > publishIndex && saveStateIndex > verifiedIndex,
  'Read-back verification must precede the verified flag and migration-state commit.');
assert.ok(migrationPlugin.includes('expectedChecksum.equals(toHex(digest.digest()))'),
  'Room read-back must authenticate the full source checksum.');
assert.ok(migrationPlugin.includes('dao.countOrders(uid) != expectedOrderCount')
  && migrationPlugin.includes('dao.countCustomers(uid) != expectedCustomerCount')
  && migrationPlugin.includes('dao.countInventory(uid) != expectedInventoryCount'),
  'Room read-back must compare typed business record counts.');
assert.ok(migrationPlugin.includes('Room read-back verification failed; migration transaction rolled back.'),
  'Any failed read-back must abort the migration transaction instead of publishing a false success.');

console.log(`Native Room schema migration contract: ${assertions + 6} assertions passed.`);
