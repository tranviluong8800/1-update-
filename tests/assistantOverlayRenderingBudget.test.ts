import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java'),
  'utf8',
);

assert.match(source,
  /if \(hidden\) service\.orbView\.stopAnimationLoop\(\)[\s\S]*?service\.orbView\.startAnimationLoop\(\)/,
  'The assistant orb animation must pause while its overlay is hidden and resume only when visible.');
assert.match(source,
  /if \(hiddenForMediaFullscreen\) orbView\.stopAnimationLoop\(\)[\s\S]*?else orbView\.startAnimationLoop\(\)/,
  'Reattaching an existing overlay must not restart animation during fullscreen video.');
assert.match(source,
  /MIN_ANIMATION_INVALIDATE_INTERVAL_MS = 33L/,
  'The decorative orb must cap custom Canvas invalidations at approximately 30 fps.');
assert.match(source,
  /now - lastFrameInvalidateUptimeMs[\s\S]*?postInvalidateOnAnimation\(\)/,
  'The animation loop must throttle redraws instead of invalidating on every display tick.');

console.log('Assistant overlay rendering budget regression: all assertions passed.');
