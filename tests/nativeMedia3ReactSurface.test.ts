import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');
const videoEngine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const mediaService = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlaybackService.java', 'utf8');
const bridgeHelper = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const nativeActivity = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java', 'utf8');

const openStart = plugin.indexOf('public void openNativeVideoPlayer(PluginCall call)');
const pickerStart = plugin.indexOf('public void pickLocalVideoFromStorage(PluginCall call)');
const boundsStart = plugin.indexOf('public void updateNativeVideoSurfaceBounds(PluginCall call)');
const openMethodEnd = pickerStart > openStart ? pickerStart : boundsStart;
assert.ok(openStart >= 0 && openMethodEnd > openStart && boundsStart > openMethodEnd);
const openMethod = plugin.slice(openStart, openMethodEnd);
assert.ok(openMethod.includes('NativeVideoPlaybackService'));
assert.ok(openMethod.includes('NativeVideoPlaybackService.ACTION_START_VIDEO'));
assert.ok(!openMethod.includes('NativeVideoPlayerActivity'));
assert.ok(!openMethod.includes('startActivity('));

const surfaceStart = plugin.indexOf('private void ensureNativeVideoSurface', boundsStart);
const surfaceEnd = plugin.indexOf('private void releaseNativeVideoSurface', surfaceStart);
const boundsMethod = plugin.slice(boundsStart, surfaceStart);
const surfaceMethod = plugin.slice(surfaceStart, surfaceEnd);
assert.ok(boundsMethod.includes('call.getDouble("pixelRatio"'));
assert.ok(boundsMethod.includes('final double pixelRatio'));
const applyBoundsStart = plugin.indexOf('private void applyNativeVideoSurfaceBounds');
const applyBoundsEnd = plugin.indexOf('private void ensureNativeVideoSurface', applyBoundsStart);
const applyBoundsMethod = plugin.slice(applyBoundsStart, applyBoundsEnd);
assert.ok(applyBoundsMethod.includes('getLocationOnScreen'));
assert.ok(applyBoundsMethod.includes('float scale = (float) nativeMedia3BoundsPixelRatio'));
assert.ok(!applyBoundsMethod.includes('webView.getScale()'));
assert.ok(tabWeb.includes('window.devicePixelRatio'));
assert.ok(tabWeb.includes('window.visualViewport?.scale'));
assert.ok(applyBoundsMethod.includes('setLayoutParams'));
assert.ok(surfaceMethod.includes('inflate(R.layout.vl_native_media3_surface'));
assert.ok(surfaceMethod.includes('surface.setPlayer(controller)'));
assert.ok(plugin.includes('surface.setPlayer(null)'));
assert.ok(plugin.includes('nativeVideoSurfaceView.setPlayer(null)'));
assert.ok(plugin.includes('nativeVideoSurfaceView.setPlayer(nativeVideoSurfaceController)'));
assert.ok(plugin.includes('NativeVideoPlayerActivity.EXTRA_ENTER_PIP_ON_CONNECT'));
assert.ok(nativeActivity.includes('ViLuongBridgePlugin.emitVideoPipModeChanged(false)'));
assert.ok(nativeActivity.includes('ViLuongBridgePlugin.emitNativeVideoActivityActive(true)'));
assert.ok(nativeActivity.includes('ViLuongBridgePlugin.emitNativeVideoActivityActive(false)'));
assert.ok(plugin.includes('nativeVideoActivityActive'));
assert.ok(plugin.includes('surface.setPlayer(null)'));
assert.ok(tabWeb.includes('nativeVideoActivityActive'));
assert.ok(surfaceMethod.includes('new MediaController.Builder'));
assert.ok(surfaceMethod.includes('NativeVideoPlaybackService.class'));

assert.ok(tabWeb.includes('nativeSetVideoSurfaceBounds'));
assert.ok(tabWeb.includes('!nativeVideoActivityActive'));
assert.ok(tabWeb.includes('nextNativeVideoSurfaceLayoutGeneration'));
assert.ok(tabWeb.includes('The native surface in this TabWeb path belongs to direct Media3 media only.'));
assert.ok(tabWeb.includes('singleWebViewYouTube: isNativeAndroid()'),
  'Android YouTube in TabWeb must render in the app WebView, not a second native overlay.');
assert.ok(tabWeb.includes('const generation = nextNativeVideoSurfaceLayoutGeneration()'));
assert.ok(tabWeb.includes('void nativeSetYouTubeSurfaceBounds(hidden)'));
assert.ok(tabWeb.includes('void nativeSetVideoSurfaceBounds(hidden)'));
assert.ok(plugin.includes('nativeVideoSurfaceOwner'));
assert.ok(plugin.includes('stopPreviousMedia.putExtra("control", "stop")'));
assert.ok(plugin.includes('activeManager.start(activity'));
assert.ok(plugin.includes('VIDEO_SURFACE_MEDIA3'));
assert.ok(plugin.includes('VIDEO_SURFACE_YOUTUBE'));
assert.ok(plugin.includes('acceptNativeVideoSurfaceRequest'));
const acceptBounds = plugin.slice(
  plugin.indexOf('private boolean acceptNativeVideoSurfaceRequest'),
  plugin.indexOf('private void stopNativeYouTubeSurfaceForMedia3')
);
assert.ok(acceptBounds.includes('nativeVideoSurfaceLayoutGeneration'));
assert.ok(!/nativeVideoSurfaceOwnerGeneration\\s*(?:=|\\+\\+|--)/.test(acceptBounds),
  'Resize requests must never write or advance the player start/stop generation.');
assert.ok(!/nativeVideoSurfaceOwner\\s*=/.test(acceptBounds),
  'Resize requests must never claim or release the active player owner.');
assert.ok(!acceptBounds.includes('stopNativeYouTubeSurfaceForMedia3'),
  'A Media3 resize must never stop the YouTube player.');
assert.ok(plugin.includes('nativeMedia3BoundsVisible = show'));
assert.ok(plugin.includes('if (nativeMedia3BoundsVisible)'));
assert.ok(plugin.includes('applyNativeVideoSurfaceBounds(activity);'));
assert.ok(plugin.includes('nativeVideoSurfaceOwner != VIDEO_SURFACE_MEDIA3'));
assert.ok(plugin.includes('nativeYouTubeBoundsVisible = requestedVisible'),
  'YouTube geometry must be cached without claiming YouTube ownership.');
assert.ok(bridgeHelper.includes('nextNativeVideoSurfaceGeneration'));
assert.ok(bridgeHelper.includes('nextNativeVideoSurfaceLayoutGeneration'));
assert.ok(tabWeb.includes('nextNativeVideoSurfaceLayoutGeneration()'));
assert.ok(plugin.includes('nativeVideoSurfaceOwnerGeneration'));
assert.ok(plugin.includes('nativeYouTubeBoundsVisible'));
assert.ok(plugin.includes('activeManager.setBounds(activity'));
assert.ok(plugin.includes('result.put("pending", show)'));
assert.ok(plugin.includes('generation < nativeVideoSurfaceLayoutGeneration'));
assert.ok(bridgeHelper.includes('nextNativeVideoSurfaceGeneration'));
assert.ok(bridgeHelper.includes("'nativeVideoActivityActive'"));
assert.ok(plugin.includes('call.getData().optLong("generation", -1L)'));
assert.ok(tabWeb.includes('nextNativeVideoSurfaceLayoutGeneration()'));
assert.ok(plugin.includes('youtube.stop()'));
assert.ok(tabWeb.includes('videoYtHostRef.current'));
assert.ok(tabWeb.includes('host.getBoundingClientRect()'));
assert.ok(tabWeb.includes('new ResizeObserver(syncBounds)'));
assert.ok(tabWeb.includes('window.visualViewport?.addEventListener'));
assert.ok(tabWeb.includes('data-vl-video-controls-top="true"'));
assert.ok(tabWeb.includes('data-vl-video-controls-bottom="true"'));
assert.ok(tabWeb.includes('videoFullscreenControlsVisible'));

assert.ok(videoEngine.includes('nativeOpenVideoPlayer({'));
assert.ok(videoEngine.includes('loadYouTubeIframeApi()'));
assert.ok(mediaService.includes('private void startDirectVideo(Intent intent)'));
assert.ok(mediaService.includes('replaceQueue(singleQueue, items, 0, "video", true, startPositionMs)')
  && mediaService.includes('player.setMediaItems(mediaItems, startIndex, Math.max(0L, startPositionMs))'));

console.log('Media3 React surface integration regression: 16 assertions passed.');

const nativeStateListenerStart = videoEngine.indexOf("bridge.addListener('nativeMediaState'");
const nativeStateListenerEnd = videoEngine.indexOf("\n      });", nativeStateListenerStart);
assert.ok(nativeStateListenerStart >= 0 && nativeStateListenerEnd > nativeStateListenerStart);
const nativeStateListener = videoEngine.slice(nativeStateListenerStart, nativeStateListenerEnd);
assert.ok(nativeStateListener.includes("data?.active !== true"),
  'Inactive Media3 snapshots must not overwrite the current video state.');
assert.ok(nativeStateListener.includes("!current.currentTrack?.directPlaybackUrl"),
  'Media3 telemetry must be ignored while the active video is YouTube/iframe-backed.');
