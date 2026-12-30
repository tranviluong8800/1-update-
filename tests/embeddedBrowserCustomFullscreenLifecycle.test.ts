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
  /hasExplicitOrientation = requestedOrientation != ActivityInfo\.SCREEN_ORIENTATION_UNSPECIFIED[\s\S]*?requestedOrientation != ActivityInfo\.SCREEN_ORIENTATION_BEHIND[\s\S]*?if \(hasExplicitOrientation\)[\s\S]*?previousCustomViewRequestedOrientation = act\.getRequestedOrientation\(\)/,
  'The browser must save orientation only when Chromium supplies an explicit page orientation hint.');
assert.match(nativeBrowser,
  /if \(hasExplicitOrientation\)[\s\S]*?act\.setRequestedOrientation\(targetOrientation\)/,
  'The browser must apply only an explicit orientation hint after the custom surface is attached.');
assert.doesNotMatch(nativeBrowser,
  /targetOrientation = requestedOrientation[\s\S]{0,180}SCREEN_ORIENTATION_SENSOR_LANDSCAPE/,
  'The common two-argument callback must not synthesize a forced landscape orientation.');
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

assert.doesNotMatch(nativeBrowser,
  /setZOrderMediaOverlay\(true\)/,
  'Do not force Chromium video surfaces into the media-overlay plane; this is isolated as an A/B regression trial for the HONOR fullscreen black band.');

assert.match(nativeBrowser,
  /container\.addOnLayoutChangeListener\([\s\S]*?view\.requestLayout\(\)[\s\S]*?ViewCompat\.requestApplyInsets\(view\)/,
  'The custom video surface must be remeasured and receive fresh insets after orientation/viewport changes.');
assert.match(nativeBrowser,
  /if \(view\.getParent\(\) instanceof ViewGroup\)[\s\S]*?removeView\(view\)/,
  'A reused video surface must be detached from any stale parent before fullscreen attachment.');

console.log('Embedded browser HTML5 fullscreen orientation/surface regression: all assertions passed.');
