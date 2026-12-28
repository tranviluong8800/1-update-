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

const tabHandlerStart = app.indexOf('const handleNativeTabSelect = (tabId: TabId) =>');
const tabHandlerEnd = app.indexOf('// Android\\'s native service is the sole owner', tabHandlerStart);
const tabHandler = app.slice(tabHandlerStart, tabHandlerEnd);
assert.ok(tabHandler.includes('handleSelectTab(tabId);'),
  'Web and Assistant navigation must select tabs inside the original React shell.');
assert.ok(!tabHandler.includes('nativeOpenNativeShell'),
  'Tapping Web or Assistant must never replace the React screen with the separate Native Shell.');
assert.ok(!tabHandler.includes('setBusinessHydrationReady(false)'),
  'Changing Web/Assistant tabs must not suspend React business hydration.');
assert.ok(app.includes('onClick={() => handleNativeTabSelect(tab.id)}'));
assert.ok(app.includes('handleNativeTabSelect(tab.id);'));
assert.ok(app.includes("activeTab === 'assistant'") && app.includes("activeTab === 'web'"),
  'The existing React Assistant and Web tab content must remain the tab destinations.');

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
