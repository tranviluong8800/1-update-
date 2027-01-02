import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';

const source = readFileSync('android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java', 'utf8');
const artworkPath = 'android/app/src/main/assets/viluong_lock_assistant.webp';

assert.ok(existsSync(artworkPath), 'The exact 3D lock-screen artwork must be packaged as an Android asset.');
const artwork = readFileSync(artworkPath);
assert.equal(artwork.subarray(0, 4).toString('ascii'), 'RIFF', 'Artwork must be a valid RIFF image.');
assert.equal(artwork.subarray(8, 12).toString('ascii'), 'WEBP', 'Artwork must be a WebP asset.');
assert.ok(statSync(artworkPath).size > 8000, 'Artwork must not be replaced by a tiny placeholder.');

assert.ok(source.includes('context.getAssets().open("viluong_lock_assistant.webp")'),
  'The locked assistant must load the supplied artwork from Android assets.');
assert.ok(source.includes('orbView.setLockedPresentation(true);')
  && source.includes('orbParams.width = heroSize;')
  && source.includes('orbParams.height = heroSize;'),
  'The inner orb view must expand with its wrapper; this prevents the former tiny-logo/black-screen regression.');
assert.ok(source.includes('drawLockedAssistantArtwork(canvas, w, h, pulse);')
  && source.includes('canvas.drawBitmap(lockedOrbBitmap, null, imageRect, imagePaint);'),
  'The provided logo image must be drawn directly without rebuilding its logo elements.');
assert.ok(source.includes('private void drawFourRotatingVerticalLightning')
  && source.includes('boltIndex < 4')
  && source.includes('phase * 0.92f'),
  'Four separate electric rays must animate around the orb using the existing animation phase.');
assert.ok(source.includes('orbView.setLockedPresentation(false);'),
  'Leaving the lock-screen overlay must restore the compact bubble presentation.');
assert.ok(source.includes('private final Bitmap orbBitmap;')
  && source.includes('private final Bitmap lockedOrbBitmap;'),
  'The original compact bubble artwork and the locked-screen artwork must remain separate.');
console.log('Locked assistant 3D artwork and four-ray animation regression checks passed.');
