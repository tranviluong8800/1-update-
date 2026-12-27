import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const launcher = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMediaLauncher.kt', 'utf8');
const service = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java', 'utf8');
const gradle = readFileSync('android/app/build.gradle', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');

// Android direct streams must enter the Native Bridge before the YouTube iframe path.
assert.match(engine, /if \(isNativeAndroid\(\) && track\.directPlaybackUrl\)[\s\S]*?nativeOpenVideoPlayer\(/,
  'Android direct video sources must be routed to the native Media3 player.');
assert.match(engine, /if \(!track\.youtubeVideoId\)[\s\S]*?return;[\s\S]*?loadYouTubeIframeApi/,
  'YouTube IDs must remain on the official IFrame path rather than being converted to unsupported ExoPlayer URLs.');
assert.match(bridge, /export async function nativeOpenVideoPlayer[\s\S]*?ViLuongBridge\.openNativeVideoPlayer\(options\)/,
  'React must launch native video through the typed Capacitor bridge.');
assert.match(plugin, /public void openNativeVideoPlayer\(PluginCall call\)[\s\S]*?startForegroundService\(serviceIntent\)[\s\S]*?NativeVideoPlayerActivity\.class/,
  'The bridge must start the native Media3 service and native video surface.');
assert.match(launcher, /NativeMusicPlaybackService::class\.java[\s\S]*?action = ACTION_START_VIDEO[\s\S]*?NativeVideoPlayerActivity::class\.java/,
  'Native shell launch must share the same native video service and Activity.');
assert.match(service, /private void startDirectVideo\(Intent intent\)[\s\S]*?replaceQueue\(singleQueue, items, 0, "video", true\)/,
  'Direct video must be prepared and played by the shared Media3 service.');
assert.match(service, /new ExoPlayer\.Builder\(this\)[\s\S]*?new MediaSession\.Builder\(this, player\)/,
  'Exactly one service-owned ExoPlayer must back the MediaSession.');
assert.match(activity, /new MediaController\.Builder\(this, token\)\.buildAsync\(\)[\s\S]*?playerView\.setPlayer\(controller\)/,
  'The native video Activity must attach a MediaController to the service-owned player, not create a second player.');
assert.match(activity, /setPlaybackSpeed\(2f\)[\s\S]*?seekTo\(previewPositionMs\)[\s\S]*?setResizeMode/,
  'Native playback must retain long-press 2x, swipe seeking and resize-mode controls.');
assert.match(activity, /enterPictureInPictureMode\(buildPictureInPictureParams\(\)\)/,
  'Native direct video must retain Android Picture-in-Picture support.');
assert.match(gradle, /media3-exoplayer-hls[\s\S]*?media3-exoplayer-dash[\s\S]*?media3-session[\s\S]*?media3-ui/,
  'Media3 core, HLS, DASH, session and UI dependencies must all remain enabled.');
assert.match(manifest, /android:name="\.NativeMusicPlaybackService"[\s\S]*?foregroundServiceType="mediaPlayback"/,
  'The Media3 owner must remain a declared media-playback foreground service.');
assert.match(manifest, /android:name="\.NativeVideoPlayerActivity"[\s\S]*?supportsPictureInPicture="true"/,
  'The native video Activity must remain registered with PiP support.');

console.log('Native Android video pipeline contract: 13 assertions passed.');
