import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
), 'utf8');

const queueStart = source.indexOf('private static MusicLaunchResult queueYouTubeUntilUnlock(');
const queueEnd = source.indexOf('public static void launchPendingYouTubeMediaIfUnlocked(', queueStart);
assert.ok(queueStart >= 0 && queueEnd > queueStart, 'Deferred media queue and consumer must exist');
const queue = source.slice(queueStart, queueEnd);
assert.ok(queue.includes('queryLength=" + safeQuery.length()'),
  'Deferred media diagnostics may expose query length but not search text');
assert.ok(!queue.includes('query=" + safeQuery'),
  'Raw deferred media search text must never be written to Logcat');
assert.ok(queue.includes('PENDING_MEDIA_QUERY, safeQuery'),
  'The pending request must still retain the search query for playback after unlock');

const consumerEnd = source.indexOf('public static MusicLaunchResult launchYouTubeMediaInternal(', queueEnd);
assert.ok(consumerEnd > queueEnd, 'Deferred media consumer boundary must exist');
const consumer = source.slice(queueEnd, consumerEnd);
assert.ok(consumer.includes('PENDING_MEDIA_TTL_MS'),
  'Deferred requests must have a finite retention period');
assert.ok(consumer.includes('System.currentTimeMillis() - savedAt > PENDING_MEDIA_TTL_MS'),
  'Requests older than the retention period must expire');
assert.ok(consumer.includes('remove(PENDING_MEDIA_QUERY).remove(PENDING_MEDIA_VIDEO_ID)'),
  'Expired requests must clear all queued media identifiers and query text');
assert.ok(consumer.includes('savedAt > 0L'),
  'Legacy requests without timestamps must remain consumable once for compatibility');

console.log('Native deferred media privacy/expiry: 8 assertions passed.');
