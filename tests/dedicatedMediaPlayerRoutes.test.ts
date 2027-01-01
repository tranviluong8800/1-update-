import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const music = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');
const onePlay = readFileSync('src/components/TabWeb.tsx', 'utf8');
const store = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const videoEngine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

// Assistant music and movies each own a dedicated app-level route; neither relies on the Web tab.
const requestStart = assistant.indexOf('const runAssistantMediaRequest = async');
const requestEnd = assistant.indexOf('const speakAndGlow =', requestStart);
assert.ok(requestStart >= 0 && requestEnd > requestStart, 'Assistant media request router must exist.');
const request = assistant.slice(requestStart, requestEnd);
const musicStart = request.indexOf("if (kind === 'music') {");
const movieStart = request.indexOf('// Movie requests open the app-owned OnePlay route, not the Web tab.', musicStart);
assert.ok(musicStart >= 0 && movieStart > musicStart, 'Music and movie branches must remain independently identifiable.');
const musicRequest = request.slice(musicStart, movieStart);
const movieRequest = request.slice(movieStart);
assert.ok(musicRequest.includes("playOrSearchMedia(query, 'music'"), 'Music must use the shared legal media resolver.');
assert.ok(musicRequest.includes("onOpenDedicatedMediaPlayer('music')"), 'Resolved songs must open the dedicated Music screen.');
assert.ok(musicRequest.includes('resumeMusic(false)'), 'Assistant music requests must issue an explicit Play after the dedicated screen is shown.');
assert.ok(musicRequest.includes('requestAnimationFrame'), 'Assistant music Play must wait for the dedicated screen hand-off.');
assert.ok(assistant.includes('nativeSetWebViewMediaPlaybackActive') && musicRequest.includes('await nativeSetWebViewMediaPlaybackActive(true)'), 'Android WebView autoplay permission must be enabled before the assistant mounts the YouTube music iframe.');
assert.ok(musicRequest.indexOf('await nativeSetWebViewMediaPlaybackActive(true)') < musicRequest.indexOf("playOrSearchMedia(query, 'music'"), 'The Android media gesture gate must open before music search results mount the player.');
assert.ok(!musicRequest.includes("onNavigateTab('web')"), 'A music command must never navigate to Web.');
assert.ok(movieRequest.includes("playOrSearchMedia(query, 'movie'"), 'Movie must use the shared video resolver.');
assert.ok(movieRequest.includes("onOpenDedicatedMediaPlayer('oneplay')"), 'Resolved movies must open the dedicated OnePlay screen.');
assert.ok(!movieRequest.includes("onNavigateTab('web'"), 'A movie command must not switch to the Web tab.');
assert.ok(!movieRequest.includes('onSetWebMediaPlayerVisible(true)'), 'A movie command must not expose the Web-tab inline player as its destination.');
assert.ok(movieRequest.includes('setShowMiniBrowser(false)'), 'The Mini Browser must be hidden while the dedicated OnePlay screen is visible.');
assert.ok(movieRequest.includes('resumeVideo(false)'), 'The resolved movie must receive an explicit autoplay request.');
assert.ok(movieRequest.includes("target: 'standalone-oneplay-inline', fullscreen: false"), 'Assistant movie autoplay targets the dedicated OnePlay inline player and does not enter fullscreen.');

// App owns dedicated Music and OnePlay routes; neither route changes the selected app tab.
assert.ok(app.includes("useState<'music' | 'oneplay' | null>(null)"), 'App must own independent music/OnePlay route state.');
const routeStart = app.indexOf("const openDedicatedMediaPlayer =");
const routeEnd = app.indexOf("const handleSelectTab =", routeStart);
const routeHandler = app.slice(routeStart, routeEnd);
assert.ok(routeHandler.includes("setDedicatedPlayerRoute(kind)"), 'Opening a player must only change the dedicated player route.');
assert.ok(!routeHandler.includes("setActiveTab("), 'Opening a player must not change the selected app tab.');
assert.ok(app.includes("musicScreenOpen={dedicatedPlayerRoute === 'music'}"), 'App must render the standalone Music screen outside TabWeb.');
assert.ok(app.includes("showMediaPlayer={dedicatedPlayerRoute === 'oneplay' || (activeTab === 'web' && showWebMediaPlayer)}"), 'The Web tab can show the inline video surface independently of OnePlay.');
assert.ok(app.includes("setVisitedTabs((prev) => (prev.includes('web') ? prev : [...prev, 'web']));"), 'TabWeb is mounted only as the existing shared owner of the video engine; activeTab is not changed.');
assert.ok(!routeHandler.includes("setActiveTab("), 'The OnePlay route must preserve the previously selected app tab.');
assert.ok(app.includes("standalonePlayerMode={dedicatedPlayerRoute === 'oneplay'}"), 'App must expose a standalone OnePlay surface.');
assert.ok(app.includes("dedicatedPlayerRoute === 'oneplay'\n              ? (!assistantMediaSafeMode ? 'absolute inset-0 z-20 block overflow-y-auto"),
  'OnePlay must be rendered as a separate overlay route inside the content area, not as the Web tab.');
assert.ok(app.includes("aria-hidden={(activeTab !== 'web' && dedicatedPlayerRoute !== 'oneplay') || assistantMediaSafeMode}"),
  'The standalone OnePlay surface must not remain aria-hidden while the player is open.');
assert.ok(app.includes("isTabActive={activeTab === 'web' || dedicatedPlayerRoute === 'oneplay'}"), 'OnePlay engine must stay active independently of the selected Web tab.');
assert.ok(app.includes('app-main-scroll-region relative isolate'), 'The app content area must anchor the independent OnePlay route.');
assert.ok(app.includes("dedicatedPlayerRoute === 'oneplay' ? false : bottomNavAutoHidden"), 'The bottom navigation must remain available on the OnePlay route.');
assert.ok(app.includes('bottomNavAutoHidden && dedicatedPlayerRoute !== \'oneplay\''), 'OnePlay must not auto-hide the bottom navigation while related videos are scrolled.');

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

// The optional standalone OnePlay route remains available separately; Assistant movies use Web inline.
assert.ok(onePlay.includes('standalonePlayerMode?: boolean')
  && onePlay.includes("if (!standalonePlayerMode || !playerState.video.currentTrack"),
  'OnePlay has an explicit standalone mode independent of a Web-page route.');
assert.ok(onePlay.includes('setUnifiedVideoFullscreen(false)'), 'Standalone OnePlay must open inline and never auto-enter fullscreen.');
assert.ok(onePlay.includes('(standalonePlayerMode || assistantMovieSessionActive)')
  && onePlay.includes('aspect-video w-full max-w-none'),
  'The optional Web inline player and dedicated OnePlay both retain the full-width 16:9 video surface.');
const inlineResetStart = onePlay.indexOf('// Assistant movie commands intentionally land on the normal inline Web-tab');
const inlineResetEnd = onePlay.indexOf('// When an Assistant-launched movie session ends', inlineResetStart);
const inlineReset = onePlay.slice(inlineResetStart, inlineResetEnd);
assert.ok(inlineReset.includes('assistantMovieSessionRevision')
  && inlineReset.includes('setUnifiedVideoFullscreen(false)')
  && !inlineReset.includes('playerState.video.currentTrack?.id'),
  'Only a new Assistant request resets fullscreen; queue next/previous keeps a manually entered fullscreen session.');
assert.ok(onePlay.includes('aspect-video w-full max-w-none'), 'Standalone OnePlay must use a full-width 16:9 video frame.');
assert.ok(onePlay.includes('!standalonePlayerMode && (') , 'Normal Web-page content must be hidden while the standalone OnePlay screen is open.');
assert.ok(onePlay.includes("registerBackModalHandler('standalone-oneplay-screen'"), 'Android Back must close the standalone route and return to the prior tab.');
assert.ok(onePlay.includes('aria-label={standalonePlayerMode ? "OnePlay độc lập"'), 'The standalone surface is not labelled as a Web-tab player.');
assert.ok(onePlay.includes('onCloseStandalonePlayer?.()'), 'The standalone player must close through the app-level route owner.');
const standaloneStart = onePlay.indexOf("if (!standalonePlayerMode || !playerState.video.currentTrack");
const standaloneEnd = onePlay.indexOf("const closeStandaloneOnePlay =", standaloneStart);
const standaloneEffect = onePlay.slice(standaloneStart, standaloneEnd);
assert.ok(standaloneStart >= 0
  && standaloneEffect.includes('setVideoPopupOpen(true)')
  && standaloneEffect.includes('setVideoPopupCollapsed(false)')
  && standaloneEffect.includes('setUnifiedVideoFullscreen(false)'),
  'Opening standalone OnePlay must show the expanded inline player and explicitly keep fullscreen off.');
assert.ok(onePlay.includes('VideoPlayerSurface') && onePlay.includes('data-vl-oneplay-controls="true"'), 'The existing OnePlay UI and controls are retained.');
assert.ok(onePlay.includes('Video liên quan') && onePlay.includes('relatedVideosScrollRef'), 'The standalone screen must retain the related-video list below the player.');
assert.ok(videoEngine.includes('nativeOpenVideoPlayer') && store.includes("emitCommand({ target: 'video'"), 'The existing video engine and shared video controls remain the playback owners.');

console.log('Dedicated Music and OnePlay routes, manual fullscreen, and preserved Media3/MediaSession contracts passed.');


// Cross-app video overlay uses the existing FloatingBubbleService only for local Media3 files.
const nativeBridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const bridgePlugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const floatingService = readFileSync('android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java', 'utf8');
assert.ok(onePlay.includes('nativeShowVideoOverlay()'), 'Local Media3 video must use the shared native Liquid Glass overlay.');
assert.ok(onePlay.includes("currentTrack?.id.startsWith('local-video-')"), 'Only the local Media3 video session may attach to the native overlay controller.');
assert.ok(onePlay.includes('nativeEnterVideoPictureInPicture(false)'), 'YouTube/WebView playback must remain on Android system PiP rather than attempting to re-parent a WebView.');
assert.ok(nativeBridge.includes('showNativeVideoOverlay?:') && nativeBridge.includes('export async function nativeShowVideoOverlay'), 'The Capacitor bridge must expose the native overlay action.');
assert.ok(nativeBridge.includes('ViLuongBridge.isOverlayPermissionGranted()') && nativeBridge.includes('ViLuongBridge.requestOverlayPermission()'), 'The native overlay action must check and request Android draw-over-apps permission before showing.');
assert.ok(bridgePlugin.includes('public void showNativeVideoOverlay(PluginCall call)') && bridgePlugin.includes('FloatingBubbleService.showVideoOverlay(context)'), 'The bridge must show the existing service overlay, not create a second service.');
assert.ok(floatingService.includes('TYPE_APPLICATION_OVERLAY') && floatingService.includes('new ComponentName(this, NativeVideoPlaybackService.class)'), 'The overlay must use Android application-overlay windows and the existing shared local Media3 session.');
assert.ok(!bridgePlugin.includes('startService(new Intent(context, NewVideoOverlayService.class))'), 'No duplicate video overlay service may be introduced.');


// Collapsed mini-player transport buttons sit tightly beside Play and use the ruby-glass treatment.
const collapsedControlsStart = onePlay.indexOf('{videoPopupCollapsed && (');
const collapsedControlsEnd = onePlay.indexOf('\n            <div data-vl-video-controls-bottom=', collapsedControlsStart);
const collapsedControls = onePlay.slice(collapsedControlsStart, collapsedControlsEnd);
assert.ok(collapsedControls.includes('justify-center gap-2.5'), 'Previous/Play/Next controls must be grouped together, not spread to the far edges.');
assert.equal((collapsedControls.match(/vl-video-ruby-button !rounded-full h-7 w-7 shrink-0/g) || []).length, 2,
  'Both previous and next buttons must use the red ruby liquid-glass style.');
assert.ok(collapsedControls.includes('handlePreviousVideoTrack') && collapsedControls.includes('handleNextVideoTrack'),
  'The ruby buttons must retain their previous/next track actions.');
