import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const nativeManager = readFileSync(join(root, 'android/app/src/main/java/com/viluong/ai/business/NativeYouTubePlayerManager.java'), 'utf8');
const nativeActivity = readFileSync(join(root, 'android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java'), 'utf8');
const bridge = readFileSync(join(root, 'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java'), 'utf8');
const capacitorBridge = readFileSync(join(root, 'src/utils/capacitorBridge.ts'), 'utf8');
const engine = readFileSync(join(root, 'src/components/useVideoPlayerEngine.ts'), 'utf8');
const tabWeb = readFileSync(join(root, 'src/components/TabWeb.tsx'), 'utf8');

// Android YouTube must use the official IFrame API inside a native Android WebView.
assert.ok(nativeManager.includes('https://www.youtube.com/iframe_api'));
assert.ok(nativeManager.includes('new YT.Player'));
assert.ok(nativeManager.includes('loadDataWithBaseURL("https://localhost/"'));
assert.ok(nativeManager.includes('setMediaPlaybackRequiresUserGesture(false)'));
assert.ok(nativeManager.includes('setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW)'));
assert.ok(nativeManager.includes('double pixelRatio, boolean visible'));
assert.ok(nativeManager.includes('float scale = (float) pixelRatio'));
assert.ok(!nativeManager.includes('appWebView.getScale()'));
assert.ok(tabWeb.includes('window.devicePixelRatio'));
assert.ok(bridge.includes('startNativeYouTubePlayer'));
assert.ok(bridge.includes('nativeYouTubeState'));
assert.ok(capacitorBridge.includes('nextNativeVideoSurfaceGeneration'),
  'Player start/stop commands must use the session generation.');
assert.ok(capacitorBridge.includes('nextNativeVideoSurfaceLayoutGeneration'),
  'Surface resize commands must use a separate layout generation.');
assert.ok(capacitorBridge.includes('generation: nextNativeVideoSurfaceGeneration()'));
assert.ok(capacitorBridge.includes('generation: options.generation ?? nextNativeVideoSurfaceLayoutGeneration()'));
assert.ok(tabWeb.includes('nextNativeVideoSurfaceLayoutGeneration()'));
assert.ok(capacitorBridge.includes('generation?: number'));
assert.ok(bridge.includes('nativeVideoSurfaceOwner'));
assert.ok(bridge.includes('VIDEO_SURFACE_YOUTUBE'));
assert.ok(bridge.includes('nativeYouTubeBoundsVisible'));
assert.ok(bridge.includes('activeManager.setBounds(activity'));
assert.ok(bridge.includes('result.put("pending", show)'));
assert.ok(bridge.includes('nativeVideoSurfaceOwnerGeneration'));
assert.ok(bridge.includes('stopPreviousMedia.putExtra("control", "stop")'));
assert.ok(nativeActivity.includes('ViLuongBridgePlugin.emitVideoPipModeChanged(inPictureInPictureMode)'));
assert.ok(tabWeb.includes('!nativeVideoActivityActive'));
assert.ok(tabWeb.includes('The native surface in this TabWeb path belongs to direct Media3 media only.'));
assert.ok(tabWeb.includes('singleWebViewYouTube: isNativeAndroid()'),
  'TabWeb must use one app WebView for Android YouTube fullscreen.');
assert.ok(bridge.includes('nativeVideoSurfaceView.setVisibility(View.GONE)'));

// TabWeb uses the same app WebView for YouTube, so it never overlays a second
// native WebView during fullscreen. The dedicated native host remains available
// only as a compatibility path for callers that do not request singleWebViewYouTube.
assert.ok(engine.includes('singleWebViewYouTube?: boolean'));
assert.ok(engine.includes('isNativeAndroid() && track.youtubeVideoId && !singleWebViewYouTube'));
assert.ok(engine.includes('loadYouTubeIframeApi'));
assert.ok(tabWeb.includes('singleWebViewYouTube: isNativeAndroid()'));
assert.ok(tabWeb.includes('nativeSetYouTubeSurfaceBounds(hidden)'));
assert.doesNotMatch(tabWeb, /nativeSetYouTubeSurfaceBounds\(bounds\)/);
assert.doesNotMatch(tabWeb, /nativeYouTubeFullscreen=/);

// The existing React UI and direct-media Media3 path remain present.
assert.ok(tabWeb.includes('VideoPlayerSurface'));
assert.ok(tabWeb.includes('nativeSetVideoSurfaceBounds'));
assert.ok(engine.includes('nativeOpenVideoPlayer'));
assert.ok(engine.includes('loadYouTubeIframeApi'));
