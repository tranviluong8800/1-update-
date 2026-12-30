import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const nativeBrowser = readFileSync(
  resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java'),
  'utf8',
);

assert.match(nativeBrowser,
  /onShowCustomView\(View view, int requestedOrientation, CustomViewCallback callback\)/,
  'The native browser must handle the orientation requested by HTML5 video fullscreen.');
assert.match(nativeBrowser,
  /showCustomViewInternal\(view, requestedOrientation, callback\)/,
  'Both WebChromeClient fullscreen overloads must use the same custom-view lifecycle.');
assert.match(nativeBrowser,
  /previousCustomViewRequestedOrientation = act\.getRequestedOrientation\(\)[\s\S]*?targetOrientation = requestedOrientation[\s\S]*?SCREEN_ORIENTATION_SENSOR_LANDSCAPE[\s\S]*?mainHandler\.post\(\(\) -> \{[\s\S]*?act\.setRequestedOrientation\(targetOrientation\)/,
  'Fullscreen must save orientation, select sensor landscape when no hint exists, and rotate only after the custom surface is attached.');
assert.match(nativeBrowser,
  /if \(customViewRequestedOrientationSaved\)[\s\S]*?act\.setRequestedOrientation\(restoreOrientation\)/,
  'The Activity orientation must be restored when the custom video surface exits.');
assert.match(nativeBrowser,
  /FrameLayout\.LayoutParams surfaceParams = new FrameLayout\.LayoutParams\([\s\S]*?ViewGroup\.LayoutParams\.MATCH_PARENT[\s\S]*?ViewGroup\.LayoutParams\.MATCH_PARENT[\s\S]*?container\.addView\(view, surfaceParams\)/,
  'The custom video surface must receive full-window layout dimensions.');
assert.match(nativeBrowser,
  /previousFullscreenContentPaddingLeft = root\.getPaddingLeft\(\)[\s\S]*?root\.setPadding\(0, 0, 0, 0\)/,
  'Fullscreen must clear stale portrait content padding after rotation.');
assert.match(nativeBrowser,
  /LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS[\s\S]*?window\.setAttributes\(params\)/,
  'Fullscreen must extend into the display cutout area.');
assert.match(nativeBrowser,
  /previousContentRoot\.setPadding\([\s\S]*?previousFullscreenContentPaddingBottom/,
  'The original content padding must be restored after fullscreen exit.');

assert.match(nativeBrowser,
  /container\.setFitsSystemWindows\(false\)[\s\S]*?view\.setFitsSystemWindows\(false\)/,
  'Fullscreen container and Chromium custom surface must not inherit stale system-window fitting.');
assert.match(nativeBrowser,
  /current\.width != ViewGroup\.LayoutParams\.MATCH_PARENT[\s\S]*?current\.height != ViewGroup\.LayoutParams\.MATCH_PARENT[\s\S]*?view\.setLayoutParams/,
  'The custom surface must be restored to MATCH_PARENT on every fullscreen layout change.');

assert.match(nativeBrowser,
  /private void prepareFullscreenSurfaceComposition\(View view\)[\s\S]*?instanceof SurfaceView[\s\S]*?setZOrderMediaOverlay\(true\)/,
  'Nested Chromium SurfaceViews must use the media-overlay plane to avoid opaque Activity content covering fullscreen video.');
assert.match(nativeBrowser,
  /prepareFullscreenSurfaceComposition\(view\)[\s\S]*?container\.addView\(view, surfaceParams\)/,
  'Surface composition must be prepared before the HTML5 fullscreen custom view is attached.');

assert.match(nativeBrowser,
  /container\.addOnLayoutChangeListener\([\s\S]*?view\.requestLayout\(\)[\s\S]*?ViewCompat\.requestApplyInsets\(view\)/,
  'The custom video surface must be remeasured and receive fresh insets after orientation/viewport changes.');
assert.match(nativeBrowser,
  /if \(view\.getParent\(\) instanceof ViewGroup\)[\s\S]*?removeView\(view\)/,
  'A reused video surface must be detached from any stale parent before fullscreen attachment.');

console.log('Embedded browser HTML5 fullscreen orientation/surface regression: all assertions passed.');
