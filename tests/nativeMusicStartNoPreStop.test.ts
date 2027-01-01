import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const service = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');
const videoService = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlaybackService.java', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java', 'utf8');
const gradle = readFileSync('android/app/build.gradle', 'utf8');
const mediaStore = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const videoEngine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const musicPlayer = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const bubbleService = readFileSync('android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java', 'utf8');
const embeddedBrowser = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');

const stopStart = mediaStore.indexOf('function stopCurrentMediaEngines(): void {');
const stopEnd = mediaStore.indexOf('\n}', stopStart);
assert.ok(stopStart >= 0 && stopEnd > stopStart, 'Central media source-switch stop owner must exist.');
const stopOwner = mediaStore.slice(stopStart, stopEnd);
assert.ok(!stopOwner.includes('nativeControlMusicPlayback'), 'The store must not send a duplicate native STOP.');
assert.ok(stopOwner.includes("emitCommand({ target: 'music', type: 'stop' })"), 'Music stop routes through its engine owner.');
assert.ok(stopOwner.includes("emitCommand({ target: 'video', type: 'stop' })"), 'Video gets stopped on source changes.');

assert.ok(service.includes('extends MediaSessionService') && videoService.includes('extends MediaSessionService'), 'Music and video each own an independent MediaSessionService.');
assert.ok(service.includes('private ExoPlayer player;'), 'Service owns the only native ExoPlayer.');
assert.ok(service.includes('new ExoPlayer.Builder(this, renderersFactory)'), 'Media3 ExoPlayer is constructed once with the selected video decoder preference.');
assert.ok(service.includes('new MediaSession.Builder(this, player)'), 'MediaSession is bound to that same player.');
assert.ok(service.includes('setAudioAttributes(attributes, true)'), 'Media3 acquires/releases Android Audio Focus.');
assert.ok(service.includes('clearPlayerSafely(false)'), 'Source replacement clears the previous player before attaching the next source.');
assert.ok(service.includes('private void clearPlayerSafely(boolean resetVolume)'), 'Player teardown isolates each state transition so OEM exceptions cannot skip queue clearing.');
assert.ok(service.includes('try { active.clearMediaItems(); }'), 'Queue clearing is attempted even if pause or stop throws.');
assert.ok(service.includes('ExoPlayer oldPlayer = player;\n        player = null;'), 'Destroy detaches the player before independent release steps.');
assert.ok(service.includes('active.clearMediaItems()'), 'Stop clears the playing queue and releases the audio item.');
assert.ok(service.includes('START_NOT_STICKY'), 'Killed service does not auto-resurrect stale music.');
assert.ok(!service.includes('ACTION_START_VIDEO') && !service.includes('startDirectVideo'), 'Music service must not accept or execute direct-video starts.');
assert.ok(videoService.includes('vl.video.START') && videoService.includes('startDirectVideo(intent)'), 'Direct video starts only in its dedicated service.');
assert.ok(videoService.includes('vl_native_video_state') && service.includes('vl_native_music_state'), 'Music and video persist separate native playback snapshots.');
assert.ok(service.includes('stopOtherMediaServiceIfActive("vl_native_video_state", NativeVideoPlaybackService.class)')
  && videoService.includes('stopOtherMediaServiceIfActive("vl_native_music_state", NativeMusicPlaybackService.class)'),
  'Starting a new source must stop only the other channel while keeping independent Media3 services.');
assert.ok(service.includes('vl.media.STOP'), 'MediaSession exposes an explicit Stop action.');
assert.ok(!service.includes('android.media.MediaPlayer'), 'Legacy Android MediaPlayer engine is removed.');

assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'), 'Android 14 FGS media permission exists.');
assert.ok(manifest.includes('androidx.media3.session.MediaSessionService') && manifest.includes('.NativeVideoPlaybackService'), 'Manifest registers both independent Media3 services.');
assert.ok(manifest.includes('.NativeVideoPlayerActivity'), 'Native PlayerView Activity is declared.');
assert.ok(gradle.includes('media3-exoplayer:') && gradle.includes('media3-session:') && gradle.includes('media3-ui:'), 'Media3 dependencies are added.');

assert.ok(plugin.includes('openNativeVideoPlayer(PluginCall call)'), 'Bridge opens the native video Activity.');
assert.ok(plugin.includes('emitNativeMediaState(JSONObject payload)'), 'Service state is bridged to JS.');
assert.ok(musicPlayer.includes('artworkUrl: track.thumbnailUrl || \'\''),
  'The visible player forwards the current track cover to Android MediaSession.');
assert.ok(bridge.includes('artworkUrl?: string;'),
  'The Capacitor media-session contract accepts a source artwork URL.');
assert.ok(plugin.includes('String artworkUrl = call.getString("artworkUrl", "");')
  && plugin.includes('hasNext, hasPrevious, artworkUrl);'),
  'The native bridge forwards artwork without creating another media session.');
const aiService = readFileSync('android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java', 'utf8');
assert.ok(aiService.includes('MediaMetadata.METADATA_KEY_ALBUM_ART_URI')
  && aiService.includes('MediaMetadata.METADATA_KEY_ART_URI'),
  'Embedded media sessions publish standard Android artwork metadata for lock-screen surfaces.');
assert.ok(embeddedBrowser.includes('meta&&meta.artwork&&meta.artwork.length')
  && embeddedBrowser.includes('artworkUrl:art'),
  'Embedded browser reads the page MediaSession artwork and forwards it with media state.');
assert.ok(embeddedBrowser.includes('final String artworkUrl = payload.optString("artworkUrl", "").trim();')
  && embeddedBrowser.includes('positionMs, durationMs, artworkUrl'),
  'The browser Java bridge passes validated artwork metadata into the existing Android MediaSession.');
assert.ok(bridge.includes('nativeOpenVideoPlayer('), 'TypeScript exposes native video playback.');
assert.ok(bridge.includes("'nativeMediaState'"), 'TypeScript registers the shared media state event.');

assert.ok(activity.includes('setPlaybackSpeed(2f)'), 'Long press switches to 2x.');
assert.ok(activity.includes('downPlaybackSpeed = controller == null ? 1f : controller.getPlaybackParameters().speed'), 'Long press snapshots the existing playback speed.');
assert.ok(activity.includes('controller.setPlaybackSpeed(downPlaybackSpeed)'), 'Release restores the speed that was active before long press.');
assert.ok(activity.includes('setWindowBrightness(value)'), 'Left-side swipe adjusts per-window brightness.');
assert.ok(activity.includes('setStreamVolume(AudioManager.STREAM_MUSIC'), 'Right-side swipe adjusts system media volume.');
assert.ok(activity.includes('controller.seekTo(previewPositionMs)'), 'Horizontal swipe commits a seek.');
assert.ok(activity.includes('stopIntent.putExtra("control", "stop")') && activity.includes('NativeVideoPlaybackService.class'), 'Video Activity sends an explicit STOP only to its dedicated video service on exit.');
assert.ok(activity.includes('startService(stopIntent)'), 'STOP is delivered before releasing the Activity controller.');
assert.ok(activity.includes('if (isFinishing() || isDestroyed())'), 'Late MediaController connection cannot touch a destroyed Activity.');
assert.ok(activity.includes('if (controlsVisible && !scrubbing)'), 'Controls auto-hide while paused as well as while playing.');
assert.ok(activity.includes('CONTROLS_HIDE_MS = 3500L'), 'Controls auto-hide after 3.5 seconds.');
assert.ok(activity.includes('WindowInsetsControllerCompat'), 'Fullscreen uses WindowInsetsControllerCompat.');
assert.ok(activity.includes('TrackSelectionOverride'), 'Quality selection uses Media3 track overrides.');
assert.ok(manifest.includes('android:supportsPictureInPicture="true"'), 'Native video Activity must declare Android PiP support.');
assert.ok(activity.includes('setAutoEnterEnabled(controller != null && controller.isPlaying())'), 'Android 12+ enters PiP automatically only while video is playing.');
assert.ok(activity.includes('enterPictureInPictureMode(buildPictureInPictureParams())'), 'Android 8–11 use explicit PiP when leaving the player.');
assert.ok(activity.includes('onPictureInPictureModeChanged('), 'Native video player updates controls when entering or leaving PiP.');
assert.ok(activity.includes('if (isFinishing() && !handingOffToFloatingOverlay) {\n                stopSharedSession();\n            }'), 'Only an explicit Activity finish outside a floating-overlay handoff stops playback from onStop.');
assert.ok(activity.includes('playerView.setPlayer(null);'), 'Background Activity detaches its video surface while MediaSession audio continues.');
assert.ok(activity.includes('if (playerView != null && controller != null && !isInPictureInPictureMode())'), 'Returning to the Activity reattaches the shared Media3 player surface.');
assert.ok(service.includes('normalizeVolumePercent(requestedVolume)'), 'Native service maps the app 0–100 media volume to ExoPlayer 0–1.');
assert.ok(service.includes('intent.getFloatExtra("volume", 100f)'), 'Native queue start applies the configured media volume.');
assert.ok(service.includes('player.getVolume() * 100f'), 'Persisted native media volume reflects the actual player volume.');

assert.ok(activity.includes('MP4 một luồng'), 'The UI explains the single-stream MP4 limitation.');

assert.ok(videoEngine.includes('track.directPlaybackUrl'), 'Verified direct video streams use Media3 PlayerView.');
assert.ok(videoEngine.includes('loadYouTubeIframeApi()'), 'Official YouTube IFrame remains for YouTube IDs.');
assert.ok(videoEngine.includes('nativeIsAppInForeground()')
  && videoEngine.includes('document.hidden')
  && videoEngine.includes('nativeSetWebViewMediaPlaybackActive(true)')
  && videoEngine.includes('event.target.playVideo()'),
  'Backgrounding YouTube video must retain the same in-app IFrame player and reacquire the native WebView media lease before resuming.');
assert.ok(videoEngine.includes('const backgroundLifecyclePause = document.hidden || nativeAppInForeground === false;')
  && videoEngine.includes('const resumeAfterLifecyclePause = () => {')
  && videoEngine.includes('lifecycleResumeGenerationRef.current !== pauseGeneration'),
  'Lifecycle resume must confirm app background state and validate the current playback generation before resuming.');
assert.ok(!videoEngine.includes('nativeOpenYouTubeMedia('),
  'YouTube video background playback must stay inside VĨ LƯƠNG BUSINESS and must not hand off to the external YouTube app.');
const mediaSearch = readFileSync('src/services/mediaSearchService.ts', 'utf8');
assert.ok(musicPlayer.includes('Official YouTube IFrame remains the in-app source on Android and web')
  && musicPlayer.includes('YouTube IDs are never treated as audio URLs or sent to Media3')
  && musicPlayer.includes('nativeSetWebViewMediaPlaybackActive(true)')
  && musicPlayer.includes('musicPauseRequestedByCommandRef.current'),
  'Verified Android YouTube music must keep using the in-app IFrame with native background recovery, never a fake native audio URL.');
assert.ok(musicPlayer.includes('ref={ytHostRef}'), 'The existing YouTube IFrame host remains available.');
assert.ok(musicPlayer.includes('aria-label="Nguồn phát nhạc YouTube tích hợp"') && musicPlayer.includes('aspect-video w-full')
  && musicPlayer.includes('fixed inset-0 z-[2147483200]'),
  'Android YouTube playback must mount in the dedicated app-level Music screen.');
const assistantMusicStart = assistant.indexOf('if (kind === \'music\') {');
const assistantMusicEnd = assistant.indexOf('// Movie requests open the app-owned OnePlay route', assistantMusicStart);
const assistantMusicBlock = assistant.slice(assistantMusicStart, assistantMusicEnd);
assert.ok(assistantMusicBlock.includes('openFull: true') && !assistantMusicBlock.includes("onNavigateTab('web')"),
  'Voice music commands open the internal player without changing the current tab.');
assert.ok(assistantMusicBlock.includes('await new Promise<void>((resolve) => window.requestAnimationFrame')
  && assistantMusicBlock.includes('const playRequested = resumeMusic(false);'),
  'Assistant must send the verified #3947 Play hand-off after the dedicated Music surface is mounted, including for Native Media3 full-track playback.');
assert.ok(mediaSearch.includes('items = androidYouTubeMusicFallback.map((track) => ({')
  && mediaSearch.includes('playableInApp: true') && mediaSearch.includes('isSearchOnly: false'),
  'Verified YouTube search results must enter the in-app music queue as IFrame tracks.');
assert.ok(musicPlayer.includes('<audio ref={audioRef}'), 'Browser audio preview playback must retain its mounted media element.');
assert.ok(musicPlayer.includes('YouTube\'s own embedding and account restrictions still apply'), 'YouTube IFrame background playback remains subject to YouTube embedding and account restrictions.');
assert.ok(!musicPlayer.includes('-left-[9999px]') && !musicPlayer.includes('h-[2px] w-[2px]'), 'YouTube music is not hidden off-screen or reduced to an invisible 2px player.');
assert.ok(musicPlayer.includes('stopMusicEngines(Boolean(cmd.byUser) && isNativeAndroid());'), 'User Stop always reaches the native service on Android.');
assert.ok(musicPlayer.includes('(forceNativeStop || nativeSessionMayExist)'), 'Explicit Stop does not depend on a stale JS readiness flag.');
assert.ok(!assistant.includes("onClick={() => setMediaViewMode('full')}") && !assistant.includes('Mở trình phát'), 'Assistant no longer exposes the in-app music player.');
assert.ok(!assistant.includes('nowPlaying.title') && !assistant.includes("musicPlaying ? pauseMedia() : resumeMedia()"), 'Assistant mini-player strip is removed.');
assert.ok(!assistant.includes('stopMusic(true, true)'), 'Assistant bottom controls are not replaced by a standalone Stop button.');
assert.ok(mediaStore.includes('stopMusic(clearTrack = false, byUser = false)'), 'Music stop can distinguish explicit user Stop from automatic source replacement.');
assert.ok(mediaStore.includes("emitCommand({ target: 'music', type: 'stop', byUser });"), 'Explicit user Stop is carried through the single music controller.');
assert.ok(mediaSearch.includes("if (items.length === 0 && isNativeAndroid() && kind === 'music')"), 'Android music fallback runs only after direct licensed Archive search returns no usable tracks.');
assert.ok(mediaSearch.includes('searchInternetArchiveMedia(query, kind, limit)'), 'Android searches Internet Archive directly without requiring a backend API base URL.');
assert.ok(mediaSearch.indexOf('searchInternetArchiveMedia(query, kind, limit)') < mediaSearch.indexOf("if (items.length === 0 && isNativeAndroid() && kind === 'music')"), 'Licensed Archive sources are tried before YouTube or legacy fallbacks.');
assert.ok(mediaSearch.includes('searchBackendMediaEndpoint(query, kind, limit)') && mediaSearch.includes('fullTrackAudioUrl'), 'Android first accepts only a real direct audio URL from the configured backend.');
const androidMusicStart = mediaSearch.indexOf("if (items.length === 0 && isNativeAndroid() && kind === 'music')");
const androidMusicEnd = mediaSearch.indexOf('\n  } else if (items.length === 0) {', androidMusicStart);
assert.ok(androidMusicStart >= 0 && androidMusicEnd > androidMusicStart, 'Android music source policy must be explicit.');
const androidMusicBranch = mediaSearch.slice(androidMusicStart, androidMusicEnd);
assert.ok(!androidMusicBranch.includes('searchItunesMusicPreviews'), 'Android full-song requests must never fall back to Apple 30-second previews.');
assert.ok(androidMusicBranch.includes('item.fullTrackAudioUrl') && !androidMusicBranch.includes('item.audioPreviewUrl &&'), 'Android accepts only explicit full-track URLs, never preview URLs.');
assert.ok(service.includes('item.optString("fullTrackAudioUrl"') && service.includes('if (!isHttpUrl(url)) continue;'), 'Native Media3 accepts only explicit HTTP full-track URLs; it does not depend on optional duration metadata.');
assert.ok(!service.includes('durationSec < 60L'), 'Missing duration metadata must not block a valid full-track stream.');
assert.ok(musicPlayer.includes('item.fullTrackAudioUrl && /^https?:\\/\\//i.test(item.fullTrackAudioUrl)'), 'Native queue eligibility depends on an explicit HTTP full-track URL, not optional duration metadata.');
assert.ok(androidMusicBranch.includes('searchBackendMediaEndpoint(query, kind, limit)') && androidMusicBranch.includes('item.fullTrackAudioUrl'), 'Android full-song playback must require a backend-supplied explicit audio stream.');
assert.ok(!androidMusicBranch.includes('Number(item.durationSec) >= 60'), 'Optional duration metadata must not discard a valid full-track stream before playback.');
assert.ok(!mediaSearch.includes('items = await searchItunesMusicPreviews(query, limit);'), 'Apple 30-second previews are not automatically enqueued as a full-track fallback.');
assert.ok(mediaStore.includes("const keepAndroidMusicInsideApp = isNativeAndroid() && kind === 'music';"), 'Android voice music requests never hand off automatically to an external music app.');
assert.ok(mediaStore.includes('if (!keepAndroidMusicInsideApp && options?.openSearchAutomatically !== false && targetOpt)'), 'External search fallback remains available for non-Android music and video without hijacking Android music playback.');

assert.ok(!androidMusicBranch.includes('searchItunesMusicPreviews'), 'Guard against reintroducing the 30-second Android fallback.');
assert.ok(service.includes('stopAndClear(true);'), 'Notification Stop is reported as a user stop so the UI clears.');
assert.ok(musicPlayer.includes('clearMusicStateFromNative(stoppedTrackId)'),
  'A real Native Media3 Stop clears the active native music card instead of being ignored as a non-preview track.');
assert.ok(musicPlayer.includes('const currentTrackId = getMediaPlayerState().music.currentTrack?.id || null;')
  && musicPlayer.includes('if (stoppedTrackId && currentTrackId && currentTrackId !== stoppedTrackId) return;'),
  'A delayed native Stop must not clear a newly selected in-app track.');
assert.ok(mediaStore.includes('thumbnailUrl: String(item.thumbnailUrl || \'\') || undefined'),
  'Restoring an active native queue after WebView recreation preserves its real cover artwork.');
const bubbleMusicStart = bubbleService.indexOf('if (isMusicIntent) {');
const bubbleMusicEnd = bubbleService.indexOf('        return false;', bubbleMusicStart);
const bubbleMusicBlock = bubbleService.slice(bubbleMusicStart, bubbleMusicEnd);
assert.ok(bubbleMusicStart >= 0 && bubbleMusicEnd > bubbleMusicStart, 'Floating bubble music command handler exists.');
assert.ok(bubbleMusicBlock.includes('MainActivity.EXTRA_PENDING_VOICE_COMMAND') && bubbleMusicBlock.includes('MainActivity.authorizeInternalWakeIntent'), 'Floating bubble hands music intent to the authenticated assistant pipeline.');
assert.ok(bubbleMusicBlock.includes('MainActivity.EXTRA_SKIP_AUTO_LISTEN'), 'Floating bubble music handoff does not start a second microphone session.');
assert.ok(!bubbleMusicBlock.includes('launchMusicPlaybackNative'), 'Floating bubble no longer launches a separate external music player directly.');
assert.ok(mediaSearch.includes('directPlaybackUrl?: string;'), 'Direct streams are represented in MediaTrackItem.');
assert.ok(mediaSearch.includes('hasDirectVideo'), 'Backend direct MP4/HLS/DASH URLs are eligible for Media3.');
assert.ok(videoEngine.includes('nativeControlVideoPlayback') && !videoEngine.includes('nativeControlMusicPlayback'), 'Native direct video controls only its own service and cannot stop or pause music.');
assert.ok(!assistant.slice(assistant.indexOf('const runAssistantMediaRequest = async ('), assistant.indexOf('\n  const speakAndGlow')).includes('stopMusicCompletely()'),
  'Assistant media requests must pause the previous channel instead of clearing both saved playback sessions.');
assert.ok(assistant.includes("onNavigateTab('web', { assistantMovieSession: true })") && assistant.includes('resumeVideo(true)'),
  'The saved-video card must reopen the Web player before sending Resume.');
assert.ok(videoEngine.includes('playerState.video.engineGeneration, retryVersion]') && !videoEngine.includes('playerState.video.engineGeneration, playerState.activeChannel, retryVersion]'),
  'Changing the active media channel must not tear down the paused video engine.');
assert.ok(musicPlayer.includes('if (!nativeSessionReady) return;') && musicPlayer.includes('nativeSessionReady = true;'),
  'Native music volume/pause controls must wait until ACTION_START has initialized its MediaSession.');
assert.ok(plugin.includes('if (!NativeMusicPlaybackService.isServiceRunning())') && plugin.includes('if (!NativeVideoPlaybackService.isServiceRunning())'),
  'Pause/volume controls must not start an empty foreground MediaSessionService.');
assert.ok(service.includes('if (!otherRunning)') && videoService.includes('if (!otherRunning)'),
  'Cross-channel pause must preserve the persisted queue when the other service is not running.');
console.log('Independent Media3 music/video services, Android direct-stream-only music, deterministic Stop, direct video, gestures and fullscreen regression passed.');
