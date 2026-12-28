import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const activity = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java',
  'utf8',
);
const create = activity.slice(activity.indexOf('@Override protected void onCreate'),
  activity.indexOf('private void buildPlayerUi'));
assert.ok(create.includes('setVolumeControlStream(AudioManager.STREAM_MUSIC)'),
  'Native Media3 video Activity must route hardware volume keys to the active media stream.');
const focusStart = activity.indexOf('@Override public void onWindowFocusChanged(boolean hasFocus)');
const startStart = activity.indexOf('@Override protected void onStart()', focusStart);
assert.ok(focusStart >= 0 && startStart > focusStart,
  'Media3 Activity must restore immersive mode when regaining window focus.');
const focus = activity.slice(focusStart, startStart);
assert.ok(focus.includes('if (hasFocus && immersive && root != null)'),
  'System bars may be re-hidden only when the user has not exited immersive mode.');
assert.ok(focus.includes('handler.postDelayed(reapplyImmersiveMode, 120L)'),
  'System UI reapplication must be deferred until after vendor surface/focus transitions.');
assert.ok(focus.includes('handler.removeCallbacks(reapplyImmersiveMode)'),
  'Repeated focus callbacks must not queue duplicate immersive-mode actions.');
const service = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java',
  'utf8',
);
assert.ok(service.includes('extends MediaSessionService'),
  'The Native Media3 playback owner must remain a MediaSessionService.');
assert.ok(service.includes('new ExoPlayer.Builder(this)'),
  'Media3 video UI must continue using the single shared native ExoPlayer service.');
console.log('Media3 hardware volume and immersive focus regression: 7 assertions passed.');
