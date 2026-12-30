import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
const drive = readFileSync(resolve(process.cwd(), 'src/services/googleDriveSync.ts'), 'utf8');
const loginRestoreModal = readFileSync(resolve(
  process.cwd(),
  'src/components/GoogleLoginRestoreModal.tsx',
), 'utf8');

let assertions = 0;
function check(condition: boolean, label: string): void {
  assert.ok(condition, label);
  assertions += 1;
}
function between(source: string, start: string, end: string): string {
  const startAt = source.indexOf(start);
  assert.notEqual(startAt, -1, `Missing source section: ${start}`);
  const endAt = source.indexOf(end, startAt + start.length);
  assert.notEqual(endAt, -1, `Missing end marker: ${end}`);
  return source.slice(startAt, endAt);
}

const applyMetadata = between(
  app,
  'const handleApplyFullRestoreSnapshot = (',
  'const handleRestoreBackupFromSettings = async',
);
check(applyMetadata.includes('restoreClearedHabitKeys(full.clearedHabitKeys)'),
  'Native Settings restore must apply cleared habit keys');
check(applyMetadata.includes('saveClassificationConfig(full.classification)'),
  'Native Settings restore must restore classification configuration');
check(applyMetadata.includes('sanitizeBackupSettings(full.settings as Partial<AppSettings>)'),
  'Native Settings restore must sanitize credential-shaped settings before applying React state');
check(applyMetadata.includes('applyClearedHabitKeysToSnapshot(full.learnedHabits, clearedHabitKeys)'),
  'Restored learned habits must respect the restored cleared-key set');

const restore = between(
  app,
  'const handleRestoreBackupFromSettings = async',
  'const handleRunSmartBackup =',
);
const roomRead = restore.indexOf('nativeReadBusinessRecordsFromRoom(uid)');
const roomWrite = restore.indexOf('nativeSyncBusinessRecordsToRoom(uid');
const localWrite = restore.indexOf('overwriteLocalDatabase(mergedSnapshot)');
const tombstoneClear = restore.indexOf('clearBusinessDeletionMarkers(uid)');
const apply = restore.indexOf('handleApplyFullRestoreSnapshot(mergedSnapshot)');
check(roomRead >= 0 && roomRead < roomWrite,
  'Native partial restore must read Room state before constructing the replacement');
check(roomWrite >= 0 && restore.indexOf('}, true);', roomWrite) > roomWrite,
  'Native restore must request authoritative replacement for the merged snapshot');
check(restore.includes('if (!synced)') && restore.includes('chưa áp dụng dữ liệu'),
  'A failed Room sync must stop restore before applying WebView state');
check(localWrite > roomWrite,
  'Full localStorage overwrite must occur only after Native Room sync succeeds');
check(tombstoneClear > roomWrite,
  'Deletion markers must not be cleared before the Room sync');
check(apply > roomWrite && apply > tombstoneClear,
  'React state and restored metadata must apply after Room sync and marker cleanup');
check(restore.includes('keepNotDeleted<Order>(baseOrders, deleted.orders)'),
  'Partial restore must retain current orders while respecting deletion markers');
check(restore.includes('keepNotDeleted<Customer>(baseCustomers, deleted.customers)'),
  'Partial restore must retain current customers while respecting deletion markers');
check(restore.includes('keepNotDeleted<InventoryItem>(baseInventory, deleted.inventory)'),
  'Partial restore must retain current inventory while respecting deletion markers');

const loginRestoreApply = between(
  loginRestoreModal,
  'const applySnapshotWithProgress = async',
  'const handleResolveNativeConflict = async',
);
check(loginRestoreModal.includes('onApplySnapshot: (snapshot: LocalDatabaseSnapshot) => void | Promise<void>'),
  'Login restore callback must support asynchronous Native persistence.');
check(loginRestoreApply.includes('await onApplySnapshot(snapshot)'),
  'Login restore must wait for the shared Room-backed restore transaction before showing success.');
check(!loginRestoreApply.includes('overwriteLocalDatabase('),
  'Login restore modal must not write localStorage ahead of Native Room.');
check(loginRestoreApply.indexOf('await onApplySnapshot(snapshot)') < loginRestoreApply.indexOf('setStep(\'restored_summary\')'),
  'Restore success summary must only appear after the shared restore callback resolves.');
check(app.includes('onApplySnapshot={handleRestoreBackupFromSettings}'),
  'Login onboarding restore must use the same verified Room-first handler as Settings restore.');
const overwrite = between(
  drive,
  'export function overwriteLocalDatabase(',
  'export async function restoreFromGoogleDrive(',
);
const validateAt = overwrite.indexOf('assertNativeBusinessRecordArrays(');
const firstWriteAt = overwrite.indexOf('localStorage.setItem(');
check(validateAt >= 0 && firstWriteAt > validateAt,
  'Google Drive restore must validate all business arrays before the first localStorage write');
check(overwrite.includes("localStorage.setItem('vl_cleared_habit_keys'"),
  'Google Drive restore must preserve cleared habit keys');
check(overwrite.includes("localStorage.setItem('vl_classification_config'"),
  'Google Drive restore must preserve classification configuration');
const sanitizeSettingsAt = overwrite.indexOf('settings: stripBackupCredentialFields(snapshot.settings)');
const writeSettingsAt = overwrite.indexOf("localStorage.setItem('vl_settings'");
check(sanitizeSettingsAt >= 0 && writeSettingsAt > sanitizeSettingsAt
  && overwrite.includes('JSON.stringify(safeSnapshot.settings)'),
  'Google Drive restore must strip credential-shaped settings before persisting legacy snapshots');

for (const field of ['clearedHabitKeys:', 'classification:']) {
  check(drive.includes(field),
    `Google Drive snapshot collection must include ${field.replace(':', '')}`);
}

console.log(`Restore metadata/order source contract: ${assertions} assertions passed.`);
