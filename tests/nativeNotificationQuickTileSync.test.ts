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
const app = read('src/App.tsx');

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

assert.ok(queue.includes('private var engine: TextToSpeech?'));
assert.ok(queue.includes('private val pending = ConcurrentLinkedDeque<String>()'));
assert.ok(queue.includes('manager.requestAudioFocus(request)'));
assert.ok(queue.includes('manager.abandonAudioFocusRequest(it)'));
assert.ok(queue.includes('manager.abandonAudioFocus(focusChangeListener)'));
assert.ok(queue.includes('NotificationReaderService.isListenerConnected()'));
assert.ok(!/AssistantWork|createOrder|OrderRepository|analyzeNotificationForProactivePrompt/i.test(queue));

assert.ok(activity.includes('NotificationReaderTileService.requestTileSync(getApplicationContext())'));
assert.ok(app.includes('quickSettingsStateHydratedRef.current = true'), 'Native reader state must hydrate before app settings can write to it.');
assert.ok(app.includes('const setReaderEnabled = bridge.setNotificationReaderEnabled.bind(bridge)'), 'The app must bind the native reader setter before invoking it.');
assert.ok(app.includes('return setReaderEnabled({ enabled: desired })'), 'App switch changes must update the same native reader state used by the Tile.');
assert.ok(app.includes('state.notificationReaderEnabled !== desired'), 'App/native reconciliation must compare state before writing to avoid feedback loops.');
assert.ok(app.includes("addListener?.('quickSettingsFeatureStateChanged'"), 'Tile changes must be observed while the app is open.');
assert.ok(app.includes('applyReaderState(state.notificationReaderEnabled)'), 'Tile changes must be mirrored into persisted AppSettings.');
console.log('Notification Reader Quick Settings + isolated TTS guards: all assertions passed.');
