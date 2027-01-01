import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');

assert.ok(browser.includes('onClick={() => void handleGoBack()}'),
  'The Web bottom Back button must navigate browser history.');
assert.ok(browser.includes('disabled={!activeTab.pageUrl && activeTab.navIndex <= 0}'),
  'The Back button must remain available while a native WebView page is open even if its history event is delayed.');
assert.ok(native.includes('setSystemGestureExclusionRects'),
  'The WebView must reserve the left system-gesture edge for its own Back gesture.');
assert.ok(native.includes('tabSwipeStartX <= edgeZone'),
  'A rightward swipe beginning at the left edge must be recognized as browser Back.');
assert.ok(native.includes('tabSwipeStartX >= edgeGuard && !browserFullscreenMode'),
  'App-tab swipe switching must not consume the reserved browser Back edge.');
console.log('Web browser Back button and edge gesture: 5 assertions passed.');
