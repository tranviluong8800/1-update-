import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

const manifest = read('android/app/src/main/AndroidManifest.xml');
const listener = read('android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java');
const tile = read('android/app/src/main/java/com/viluong/ai/business/NotificationReaderTileService.java');
const queue = read('android/app/src/main/java/com/viluong/ai/business/NotificationTtsQueue.kt');
const activity = read('android/app/src/main/java/com/viluong/ai/business/MainActivity.java');
const hourly = read('android/app/src/main/java/com/viluong/ai/business/HourlyAnnouncementReceiver.java');

const listenerBlock = manifest.match(/<service[\s\S]*?android:name="\.NotificationReaderService"[\s\S]*?<\/service>/)?.[0] ?? '';
const tileBlock = manifest.match(/<service[\s\S]*?android:name="\.NotificationReaderTileService"[\s\S]*?<\/service>/)?.[0] ?? '';

assert.ok(listenerBlock.includes('android.permission.BIND_NOTIFICATION_LISTENER_SERVICE'));
assert.ok(listenerBlock.includes('android.service.notification.NotificationListenerService'));
assert.ok(listenerBlock.includes('android:exported="false"'));
assert.ok(!manifest.includes('<uses-permission android:name="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"'));

assert.ok(tileBlock.includes('android.permission.BIND_QUICK_SETTINGS_TILE'));
assert.ok(tileBlock.includes('android.service.quicksettings.action.QS_TILE'));
assert.ok(tileBlock.includes('android.service.quicksettings.ACTIVE_TILE'));
assert.ok(tileBlock.includes('android:value="true"'));
assert.ok(tileBlock.includes('android:exported="true"'));

assert.ok(tile.includes('NotificationReaderService.isNotificationAccessGranted(this)'));
assert.ok(tile.includes('NotificationReaderService.isListenerConnected()'));
assert.ok(tile.includes('tile.setLabel("Đọc tin + giờ")'));
assert.ok(/boolean active = readerEnabled/.test(tile), 'The shared tile must stay active for hourly announcements even without Notification Access.');
assert.ok(tile.includes('Shared notification + hourly reader changed'));
assert.ok(tile.includes('if (!nextEnabled)'));
assert.ok(listener.includes('HourlyAnnouncementReceiver.onReaderEnabledChanged(appContext, enabled)'));
assert.ok(hourly.includes('NotificationReaderService.isReaderEnabled(context)'));
assert.ok(hourly.includes('NotificationReaderService.isReaderEnabled(app)'));
assert.ok(hourly.includes('public static void onReaderEnabledChanged(Context context, boolean enabled)'));
assert.ok(hourly.includes('Hourly announcements saved but paused with the shared reader switch OFF'));
assert.ok(tile.includes('Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS'));
assert.ok(tile.includes('NotificationReaderService.ensureRebindIfPermitted(this)'));

assert.ok(listener.includes('manager.isNotificationListenerAccessGranted(component)'));
assert.ok(listener.includes('ComponentName.unflattenFromString(entry.trim())'));
assert.ok(listener.includes('NotificationReaderTileService.requestTileSync(this)'));
assert.ok(listener.includes('NotificationTtsQueue.enqueue(this, spoken)'));
assert.ok(listener.includes('NotificationTtsQueue.stop(this)'));

const postedStart = listener.indexOf('public void onNotificationPosted(StatusBarNotification sbn)');
const removedStart = listener.indexOf('public void onNotificationRemoved(StatusBarNotification sbn)', postedStart);
const posted = listener.slice(postedStart, removedStart > postedStart ? removedStart : undefined);
assert.ok(!posted.includes('listenerConnected = true'), 'A notification callback must not fake the listener-connected state');

const audioCoordinator = read('android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java');
assert.ok(queue.includes('AudioCoordinator.getInstance(context.applicationContext)'));
assert.ok(queue.includes('.enqueueNotificationSpeech(clean, interruptReplayBatch)'));
assert.ok(queue.includes('stopNotificationTtsOnly()'));
assert.ok(!queue.includes('TextToSpeech(') && !queue.includes('requestAudioFocus'),
  'Notification Reader must not create a second TTS engine or an independent audio-focus owner.');
assert.ok(audioCoordinator.includes('private final Queue<SpeechItem> assistantQueue')
  && audioCoordinator.includes('private final Queue<SpeechItem> notificationQueue')
  && audioCoordinator.includes('public boolean isNotificationTtsSpeaking()'),
  'The shared native TTS owner must keep assistant and notification speech in separate queues/channels.');
assert.ok(!/AssistantWork|createOrder|OrderRepository|analyzeNotificationForProactivePrompt/i.test(queue));

assert.ok(activity.includes('NotificationReaderTileService.requestTileSync(getApplicationContext())'));
console.log('Notification Reader Quick Settings + isolated TTS guards: all assertions passed.');
