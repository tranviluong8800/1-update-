import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/TabWeb.tsx', 'utf8');
const fullscreenControls = source.slice(
  source.indexOf('data-vl-video-controls-bottom'),
  source.indexOf('data-vl-video-controls-bottom') + 12000
);

assert.match(fullscreenControls, /onTouchStart=\{\(event\) => \{ event\.stopPropagation\(\); \}\}/, 'Fullscreen play button must isolate touchstart from parent gesture handling');
assert.match(fullscreenControls, /onTouchEnd=\{\(event\) => \{ event\.stopPropagation\(\); \}\}/, 'Fullscreen play button must isolate touchend so controls do not disappear before click');
assert.match(fullscreenControls, /pointer-events-auto relative z-50[^"]*touch-manipulation/, 'Fullscreen play button must be above the gesture layer and accept touch input');
assert.match(fullscreenControls, /if \(!video\.isLoading\) toggleVideoPlayPause\(true\)/, 'Fullscreen play button must dispatch play/pause only when the player is ready');

console.log('Fullscreen play button touch handling: 4 assertions passed.');
