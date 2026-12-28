import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);
const overlay = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeShellOverlayHost.kt',
  'utf8',
);
const shell = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViluongNativeShell.kt',
  'utf8',
);

assert.ok(app.includes('const handleNativeTabSelect = (tabId: TabId) =>'));
assert.ok(app.includes("if (tabId !== 'web' && tabId !== 'assistant') return;"));
assert.ok(app.includes('!isNativeAndroid() || !googleProfile?.uid || !businessHydrationReady'));
assert.ok(app.includes('nativeOpenNativeShell(googleProfile.uid, {'));
assert.ok(app.includes('}, tabId).then((opened) =>'));
assert.ok(app.includes('nativeShellOpeningRef.current = false;'));
assert.ok(app.includes('onClick={() => handleNativeTabSelect(tab.id)}'));
assert.ok(app.includes('handleNativeTabSelect(tab.id);'));

assert.ok(bridge.includes("tab?: 'web' | 'assistant'"));
assert.ok(bridge.includes('ViLuongBridge.openNativeShell(tab ? { uid: normalizedUid, tab } : { uid: normalizedUid })'));
assert.ok(plugin.includes('String requestedTab = call.getString("tab", "");'));
assert.ok(plugin.includes('NativeShellOverlayHost.show((MainActivity) activity, uid.trim(), requestedTab);'));

const showAt = overlay.indexOf('fun show(activity: MainActivity, firebaseUid: String, targetTab: String? = null)');
const showEnd = overlay.indexOf('\n    private fun migrateLegacyBrowserData', showAt);
const show = overlay.slice(showAt, showEnd);
assert.ok(show.includes('it in setOf("web", "assistant", "orders", "notifications", "history", "settings")'));
assert.ok(show.includes('NativeShellNavigation.navigate(requestedTab)'));

assert.ok(shell.includes('VlMainTab.WEB -> NativeWebScreen()'));
assert.ok(shell.includes('VlMainTab.ASSISTANT -> NativeAssistantScreen(firebaseUid)'));

console.log('Native Web/Assistant tab entry routing: all assertions passed.');
