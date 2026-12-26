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
assert.ok(/permissionGranted\s*&&\s*listenerConnected\s*&&\s*readerEnabled/.test(tile));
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

assert.ok(queue.includes('private var engine: TextToSpeech?'));
assert.ok(queue.includes('private val pending = ArrayDeque<String>()'));
assert.ok(queue.includes('manager.requestAudioFocus(request)'));
assert.ok(queue.includes('manager.abandonAudioFocusRequest(it)'));
assert.ok(queue.includes('manager.abandonAudioFocus(focusChangeListener)'));
assert.ok(queue.includes('NotificationReaderService.isListenerConnected()'));
assert.ok(!/AssistantWork|createOrder|OrderRepository|analyzeNotificationForProactivePrompt/i.test(queue));

assert.ok(activity.includes('NotificationReaderTileService.requestTileSync(getApplicationContext())'));
console.log('Notification Reader Quick Settings + isolated TTS guards: all assertions passed.');
