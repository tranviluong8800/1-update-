import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'android/app/src/main/java/com/viluong/ai/business/';
const liveUpdate = readFileSync(root + 'AppNoticeLiveUpdate.java', 'utf8');
const dismissReceiver = readFileSync(root + 'AppNoticeDismissReceiver.java', 'utf8');
const bridge = readFileSync(root + 'ViLuongBridgePlugin.java', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const toastBubble = readFileSync('src/components/FloatingToastBubble.tsx', 'utf8');

assert.ok(liveUpdate.includes('Build.VERSION.SDK_INT >= 36'),
  'Live Update promotion must be attempted only on Android 16+.');
assert.ok(liveUpdate.includes('manager.canPostPromotedNotifications()'),
  'The app must respect the system promotion capability setting.');
assert.ok(liveUpdate.includes('isActuallyPromoted(manager)'),
  'The app must verify actual promotion instead of trusting the permission check.');
assert.ok(liveUpdate.includes('postFallback(manager, app'),
  'A normal Android notification must be posted when Live Update promotion is unavailable or rejected.');
assert.ok(liveUpdate.includes('manager.notify(fallbackId, fallback)'),
  'Fallback notices must be independently posted in the notification shade.');
assert.ok(liveUpdate.includes('"error".equals(severity) || "warning".equals(severity)'),
  'Error and warning notices must stay available until dismissed.');
assert.ok(liveUpdate.includes('builder.setTimeoutAfter(timeout)'),
  'Informational and success fallback notices must expire after their reading window.');
assert.ok(liveUpdate.includes('manager.cancel(LIVE_UPDATE_ID)'),
  'The previous Live Update must be cleared before posting a fallback notice.');
const fallbackPosition = liveUpdate.indexOf('postFallback(manager, app');
const liveUpdateCancelPosition = liveUpdate.lastIndexOf('manager.cancel(LIVE_UPDATE_ID)', fallbackPosition);
assert.ok(liveUpdateCancelPosition >= 0 && liveUpdateCancelPosition < fallbackPosition,
  'A stale promoted card must not remain when the next notice falls back to a normal notification.');
assert.ok(dismissReceiver.includes('cancelNotification(context, notificationId)'),
  'The close action must dismiss only the selected fallback or Live Update.');
assert.ok(bridge.includes('AppNoticeLiveUpdate.show(getContext(), title, message, severity, durationMs)'),
  'The existing Capacitor bridge must continue routing notices through the native manager.');
assert.ok(toastBubble.includes('subscribeFloatingToast((next) =>'),
  'The existing FloatingToastBubble must remain the single subscriber to the shared notice bus.');
assert.ok(toastBubble.includes('nativeShowAppLiveUpdateNotice({'),
  'The shared notice bus must continue forwarding notices to Android from one place.');
assert.ok(!app.includes('subscribeFloatingToast((toast) =>'),
  'App.tsx must not mirror the same toast a second time.');
assert.ok(app.includes("'vl-native-api-vault-error'"),
  'API vault failures must continue entering the shared notice bus.');

console.log('Native status notification Live Update and fallback contract passed.');
