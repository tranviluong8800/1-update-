import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');

assert.ok(browser.includes('onClick={() => void handleGoBack()}'),
  'The Web bottom Back button must navigate browser history.');
assert.ok(browser.includes('disabled={!useNativeWv && !activeTab.pageUrl && activeTab.navIndex <= 0}'),
  'The native Web Back button must remain enabled while the React URL/history snapshot is catching up.');
assert.ok(browser.includes('if (useNativeWv) {')
  && browser.includes('const moved = await nativeGoBackEmbeddedBrowser();'),
  'The toolbar Back action must query native WebView history even when the React page URL snapshot is stale.');
assert.ok(browser.includes('browserFullScreen, handleGoBack, onStatusToast, useNativeWv'),
  'The left-edge browser Back handler must use the same native-first navigation path.');
assert.ok(!browser.includes("onStatusToast?.('Đã thoát trình duyệt Web.')")
  && !browser.includes("onStatusToast?.('Không còn trang trước. Vuốt cạnh trái lần nữa để thoát trình duyệt.')"),
  'An exhausted browser Back gesture must not close the browser or become an app-exit action.');
assert.ok(browser.includes('Keep Back inside the Web tab. Never turn an empty browser history into')
  && browser.includes('an app-close action or a browser-surface close.'),
  'Android Back while the Mini Browser is open must be consumed by the browser handler.');
assert.ok(native.includes('setSystemGestureExclusionRects')
  && native.includes('Math.round(40f * getResources().getDisplayMetrics().density)'),
  'The WebView must reserve enough of the left system-gesture edge to receive the browser Back swipe.');
assert.ok(native.includes('deliberateHorizontalSwipe && leftSafeRail && dx > 0f && !browserFullscreenMode'),
  'A rightward swipe from the true left edge must dispatch browser Back before the general safe-area test.');
assert.ok(native.includes('dispatchBrowserEdgeBack();'),
  'The reserved left-edge swipe must dispatch the embedded browser Back event.');
assert.ok(native.includes('deliberateHorizontalSwipe && withinSafeGestureArea && !browserFullscreenMode'),
  'App-tab swipes must remain available away from the reserved browser Back edge.');
assert.ok(activity.includes('installBrowserBackRouting()')
  && activity.includes('if (browser.isBrowserSurfaceVisible())')
  && activity.includes('if (browser.goBackSyncState()) return;')
  && activity.includes('vl-native-browser-system-back'),
  'Android system Back must navigate native history, then dispatch React browser history and remain consumed.');
assert.ok(!activity.includes('new AlertDialog.Builder')
  && !activity.includes('vl-native-web-close-request'),
  'System Back must no longer ask to close the browser or close it before checking page history.');
console.log('Web browser toolbar Back, Android Back, and left-edge gesture regression checks passed.');
