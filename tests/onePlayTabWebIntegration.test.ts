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
assert.ok(tabWeb.includes('height: relatedVideosPanelHeight')
  && tabWeb.includes('ResizeObserver')
  && tabWeb.includes('main.clientHeight - relatedPanelContentTop - 8')
  && tabWeb.includes('panelRect.top - mainRect.top + main.scrollTop')
  && tabWeb.includes('main.app-main-scroll-region')
  && tabWeb.includes('collapsed={videoPopupCollapsed}'),
  'The related-video list must fill the viewport below its own top edge, including while the mini-player is collapsed.');
assert.ok(tabWeb.includes('getRelatedVideoWindow')
  && tabWeb.includes('Array.from(')
  && tabWeb.includes('relatedVideoWindow.end - relatedVideoWindow.start')
  && tabWeb.includes('relatedVideosVirtualScrollTop')
  && !tabWeb.includes('video.queue.map((item, index) => {'),
  'The unlimited related-video queue must mount only the viewport window instead of every row.');
assert.ok(tabWeb.includes('relatedVideosRequestGenerationRef')
  && tabWeb.includes('requestGeneration === relatedVideosRequestGenerationRef.current')
  && tabWeb.includes('getMediaPlayerState().video.currentTrack?.id !== requestedTrackId')
  && tabWeb.includes('getMediaPlayerState().video.currentTrack?.id === requestedTrackId'),
  'A response from an old video must not append results or unlock the current video pagination request.');
assert.ok(tabWeb.includes('relatedVideosLastObservedScrollTopRef')
  && tabWeb.includes('relatedVideosUserLoadTriggeredRef')
  && tabWeb.includes('scrollTop > previousScrollTop + 1')
  && tabWeb.includes('!relatedVideosUserLoadTriggeredRef.current')
  && tabWeb.includes('relatedVideosAutoFillPagesRef.current >= 2')
  && tabWeb.includes('Tải thêm video liên quan'),
  'Only one page may auto-load per downward swipe, auto-fill must be bounded, and short feeds must retain a manual load action.');
const relatedWindow = readFileSync('src/utils/relatedVideoWindow.ts', 'utf8');
assert.ok(relatedWindow.includes('RELATED_VIDEO_OVERSCAN_ROWS')
  && relatedWindow.includes('topSpacerHeight')
  && relatedWindow.includes('bottomSpacerHeight'),
  'Virtualization must preserve the full scroll height while keeping mounted rows bounded.');
assert.ok(!tabWeb.includes('h-[min(42dvh,340px)]') && !tabWeb.includes('max-h-[min(52dvh,440px)]'),
  'The related-video panel must not be constrained to a fixed 42dvh/52dvh box.');
assert.ok(tabWeb.includes('overflow-y-auto overscroll-y-contain')
  && tabWeb.includes("touchAction: 'pan-y'")
  && tabWeb.includes('onTouchMove={(event) => event.stopPropagation()}'),
  'The related-video box itself must remain an independently touch-scrollable area.');
assert.ok(tabWeb.includes('remaining < 180')
  && tabWeb.includes('loadMoreRelatedVideosRef.current')
  && tabWeb.includes('relatedVideosScrollRef.current'),
  'Swiping near the end of the inner related-video list must fetch more, and short pages must auto-fill the viewport.');
assert.ok(tabWeb.includes('relatedVideosPageTokenRef.current = null')
  && tabWeb.includes('relatedVideosSeenTokensRef.current')
  && tabWeb.includes('__initial_continuation__'),
  'Each new current video must start a fresh continuation session and reject repeated continuation tokens.');
assert.ok(tabWeb.includes('relatedVideosLoadError') && tabWeb.includes('loadMoreRelatedVideos(true)'),
  'A failed page must preserve its continuation token and expose a retry instead of permanently disabling more results.');
assert.ok(tabWeb.includes('searchYouTubeRelatedPage') && tabWeb.includes('appendVideoQueue'),
  'New related videos must be fetched from YouTube continuation pages and appended to the existing queue.');

const mediaSearch = readFileSync('src/services/mediaSearchService.ts', 'utf8');
const nativeBridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const mediaStore = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const nativePlugin = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);
assert.ok(mediaSearch.includes('nativeResolveYouTubeRelatedPage(relatedQuery, pageToken, limit)')
  && mediaSearch.includes('nextPageToken: nativePage.nextPageToken'),
  'Android related-video paging must continue using the opaque native continuation state.');
assert.ok(nativeBridge.includes('continuationToken?: string')
  && nativeBridge.includes('nextPageToken?: string | null'),
  'The Capacitor bridge must pass through an opaque YouTube continuation token.');
assert.ok(nativePlugin.includes('public void resolveYouTubeRelatedPage')
  && nativePlugin.includes('fetchYouTubeInitialRelatedPage(query, limit)')
  && nativePlugin.includes('fetchYouTubeInitialInnerTubeSearchPage')
  && nativePlugin.includes('https://www.youtube.com/youtubei/v1/search')
  && nativePlugin.includes('payload.put("continuation", token)')
  && nativePlugin.includes('payload.put("query", query)')
  && nativePlugin.includes('INNERTUBE_CONTEXT')
  && nativePlugin.includes('findYouTubeContinuationToken(response)')
  && nativePlugin.includes('nextPageToken'),
  'Native Android must request real InnerTube continuation pages and return the next continuation token.');
assert.ok(nativePlugin.includes('continuationItemViewModel')
  && nativePlugin.includes('innertubeCommand')
  && nativePlugin.includes('readYouTubeCommandToken'),
  'Continuation parsing must support the newer nested continuationItemViewModel token shape, not only legacy renderers.');
assert.ok(nativePlugin.includes('LOCKUP_CONTENT_TYPE_VIDEO')
  && nativePlugin.includes('lockupViewModel.optString("contentId"')
  && nativePlugin.includes('firstYouTubeLockupThumbnail')
  && nativePlugin.includes('shortsLockupViewModel'),
  'Related-page parsing must recognize current lockup video results and Shorts instead of dropping non-videoRenderer entries.');
assert.ok(nativePlugin.includes('findPrimaryYouTubeSearchContinuation')
  && nativePlugin.includes('twoColumnSearchResultsRenderer')
  && nativePlugin.includes('primaryContents'),
  'The initial page must take its continuation token from the primary search-results list rather than unrelated page sections.');
assert.ok(!nativePlugin.includes('&page=" + safePage')
  && !mediaSearch.includes("'native:2'"),
  'Pagination must not rely on the unsupported numeric page parameter.');
assert.ok(mediaStore.includes('queue: [...state.video.queue, ...additions]')
  && mediaStore.includes('existingYoutubeIds')
  && mediaStore.includes('existingIds.add(item.id)')
  && mediaStore.includes('existingYoutubeIds.add(item.youtubeVideoId)')
  && !mediaStore.includes('queue: [...state.video.queue, ...additions].slice'),
  'New pages must append without truncating the accumulated queue and deduplicate against both existing and same-page items.');

const relatedVideoListStart = tabWeb.indexOf('const relatedVideoWindow = getRelatedVideoWindow');
const relatedVideoListEnd = tabWeb.indexOf('Đang tải video tiếp theo...', relatedVideoListStart);
const relatedVideoList = tabWeb.slice(relatedVideoListStart, relatedVideoListEnd);
assert.ok(relatedVideoListStart >= 0 && relatedVideoListEnd > relatedVideoListStart
  && relatedVideoList.includes('Array.from(')
  && relatedVideoList.includes('const item = video.queue[queueIndex]')
  && relatedVideoList.includes('playVideoTrackList(video.queue, queueIndex)')
  && relatedVideoList.includes('topSpacerHeight')
  && relatedVideoList.includes('bottomSpacerHeight'),
  'Tapping a virtualized related-video card must play its original queue item without mounting the whole queue.');
assert.ok(tabWeb.includes('Đang tải video tiếp theo...'),
  'The related list must show a loading indicator while fetching more results.');

assert.ok(tabWeb.includes('Vuốt xuống để thu gọn video'),
  'A downward swipe from the top edge of the video must collapse it into the mini-player.');
assert.ok(tabWeb.includes('max-w-[calc(100vw-24px)]') && tabWeb.includes('videoMiniPlayerWidth') && tabWeb.includes('Mở bảng điều khiển đầy đủ'),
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
