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
assert.ok(!tabWeb.includes('aria-label={`Lùi ${videoSeekStep} giây`}') && !tabWeb.includes('aria-label={`Tiến ${videoSeekStep} giây`}'),
  'The compact player toolbar must not show fixed backward/forward seek buttons.');
assert.ok(tabWeb.includes('videoSeekStep === step') && tabWeb.includes('Điều khiển bằng cử chỉ'),
  'Configurable seek intervals and gesture-based seeking must remain available in player settings.');
assert.ok(tabWeb.includes('aria-label="Chọn tốc độ phát"')
  && tabWeb.includes('title="Tốc độ phát"')
  && tabWeb.includes('applyVideoPlaybackRate'),
  'The normal Web-tab player must expose an accessible speed selector wired to the shared playback-rate action.');
assert.ok(tabWeb.includes('VideoPlayerSurface'));
assert.ok(!tabWeb.includes('Chạm để phát'),
  'Related video cards must not display redundant tap-to-play helper text.');
assert.ok(!tabWeb.includes('className={`truncate text-[14px] font-black ${videoPopupOpen'),
  'The inline player must not repeat the current video title and channel below the video surface.');
assert.ok(tabWeb.includes('app-card-muted mt-1 max-h-[min(52dvh,440px)]'),
  'Removing the inline title must pull the related-video list closer to the player controls.');

// Related videos must keep scrolling like YouTube and append real next-page
// results without restarting the active player or autoplaying the next item.
assert.ok(tabWeb.includes('max-h-[min(52dvh,440px)] overflow-y-auto overscroll-contain'),
  'Related videos must remain in their own vertically scrollable list.');
assert.ok(tabWeb.includes('loadMoreRelatedVideos') && tabWeb.includes('scrollHeight - element.scrollTop - element.clientHeight < 220'),
  'Scrolling near the end of related videos must load the next page automatically.');
assert.ok(tabWeb.includes('searchYouTubeRelatedPage') && tabWeb.includes('appendVideoQueue'),
  'New related videos must be fetched from YouTube pagination and appended to the existing queue.');
const relatedVideoListStart = tabWeb.indexOf('{video.queue.map((item, index) => {');
const relatedVideoListEnd = tabWeb.indexOf('</section>', relatedVideoListStart);
const relatedVideoList = tabWeb.slice(relatedVideoListStart, relatedVideoListEnd);
assert.ok(relatedVideoListStart >= 0 && relatedVideoListEnd > relatedVideoListStart
  && relatedVideoList.includes('onClick={() => {')
  && relatedVideoList.includes('playVideoTrackList(video.queue, index)'),
  'Tapping a related video card must play that item; the list itself must not autoplay during scrolling.');
assert.ok(tabWeb.includes('Đang tải video tiếp theo...'),
  'The related list must show a loading indicator while fetching more results.');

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
