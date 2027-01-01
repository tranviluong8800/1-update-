import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const music = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');
const onePlay = readFileSync('src/components/TabWeb.tsx', 'utf8');
const store = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const videoEngine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

// Assistant music owns a dedicated screen; movie commands open the normal Web-tab inline player.
const requestStart = assistant.indexOf('const runAssistantMediaRequest = async');
const requestEnd = assistant.indexOf('const speakAndGlow =', requestStart);
assert.ok(requestStart >= 0 && requestEnd > requestStart, 'Assistant media request router must exist.');
const request = assistant.slice(requestStart, requestEnd);
const musicStart = request.indexOf("if (kind === 'music') {");
const movieStart = request.indexOf('// Movie requests use the same verified search/playback router', musicStart);
assert.ok(musicStart >= 0 && movieStart > musicStart, 'Music and movie branches must remain independently identifiable.');
const musicRequest = request.slice(musicStart, movieStart);
const movieRequest = request.slice(movieStart);
assert.ok(musicRequest.includes("playOrSearchMedia(query, 'music'"), 'Music must use the shared legal media resolver.');
assert.ok(musicRequest.includes("onOpenDedicatedMediaPlayer('music')"), 'Resolved songs must open the dedicated Music screen.');
assert.ok(musicRequest.includes('resumeMusic(false)'), 'Assistant music requests must issue an explicit Play after the dedicated screen is shown.');
assert.ok(musicRequest.includes('requestAnimationFrame'), 'Assistant music Play must wait for the standalone screen hand-off.');
assert.ok(!musicRequest.includes("onNavigateTab('web')"), 'A music command must never navigate to Web.');
assert.ok(music.includes('onAutoplayBlocked:'), 'YouTube autoplay policy blocks must be observed instead of silently timing out.');
assert.ok(music.includes('queue_play_until_ready'), 'Music Play commands must be retained until the YouTube IFrame is ready.');
assert.ok(music.includes('playerState.music.engineGeneration'), 'Selecting the same song again must restart the music engine generation.');
assert.ok(music.includes("allowTokens.add('autoplay')"), 'The generated YouTube iframe must explicitly allow autoplay in its Permissions Policy.');
assert.ok(movieRequest.includes("playOrSearchMedia(query, 'movie'"), 'Movie must use the shared video resolver.');
assert.ok(movieRequest.includes("onNavigateTab('web', { assistantMovieSession: true })"), 'Resolved videos must navigate to the Web tab with a return path.');
assert.ok(movieRequest.includes('onSetWebMediaPlayerVisible(true)'), 'Resolved videos must show the inline Web player.');
assert.ok(!movieRequest.includes("onOpenDedicatedMediaPlayer('oneplay')"), 'Assistant movie commands must not open standalone OnePlay.');
assert.ok(movieRequest.includes('resumeVideo(false)'), 'The resolved movie must receive an explicit autoplay request.');
assert.ok(movieRequest.includes('target: \'web-inline-player\', fullscreen: false'), 'Assistant movie autoplay targets the inline player and leaves fullscreen off.');

// App retains the dedicated Music route; Assistant movie sessions use the standard Web-tab surface.
assert.ok(app.includes("useState<'music' | 'oneplay' | null>(null)"), 'App must own independent music/OnePlay route state.');
const routeStart = app.indexOf("const openDedicatedMediaPlayer =");
const routeEnd = app.indexOf("const handleSelectTab =", routeStart);
const routeHandler = app.slice(routeStart, routeEnd);
assert.ok(routeHandler.includes("setDedicatedPlayerRoute(kind)"), 'Opening a player must only change the dedicated player route.');
assert.ok(!routeHandler.includes("setActiveTab("), 'Opening a player must not change the selected app tab.');
assert.ok(app.includes("musicScreenOpen={dedicatedPlayerRoute === 'music'}"), 'App must render the standalone Music screen outside TabWeb.');
assert.ok(app.includes("showMediaPlayer={dedicatedPlayerRoute === 'oneplay' || (activeTab === 'web' && showWebMediaPlayer)}"), 'The Web tab can show the inline video surface independently of OnePlay.');
assert.ok(app.includes("assistantMovieSessionActive={assistantMovieSessionRevision >= 0 && Boolean(assistantMovieSessionRef.current)}"), 'The inline Assistant movie session keeps its return path and Web-tab player lifecycle.');
assert.ok(app.includes("standalonePlayerMode={dedicatedPlayerRoute === 'oneplay'}"), 'App must expose a standalone OnePlay surface.');
assert.ok(app.includes("(activeTab === 'web' || dedicatedPlayerRoute === 'oneplay') && !assistantMediaSafeMode ? 'block' : 'hidden'"),
  'The OnePlay WebView host must be visible when the standalone route is open, even when the Web tab is not selected.');
assert.ok(app.includes("aria-hidden={(activeTab !== 'web' && dedicatedPlayerRoute !== 'oneplay') || assistantMediaSafeMode}"),
  'The standalone OnePlay surface must not remain aria-hidden while the player is open.');
assert.ok(app.includes("isTabActive={activeTab === 'web' || dedicatedPlayerRoute === 'oneplay'}"), 'OnePlay engine must stay active independently of the selected Web tab.');

// Music screen keeps the same shared playback engine, native Media3 owner and MediaSession.
assert.ok(music.includes('musicScreenOpen?: boolean') && music.includes('musicScreenOpen = false'), 'Music screen is controlled by the app route.');
assert.ok(music.includes('fixed inset-0 z-[2147483200]'), 'Music screen is an app-level full-screen surface.');
assert.ok(music.includes('toggleMusicPlayPause(true)') && music.includes('prevMusicTrack()') && music.includes('nextMusicTrack()'), 'Dedicated Music UI retains Play/Pause and queue navigation.');
assert.ok(music.includes('seekMusicTo(Number(event.target.value))'), 'Dedicated Music UI retains seeking.');
assert.ok(!music.includes('aria-label="Âm lượng nhạc"') && !music.includes('Volume2'), 'The Music screen must not render a volume slider or volume icon by default.');
assert.ok(!music.includes('savedVolume'), 'The Music screen must not subscribe to volume state solely to render a volume slider.');
assert.ok(music.includes('musicQueueExpanded') && music.includes('aria-expanded={musicQueueExpanded}'), 'The playlist must be collapsed by default and expandable on demand.');
assert.ok(music.includes('line-clamp-2') && music.includes('max-w-xl'), 'Track titles must wrap cleanly without stretching the compact player layout.');
assert.ok(music.includes('nativeStartMusicPlayback({') && music.includes('nativeUpdateMediaSession({'), 'The existing Native Media3 and lock-screen MediaSession pipeline remains in place.');
assert.equal((music.match(/ref={ytHostRef}/g) || []).length, 1,
  'The single YouTube iframe host must stay mounted while the Music screen is hidden or shown.');
assert.ok(music.includes("showMusicOverlay ? 'visible opacity-100 pointer-events-auto' : 'invisible opacity-0 pointer-events-none'"),
  'Hiding the Music screen must not unmount its active YouTube iframe host.');
assert.ok(music.includes("onClick={() => { setMediaViewMode('hidden'); onCloseMusicScreen?.(); }}"),
  'Closing the Music screen must hide its UI without issuing Pause or Stop.');
assert.ok(music.includes("setMediaViewMode('hidden')") && music.includes('onCloseMusicScreen?.()'), 'Closing the Music screen hides only the UI; playback is not stopped.');
assert.ok(music.includes('stopMusic(true, true)'), 'An explicit Stop control remains available separately from hiding the screen.');

// The optional standalone OnePlay surface remains available, but Assistant movie commands do not select it.
assert.ok(onePlay.includes('standalonePlayerMode?: boolean')
  && onePlay.includes("if (!standalonePlayerMode || !playerState.video.currentTrack"),
  'OnePlay has an explicit standalone mode independent of a Web-page route.');
assert.ok(onePlay.includes('setUnifiedVideoFullscreen(true)'), 'Standalone OnePlay opens its own fullscreen surface.');
assert.ok(onePlay.includes('aria-label={standalonePlayerMode ? "OnePlay độc lập"'), 'The standalone surface is not labelled as a Web-tab player.');
const assistantInlineStart = onePlay.indexOf('// Assistant movie commands intentionally land on the normal inline Web-tab');
const assistantInlineEnd = onePlay.indexOf('// When an Assistant-launched movie session ends', assistantInlineStart);
const assistantInlineEffect = onePlay.slice(assistantInlineStart, assistantInlineEnd);
assert.ok(assistantInlineStart >= 0
  && assistantInlineEffect.includes('if (!assistantMovieSessionActive || !isTabActive')
  && assistantInlineEffect.includes('setVideoPopupOpen(false)')
  && assistantInlineEffect.includes('setVideoPopupCollapsed(false)')
  && assistantInlineEffect.includes('setUnifiedVideoFullscreen(false)'),
  'An Assistant movie session must force the existing Web-tab video into inline mode, even if the same video was previously fullscreen.');
assert.ok(onePlay.includes('onCloseStandalonePlayer?.()'), 'OnePlay Back/Close returns from the app-level player route.');
assert.ok(onePlay.includes('VideoPlayerSurface') && onePlay.includes('data-vl-oneplay-controls="true"'), 'The existing OnePlay UI and controls are retained.');
assert.ok(videoEngine.includes('nativeOpenVideoPlayer') && store.includes("emitCommand({ target: 'video'"), 'The existing video engine and shared video controls remain the playback owners.');

console.log('Dedicated Music and OnePlay routes, no-Web handoff, and preserved Media3/MediaSession contracts passed.');
