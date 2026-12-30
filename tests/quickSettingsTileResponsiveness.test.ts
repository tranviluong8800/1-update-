import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/QuickAssistantTileService.java',
  'utf8',
);
const reader = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NotificationReaderTileService.java',
  'utf8',
);
const assistantService = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java',
  'utf8',
);
const notificationService = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java',
  'utf8',
);

for (const [name, source] of [['assistant', assistant], ['notification reader', reader]] as const) {
  assert.ok(source.includes('Executors.newSingleThreadExecutor()'), name + ' tile actions must run off the Quick Settings callback thread.');
  assert.ok(source.includes('showOptimisticState('), name + ' tile must publish the ON/OFF response immediately.');
  assert.ok(source.includes('pendingTileState'), name + ' tile must preserve the order of rapid repeated taps.');
  assert.ok(source.includes('requestTileSync(getApplicationContext())'), name + ' tile must reconcile its displayed state after background work.');
  assert.ok(!/Thread\.sleep|postDelayed\s*\(/.test(source), name + ' tile must not add artificial delays.');
}

assert.ok(assistant.includes('AiForegroundService.setBackgroundAssistantEnabled('), 'Assistant tile must still use the existing assistant lifecycle controller.');
assert.ok(assistantService.includes('svc.stopWakeAudioLoopAndReleaseMic()'), 'Assistant OFF must still release the existing single microphone owner.');
assert.ok(assistantService.includes('NotificationReaderService.isListenerConnected()'), 'Assistant OFF must preserve the independent notification reader.');
assert.ok(reader.includes('NotificationReaderService.setReaderEnabled('), 'Reader tile must still use the existing reader state controller.');
assert.ok(notificationService.includes('NotificationTtsQueue.stop(appContext)'), 'Reader OFF must still stop only the notification TTS queue.');
assert.ok(notificationService.includes('HourlyAnnouncementReceiver.onReaderEnabledChanged(appContext, enabled)'), 'Reader tile must retain hourly announcement synchronization.');
console.log('Quick Settings immediate-response regression checks passed.');
