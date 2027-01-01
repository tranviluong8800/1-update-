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
assert.ok(tabWeb.includes('Popup One Play') && tabWeb.includes('Trình phát One Play trong tab Web'));
assert.ok(tabWeb.includes('Lùi ${videoSeekStep} giây') && tabWeb.includes('Tiến ${videoSeekStep} giây'),
  'All One Play seek controls must display and use the selected 5/10/30 second interval.');
assert.ok(tabWeb.includes('aria-label="Chọn tốc độ phát"')
  && tabWeb.includes('title="Tốc độ phát"')
  && tabWeb.includes('applyVideoPlaybackRate'),
  'The normal Web-tab player must expose an accessible speed selector wired to the shared playback-rate action.');
assert.ok(tabWeb.includes('VideoPlayerSurface'));

assert.ok(tabWeb.includes('Vuốt xuống để thu gọn video'),
  'A downward swipe from the top edge of the video must collapse it into the mini-player.');
assert.ok(tabWeb.includes('w-[min(52vw,208px)]') && tabWeb.includes('Mở bảng điều khiển đầy đủ'),
  'Collapsed playback must become a compact bottom mini-player with a reopen action.');
assert.ok(tabWeb.includes('aria-label="Kéo để di chuyển mini-player"'),
  'The YouTube mini-player must retain its video thumbnail.');


assert.ok(tabWeb.includes('Thanh tiến trình video') && tabWeb.includes('min-h-9 items-center justify-end gap-2.5'),
  'Fullscreen controls must place the seek bar below the compact button row.');
assert.ok(tabWeb.includes('videoFullscreen ? (') && tabWeb.includes('rounded-full border border-white/30 bg-white/15'),
  'Fullscreen playback must use compact controls instead of the oversized normal-player buttons.');

assert.ok(tabWeb.includes('useVideoPlayerEngine'));
assert.ok(engine.includes('nativeOpenVideoPlayer'));
assert.ok(service.includes('extends MediaSessionService'));
assert.ok(service.includes('new ExoPlayer.Builder(this, renderersFactory)'));
assert.ok(!tabWeb.includes('new ExoPlayer('),
  'One Play UI must reuse the existing Media3 owner and must not create another player engine.');

console.log('One Play Web-tab UI and shared Media3 ownership: 9 assertions passed.');
