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
console.log('Pre-Room backup archive non-destructive collision guard: 6 assertions passed.');
