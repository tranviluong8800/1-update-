import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const service = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java',
  'utf8',
);

// The UI shown in the Web tab must be the One Play surface, not only a separate Activity.
assert.ok(tabWeb.includes('data-vl-oneplay-ui="true"'));
assert.ok(tabWeb.includes('data-vl-oneplay-controls="true"'));
assert.ok(tabWeb.includes('ONE PLAY'));
assert.ok(tabWeb.includes('Lùi 10 giây') && tabWeb.includes('Tiến 10 giây'));
assert.ok(tabWeb.includes('TỐC ĐỘ PHÁT') && tabWeb.includes('applyVideoPlaybackRate'),
  'One Play speed selection must be available in the normal Web-tab player, not only fullscreen.');
assert.ok(tabWeb.includes('VideoPlayerSurface'));
assert.ok(tabWeb.includes('useVideoPlayerEngine'));
assert.ok(engine.includes('nativeOpenVideoPlayer'));
assert.ok(service.includes('extends MediaSessionService'));
assert.ok(service.includes('new ExoPlayer.Builder(this)'));
assert.ok(!tabWeb.includes('new ExoPlayer('),
  'One Play UI must reuse the existing Media3 owner and must not create another player engine.');

console.log('One Play Web-tab UI and shared Media3 ownership: 9 assertions passed.');
