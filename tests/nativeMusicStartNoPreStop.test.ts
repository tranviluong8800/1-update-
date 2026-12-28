import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const service = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');
const directVideoSource = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeDirectVideoSource.java', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java', 'utf8');
const gradle = readFileSync('android/app/build.gradle', 'utf8');
const mediaStore = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const videoEngine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const musicPlayer = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const bubbleService = readFileSync('android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java', 'utf8');

const stopStart = mediaStore.indexOf('function stopCurrentMediaEngines(): void {');
const stopEnd = mediaStore.indexOf('\n}', stopStart);
assert.ok(stopStart >= 0 && stopEnd > stopStart, 'Central media source-switch stop owner must exist.');
const stopOwner = mediaStore.slice(stopStart, stopEnd);
assert.ok(!stopOwner.includes('nativeControlMusicPlayback'), 'The store must not send a duplicate native STOP.');
assert.ok(stopOwner.includes("emitCommand({ target: 'music', type: 'stop' })"), 'Music stop routes through its engine owner.');
assert.ok(stopOwner.includes("emitCommand({ target: 'video', type: 'stop' })"), 'Video gets stopped on source changes.');

assert.ok(service.includes('extends MediaSessionService'), 'One MediaSessionService owns Android playback.');
assert.ok(service.includes('private ExoPlayer player;'), 'Service owns the only native ExoPlayer.');
assert.ok(service.includes('new ExoPlayer.Builder(this, renderersFactory)'), 'Media3 ExoPlayer is constructed once in the service with the PCM tap renderer factory.');
assert.ok(service.includes('new MediaSession.Builder(this, player)'), 'MediaSession is bound to that same player.');
assert.ok(service.includes('setAudioAttributes(attributes, true)'), 'Media3 acquires/releases Android Audio Focus.');
assert.ok(service.includes('clearPlayerSafely(false)'), 'Source replacement clears the previous player before attaching the next source.');
assert.ok(service.includes('private void clearPlayerSafely(boolean resetVolume)'), 'Player teardown isolates each state transition so OEM exceptions cannot skip queue clearing.');
assert.ok(service.includes('try { active.clearMediaItems(); }'), 'Queue clearing is attempted even if pause or stop throws.');
assert.ok(service.includes('ExoPlayer oldPlayer = player;\n        player = null;'), 'Destroy detaches the player before independent release steps.');
assert.ok(service.includes('active.clearMediaItems()'), 'Stop clears the playing queue and releases the audio item.');
assert.ok(service.includes('START_NOT_STICKY'), 'Killed service does not auto-resurrect stale music.');
assert.ok(service.includes('vl.media.START_VIDEO'), 'Direct video source uses the shared ExoPlayer.');
assert.ok(service.includes('vl.media.STOP'), 'MediaSession exposes an explicit Stop action.');
assert.ok(!service.includes('android.media.MediaPlayer'), 'Legacy Android MediaPlayer engine is removed.');

assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'), 'Android 14 FGS media permission exists.');
assert.ok(manifest.includes('androidx.media3.session.MediaSessionService'), 'Manifest registers the Media3 session action.');
assert.ok(manifest.includes('.NativeVideoPlayerActivity'), 'Native PlayerView Activity is declared.');
assert.ok(gradle.includes('media3-exoplayer:') && gradle.includes('media3-session:') && gradle.includes('media3-ui:'), 'Media3 dependencies are added.');

assert.ok(plugin.includes('openNativeVideoPlayer(PluginCall call)'), 'Bridge opens the native video Activity.');
assert.ok(plugin.includes('NativeDirectVideoSource.isAllowedHttpUrl(url)')
  && plugin.includes('NativeDirectVideoSource.resolveMimeType(url, requestedMimeType)'),
  'The JavaScript bridge rejects malformed/credential URLs and resolves only supported video MIME types.');
assert.ok(service.includes('NativeDirectVideoSource.isAllowedHttpUrl(url)')
  && service.includes('NativeDirectVideoSource.resolveMimeType(url, intent.getStringExtra("mimeType"))'),
  'The Media3 service repeats URL and MIME validation even when the bridge is bypassed.');
assert.ok(directVideoSource.includes('case "application/vnd.apple.mpegurl":')
  && directVideoSource.includes('case "application/dash+xml":')
  && directVideoSource.includes('String inferred = mimeTypeForUrl(rawUrl);')
  && directVideoSource.includes('if (!inferred.isEmpty()) return inferred;')
  && directVideoSource.includes('return "";'),
  'Native MIME policy allows known Media3 video formats and falls back to URL sniffing.');

assert.ok(plugin.includes('emitNativeMediaState(JSONObject payload)'), 'Service state is bridged to JS.');
assert.ok(bridge.includes('nativeOpenVideoPlayer('), 'TypeScript exposes native video playback.');
assert.ok(bridge.includes("'nativeMediaState'"), 'TypeScript registers the shared media state event.');

assert.ok(activity.includes('setPlaybackSpeed(2f)'), 'Long press switches to 2x.');
assert.ok(activity.includes('setPlaybackSpeed(1f)'), 'Release restores 1x.');
assert.ok(activity.includes('setWindowBrightness(value)'), 'Left-side swipe adjusts per-window brightness.');
assert.ok(activity.includes('setStreamVolume(AudioManager.STREAM_MUSIC'), 'Right-side swipe adjusts system media volume.');
assert.ok(activity.includes('controller.seekTo(previewPositionMs)'), 'Horizontal swipe commits a seek.');
assert.ok(activity.includes('stopIntent.putExtra("control", "stop")'), 'Video Activity sends an explicit STOP to the shared service on exit.');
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
assert.ok(activity.includes('if (isFinishing()) {\n                stopSharedSession();\n            }'), 'Only an explicit Activity finish stops playback from onStop.');
assert.ok(activity.includes('playerView.setPlayer(null);'), 'Background Activity detaches its video surface while MediaSession audio continues.');
assert.ok(activity.includes('if (playerView != null && controller != null && !isInPictureInPictureMode())'), 'Returning to the Activity reattaches the shared Media3 player surface.');
assert.ok(service.includes('normalizeVolumePercent(requestedVolume)'), 'Native service maps the app 0–100 media volume to ExoPlayer 0–1.');
assert.ok(service.includes('intent.getFloatExtra("volume", 100f)'), 'Native queue start applies the configured media volume.');
assert.ok(service.includes('player.getVolume() * 100f'), 'Persisted native media volume reflects the actual player volume.');

assert.ok(activity.includes('MP4 một luồng'), 'The UI explains the single-stream MP4 limitation.');

assert.ok(videoEngine.includes('track.directPlaybackUrl'), 'Verified direct video streams use Media3 PlayerView.');
assert.ok(videoEngine.includes('loadYouTubeIframeApi()'), 'Official YouTube IFrame remains for YouTube IDs.');
const mediaSearch = readFileSync('src/services/mediaSearchService.ts', 'utf8');
assert.ok(musicPlayer.includes('} else if (track.youtubeVideoId) {'), 'YouTube-only music uses the official IFrame playback path on Android and Web.');
assert.ok(musicPlayer.includes('ref={ytHostRef}'), 'The official YouTube IFrame mounts in the visible music-player surface.');
assert.ok(musicPlayer.includes('Background playback remains subject to YouTube'), 'YouTube IFrame playback does not claim unrestricted background playback.');
assert.ok(!musicPlayer.includes('-left-[9999px]') && !musicPlayer.includes('h-[2px] w-[2px]'), 'YouTube music is not hidden off-screen or reduced to an invisible 2px player.');
assert.ok(musicPlayer.includes('stopMusicEngines(Boolean(cmd.byUser) && isNativeAndroid());'), 'User Stop always reaches the native service on Android.');
assert.ok(musicPlayer.includes('(forceNativeStop || nativeSessionMayExist)'), 'Explicit Stop does not depend on a stale JS readiness flag.');
assert.ok(assistant.includes("onClick={() => setMediaViewMode('full')}") && assistant.includes('Mở trình phát'), 'Assistant exposes the actual full music player from its mini-player strip.');
assert.ok(assistant.includes('nowPlaying.title') && assistant.includes("musicPlaying ? pauseMedia() : resumeMedia()"), 'Assistant mini-player shows the current song and playback control.');
assert.ok(!assistant.includes('stopMusic(true, true)'), 'Assistant bottom controls are not replaced by a standalone Stop button.');
assert.ok(mediaStore.includes('stopMusic(clearTrack = false, byUser = false)'), 'Music stop can distinguish explicit user Stop from automatic source replacement.');
assert.ok(mediaStore.includes("emitCommand({ target: 'music', type: 'stop', byUser });"), 'Explicit user Stop is carried through the single music controller.');
assert.ok(mediaSearch.includes("if (isNativeAndroid() && kind === 'music')"), 'Android music searches use the native-only direct-stream policy.');
assert.ok(mediaSearch.includes('searchBackendMediaEndpoint(query, kind, limit)') && mediaSearch.includes('fullTrackAudioUrl'), 'Android first accepts only a real direct audio URL from the configured backend.');
const androidMusicStart = mediaSearch.indexOf("if (isNativeAndroid() && kind === 'music')");
const androidMusicEnd = mediaSearch.indexOf('\n  } else {', androidMusicStart);
assert.ok(androidMusicStart >= 0 && androidMusicEnd > androidMusicStart, 'Android music source policy must be explicit.');
const androidMusicBranch = mediaSearch.slice(androidMusicStart, androidMusicEnd);
assert.ok(!androidMusicBranch.includes('searchItunesMusicPreviews'), 'Android full-song requests must never fall back to Apple 30-second previews.');
assert.ok(androidMusicBranch.includes('item.fullTrackAudioUrl') && !androidMusicBranch.includes('item.audioPreviewUrl &&'), 'Android accepts only explicit full-track URLs, never preview URLs.');
assert.ok(service.includes('item.optString("fullTrackAudioUrl"') && service.includes('boolean isPreview = !isFullTrack && isHttpUrl(previewUrl)') && service.includes('if (isPreview) metadataBuilder.setSubtitle("Bản nghe thử")'), 'Native Media3 accepts preview URLs only as explicitly labelled previews and never promotes them to full tracks.');
assert.ok(androidMusicBranch.includes('searchBackendMediaEndpoint(query, kind, limit)') && androidMusicBranch.includes('Number(item.durationSec) >= 60'), 'Android full-song playback must require a backend-supplied audio stream.');
assert.ok(mediaSearch.includes("if (items.length === 0 && kind === 'music') {") && mediaSearch.includes('items = await searchItunesMusicPreviews(query, limit);'), 'The Apple preview fallback remains available only in the non-Android search branch.');
assert.ok(mediaStore.includes("const keepAndroidMusicInsideApp = isNativeAndroid() && kind === 'music';"), 'Android voice music requests never hand off automatically to an external music app.');
assert.ok(mediaStore.includes('if (!keepAndroidMusicInsideApp && options?.openSearchAutomatically !== false && targetOpt)'), 'External search fallback remains available for non-Android music and video without hijacking Android music playback.');

assert.ok(!androidMusicBranch.includes('searchItunesMusicPreviews'), 'Guard against reintroducing the 30-second Android fallback.');
assert.ok(service.includes('stopAndClear(true);'), 'Notification Stop is reported as a user stop so the UI clears.');
const bubbleMusicStart = bubbleService.indexOf('if (isMusicIntent) {');
const bubbleMusicEnd = bubbleService.indexOf('        return false;', bubbleMusicStart);
const bubbleMusicBlock = bubbleService.slice(bubbleMusicStart, bubbleMusicEnd);
assert.ok(bubbleMusicStart >= 0 && bubbleMusicEnd > bubbleMusicStart, 'Floating bubble music command handler exists.');
assert.ok(bubbleMusicBlock.includes('NativeWakeRouter.launch(') && bubbleMusicBlock.includes('"floating_bubble_music"'), 'Floating bubble hands music intent to the authenticated native assistant pipeline.');
assert.ok(!bubbleMusicBlock.includes('MainActivity.class'), 'Floating bubble music must not reopen the legacy WebView Activity.');
assert.match(
  bubbleMusicBlock,
  /NativeWakeRouter\.launch\([\s\S]*?"floating_bubble_music"[\s\S]*?sessionId,\s*false/,
  'Floating bubble music handoff must suppress a second microphone session.'
);
assert.ok(!bubbleMusicBlock.includes('beginRecognition(') && !bubbleMusicBlock.includes('startWakeListening'),
  'Floating bubble music handoff must not create a second microphone engine.');

assert.ok(!bubbleMusicBlock.includes('launchMusicPlaybackNative'), 'Floating bubble no longer launches a separate external music player directly.');
assert.ok(mediaSearch.includes('directPlaybackUrl?: string;'), 'Direct streams are represented in MediaTrackItem.');
assert.ok(mediaSearch.includes('hasDirectVideo'), 'Backend direct MP4/HLS/DASH URLs are eligible for Media3.');
assert.ok(videoEngine.includes('nativeControlMusicPlayback'), 'Native direct video participates in assistant/media-task pause and stop routing.');
assert.ok(videoEngine.includes("nativeControlMusicPlayback(command.type, { byUser: Boolean(command.byUser) })")
  && videoEngine.includes("nativeControlMusicPlayback('seek', {")
  && videoEngine.includes('positionMs: Math.max(0, Math.round(command.seconds * 1000))'),
  'Play, Pause and Seek commands from the React media controls must reach the native Media3 service for direct video.');
assert.ok(videoEngine.includes("volume: audioTaskManager.isDucked() ? 20 : 100"),
  'Native video ducks ExoPlayer gain for assistant speech while STREAM_MUSIC remains the user volume control.');
console.log('Media3 single-owner, visible official YouTube IFrame, deterministic Stop, Android direct-stream policy, direct video, gestures and fullscreen regression passed.');
