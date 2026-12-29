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
assert.doesNotMatch(source,
  /MIN_ANIMATION_INVALIDATE_INTERVAL_MS|lastFrameInvalidateUptimeMs/,
  'The assistant Liquid Glass animation must not be throttled to a lower frame rate.');
assert.match(source,
  /loopAnimator\.addUpdateListener\(anim -> \{[\s\S]*?phase = \(float\) anim\.getAnimatedValue\(\)[\s\S]*?smoothLevel \+=[\s\S]*?invalidate\(\);/,
  'The full Liquid Glass animation must continue invalidating at the original animator frame rate.');

console.log('Assistant overlay rendering budget regression: all assertions passed.');
