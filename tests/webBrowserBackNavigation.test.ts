import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');

assert.ok(browser.includes('onClick={() => void handleGoBack()}'),
  'The Web bottom Back button must navigate browser history.');
assert.ok(browser.includes('if (useNativeWv) {')
  && browser.includes('const moved = await nativeGoBackEmbeddedBrowser();'),
  'The toolbar Back action must query native WebView history even when the React page URL snapshot is stale.');
assert.ok(browser.includes('browserFullScreen, handleGoBack, onStatusToast, useNativeWv'),
  'The left-edge browser Back handler must use the same native-first navigation path.');
assert.ok(!browser.includes("onStatusToast?.('Đã thoát trình duyệt Web.')")
  && !browser.includes("onStatusToast?.('Không còn trang trước. Vuốt cạnh trái lần nữa để thoát trình duyệt.')"),
  'An exhausted browser Back gesture must not close the browser or become an app-exit action.');
assert.ok(browser.includes('void handleGoBack();')
  && browser.includes('Never turn an empty browser history into an app-close action'),
  'Android Back while the Mini Browser is open must be consumed by the browser handler.');
assert.ok(native.includes('setSystemGestureExclusionRects')
  && native.includes('Math.round(40f * getResources().getDisplayMetrics().density)'),
  'The WebView must reserve enough of the left system-gesture edge to receive the browser Back swipe.');
assert.ok(native.includes('deliberateHorizontalSwipe && leftSafeRail && dx > 0f && !browserFullscreenMode'),
  'A rightward swipe from the true left edge must dispatch browser Back before the general safe-area test.');
assert.ok(native.includes('dispatchBrowserEdgeBack();'),
  'The reserved left-edge swipe must dispatch the embedded browser Back event.');
assert.ok(native.includes('tabSwipeStartX >= edgeGuard && !browserFullscreenMode') === false,
  'The old path that mixed left-edge Back with app-tab swipe routing must be removed.');
assert.ok(activity.includes('browser.isBrowserSurfaceVisible() && browser.goBackSyncState()'),
  'Android system Back must navigate the visible native WebView history before any app-level Back handling.');
assert.ok(!activity.includes('.setTitle("Đóng trình duyệt?")'),
  'System Back must not ask to close the browser before checking WebView history.');
console.log('Web browser toolbar Back, Android Back, and left-edge gesture: 10 assertions passed.');
