import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

assert.ok(
  browser.includes('className="flex flex-col flex-1 min-h-0"'),
  'Fullscreen browser page host must consume only the remaining flex height after browser chrome.',
);
assert.ok(
  browser.includes('className="flex-1 min-h-0 w-full bg-white flex items-center justify-center"'),
  'Native WebView viewport must not use h-full, which can extend beneath the address bar and cover controls.',
);
assert.ok(
  browser.includes('expanded, browserFullScreen, addressBarCollapsed, menuOpen, showHistory, readerMode, useNativeWv'),
  'Native WebView bounds must be recalculated after fullscreen and browser chrome visibility changes.',
);
assert.ok(
  browser.includes('nativeSetEmbeddedBrowserBounds({ x, y, width, height, visible: true })'),
  'The native WebView must continue receiving the measured content-only viewport bounds.',
);


assert.ok(
  app.includes("transform: webBrowserFullScreen || keyboardOffset > 100 || bottomNavAutoHidden")
    && app.includes("opacity: webBrowserFullScreen || keyboardOffset > 100 || bottomNavAutoHidden ? 0 : 1")
    && app.includes("visibility: webBrowserFullScreen || keyboardOffset > 100 || bottomNavAutoHidden ? 'hidden' : 'visible'")
    && app.includes("pointerEvents: webBrowserFullScreen || keyboardOffset > 100 || bottomNavAutoHidden ? 'none' : 'auto'"),
  'All inline styles must hide the 7-tab bar and disable its hit area during browser fullscreen; CSS class alone is overridden by inline styles.',
);
assert.ok(
  app.includes("aria-hidden={webBrowserFullScreen || keyboardOffset > 100 || bottomNavAutoHidden || undefined}"),
  'The 7-tab bar must be removed from accessibility interaction while browser fullscreen is active.',
);
assert.ok(
  browser.includes("payload.event === 'fullscreen_enter'") && browser.includes("setBrowserFullScreen(true)")
    && browser.includes("payload.event === 'fullscreen_exit'") && browser.includes("setBrowserFullScreen(false)"),
  'Native YouTube HTML5 fullscreen enter/exit events must drive the same app fullscreen state as the browser menu, hiding and restoring the 7-tab bar.',
);
assert.ok(
  browser.includes('window.visualViewport?.addEventListener(\'resize\', onViewportChange)')
    && browser.includes('window.visualViewport?.addEventListener(\'scroll\', onViewportChange)')
    && browser.includes('settledSyncTimer = window.setTimeout(() => syncRect(false), browserFullScreen ? 240 : 220)')
    && browser.includes("document.addEventListener('transitionend', onScrollOrResize, true)"),
  'Native WebView hit bounds must be remeasured after fullscreen/inset/viewport transitions settle.',
);

console.log('Browser fullscreen viewport/touch regression contract: all assertions passed.');
