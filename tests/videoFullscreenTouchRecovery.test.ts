import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/TabWeb.tsx', 'utf8');
const hostStart = source.indexOf('ref={videoYtHostRef}');
const hostEnd = source.indexOf('/>', hostStart);
assert.ok(hostStart >= 0 && hostEnd > hostStart, 'YouTube host element must exist.');
const host = source.slice(hostStart, hostEnd);
assert.match(host, /pointerEvents:\s*'none'/,
  'Fullscreen iframe host must not swallow app-owned touch gestures.');

const gestureStart = source.indexOf('const onStart = (event: TouchEvent) =>');
const gestureEnd = source.indexOf('const onMove = (event: TouchEvent) =>', gestureStart);
assert.ok(gestureStart >= 0 && gestureEnd > gestureStart, 'Fullscreen touch-start handler must exist.');
const onStart = source.slice(gestureStart, gestureEnd);
assert.match(onStart, /if \(!controlsWereVisible\) revealVideoFullscreenControls\(\)/,
  'The first touch after auto-hide must reveal controls immediately, without waiting for touchend.');
assert.match(onStart, /handlers\.start\(asPointerLike\(event, touch\)\)/,
  'The same touch must still enter the seek/brightness/volume gesture pipeline.');

const pinchStart = source.indexOf('const onStart = (event: TouchEvent) =>');
const pinchEnd = source.indexOf('const onMove = (event: TouchEvent) =>', pinchStart);
assert.match(source.slice(pinchStart, pinchEnd), /event\.touches\.length >= 2/,
  'Two-finger gestures must remain routed through the fullscreen gesture layer.');
assert.match(host, /videoPinchZoom/,
  'Pinch zoom transform must remain available after fullscreen touch routing changes.');

console.log('Fullscreen video touch recovery and gesture routing: all assertions passed.');
