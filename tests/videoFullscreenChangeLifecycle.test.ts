import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const tabWeb = readFileSync(resolve(process.cwd(), 'src/components/TabWeb.tsx'), 'utf8');

assert.match(tabWeb, /const browserFullscreenOwnedRef = useRef\(false\)/,
  'The Web tab must remember whether the video owned the browser Fullscreen API');
assert.match(tabWeb, /if \(!isNativeAndroid\(\) && surface && typeof surface\.requestFullscreen === 'function'/,
  'Android WebView must use the native immersive/CSS fullscreen path instead of a browser fullscreen request that can be cancelled by reparenting the surface');
assert.match(tabWeb, /document\.addEventListener\('fullscreenchange', handleBrowserFullscreenChange\)/,
  'The Web tab must observe browser fullscreen exit events');
assert.match(tabWeb, /document\.fullscreenElement === surface/,
  'Fullscreen ownership must be matched against the video surface, not any fullscreen element');
assert.match(tabWeb, /if \(!browserFullscreenOwnedRef\.current\) return;[\s\S]*?browserFullscreenOwnedRef\.current = false;[\s\S]*?if \(videoFullscreenRef\.current\) setUnifiedVideoFullscreen\(false\)/,
  'Only an observed exit from video-owned browser fullscreen may collapse React/native fullscreen');
assert.match(tabWeb, /browserFullscreenOwnedRef\.current = false;\s*try \{\s*const exitResult = document\.exitFullscreen/,
  'App-requested fullscreen exit must clear ownership before dispatching fullscreenchange');
assert.match(tabWeb, /CSS\/native fallback has no fullscreenElement/,
  'CSS/native fallback must not be mistaken for a browser fullscreen exit');

console.log('Browser fullscreen exit lifecycle regression: 6 assertions passed.');
