import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/TabWeb.tsx', 'utf8');
const headerStart = source.indexOf('data-vl-video-controls-top');
const headerEnd = source.indexOf('data-vl-video-controls-bottom', headerStart);
const header = source.slice(headerStart, headerEnd);

assert.match(header, /vl-video-3d-control/, 'Fullscreen toolbar must use the shared 3D glass control surface');
assert.match(header, /aria-label="ONE PLAY"[\s\S]*?bg-white\/10/, 'ONE PLAY brand chip must use the shared glass surface');
assert.match(header, /title="Tỷ lệ"[\s\S]*?bg-white\/10/, 'Aspect-ratio selector must use the shared glass surface');
assert.match(header, /data-vl-video-quality="true"[\s\S]*?bg-white\/10/, 'Quality selector must use the shared glass surface');
assert.match(header, /title="Chế độ tai nghe"[\s\S]*?bg-white\/10/, 'Headphone button must use the shared glass surface');
assert.match(header, /title="Thu nhỏ"[\s\S]*?bg-white\/10/, 'Minimize button must use the shared glass surface');
assert.match(header, /title="Đóng cửa sổ trình phát"[\s\S]*?bg-white\/10/, 'Close button must use the shared glass surface');
assert.match(header, /aria-label="Cài đặt trình phát video"[\s\S]*?vl-video-3d-settings/, 'Ruby settings button must be present in the active fullscreen toolbar');
assert.match(source, /data-vl-video-settings="true"[\s\S]*?LIQUID GLASS · RUBY/, 'Fullscreen settings must render the Liquid Glass Ruby panel');
assert.match(source, /role="switch"/, 'Settings controls must expose switch semantics for accessibility');
assert.match(source, /vl_video_auto_hide_controls/, 'Auto-hide preference must be persisted and restored');
assert.match(source, /setVideoSleepTimer\(minutes\)/, 'Sleep timer choices must invoke the player timer');

const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
assert.match(source, /repeatCurrentVideo: videoRepeatEnabled/, 'Repeat preference must be passed to the active video engine');
assert.match(source, /autoPlayNext: videoAutoNextEnabled/, 'Autoplay-next preference must be passed to the active video engine');
assert.match(engine, /playbackOptionsRef\.current\.repeatCurrentVideo/, 'Repeat toggle must change the live engine behavior');
assert.match(engine, /playbackOptionsRef\.current\.autoPlayNext/, 'Autoplay-next toggle must change the live engine behavior');
assert.match(source, /vl_video_seek_step/, 'Seek step must be persisted by the settings panel');
assert.match(source, /vl_video_default_rate/, 'Default playback speed must be persisted by the settings panel');
assert.match(source, /vl_video_remember_position/, 'Resume position preference must be persisted.');
assert.match(source, /vl_video_resume_/, 'Playback position must be stored per video and restored.');
assert.match(source, /videoDoubleTapEnabled/, 'Double-tap actions must have a real setting.');
assert.match(source, /data-vl-video-touch-lock="true"/, 'Touch lock must have a visible unlock surface.');
assert.match(source, /videoLockLandscape/, 'Landscape orientation must follow the fullscreen setting.');
assert.match(source, /videoKeepScreenOn/, 'Keep-screen-on must follow the fullscreen setting.');
assert.match(source, /applyBrightness\(Number\(event\.target\.value\)\)/, 'Brightness slider must update the active player window.');
assert.match(source, /nativeGetVideoTracks\(\)/, 'The settings panel must read real Media3 track information.');
assert.match(source, /selectNativeVideoTrack\(/, 'Audio and subtitle track selection must call the native Media3 selector.');
assert.match(source, /nativeSetVideoSubtitleStyle\(/, 'Subtitle appearance controls must call the native Media3 subtitle view.');
assert.match(source, /nativeSetVideoDecoderMode\(/, 'Hardware/software decoder preference must reach native Media3.');
assert.match(source, /nativeCaptureVideoFrame\(/, 'Frame capture must call the native Media3 surface bridge.');
assert.match(source, /resetVideoPlayerSettings\(\)/, 'Restore-defaults control must reset the actual player preferences.');
assert.match(source, /nativeControlMusicPlayback\('repeatVideo'/, 'Repeat must update the active native Media3 player as well as the web engine.');
assert.match(source, /nativeControlMusicPlayback\('speed'/, 'Playback speed must update the active native Media3 player.');

const surface = readFileSync('src/components/VideoPlayerSurface.tsx', 'utf8');
assert.match(surface, /lockLandscape\?: boolean/, 'Fullscreen surface must accept landscape preference.');
assert.match(surface, /keepScreenOn\?: boolean/, 'Fullscreen surface must accept screen-awake preference.');
const bridge = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
assert.match(bridge, /getNativeVideoTracks\(PluginCall call\)/, 'Native Media3 must expose actual tracks and format data.');
assert.match(bridge, /setNativeVideoTrack\(PluginCall call\)/, 'Native Media3 must support selecting an available track.');
assert.match(bridge, /captureNativeVideoFrame\(PluginCall call\)/, 'Native Media3 must expose a frame-capture action.');
assert.match(bridge, /setNativeVideoResizeMode\(PluginCall call\)/, 'Aspect ratio changes must reach native PlayerView.');

console.log('Fullscreen Liquid Glass toolbar and synchronized Ruby settings: 39 assertions passed.');
