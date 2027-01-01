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
assert.match(tabWeb, /aria-label="Thu nhỏ trình phát video"/,
  'Fullscreen must retain its explicit minimize control.');
assert.match(tabWeb, /const videoUiOwnsFullscreen = videoFullscreen;/,
  'The floating Popup must not activate Android immersive fullscreen or landscape orientation.');
assert.ok(!tabWeb.includes('const videoUiOwnsFullscreen = videoPopupOpen || videoFullscreen'),
  'Only the explicit fullscreen action may own the native fullscreen lease.');

assert.ok(tabWeb.includes('aria-label="Phóng to video toàn màn hình"')
  && tabWeb.includes('onClick={(event) => enterVideoFullscreen(event)}')
  && tabWeb.includes('title="Phóng to toàn màn hình"'),
  'The normal video control panel must keep a visible fullscreen restore button after the player is minimized.');
assert.ok(tabWeb.includes("className={videoFullscreen") && tabWeb.includes("aspect-[4/3] w-full max-w-[760px]"),
  'The normal player must remain a compact inline video frame when not fullscreen.');
assert.ok(!tabWeb.includes("fixed left-1/2 top-[46%]") && !tabWeb.includes("max-h-[58dvh]"),
  'The removed large centered popup surface must not return; use the single inline player and compact mini-player.');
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
assert.match(tabWeb, /const isFullscreenTap = Boolean\(gesture && !gesture\.mode && videoFullscreen && !videoTouchLockedRef\.current\)/,
  'A fullscreen tap must be distinguished from gestures and ignored while touch lock is enabled.');
assert.match(tabWeb, /if \(!doubleTapHandled && isFullscreenTap && controlsWereVisible[\s\S]*?setVideoFullscreenControlsVisible\(false\)/,
  'A single fullscreen edge tap may hide controls, while double-tap actions are handled separately.');
assert.match(tabWeb, /if \(!isFullscreenTap \|\| !controlsWereVisible\) revealVideoFullscreenControls\(\)/,
  'Tapping again while controls are hidden must reveal them without cancelling swipe gestures.');
assert.match(tabWeb, /const endVideoControlsInteraction = \(revealControls = true\)/,
  'Ending a touch gesture must not unconditionally reveal controls after the user hides them.');
assert.match(tabWeb, /aria-label="Tốc độ phát video"/,
  'Fullscreen must retain the playback speed selector.');
assert.match(tabWeb, /videoPopupCollapsed[\s\S]*?max-w-\[calc\(100vw-24px\)\][\s\S]*?videoMiniPlayerWidth/,
  'Minimized video must remain visible as a compact bottom mini-player, not collapse to a hidden node.');
assert.ok(tabWeb.includes('className="flex min-w-0 items-center gap-1.5 px-0.5"'),
  'The collapsed player must show the thumbnail, title, channel, play/pause and close controls in one compact row.');
assert.match(tabWeb, /videoPopupCollapsed[\s\S]*?aspect-video[\s\S]*?videoYtHostRef/,
  'The collapsed mini-player must keep a real 16:9 video surface instead of a text-only control strip.');
assert.match(tabWeb, /aria-label="Ẩn hình, tiếp tục phát âm thanh nền"[\s\S]*?enterVideoHeadphoneMode/,
  'The mini-player must expose a headphone action that switches to background audio without stopping the session.');
assert.match(tabWeb, /aria-label="Hiển thị video trên ứng dụng khác"[\s\S]*?nativeEnterVideoPictureInPicture/,
  'The mini-player must expose Android system PiP for displaying the video above other apps.');
assert.match(tabWeb, /aria-label="Vuốt xuống để thu gọn video"/,
  'The expanded player must expose a dedicated downward-swipe handle without covering YouTube iframe controls.');
assert.match(tabWeb, /videoPopupCollapsed\s*\?\s*'hidden'\s*:\s*''/,
  'The minimized floating surface must hide only its expanded header controls.');
assert.match(tabWeb, /onClick=\{handlePreviousVideoTrack\}/,
  'The previous-video button must use the fullscreen-preserving track-change handler.');
assert.match(tabWeb, /const handlePreviousVideoTrack = \(\) => \{\s*preserveFullscreenOnTrackChangeRef\.current = videoFullscreen;\s*prevVideoTrack\(\);\s*\}/,
  'Previous track changes must capture fullscreen ownership before changing the track.');
assert.match(tabWeb, /onClick=\{handleNextVideoTrack\}/,
  'The next-video button must use the fullscreen-preserving track-change handler.');
assert.match(tabWeb, /const handleNextVideoTrack = \(\) => \{\s*preserveFullscreenOnTrackChangeRef\.current = videoFullscreen;\s*nextVideoTrack\(\);\s*\}/,
  'Next track changes must capture fullscreen ownership before changing the track.');
assert.match(tabWeb, /onClick=\{\(event\) => \{ event\.preventDefault\(\); event\.stopPropagation\(\); toggleVideoPlayPause\(true\); \}\}/,
  'The video play/pause button must route to the shared playback controller.');


console.log('Browser fullscreen exit lifecycle and controls regression passed.');
