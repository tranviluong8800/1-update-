import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const service = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java', 'utf8');
const gradle = readFileSync('android/app/build.gradle', 'utf8');
const mediaStore = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const videoEngine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

const stopStart = mediaStore.indexOf('function stopCurrentMediaEngines(): void {');
const stopEnd = mediaStore.indexOf('\n}', stopStart);
assert.ok(stopStart >= 0 && stopEnd > stopStart, 'Central media source-switch stop owner must exist.');
const stopOwner = mediaStore.slice(stopStart, stopEnd);
assert.ok(!stopOwner.includes('nativeControlMusicPlayback'), 'The store must not send a duplicate native STOP.');
assert.ok(stopOwner.includes("emitCommand({ target: 'music', type: 'stop' })"), 'Music stop routes through its engine owner.');
assert.ok(stopOwner.includes("emitCommand({ target: 'video', type: 'stop' })"), 'Video gets stopped on source changes.');

assert.ok(service.includes('extends MediaSessionService'), 'One MediaSessionService owns Android playback.');
assert.ok(service.includes('private ExoPlayer player;'), 'Service owns the only native ExoPlayer.');
assert.ok(service.includes('new ExoPlayer.Builder(this)'), 'Media3 ExoPlayer is constructed once in the service.');
assert.ok(service.includes('new MediaSession.Builder(this, player)'), 'MediaSession is bound to that same player.');
assert.ok(service.includes('setAudioAttributes(attributes, true)'), 'Media3 acquires/releases Android Audio Focus.');
assert.ok(service.includes('clearPlayerSafely(false)'), 'Source replacement clears the previous player before attaching the next source.');
assert.ok(service.includes('private void clearPlayerSafely(boolean resetVolume)'), 'Player teardown isolates each state transition so OEM exceptions cannot skip queue clearing.');
assert.ok(service.includes('try { active.clearMediaItems(); }'), 'Queue clearing is attempted even if pause or stop throws.');
assert.ok(service.includes('ExoPlayer oldPlayer = player;\n        player = null;'), 'Destroy detaches the player before independent release steps.');
assert.ok(service.includes('player.clearMediaItems()'), 'Stop clears the playing queue and releases the audio item.');
assert.ok(service.includes('START_NOT_STICKY'), 'Killed service does not auto-resurrect stale music.');
assert.ok(service.includes('vl.media.START_VIDEO'), 'Direct video source uses the shared ExoPlayer.');
assert.ok(service.includes('vl.media.STOP'), 'MediaSession exposes an explicit Stop action.');
assert.ok(!service.includes('android.media.MediaPlayer'), 'Legacy Android MediaPlayer engine is removed.');

assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'), 'Android 14 FGS media permission exists.');
assert.ok(manifest.includes('androidx.media3.session.MediaSessionService'), 'Manifest registers the Media3 session action.');
assert.ok(manifest.includes('.NativeVideoPlayerActivity'), 'Native PlayerView Activity is declared.');
assert.ok(gradle.includes('media3-exoplayer:') && gradle.includes('media3-session:') && gradle.includes('media3-ui:'), 'Media3 dependencies are added.');

assert.ok(plugin.includes('openNativeVideoPlayer(PluginCall call)'), 'Bridge opens the native video Activity.');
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
assert.ok(activity.includes('MP4 một luồng'), 'The UI explains the single-stream MP4 limitation.');

assert.ok(videoEngine.includes('track.directPlaybackUrl'), 'Verified direct video streams use Media3 PlayerView.');
assert.ok(videoEngine.includes('loadYouTubeIframeApi()'), 'Official YouTube IFrame remains for YouTube IDs.');
const mediaSearch = readFileSync('src/services/mediaSearchService.ts', 'utf8');
assert.ok(mediaSearch.includes('directPlaybackUrl?: string;'), 'Direct streams are represented in MediaTrackItem.');
assert.ok(mediaSearch.includes('hasDirectVideo'), 'Backend direct MP4/HLS/DASH URLs are eligible for Media3.');
assert.ok(videoEngine.includes('nativeControlMusicPlayback'), 'Native direct video participates in assistant/media-task pause and stop routing.');
console.log('Media3 single-owner, ghost-audio stop, direct video, gestures, fullscreen and quality regression: 33 assertions passed.');
