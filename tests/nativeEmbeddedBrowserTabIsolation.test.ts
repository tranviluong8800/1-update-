import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manager = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java',
  'utf8',
);
const plugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');

assert.ok(manager.includes('legacyReactTabStates')
  && manager.includes('legacyReactActiveTabId')
  && manager.includes('MAX_LEGACY_REACT_TABS'),
  'React browser tabs must have an independent, bounded native WebView state store.');
assert.ok(manager.includes('wv.saveState(previous)')
  && manager.includes('wv.restoreState(restore)')
  && manager.includes('pauseMediaInWebViewInternal()'),
  'Switching React browser tabs must save/restore page history and stop hidden-tab media.');
assert.ok(manager.includes('switchLegacyReactTab(Activity activity, String tabId, String rawUrl'),
  'Native browser tab switching must validate and own the tab transition.');
assert.ok(plugin.includes('switchEmbeddedBrowserTab')
  && plugin.includes('.switchLegacyReactTab(getActivity(), tabId, url, x, y, width, height)'),
  'The Capacitor plugin must expose native tab switching.');
assert.ok(bridge.includes('switchEmbeddedBrowserTab?:')
  && bridge.includes('nativeSwitchEmbeddedBrowserTab'),
  'React must use the typed native tab-switch bridge.');
assert.ok(browser.includes('nativeSwitchEmbeddedBrowserTab({')
  && browser.includes('tabId: activeTab.id')
  && browser.includes('if (!switched) void nativeOpenEmbeddedBrowser'),
  'The existing React browser UI must switch native tab state with a backwards-compatible fallback.');

console.log('Native embedded browser tab isolation contracts passed.');
