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
assert.ok(flow.includes("onOpenDedicatedMediaPlayer('oneplay')"), 'Movie requests must open the independent OnePlay app route.');
assert.ok(!flow.includes('onSetWebMediaPlayerVisible(true)'), 'Movie requests must not depend on Web-tab player visibility.');
assert.ok(!flow.includes("onNavigateTab('web', { assistantMovieSession: true })"), 'Assistant movie requests must not select the Web tab.');
assert.ok(flow.includes("playOrSearchMedia(query, 'music'"), 'Assistant music requests must use the shared media search and playback pipeline.');
assert.ok(flow.includes('fallbackOptions'), 'Unplayable movie searches must return honest source choices.');
assert.ok(flow.includes('setShowMiniBrowser(false)'), 'Assistant media playback must not leave the mini browser covering the in-app player.');
const musicStart = flow.indexOf("if (kind === 'music') {");
const movieStart = flow.indexOf('// Movie requests open the app-owned OnePlay route', musicStart);
assert.ok(movieStart > musicStart, 'Music and movie request branches must remain separate.');
const musicFlow = flow.slice(musicStart, movieStart);
assert.ok(musicFlow.includes('openFull: true') && !musicFlow.includes("onNavigateTab('web'"),
  'Assistant music must open its dedicated player without navigating to Web.');
const movieFlow = flow.slice(movieStart);
assert.ok(movieFlow.includes("onOpenDedicatedMediaPlayer('oneplay')")
  && !movieFlow.includes("onNavigateTab('web'")
  && !movieFlow.includes('onSetWebMediaPlayerVisible(true)')
  && movieFlow.includes("target: 'standalone-oneplay-inline', fullscreen: false"),
  'Movie commands must open independent inline OnePlay without selecting Web or entering fullscreen.');
assert.ok(flow.includes("onOpenDedicatedMediaPlayer('music')"), 'Music keeps its dedicated app-level player.');
assert.ok(assistant.includes('await runAssistantMediaRequest(')
  && assistant.includes('localIntent.songTitle')
  && assistant.includes('localIntent.openInYouTubeApp'),
  'Local music commands must use the shared media path and forward explicit YouTube-app intent.');
assert.ok(!flow.includes('youtube.com/results?search_query='), 'Movie requests must not stop at a YouTube search page.');
assert.ok(app.includes("(visitedTabs.includes('web') || dedicatedPlayerRoute === 'oneplay') && ("), 'The existing TabWeb player host must remain mounted after first visit.');
assert.ok(app.includes("setVisitedTabs((prev) => (prev.includes('web') ? prev : [...prev, 'web']));"), 'TabWeb mounts as the shared video engine owner without changing activeTab.');
assert.ok(app.includes("standalonePlayerMode={dedicatedPlayerRoute === 'oneplay'}")
  && app.includes("dedicatedPlayerRoute === 'oneplay' ? false : bottomNavAutoHidden")
  && app.includes('absolute inset-0 z-20 block overflow-y-auto'), 'App mounts OnePlay as an independent inline screen above the prior tab with navigation visible.');
assert.ok(lookup.includes('async function searchYouTubeFirst('), 'Movie requests must resolve YouTube before archive/backend fallback sources.');
assert.ok(lookup.includes('const youtubeItems = await searchYouTubeFirst(query, kind, limit);'), 'Movie requests must obtain an embeddable YouTube result before starting playback.');
assert.ok(lookup.includes("kind === 'movie' ? 6500 : 10000"), 'Movie search must use a bounded 6.5-second YouTube API timeout.');
assert.ok(assistant.includes('recentSendRef'), 'Assistant must suppress repeated identical submissions after a request finishes.');
assert.ok(assistant.includes('now - recentSend.at < 4500'), 'Duplicate command suppression must cover the short repeat window.');
assert.ok(lookup.includes('youtubeVideoId: videoId'), 'YouTube search results must carry a verified video ID into the existing IFrame player.');

assert.ok(flow.includes("onOpenDedicatedMediaPlayer('music')")
  && flow.includes("onOpenDedicatedMediaPlayer('oneplay')")
  && !flow.includes("onNavigateTab('web'"),
  'Music and movies use separate app-owned screens without selecting the Web tab.');
assert.ok(flow.includes("playOrSearchMedia(query, 'music'"), 'Assistant must start music only through the existing shared media engine.');
assert.ok(assistant.includes('await runAssistantMediaRequest(')
  && assistant.includes('localIntent.songTitle')
  && assistant.includes('localIntent.openInYouTubeApp'),
  'Local music commands must use the shared media path and forward explicit YouTube-app intent.');
assert.ok(!flow.includes('youtube.com/results?search_query='), 'Movie requests must not stop at a YouTube search page.');
assert.ok(lookup.includes('export async function searchLegalMedia('), 'Shared media lookup remains available to other app workflows.');
assert.ok(store.includes('export async function playOrSearchMedia('), 'The shared media router remains available to non-assistant workflows.');
assert.ok(app.includes("(visitedTabs.includes('web') || dedicatedPlayerRoute === 'oneplay') && ("), 'The Web-tab player host remains mounted after first visit.');
assert.ok(app.includes("showMediaPlayer={dedicatedPlayerRoute === 'oneplay' || (activeTab === 'web' && showWebMediaPlayer)}")
  && app.includes("standalonePlayerMode={dedicatedPlayerRoute === 'oneplay'}")
  && app.includes("dedicatedPlayerRoute === 'oneplay' ? false : bottomNavAutoHidden")
  && app.includes('absolute inset-0 z-20 block overflow-y-auto'),
  'The independent OnePlay route must render as an inline app screen above the prior tab while keeping bottom navigation visible.');
assert.ok(web.includes('VideoPlayerSurface'), 'The existing video surface must remain available.');
assert.ok(engine.includes('nativeOpenVideoPlayer'), 'Native video playback from local files must remain available.');
assert.ok(player.includes('<audio ref={audioRef}'), 'The shared media engine must mount the browser audio element it controls.');
assert.ok(player.includes('ref={ytHostRef}'), 'The shared media engine must mount the visible YouTube iframe host it controls.');
const autoplayLeaseStart = engine.indexOf('const leaseReady = await nativeSetWebViewMediaPlaybackActive(true)');
const iframeApiLoad = engine.indexOf('const YT = await loadYouTubeIframeApi()', autoplayLeaseStart);
const iframeNavigation = engine.indexOf('mountEl.src = playerUrl.toString()', autoplayLeaseStart);
assert.ok(engine.includes('forcePlayOnRetryRef.current = true')
  && engine.includes('nativePlaybackLeaseActive')
  && engine.includes('schedulePlaybackRetries')
  && engine.includes('event.target.playVideo()')
  && autoplayLeaseStart >= 0
  && iframeApiLoad > autoplayLeaseStart
  && iframeNavigation > autoplayLeaseStart,
  'A fresh Assistant movie must acquire the Android playback lease before the YouTube iframe loads, then play after onReady.');
const searchStart = lookup.indexOf('async function searchYouTubeFirst(');
const searchEnd = lookup.indexOf('async function searchBackendMediaEndpoint(', searchStart);
const androidSearch = lookup.slice(searchStart, searchEnd);
assert.ok(androidSearch.includes('youtubeKeyConfigured')
  && androidSearch.includes('searchYouTubeDataApi(query, kind, limit)')
  && androidSearch.indexOf('searchYouTubeDataApi(query, kind, limit)') < androidSearch.indexOf('nativeResolveYouTubeTrack(query, limit)'),
  'Android movie lookup must prefer embeddable=true YouTube results before unfiltered native search when a key is configured.');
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
const watchdogStart = engine.indexOf('const trackId = track.id;', engine.indexOf('// A buffering/ready iframe that never reaches PLAYING must not spin forever.'));
const watchdogEnd = engine.indexOf('}, [', watchdogStart);
const watchdog = engine.slice(watchdogStart, watchdogEnd);
assert.ok(watchdogStart >= 0
  && watchdog.includes('current.currentTrack?.id !== trackId')
  && watchdog.includes('!current.isLoading || current.isPlaying')
  && watchdog.includes('}, 18000)')
  && watchdog.includes('playback_watchdog_timeout')
  && watchdog.includes('nextVideoTrack()'),
  'A stalled track must be detected after 18 seconds, try the next queued video, and then exit loading with a track-scoped error.');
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


const playRequestStart = store.indexOf('export async function playOrSearchMedia(');
const playRequestEnd = store.indexOf('// --- Music Player Controls ---', playRequestStart);
const playRequest = store.slice(playRequestStart, playRequestEnd);
assert.ok(playRequestStart >= 0 && playRequestEnd > playRequestStart,
  'The shared play/search router must remain available.');
const explicitMusicYouTubeStart = playRequest.indexOf(
  "if (isNativeAndroid() && kind === 'music' && options?.openInYouTubeApp)"
);
const moviePlaybackStart = playRequest.indexOf('if (result.playableItems.length > 0)');
assert.ok(explicitMusicYouTubeStart >= 0 && moviePlaybackStart > explicitMusicYouTubeStart,
  'The official YouTube app route must remain scoped to explicit music requests.');
const explicitMusicYouTube = playRequest.slice(explicitMusicYouTubeStart, moviePlaybackStart);
assert.ok(explicitMusicYouTube.includes('openMediaExternalOptionWithStatus(youtubeOption)'),
  'Explicit music-to-YouTube commands must continue opening the official YouTube app.');
assert.ok(!playRequest.includes("isNativeAndroid() && kind === 'movie'"),
  'Movie requests must never force-launch the external YouTube app on Android.');
assert.ok(playRequest.includes("? playVideoTrackList(result.playableItems, 0)"),
  'Resolved movie results must enter the in-app video channel for OnePlay playback.');
assert.ok(playRequest.includes("options?.openSearchAutomatically !== false"),
  'A voice movie request that cannot play in-app must not auto-open external search when fallback is disabled.');
