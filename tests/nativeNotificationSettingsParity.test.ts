import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeNotificationScreen.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const web = readFileSync('src/components/TabNotifications.tsx', 'utf8');
const service = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java',
  'utf8',
);

assert.ok(native.includes('var readMode by remember'), 'Native Notification screen must keep the read mode state.');
assert.ok(native.includes('var readDuringDnd by remember'), 'Native Notification screen must keep DND preference state.');
assert.ok(native.includes('readNativeWebStorage(activity, "vl_settings")'), 'Native Notification screen must hydrate from the shared App settings store.');
assert.ok(native.includes('saved.optString("notificationReadMode", "selected")'), 'Native Notification screen must restore the shared notification mode.');
assert.ok(native.includes('saved.optBoolean("readNotificationsDuringDnd", false)'), 'Native Notification screen must restore the shared DND preference.');
for (const [id, label] of [
  ['all', 'Tất cả'],
  ['selected', 'App đã chọn'],
  ['important', 'Quan trọng'],
  ['off', 'Tắt đọc'],
]) {
  assert.ok(native.includes('Triple("' + id + '", "' + label + '"'), 'Native Notification screen must expose the ' + id + ' read mode.');
}
assert.ok(native.includes('dispatchNativeWebEvent('), 'Native mode changes must use the existing WebView shell event.');
assert.ok(native.includes('"vl-native-settings-updated"'), 'Native mode changes must update the shared App settings state.');
assert.ok(native.includes('JSONObject().put("notificationReadMode", mode)'), 'Native must persist read mode through the existing settings event.');
assert.ok(native.includes('JSONObject().put("readNotificationsDuringDnd", enabled)'), 'Native must persist the DND override through the existing settings event.');
assert.ok(native.includes('fun refresh() {'), 'Native Notification screen must keep the system listener refresh routine.');
assert.ok(native.includes('loadSharedNotificationSettings()'), 'Native Notification screen must refresh mode settings when the Activity resumes.');
assert.ok(native.includes('NotificationReaderService.setReaderEnabled(context, enabled, "native_screen")'), 'The reader switch must control only NotificationReaderService and not Assistant wake listening.');
assert.ok(native.includes('item.optBoolean("readAloud", item.optBoolean("read", false))'), 'Native item conversion must preserve a stored read marker instead of forcibly resetting it to unread.');
assert.ok(native.includes('readNativeWebStorage(activity, "vl_monitored_apps")'), 'Native Notification screen must load the existing monitored-app list.');
assert.ok(native.includes('var monitoredApps by remember'), 'Native Notification screen must keep monitored apps in Compose state.');
assert.ok(native.includes('val selectedCount = monitoredApps.count'), 'Native Notification screen must show the number of selected installed apps.');
assert.ok(native.includes('monitoredApps.forEachIndexed'), 'Native Notification screen must render the current monitored-app list.');
assert.ok(native.includes('enabled = installed'), 'Uninstalled app entries must not be selectable as active notification sources.');
assert.ok(native.includes('JSONObject(current.toString()).put("selected", selected)'), 'Native app selection must preserve all app metadata while changing only the selected flag.');
assert.ok(native.includes('"vl-native-monitored-apps-updated"'), 'Native app selection must publish through the dedicated App state event.');
assert.ok(native.includes('JSONObject().put("apps", array)'), 'Native app selection event must carry the complete monitored-app list.');
assert.ok(app.includes("window.addEventListener('vl-native-monitored-apps-updated', handleNativeMonitoredAppsUpdated)"), 'App must subscribe to the Native monitored-app selection event.');
assert.ok(app.includes('setApps(next)'), 'App must update its shared monitored-app state from Native selection.');
assert.ok(app.includes("saveStorageSafe('vl_monitored_apps', apps)"), 'Native selection must persist to the existing vl_monitored_apps key through App state.');
assert.ok(native.includes('readNativeWebStorage(activity, "vl_notifications")'), 'Native Notification screen must hydrate React read markers from the shared notification storage.');
assert.ok(native.includes('saved.optBoolean("readAloud", false)'), 'Native unread filtering must respect the existing React readAloud marker.');
assert.ok(native.includes('val unreadSelectedNotifications = notifications.filter'), 'Native screen must only show unread notifications from selected apps, matching React.');
assert.ok(native.includes('item.optString("packageName") in selectedPackages'), 'Native visible notification list must respect the selected monitored-app set.');
assert.ok(native.includes('!readStatusById.getOrDefault(nativeNotificationId(item), item.optBoolean("readAloud", false))'), 'Native unread filtering must use both persisted read state and the notification payload fallback.');
assert.ok(native.includes('fun markAllSelectedNotificationsRead()'), 'Native mark-all must operate only on the selected app subset.');
assert.ok(native.includes('val selectedIds = notifications'), 'Native mark-all must identify the exact selected-app notification IDs.');
assert.ok(native.includes('readStatusById = readStatusById + selectedIds.associateWith { true }'), 'Native mark-all must immediately update the visible unread state.');
assert.ok(native.includes('readStatusById = readStatusById + (nativeNotificationId(item) to true)'), 'Reading or marking one notification must optimistically mark that same notification read.');
assert.ok(native.includes('onClick = { markAllSelectedNotificationsRead() }'), 'The Native mark-all control must use the selected-app read action.');
assert.ok(native.includes('if (selectedPackages.isEmpty()) "Chưa chọn ứng dụng nào để theo dõi."'), 'Native empty state must explain when no apps are selected.');
assert.ok(native.includes('else if (unreadSelectedNotifications.isEmpty()) "Không còn thông báo chưa đọc từ các ứng dụng đã chọn."'), 'Native empty state must distinguish no unread data from no data at all.');
assert.ok(app.includes("window.addEventListener('vl-native-monitored-apps-updated', handleNativeMonitoredAppsUpdated)"), 'App must accept Native monitored-app updates.');
assert.ok(app.includes('return () => window.removeEventListener(\'vl-native-monitored-apps-updated\', handleNativeMonitoredAppsUpdated)'), 'App must remove the Native monitored-app event listener on unmount.');



assert.ok(app.includes("settings.notificationReadMode || 'selected'"), 'App must consume the Native-selected mode.');
assert.ok(app.includes('Boolean(settings.readNotificationsDuringDnd)'), 'App must consume the Native DND setting.');
assert.ok(app.includes('nativeSyncNotificationTtsConfig({'), 'App must sync updated settings into the existing native reader service.');
assert.ok(app.includes('readMode: settings.notificationReadMode || \'selected\''), 'App must send the selected read mode into NotificationReaderService.');
assert.ok(app.includes('readDuringDnd,'), 'App must send the DND preference into NotificationReaderService.');
assert.ok(app.includes("window.addEventListener('vl-native-settings-updated', handleNativeSettingsUpdate)"), 'App must subscribe to Native settings changes.');

for (const id of ['all', 'selected', 'important', 'off']) {
  assert.ok(web.includes("id: '" + id + "'"), 'React must keep the same read mode identifier: ' + id + '.');
}
assert.ok(web.includes('onUpdateSettings({ notificationReadMode: opt.id })'), 'Native and React must share the existing read-mode update contract.');
assert.ok(web.includes('onUpdateSettings({ readNotificationsDuringDnd: checked })'), 'Native and React must share the existing DND update contract.');

assert.ok(service.includes('public static final String KEY_READ_MODE'), 'NotificationReaderService must retain its existing read-mode preference key.');
assert.ok(service.includes('"all".equals(readMode)'), 'Native service must continue to support read-all mode.');
assert.ok(service.includes('"important".equals(readMode)'), 'Native service must continue to support important-only mode.');
assert.ok(service.includes('"off".equals(readMode)'), 'Native service must continue to support notification reading off mode.');
assert.ok(service.includes('readDuringDnd'), 'Native service must continue to respect the DND setting.');

console.log('Native Notification read-mode and DND parity: 57 assertions passed.');
