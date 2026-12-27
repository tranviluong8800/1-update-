import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const mini = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const videoSurface = readFileSync('src/components/VideoPlayerSurface.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const nativeBridge = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const mainActivity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');

// Visited tabs stay mounted for state preservation, but only the active tab is visible.
for (const tab of ['overview', 'orders', 'assistant', 'web']) {
  assert.ok(app.includes(`visitedTabs.includes('${tab}')`), `Visited ${tab} tab must be retained without requiring it to remain visible.`);
}
assert.match(app, /activeTab === 'web'[^\n]*'block' : 'hidden'/, 'Web tab wrapper must be hidden when any other tab is selected.');
assert.match(app, /activeTab === 'assistant'[^\n]*'block h-full min-h-0' : 'hidden'/, 'Assistant tab wrapper must hide map/search content when leaving Assistant.');
assert.match(app, /activeTab === 'orders' \? 'block' : 'hidden'/, 'Sales tab wrapper must not overlap Web or Assistant.');

// After video fullscreen is exited, navigation is fail-safe visible on every tab.
assert.match(app, /videoNavForceVisibleRef\.current = true;[\s\S]*?setBottomNavAutoHidden\(false\)/,
  'Exiting video fullscreen must latch the seven-tab navigation into visible recovery mode.');
assert.match(app, /document\.documentElement\.classList\.remove\('vl-video-fullscreen-active'\)[\s\S]*?document\.body\.classList\.remove\('vl-video-fullscreen-active'\)[\s\S]*?nav\?\.classList\.remove\('is-auto-hidden'\)[\s\S]*?nav\.style\.visibility = 'visible'[\s\S]*?setBottomNavAutoHidden\(false\)/,
  'Fullscreen exit must hard-clear stale DOM fullscreen/hidden classes and force the seven-tab nav visible before repaint.');
assert.match(app, /if \(videoNavForceVisibleRef\.current\) \{[\s\S]*?videoNavForceVisibleRef\.current = false;[\s\S]*?setBottomNavAutoHidden\(false\)/,
  'The first touch after fullscreen exit must clear the one-shot visibility guard, then restore normal swipe auto-hide.');
const css = readFileSync('src/index.css', 'utf8');
assert.match(css, /\.app-canvas > main\.app-main-scroll-region \{[\s\S]*?flex: 1 1 0%;[\s\S]*?min-height: 0;[\s\S]*?height: auto;/,
  'The mobile content region must flex inside the app canvas instead of using a fragile viewport-height subtraction.');
assert.match(css, /\.app-canvas > nav\.vl-bottom-nav \{[\s\S]*?position: relative !important;[\s\S]*?flex: 0 0 auto !important;/,
  'The seven-tab navigation must remain in normal layout flow and reserve its actual rendered height.');
assert.doesNotMatch(app, /position: 'absolute',[\s\S]{0,100}flexShrink: 0,/,
  'The seven-tab navigation must not be absolutely positioned over the content region.');

assert.match(app, /keyboardOffset <= 100 && !videoNavForceVisibleRef\.current/,
  'Upward swipes must not hide navigation after video fullscreen has been used.');

// Video fullscreen and popup must relinquish their document/native window ownership on tab exit.
assert.match(web, /if \(!isTabActive \|\| !playerState\.video\.currentTrack\) \{\s*setUnifiedVideoFullscreen\(false\);/,
  'Leaving Web must synchronously request video fullscreen exit.');
assert.doesNotMatch(web, /function setUnifiedVideoFullscreen\(active: boolean\): void \{[\s\S]*?window\.dispatchEvent\(new Event\('vl-video-fullscreen-exited'\)\)/,
  'TabWeb must not signal fullscreen restoration before the native viewport and safe-area geometry have settled.');
assert.match(web, /if \(assistantMovieSessionActive \|\| isTabActive\) return;[\s\S]*?setVideoPopupOpen\(false\);[\s\S]*?setUnifiedVideoFullscreen\(false\);/,
  'Leaving Web after an Assistant movie session must remove the floating and fullscreen video layers.');
assert.match(web, /setMediaFullscreenOwner\('video-ui', videoUiOwnsFullscreen\)/,
  'Video fullscreen ownership must follow the popup/fullscreen visibility state.');
assert.match(videoSurface, /document\.documentElement\.classList\.toggle\('vl-video-fullscreen-active', fullscreen\)/,
  'Fullscreen CSS state must follow the active video surface.');
assert.match(videoSurface, /document\.body\.classList\.remove\('vl-video-fullscreen-active'\)/,
  'Unmount/cleanup must remove the document-level fullscreen class.');
assert.match(videoSurface, /function dispatchVideoFullscreenExitedAfterRestore\(\)[\s\S]*?dispatchEvent\(new Event\('resize'\)\)[\s\S]*?window\.dispatchEvent\(new Event\('vl-video-fullscreen-exited'\)\)[\s\S]*?nativeExitVideoFullscreen\(\)\.finally\(\(\) => \{\s*dispatchVideoFullscreenExitedAfterRestore\(\);/,
  'Leaving fullscreen must wait for native restoration, resize the WebView viewport, and notify App.tsx to restore the seven-tab navigation.');
assert.match(bridge, /exitVideoFullscreen\?: \(\) => Promise/,
  'Capacitor bridge must expose the acknowledged native fullscreen-exit operation.');
assert.match(nativeBridge, /public void exitVideoFullscreen\(PluginCall call\)[\s\S]*?call\.resolve\(ret\)/,
  'Native plugin must resolve the fullscreen-exit call from the native completion callback.');
assert.match(mainActivity, /lastWindowInsets = null;[\s\S]*?setRequestedOrientation\(ActivityInfo\.SCREEN_ORIENTATION_UNSPECIFIED\)[\s\S]*?setImmersiveVideoMode\(false\)[\s\S]*?lastWindowInsets != null/,
  'MainActivity must wait for portrait orientation and newly delivered WindowInsets before acknowledging exit.');
assert.match(videoSurface, /if \(!previousFullscreenRef\.current\) return;[\s\S]*?nativeExitVideoFullscreen\(\)/,
  'Unmounting a fullscreen video must release native immersive/orientation state through the coordinated exit.');

// Browser WebView must be hidden and paused while Web is inactive; scrolling must resync its bounds.
assert.match(mini, /open &&\s*isTabActive &&\s*useNativeWv/,
  'Native browser surface must only be visible when Web is active and browser is open.');
assert.match(mini, /if \(!open \|\| !isTabActive\)[\s\S]*?nativePauseEmbeddedBrowserMedia\(\);[\s\S]*?visible: false/,
  'Switching away from Web must pause and hide the native browser surface.');
assert.match(mini, /window\.addEventListener\('scroll', onScrollOrResize, true\)/,
  'Scrolling the page must resynchronize native browser surface bounds.');
assert.match(mini, /new ResizeObserver\(\(\) => syncRect\(false\)\)/,
  'Browser viewport size changes must resynchronize native browser bounds.');
assert.match(mini, /window\.removeEventListener\('scroll', onScrollOrResize, true\)/,
  'Browser scroll listeners must be removed on cleanup to avoid stale overlays.');

// Assistant map results are owned by the Assistant tab, not a separate global overlay.
assert.ok(assistant.includes("embedType: 'maps_search'"), 'Map search result must remain part of Assistant content.');
assert.ok(app.includes("activeTab === 'assistant' ? 'block h-full min-h-0' : 'hidden'"), 'Map content must disappear with the Assistant tab.');

console.log('Tab switching media/map/browser overlay lifecycle: 18 assertions passed.');
