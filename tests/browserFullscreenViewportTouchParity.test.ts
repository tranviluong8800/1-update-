import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');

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

console.log('Browser fullscreen viewport/touch regression contract: all assertions passed.');
