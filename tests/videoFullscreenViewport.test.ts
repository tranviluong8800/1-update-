import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
const tabWeb = readFileSync(resolve(process.cwd(), 'src/components/TabWeb.tsx'), 'utf8');

const shellMatch = css.match(/\.vl-video-fullscreen-shell\s*\{([\s\S]*?)\n\}/);
assert.ok(shellMatch, 'Fullscreen shell CSS must exist');
const shell = shellMatch[1];

for (const declaration of [
  'position: fixed !important;',
  'inset: 0 !important;',
  'width: auto !important;',
  'height: auto !important;',
  'min-width: 0 !important;',
  'min-height: 0 !important;',
  'overflow: hidden !important;',
]) {
  assert.ok(shell.includes(declaration), `Fullscreen shell must include ${declaration}`);
}

assert.doesNotMatch(shell, /\b(?:min-)?width:\s*100vw\b/,
  'Fullscreen shell must not force a vw width in addition to left/right insets');
assert.doesNotMatch(shell, /\b(?:min-)?height:\s*100(?:svh|dvh|vh)\b/,
  'Fullscreen shell must not force a viewport height in addition to top/bottom insets');

const stageMatch = css.match(/\.vl-video-fullscreen-shell\s*>\s*\.vl-video-fullscreen-stage\s*\{([\s\S]*?)\n\}/);
assert.ok(stageMatch, 'Fullscreen stage CSS must exist');
assert.ok(stageMatch[1].includes('position: absolute !important;')
  && stageMatch[1].includes('inset: 0 !important;')
  && stageMatch[1].includes('background: #000 !important;'),
  'Generic fullscreen stage must retain its original black backing.');
assert.ok(tabWeb.includes('vl-video-fullscreen-shell'),
  'TabWeb must continue to apply the fullscreen shell to the active player');
const popupClassStart = tabWeb.indexOf("videoPopupCollapsed\n                ? 'fixed bottom-24");
assert.ok(popupClassStart >= 0, 'The collapsed Popup state must have a dedicated floating-player layout.');
const popupClass = tabWeb.slice(popupClassStart, tabWeb.indexOf("\n                : (standalonePlayerMode", popupClassStart));
assert.ok(popupClass.includes('fixed bottom-24')
  && popupClass.includes('max-w-[calc(100vw-24px)]')
  && popupClass.includes('rounded-[16px]')
  && tabWeb.includes('width: ${videoMiniPlayerWidth}px')
  && tabWeb.includes('Math.min(460, window.innerWidth - 24)'),
  'Collapsed Popup must use a responsive viewport bound and a live, user-adjustable mini-player width.');
assert.doesNotMatch(popupClass, /inset-0|w-screen|h-\[100dvh\]/,
  'Collapsed Popup must never occupy the full app viewport.');
assert.ok(tabWeb.includes("'translate(calc(-50% + ' + d.x + 'px), calc(-50% + ' + d.y + 'px))'")
  && tabWeb.includes("'translate(calc(-50% + ' + d.x + 'px), ' + d.y + 'px)'"),
  'The floating popup must remain draggable on both axes in collapsed and centered modes.');


assert.doesNotMatch(tabWeb, /if\s*\(videoFullscreen\s*&&\s*videoFullscreenControlsVisible\)/,
  'Native fullscreen video geometry must never shrink when React controls appear or disappear.');
assert.doesNotMatch(tabWeb, /y = videoTop|videoBottom - videoTop/,
  'Fullscreen controls must not crop the native video surface.');
const mainActivity = readFileSync(resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/MainActivity.java'), 'utf8');
assert.ok(mainActivity.includes('setImmersiveVideoMode(boolean enabled'),
  'Android must still own immersive bars and orientation for fullscreen video.');
const videoSurfaceSource = readFileSync(resolve(process.cwd(), 'src/components/VideoPlayerSurface.tsx'), 'utf8');
assert.ok(videoSurfaceSource.includes('nativeSetImmersiveVideoMode(true)')
  && videoSurfaceSource.includes("nativeSetVideoOrientation(lockLandscape ? 'landscape' : 'auto')")
  && videoSurfaceSource.includes('nativeSetVideoKeepScreenOn(keepScreenOn)')
  && tabWeb.includes('lockLandscape={videoLockLandscape}')
  && tabWeb.includes('keepScreenOn={videoKeepScreenOn}'),
  'The single app-WebView player must retain immersive fullscreen and synchronize the user-selected landscape and keep-awake settings.');
assert.doesNotMatch(videoSurfaceSource, /vl-native-youtube-underlay-active|nativeYouTubeFullscreen/,
  'Fullscreen must not make the app WebView transparent to reveal a second YouTube WebView.');
assert.ok(tabWeb.includes('singleWebViewYouTube: isNativeAndroid()')
  && tabWeb.includes('Boolean(track?.directPlaybackUrl)'),
  'Android TabWeb must render YouTube inside the app WebView and reserve native overlay surfaces for direct Media3 URLs.');
assert.doesNotMatch(css, /vl-native-youtube-underlay-active/,
  'The obsolete two-WebView transparent underlay CSS must be removed.');
assert.ok(css.includes('.vl-video-fullscreen-stage,\n.vl-video-fullscreen-host')
  && css.includes('background-color: #000000 !important;'),
  'The single WebView fullscreen stage must keep a stable black backing behind the YouTube iframe.');

assert.ok(tabWeb.includes('data-video-display={videoDisplayMode}'),
  'Fullscreen video stage must expose the selected display mode to its real rendering surface.');
for (const [mode, label] of [
  ['fit', 'Vừa màn hình'],
  ['fill', 'Lấp đầy'],
  ['stretch', 'Kéo giãn'],
  ['original', 'Nguyên tỷ lệ'],
] as const) {
  assert.ok(tabWeb.includes(`['${mode}', '${label}']`),
    `Fullscreen display menu must offer ${label}.`);
  assert.ok(tabWeb.includes('data-video-display-option={mode}')
    && tabWeb.includes('role="menuitemradio"')
    && tabWeb.includes('setVideoDisplayMode(mode)')
    && tabWeb.includes("localStorage.setItem('vl_video_display_mode', mode)"),
    `Fullscreen ${label} option must be an accessible choice that updates and persists the actual display mode.`);
  assert.ok(css.includes(`data-video-display="${mode}"`),
    `Fullscreen ${label} mode must have an actual iframe sizing rule.`);
}
assert.ok(tabWeb.includes('livePlayer.seekTo(next, true)'),
  'Horizontal seek gesture must call the ready YouTube player directly rather than relying only on an asynchronous store command.');
assert.ok(tabWeb.includes('gesture.duration <= 0 && videoYtPlayerRef.current && videoYtReadyRef.current'),
  'Horizontal seek must recover the live duration if the first gesture sample arrived before duration telemetry.');

console.log('Video fullscreen viewport edge-sizing regression: 12 assertions passed.');


const nativeBridge = readFileSync(resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java'), 'utf8');
assert.ok(nativeBridge.includes('nativeVideoSurfaceView.getPlayer() != nativeVideoSurfaceController'),
  'Media3 PlayerView must remain hidden until its MediaController is attached.');
assert.ok(nativeBridge.includes('nativeMedia3BoundsVisible) {\n                        applyNativeVideoSurfaceBounds(currentActivity);'),
  'The latest accepted native bounds must be applied after the MediaController becomes ready.');

const surfaceSource = readFileSync(resolve(process.cwd(), 'src/components/VideoPlayerSurface.tsx'), 'utf8');
assert.ok(surfaceSource.includes('isNativeAndroid()')
  && /isNativeAndroid\(\)\s*\?\s*\{\s*left:\s*0,\s*top:\s*0,\s*right:\s*0,\s*bottom:\s*0\s*\}/.test(surfaceSource),
  'Native Android immersive fullscreen must use the full layout viewport, not stale VisualViewport safe-area insets.');
assert.doesNotMatch(css, /@media \(orientation: portrait\)\s*\{\s*\.vl-video-fullscreen-shell \.vl-video-fullscreen-host > iframe\s*\{/,
  'Portrait CSS must not override the selected fullscreen aspect/display mode.');

assert.ok(mainActivity.includes('runAfterVideoWindowLayoutSettles')
  && mainActivity.includes('stableFrames[0] >= 3')
  && mainActivity.includes('uptimeMillis() - startedAt >= 8000L')
  && mainActivity.includes('callback.accept(false)'),
  'Android fullscreen transition must wait for stable native decor layout.');
assert.ok(nativeBridge.includes('setImmersiveVideoMode(enabled, success ->')
  && nativeBridge.includes('setVideoOrientationMode(mode, success ->'),
  'Capacitor fullscreen calls must resolve after native layout settles.');
assert.ok(surfaceSource.includes('vl-native-video-window-settled'),
  'Native fullscreen completion must trigger a fresh viewport measurement.');
assert.ok(surfaceSource.indexOf("nativeSetVideoOrientation('landscape')") < surfaceSource.indexOf('nativeSetImmersiveVideoMode(true)'),
  'Android must confirm landscape before enabling immersive fullscreen.');
assert.ok(surfaceSource.includes('vl-native-video-fullscreen-failed')
  && tabWeb.includes('vl-native-video-fullscreen-failed'),
  'A failed native landscape transition must cancel fullscreen instead of leaving a black portrait screen.');
assert.ok(nativeBridge.includes('success -> {')
  && nativeBridge.includes('ret.put("ok", success)'),
  'The native bridge must report the actual orientation/fullscreen result.');
