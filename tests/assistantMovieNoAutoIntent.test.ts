import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const lookup = readFileSync('src/services/mediaSearchService.ts', 'utf8');
const store = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const player = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');
const appNavigation = readFileSync('src/App.tsx', 'utf8');

assert.ok(assistant.includes('const runAssistantMediaRequest = async'), 'A single assistant media request handler must exist.');
const start = assistant.indexOf('const runAssistantMediaRequest = async');
const end = assistant.indexOf('const speakAndGlow =', start);
assert.ok(start >= 0 && end > start, 'Assistant media request handler must have a bounded implementation.');
const flow = assistant.slice(start, end);
assert.ok(flow.includes("playOrSearchMedia(query, 'movie'"), 'Movie requests must use the shared verified video search/playback pipeline.');
assert.ok(flow.includes("onSetWebMediaPlayerVisible(true)"), 'Movie requests must expose the existing in-app video surface.');
assert.ok(flow.includes("playOrSearchMedia(query, 'music'"), 'Assistant music requests must use the shared media search and playback pipeline.');
assert.ok(flow.includes('fallbackOptions'), 'Unplayable movie searches must return honest source choices.');
assert.ok(flow.includes('fallbackOptions'), 'If no playable source is found, assistant must return explicit source choices instead of claiming playback.');
assert.ok(flow.includes('setShowMiniBrowser(false)'), 'Assistant media playback must not leave the mini browser covering the in-app player.');
const musicStart = flow.indexOf("if (kind === 'music') {");
const movieStart = flow.indexOf('// Movie requests use the same verified search/playback router', musicStart);
const musicFlow = flow.slice(musicStart, movieStart);
assert.ok(musicFlow.includes('openFull: true') && !musicFlow.includes("onNavigateTab('web')"),
  'Assistant music must open the internal player without navigating to Web.');
assert.ok(flow.includes("onNavigateTab('web', { assistantMovieSession: true })"),
  'Movie commands retain their dedicated Web-tab playback session.');
assert.ok(flow.includes("onNavigateTab('web', { assistantMovieSession: true })"), 'Movie commands must enter the dedicated assistant-to-Web playback session.');
assert.ok(appNavigation.includes("if (options?.assistantMovieSession && tabId === 'web')"),
  'Assistant movie sessions must be created from any source tab.');
assert.ok(appNavigation.includes('setAssistantMovieSessionRevision((revision) => revision + 1)'),
  'Assistant movie navigation must refresh TabWeb even when Web is already active.');
assert.ok(appNavigation.includes('assistantMovieSessionRevision >= 0 && Boolean(assistantMovieSessionRef.current)'),
  'TabWeb must receive the active assistant movie-session flag.');
assert.ok(lookup.includes('async function searchYouTubeFirst('), 'Movie requests must resolve YouTube before archive/backend fallback sources.');
assert.ok(lookup.includes('const youtubeItems = await searchYouTubeFirst(query, kind, limit);'), 'Movie requests must obtain an embeddable YouTube result before starting playback.');
assert.ok(lookup.includes("kind === 'movie' ? 6500 : 10000"), 'Movie search must use a bounded 6.5-second YouTube API timeout.');
assert.ok(assistant.includes('recentSendRef'), 'Assistant must suppress repeated identical submissions after a request finishes.');
assert.ok(assistant.includes('now - recentSend.at < 4500'), 'Duplicate command suppression must cover the short repeat window.');
assert.ok(lookup.includes('youtubeVideoId: videoId'), 'YouTube search results must carry a verified video ID into the existing IFrame player.');

assert.ok(flow.includes('onSetWebMediaPlayerVisible(true)'), 'Assistant music and movie playback must expose the existing Web media player surface.');
assert.ok(flow.includes("playOrSearchMedia(query, 'music'"), 'Assistant must start music only through the existing shared media engine.');
assert.ok(assistant.includes("runAssistantMediaRequest('music', localIntent.songTitle"), 'Local music commands must use the shared media playback path.');
assert.ok(!flow.includes('youtube.com/results?search_query='), 'Movie requests must not stop at a YouTube search page.');
assert.ok(lookup.includes('export async function searchLegalMedia('), 'Shared media lookup remains available to other app workflows.');
assert.ok(store.includes('export async function playOrSearchMedia('), 'The shared media router remains available to non-assistant workflows.');
assert.ok(app.includes('visitedTabs.includes(\'web\') && ('), 'Web tab must remain mounted after assistant navigation.');
assert.ok(web.includes('VideoPlayerSurface'), 'The existing video surface must remain available.');
assert.ok(engine.includes('nativeOpenVideoPlayer'), 'Native video playback from local files must remain available.');
assert.ok(player.includes('<audio ref={audioRef}'), 'The shared media engine must mount the browser audio element it controls.');
assert.ok(player.includes('ref={ytHostRef}'), 'The shared media engine must mount the visible YouTube iframe host it controls.');
assert.ok(engine.includes('forcePlayOnRetryRef.current = true')
  && engine.includes('schedulePlaybackRetries') && engine.includes('if (ready) startPlayback();')
  && engine.includes('event.target.playVideo()'),
  'A fresh Assistant movie request must autoplay after YouTube IFrame readiness.');
console.log('Assistant media YouTube handoff regression: all assertions passed.');

assert.ok(engine.includes('failedEmbedVideoIdsRef.current.add(currentVideoId)')
  && engine.includes('const embedDenied = errorCode === 101 || errorCode === 150')
  && engine.includes('current.currentIndex < current.queue.length - 1')
  && engine.includes('const next = nextVideoTrack()'),
  'Videos that disable embedding must be skipped automatically to the next search result without wrapping the queue.');
assert.ok(engine.includes('onAutoplayBlocked: (event) =>')
  && engine.includes('autoplayBlockedRetryGenerationRef.current === generation')
  && engine.includes('event.target.playVideo();'),
  'A native autoplay block must get one guarded retry and then stop with a visible error instead of spinning.');
assert.ok(engine.includes('sau 18 giây')
  && engine.includes('playerState.video.isLoading'),
  'A video that never reaches PLAYING must exit the infinite loading state with a track-scoped timeout.');
assert.ok(engine.includes('errorCode === 153')
  && engine.includes('Referer/nhận diện ứng dụng'),
  'YouTube error 153 must be reported separately from owner-disabled embedding.');

const appHtml = readFileSync('index.html', 'utf8');
assert.ok(engine.includes("document.createElement('iframe')")
  && engine.includes("mountEl.referrerPolicy = 'strict-origin-when-cross-origin'")
  && engine.includes("playerUrl.searchParams.set('origin', window.location.origin)")
  && engine.includes("new YT.Player(mountEl, {"),
  'The YouTube iframe must send the app origin with an explicit safe Referer policy before its first navigation.');
assert.ok(appHtml.includes('<meta name="referrer" content="strict-origin-when-cross-origin" />'),
  'The main WebView document must not suppress the Referer header required by YouTube embeds.');

const loadTrackHandlerStart = engine.indexOf("if (command.type === 'loadTrack') {");
const loadTrackHandlerEnd = engine.indexOf("if (command.type === 'play' || command.type === 'pause')", loadTrackHandlerStart);
const loadTrackHandler = engine.slice(loadTrackHandlerStart, loadTrackHandlerEnd);
assert.ok(loadTrackHandlerStart >= 0 && loadTrackHandler.includes('embedAutoSkipPendingRef.current = false'),
  'Each in-place loadVideoById switch must release the pending auto-skip latch so consecutive owner-blocked videos can be skipped.');
