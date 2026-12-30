import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const dao = readFileSync(resolve(
  root,
  'android/app/src/main/java/com/viluong/ai/business/NativeMigrationDao.java',
), 'utf8');
const migrationPlugin = readFileSync(resolve(
  root,
  'android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java',
), 'utf8');

const entities = [
  { file: 'NativeRecordEntity.java', table: 'native_records', keys: ['uid', 'recordKey'] },
  { file: 'NativeStagingRecordEntity.java', table: 'native_staging_records', keys: ['uid', 'recordKey', 'chunkIndex'] },
  { file: 'NativeOrderEntity.java', table: 'native_orders', keys: ['uid', 'id'] },
  { file: 'NativeCustomerEntity.java', table: 'native_customers', keys: ['uid', 'id'] },
  { file: 'NativeInventoryEntity.java', table: 'native_inventory', keys: ['uid', 'id'] },
  { file: 'NativeMigrationStateEntity.java', table: 'native_migration_state', keys: ['uid'] },
];

let assertions = 0;
function check(condition: boolean, label: string): void {
  assert.ok(condition, label);
  assertions += 1;
}

for (const entity of entities) {
  const path = resolve(
    root,
    'android/app/src/main/java/com/viluong/ai/business',
    entity.file,
  );
  const source = readFileSync(path, 'utf8');
  const annotation = source.match(/@Entity\([^\n]*primaryKeys\s*=\s*\{([^}]*)\}/);
  check(Boolean(annotation), `${entity.file} must declare an explicit composite/account primary key`);
  const primaryKeys = (annotation?.[1] || '').split(',').map((key) => key.replace(/["\s]/g, ''));
  for (const key of entity.keys) {
    check(primaryKeys.includes(key),
      `${entity.file} primary key must include ${key}`);
  }
  check(source.includes(`tableName = "${entity.table}"`),
    `${entity.file} must remain mapped to ${entity.table}`);
}

// Every DAO query that touches a per-account table must constrain the UID.
// This includes reads, counts, updates and delete paths.
const queryLines = dao.split('\n').filter((line) => line.includes('@Query('));
for (const line of queryLines) {
  const tableMatches = Array.from(line.matchAll(/(?:FROM|UPDATE|INTO)\s+(native_[a-z_]+)/gi));
  if (tableMatches.length === 0) continue;
  check(/WHERE\s+uid\s*=\s*:uid/i.test(line),
    `DAO query must scope ${tableMatches.map((match) => match[1]).join(', ')} to the caller UID: ${line.trim()}`);
}
check(queryLines.length >= 15,
  'DAO must retain the expected scoped read/count/delete query surface');

const normalizedUidStart = migrationPlugin.indexOf('private String normalizedUid(PluginCall call)');
const currentUidStart = migrationPlugin.indexOf('private String currentFirebaseUid()', normalizedUidStart);
const toStagingStart = migrationPlugin.indexOf('private List<NativeStagingRecordEntity> toStagingRows(', currentUidStart);
check(normalizedUidStart >= 0 && currentUidStart > normalizedUidStart && toStagingStart > currentUidStart,
  'Room data plugin must read native Firebase identity next to its caller UID gate.');
const normalizedUidMethod = migrationPlugin.slice(normalizedUidStart, currentUidStart);
const currentUidMethod = migrationPlugin.slice(currentUidStart, toStagingStart);
check(normalizedUidMethod.includes('String authenticatedUid = currentFirebaseUid()')
  && normalizedUidMethod.includes('authenticatedUid.equals(requestedUid)'),
  'Caller-supplied UID must match the active native Firebase user.');
check(currentUidMethod.includes('FirebaseAuth')
  && currentUidMethod.includes('getCurrentUser')
  && currentUidMethod.includes('getMethod("getUid")'),
  'Room UID validation must use native FirebaseAuth identity, not a WebView-provided profile.');
check(currentUidMethod.includes('return "";'),
  'Missing native Firebase session must fail closed.');



check(dao.includes('@Insert(onConflict = OnConflictStrategy.ABORT) void insertStaging'),
  'Duplicate legacy chunks must abort instead of silently replacing an earlier staged chunk.');

console.log(`Native Room DAO UID isolation: ${assertions} assertions passed.`)
