import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/NativeDatabaseBackupPlugin.java',
), 'utf8');
const nameAt = source.indexOf('new SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US)');
const archiveAt = source.indexOf('File archive = new File(outputRoot, archiveName);');
const collisionAt = source.indexOf('if (archive.exists()) {', archiveAt);
const renameAt = source.indexOf('if (!tempArchive.renameTo(archive))', archiveAt);
assert.ok(nameAt >= 0, 'Backup archive names must include millisecond precision');
assert.ok(archiveAt > nameAt, 'Archive path must use the high-resolution timestamp');
assert.ok(collisionAt > archiveAt && collisionAt < renameAt,
  'Archive collision must be checked before publishing the new ZIP');
const collisionBody = source.slice(collisionAt, renameAt);
assert.ok(collisionBody.includes('throw new IllegalStateException'),
  'Archive collision must fail safely');
assert.ok(!collisionBody.includes('archive.delete()'),
  'An existing verified archive must never be deleted on collision');
assert.ok(!source.includes('if (archive.exists() && !archive.delete())'),
  'Backup capture must not delete a previous archive to make room');
assert.ok(source.includes('new File(app.getFilesDir(), "VILUONG_BUSINESS_DB_BACKUP")'),
  'New raw pre-Room archives must be stored in app-private internal files storage.');
assert.ok(!source.includes('getExternalFilesDir(') && !source.includes('Environment.DIRECTORY_DOWNLOADS'),
  'New pre-Room archives must not be written to external Download storage.');
const fileProviderPaths = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/res/xml/file_paths.xml',
), 'utf8');
assert.ok(fileProviderPaths.includes('<files-path name="my_files" path="." />'),
  'FileProvider must continue granting temporary user-selected access to internal archive files.');
const backupRules = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/res/xml/backup_rules.xml',
), 'utf8');
const extractionRules = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/res/xml/data_extraction_rules.xml',
), 'utf8');
assert.ok(backupRules.includes('<exclude domain="file" path="VILUONG_BUSINESS_DB_BACKUP/" />')
  && extractionRules.includes('<exclude domain="file" path="VILUONG_BUSINESS_DB_BACKUP/" />'),
  'Internal raw database archives must remain excluded from Android system backup.');
console.log('Pre-Room backup archive safety: 11 assertions passed.');
