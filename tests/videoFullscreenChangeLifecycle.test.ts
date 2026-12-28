import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const tabWeb = readFileSync(resolve(process.cwd(), 'src/components/TabWeb.tsx'), 'utf8');

assert.match(tabWeb, /const browserFullscreenOwnedRef = useRef\(false\)/,
  'The Web tab must remember whether the video owned the browser Fullscreen API');
assert.match(tabWeb, /if \(!isNativeAndroid\(\) && surface && typeof surface\.requestFullscreen === 'function'/,
  'Android WebView must use the native immersive/CSS fullscreen path instead of a browser fullscreen request that can be cancelled by reparenting the surface');
assert.match(tabWeb, /document\.addEventListener\('fullscreenchange', handleBrowserFullscreenChange\)/,
  'The Web tab must observe browser fullscreen exit events');
assert.match(tabWeb, /document\.fullscreenElement === surface/,
  'Fullscreen ownership must be matched against the video surface, not any fullscreen element');
assert.match(tabWeb, /if \(!browserFullscreenOwnedRef\.current\) return;[\s\S]*?browserFullscreenOwnedRef\.current = false;[\s\S]*?if \(videoFullscreenRef\.current\) setUnifiedVideoFullscreen\(false\)/,
  'Only an observed exit from video-owned browser fullscreen may collapse React/native fullscreen');
assert.match(tabWeb, /browserFullscreenOwnedRef\.current = false;\s*try \{\s*const exitResult = document\.exitFullscreen/,
  'App-requested fullscreen exit must clear ownership before dispatching fullscreenchange');
assert.match(tabWeb, /CSS\/native fallback has no fullscreenElement/,
  'CSS/native fallback must not be mistaken for a browser fullscreen exit');

assert.match(tabWeb, /ref=\{videoGestureLayerRef\}[\s\S]*?pointerEvents: videoFullscreen \? 'auto' : 'none'/,
  'Swipe gesture layer must remain fullscreen-only so embedded YouTube controls are not blocked.');
assert.match(tabWeb, /className=\{videoPopupCollapsed \? 'hidden' : videoFullscreen \? \`absolute bottom-0 left-0 right-0 z-30/,
  'Fullscreen playback controls must be placed in the z-30 control layer above the z-20 swipe layer.');
assert.match(tabWeb, /aria-label=\{video\.isPlaying \? 'Tạm dừng video' : 'Phát video'\}[\s\S]*?toggleVideoPlayPause\(true\)/,
  'The fullscreen Play/Pause control must remain tappable and use the shared playback action.');
assert.match(tabWeb, /aria-label="Thu nhỏ video nổi bằng PiP hệ thống"/,
  'Fullscreen minimize must request the Android system PiP window.');
assert.match(tabWeb, /const videoUiOwnsFullscreen = videoFullscreen;/,
  'The floating Popup must not activate Android immersive fullscreen or landscape orientation.');
assert.doesNotMatch(tabWeb, /const videoUiOwnsFullscreen = videoPopupOpen \|\| videoFullscreen/,
  'Only the explicit fullscreen action may own the native fullscreen lease.');

assert.ok(tabWeb.includes('aria-label="Phóng to video toàn màn hình"')
  && tabWeb.includes('onClick={(event) => enterVideoFullscreen(event)}')
  && tabWeb.includes('title="Phóng to toàn màn hình"'),
  'The normal video control panel must keep a visible fullscreen restore button after the player is minimized.');
assert.match(tabWeb, /: videoPopupOpen\s*\?\s*'fixed left-1\/2 top-\[46%\][^']*max-h-\[76dvh\]/,
  'The non-fullscreen popup must be a bounded floating card centered below the status bar, not a full-screen surface.');
assert.match(tabWeb, /aria-label="Chuyển video sang chế độ tai nghe"/,
  'Fullscreen must retain its explicit exit-to-background control.');
assert.match(tabWeb, /aria-label="Tắt tiếng video"|aria-label=\{videoMuted/,
  'Fullscreen must retain the mute/unmute control.');
assert.ok(tabWeb.includes("const [videoVolumeVisible, setVideoVolumeVisible] = useState(false)")
  && tabWeb.includes("}, 5000);"),
  'Video volume controls must auto-hide five seconds after being revealed.');
assert.ok(tabWeb.includes("bridge.addListener('systemMediaVolumeChanged'")
  && tabWeb.includes("showVideoVolumeForFiveSeconds();"),
  'Hardware STREAM_MUSIC volume key events must reveal and refresh the in-player volume row.');
assert.ok(tabWeb.includes("if (videoFullscreen) revealVideoFullscreenControls();"),
  'Hardware volume keys must also reveal fullscreen controls while the video is fullscreen.');
assert.ok(tabWeb.includes("{videoVolumeVisible && (")
  && tabWeb.includes('aria-label="Âm lượng riêng của video"'),
  'The volume slider must not remain visible when its five-second display window expires.');
assert.match(tabWeb, /aria-label="Tua video"/,
  'Fullscreen must retain the seek slider.');
assert.match(tabWeb, /const isFullscreenTap = Boolean\(gesture && !gesture\.mode && videoFullscreen\)/,
  'A fullscreen tap must be distinguished from a seek, brightness or volume gesture.');
assert.match(tabWeb, /if \(isFullscreenTap && controlsWereVisible\)[\s\S]*?setVideoFullscreenControlsVisible\(false\)/,
  'Tapping the fullscreen video while controls are visible must hide them.');
assert.match(tabWeb, /if \(!isFullscreenTap \|\| !controlsWereVisible\) revealVideoFullscreenControls\(\)/,
  'Tapping again while controls are hidden must reveal them without cancelling swipe gestures.');
assert.match(tabWeb, /const endVideoControlsInteraction = \(revealControls = true\)/,
  'Ending a touch gesture must not unconditionally reveal controls after the user hides them.');
assert.match(tabWeb, /aria-label="Tốc độ phát video"/,
  'Fullscreen must retain the playback speed selector.');
assert.match(tabWeb, /videoPopupCollapsed[\s\S]*?w-\[min\(48vw,220px\)\]/,
  'Minimized video must remain visible as a compact floating video surface, not collapse to a hidden 2px node.');
assert.match(tabWeb, /videoPopupCollapsed\s*\?\s*'hidden'\s*:\s*''/,
  'The minimized floating surface must hide only its expanded header controls.');
assert.match(tabWeb, /onClick=\{\(\) => prevVideoTrack\(\)\}/,
  'The previous-video button must route to the previous track action.');
assert.match(tabWeb, /onClick=\{\(\) => nextVideoTrack\(\)\}/,
  'The next-video button must route to the next track action.');
assert.match(tabWeb, /onClick=\{\(\) => toggleVideoPlayPause\(true\)\}/,
  'The video play/pause button must route to the shared playback controller.');



const surface = readFileSync(resolve(process.cwd(), 'src/components/VideoPlayerSurface.tsx'), 'utf8');
const transitionCleanup = surface.match(/return \(\) => \{[\s\S]*?removeViewportSync\(\);[\s\S]*?document\.body\.classList\.remove\('vl-video-fullscreen-active'\);([\s\S]*?)\n      \};\n    \}, \[fullscreen, portalHost\]\);/);
assert.ok(transitionCleanup, 'Fullscreen viewport listeners must always be cleaned up on a state transition.');
assert.doesNotMatch(transitionCleanup[1], /nativeSetImmersiveVideoMode\(false\)|nativeSetVideoOrientation\('auto'\)|nativeSetVideoScreenBrightness\(-1\)/,
  'React dependency cleanup must not issue a second native restore while the explicit fullscreen-exit effect is running.');
assert.match(surface, /if \(previousFullscreenRef\.current\) \{[\s\S]*?nativeExitVideoFullscreen\(\)[\s\S]*?\}, \[portalHost\]\)/,
  'Native fullscreen state must still be restored if the player surface unmounts while fullscreen.');
assert.match(surface, /\} else \{\s*if \(previousFullscreenRef\.current\) \{[\s\S]*?nativeExitVideoFullscreen\(\)\.finally\(/,
  'A normal fullscreen exit must await the coordinated native orientation and system-bar restoration.');
const fullscreenCss = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
assert.match(fullscreenCss, /\.vl-video-fullscreen-shell > \.vl-video-fullscreen-stage \{[\s\S]*?container-type: size;/,
  'The fullscreen stage must define the actual native-safe viewport as the container sizing reference.');
assert.match(fullscreenCss, /data-video-display="fit"[\s\S]*?width: min\(100cqw, 177\.7778cqh\)[\s\S]*?height: min\(56\.25cqw, 100cqh\)/,
  'Fit mode must size the video against the measured fullscreen stage, not the stale WebView 100vw/100dvh viewport.');
assert.match(fullscreenCss, /data-video-display="fill"[\s\S]*?width: max\(100cqw, 177\.7778cqh\)[\s\S]*?height: max\(56\.25cqw, 100cqh\)/,
  'Fill mode must cover the measured fullscreen stage without using stale layout viewport dimensions.');
assert.match(fullscreenCss, /data-video-display="original"[\s\S]*?width: min\(1280px, 100cqw, 177\.7778cqh\)[\s\S]*?height: min\(720px, 56\.25cqw, 100cqh\)/,
  'Original mode must also remain bounded by the measured fullscreen stage.');
assert.match(surface, /window\.dispatchEvent\(new Event\('resize'\)\)/,
  'The WebView viewport must be recalculated after native fullscreen restoration.');

assert.match(surface, /function dispatchVideoFullscreenExitedAfterRestore\(\)[\s\S]*?window\.dispatchEvent\(new Event\('resize'\)\)[\s\S]*?window\.visualViewport\?\.dispatchEvent\(new Event\('resize'\)\)[\s\S]*?window\.dispatchEvent\(new Event\('vl-video-fullscreen-exited'\)\)/,
  'The app shell must receive its fullscreen-exited signal after viewport resize so the seven-tab navigation is restored.');
assert.match(surface, /nativeExitVideoFullscreen\(\)\.finally\(\(\) => \{\s*dispatchVideoFullscreenExitedAfterRestore\(\);/,
  'A normal fullscreen exit must notify App.tsx only after native fullscreen restoration completes.');
assert.match(surface, /nativeExitVideoFullscreen\(\)\.finally\(dispatchVideoFullscreenExitedAfterRestore\)/,
  'Unmounting the player while fullscreen must also restore the app shell navigation.');

console.log('Browser fullscreen exit lifecycle and controls regression passed.');
