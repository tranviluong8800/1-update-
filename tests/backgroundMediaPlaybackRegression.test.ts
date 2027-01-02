import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const browser = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const webKeepAlive = readFileSync('android/app/src/main/java/com/viluong/ai/business/WebViewMediaKeepAliveService.java', 'utf8');
const music = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');
const video = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlaybackService.java', 'utf8');
const videoActivity = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java', 'utf8');
const instrumentedPlayback = readFileSync('android/app/src/androidTest/java/com/viluong/ai/business/NativeMedia3PlaybackInstrumentedTest.java', 'utf8');
const nativeYouTube = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeYouTubePlayerManager.java', 'utf8');
const bridge = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');


for (const permission of [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.WAKE_LOCK'
]) {
  assert.ok(manifest.includes(permission), `Missing background-media permission: ${permission}`);
}

for (const serviceName of ['NativeMusicPlaybackService', 'NativeVideoPlaybackService', 'WebViewMediaKeepAliveService']) {
  const start = manifest.indexOf(`android:name=".${serviceName}"`);
  assert.ok(start >= 0, `${serviceName} must be declared in AndroidManifest.xml`);
  const end = manifest.indexOf('/>', start);
  const block = manifest.slice(start, end >= 0 ? end : start + 1600);
  assert.ok(block.includes('android:foregroundServiceType="mediaPlayback"'),
    `${serviceName} must use the mediaPlayback foreground-service type`);
}

for (const [name, source] of [['music', music], ['video', video]]) {
  assert.ok(source.includes('.setWakeMode(C.WAKE_MODE_LOCAL)'),
    `${name} Media3 player must retain a CPU-only fallback wake mode`);
  assert.ok(source.includes('player.setWakeMode(wakeMode)'),
    `${name} Media3 player must apply the source-aware wake mode before playback`);
  assert.ok(source.includes('C.WAKE_MODE_NETWORK') && source.includes('C.WAKE_MODE_LOCAL'),
    `${name} Media3 player must support network and local playback wake modes`);
  assert.ok(source.includes('setAudioAttributes(attributes, true)'),
    `${name} Media3 player must let ExoPlayer manage audio focus`);
  assert.ok(source.includes('extends MediaSessionService'),
    `${name} must expose a system MediaSessionService for lock-screen controls`);
}

assert.ok(music.includes('"music".equals(newChannel) ? C.WAKE_MODE_NETWORK : C.WAKE_MODE_LOCAL'),
  'Full-track HTTP(S) music must use NETWORK wake mode while other channels retain LOCAL mode.');
assert.ok(video.includes('"http".equalsIgnoreCase(activeScheme)')
  && '"https".equalsIgnoreCase(activeScheme)',
  'Only HTTP(S) video sources may acquire the Wi-Fi wake lock; staged local files must not.');
for (const [name, source, channel] of [
  ['music', music, 'music'],
  ['video', video, 'video']
]) {
  assert.ok(source.includes('private Intent createRecoveryIntent()'),
    `${name} must restore its user-started queue if Android recreates the service process.`);
  assert.ok(source.includes('return activePlayback ? START_STICKY'),
    `${name} must request sticky service lifetime only while playback is still intended.`);
  assert.ok(source.includes('KEY_WANTS_PLAY') && source.includes('KEY_EXPLICITLY_STOPPED')
      && source.includes('KEY_USER_PAUSED'),
    `${name} recovery must respect Play, explicit Stop and manual Pause state.`);
  assert.ok(source.includes('setMediaItems(mediaItems, startIndex, Math.max(0L, startPositionMs))'),
    `${name} recovery must resume from the last saved position.`);
  assert.ok(source.includes('.putFloat(KEY_VOLUME, Math.max(0f, Math.min(1f, userVolume)) * 100f)'),
    `${name} must persist user volume separately from temporary duck/microphone mute gain.`);
}

assert.ok(music.includes('CommandButton.ICON_PREVIOUS')
    && music.includes('CommandButton.ICON_PLAY')
    && music.includes('CommandButton.ICON_NEXT')
    && music.includes('.setMediaButtonPreferences(mediaButtons)'),
  'Native music MediaSession must publish previous, play/pause and next transport buttons to Android System UI.');
assert.ok(music.includes('Player.COMMAND_PLAY_PAUSE')
    && music.includes('Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM')
    && music.includes('Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM'),
  'Native music MediaSession must expose all three transport commands to connected lock-screen/OEM controllers.');
assert.ok(instrumentedPlayback.includes('musicMediaSessionExposesPlayPauseAndQueueSkipControls')
    && instrumentedPlayback.includes('controller.seekToNextMediaItem()')
    && instrumentedPlayback.includes('controller.seekToPreviousMediaItem()'),
  'Android instrumentation must verify Play/Pause and queue navigation through the real native music MediaSession.');

assert.ok(instrumentedPlayback.includes('musicKeepsPlayingAfterHomeAndScreenOff')
    && instrumentedPlayback.includes('directVideoKeepsPlayingAfterHomeAndScreenOff')
    && instrumentedPlayback.includes('input keyevent 223'),
  'Android instrumentation must verify that both Media3 services continue after Home and screen-off.');
assert.ok(instrumentedPlayback.includes('new Intent(context, NativeVideoPlaybackService.class)')
    && instrumentedPlayback.includes('NativeVideoPlaybackService.ACTION_START_VIDEO')
    && instrumentedPlayback.includes('audio/wav'),
  'The emulator test must route direct video to its own service and use a real audio-only fixture for music.');

assert.ok(videoActivity.includes('if (!isChangingConfigurations() && !isInPictureInPictureMode())')
  && videoActivity.includes('if (playerView != null) playerView.setPlayer(null);')
  && videoActivity.includes('playerView.setPlayer(controller);'),
  'Video background must detach its visual surface and reattach it on return, while leaving PiP visible.');

assert.ok(browser.includes('protected void onWindowVisibilityChanged(int visibility)'),
  'The embedded WebView must preserve Chromium window visibility while browser media is active.');
assert.ok(browser.includes('shouldKeepBrowserMediaInBackground()\n                    ? View.VISIBLE : visibility'),
  'The WebView visibility override must be conditional on an active, enabled background-media session.');
assert.ok(browser.includes('webView.onResume();'),
  'The existing Activity lifecycle resume hand-off must remain intact.');
assert.ok(webKeepAlive.includes('ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK'),
  'WebView media must use a typed mediaPlayback foreground service.');
assert.ok(webKeepAlive.includes('PowerManager.PARTIAL_WAKE_LOCK'),
  'WebView media must hold a partial wake lock while its keep-alive service is active.');
assert.ok(webKeepAlive.includes('PAUSE_GRACE_MS'),
  'WebView media must retain its short pause grace to avoid stopping during lifecycle transitions.');

// The same foreground service is shared by three independent WebView owners.
// Releasing one owner's pause lease must never stop another owner's media.
assert.ok(webKeepAlive.includes('Set<String> activeOwners')
  && webKeepAlive.includes('activeOwners.remove(owner)')
  && webKeepAlive.includes('stopIfNoOwnersRemain()'),
  'The keep-alive service must stop only after the final WebView owner releases its lease.');
assert.ok(webKeepAlive.includes('isOwnerActive(String owner)')
  && webKeepAlive.includes('currentOwnerGeneration(String owner)')
  && webKeepAlive.includes('generation != currentOwnerGeneration(owner)'),
  'Owner-scoped lease state must reject stale stop/start requests and expose per-owner activity.');
assert.ok(webKeepAlive.includes('handler.postDelayed(stopWhenEmpty, 250L)')
  && webKeepAlive.includes('handler.removeCallbacks(stopWhenEmpty)'),
  'The shared keep-alive service must cancel a pending empty-service shutdown when another owner starts during a rapid hand-off.');
assert.ok(bridge.includes('startIntent(context, "main-webview")')
  && bridge.includes('requestStopAfterGrace("main-webview")'),
  'The main Capacitor WebView must acquire and release only its own keep-alive lease.');
assert.ok(nativeYouTube.includes('startIntent(app, "native-youtube")')
  && nativeYouTube.includes('requestStopAfterGrace("native-youtube")'),
  'The legacy native YouTube WebView must acquire and release only its own keep-alive lease.');
assert.ok(browser.includes('startIntent(app, "embedded-browser")')
  && browser.includes('requestStopAfterGrace("embedded-browser")')
  && browser.includes('isOwnerActive("embedded-browser")'),
  'The embedded browser must acquire, query and release only its own keep-alive lease.');


console.log('Background media playback regression: permissions, Media3 music/video, WebView lifecycle and keep-alive passed.');
