import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();

const activity = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java',
  'utf8',
);
const create = activity.slice(activity.indexOf('@Override protected void onCreate'),
  activity.indexOf('private void buildPlayerUi'));
assert.ok(create.includes('setVolumeControlStream(AudioManager.STREAM_MUSIC)'),
  'Native Media3 video Activity must route hardware volume keys to the active media stream.');
const focusStart = activity.indexOf('@Override public void onWindowFocusChanged(boolean hasFocus)');
const startStart = activity.indexOf('@Override protected void onStart()', focusStart);
assert.ok(focusStart >= 0 && startStart > focusStart,
  'Media3 Activity must restore immersive mode when regaining window focus.');
const focus = activity.slice(focusStart, startStart);
assert.ok(focus.includes('if (hasFocus && immersive && root != null)'),
  'System bars may be re-hidden only when the user has not exited immersive mode.');
assert.ok(focus.includes('handler.postDelayed(reapplyImmersiveMode, 120L)'),
  'System UI reapplication must be deferred until after vendor surface/focus transitions.');
assert.ok(focus.includes('handler.removeCallbacks(reapplyImmersiveMode)'),
  'Repeated focus callbacks must not queue duplicate immersive-mode actions.');
const service = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeVideoPlaybackService.java',
  'utf8',
);
const musicService = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java',
  'utf8',
);
const bridge = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);
assert.ok(service.includes('extends MediaSessionService') && musicService.includes('extends MediaSessionService'),
  'Both native music and video owners must remain independent MediaSessionServices.');
assert.ok(service.includes('new ExoPlayer.Builder(this, renderersFactory)'),
  'Media3 video UI must use its dedicated native ExoPlayer service with the configured decoder selector.');
assert.ok(service.includes('vl_native_video_state') && !musicService.includes('ACTION_START_VIDEO'),
  'The video surface must not be backed by the music service or share its persisted queue.');
const floatingService = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java',
  'utf8',
);
const floatingStart = floatingService.indexOf('private void showVideoOverlayOnMain()');
const floatingEnd = floatingService.indexOf('private GradientDrawable makeVideoOverlayButtonBackground()', floatingStart);
assert.ok(floatingStart >= 0 && floatingEnd > floatingStart,
  'The existing floating video overlay must remain implemented in FloatingBubbleService.');
const floating = floatingService.slice(floatingStart, floatingEnd);
assert.ok(floating.includes('Phóng to trình phát video') &&
  floating.includes('new Intent(this, NativeVideoPlayerActivity.class)'),
  'Floating video must provide an expand control that returns to the native fullscreen Activity.');
assert.ok(floating.includes('Kéo để thay đổi kích thước khung video') &&
  floating.includes('startWidth + Math.round(event.getRawX() - rawX)') &&
  floating.includes('startHeight + Math.round(event.getRawY() - rawY)'),
  'A dedicated corner handle must resize the floating window in both dimensions.');
assert.ok(floating.includes('saveVideoOverlayGeometryOnMain()') &&
  floating.includes('.putInt("width", videoOverlayLayoutParams.width)') &&
  floating.includes('.putInt("height", videoOverlayLayoutParams.height)'),
  'Floating window position and size must persist after move and resize.');
assert.ok(floating.includes('metrics.widthPixels / 2') &&
  floating.includes('videoOverlayLayoutParams.width / 2'),
  'Dragging the title bar must snap the floating window to the nearest screen edge.');
assert.ok(floating.includes('0xE82C568D') && floating.includes('0xD6B9D8FF'),
  'The compact floating window must use the translucent cobalt-violet Liquid Glass treatment.');
const resizeBackgroundStart = floatingService.indexOf('private GradientDrawable makeVideoOverlayResizeHandleBackground()');
const resizeBackgroundEnd = floatingService.indexOf('private void connectVideoOverlayControllerOnMain()', resizeBackgroundStart);
const resizeBackground = floatingService.slice(resizeBackgroundStart, resizeBackgroundEnd);
assert.ok(floating.includes('makeVideoOverlayResizeHandleBackground()')
  && floating.includes('new FrameLayout.LayoutParams(dp(42), dp(42)')
  && floating.includes('setElevation(dp(30))')
  && floating.includes('setTranslationZ(dp(4))')
  && resizeBackground.includes('0xFFFF8DA8')
  && resizeBackground.includes('0xF8FF174F')
  && resizeBackground.includes('0xFFFFE6ED'),
  'The resize handle must remain above the 18dp content panel and use a visible ruby Liquid Glass background.');
const expandBlockStart = floating.indexOf('FrameLayout expand = new FrameLayout(this);');
const expandBlockEnd = floating.indexOf('TextView close = new TextView(this);', expandBlockStart);
const expandBlock = floating.slice(expandBlockStart, expandBlockEnd);
assert.ok(expandBlockStart >= 0
  && expandBlock.includes('new View(this)')
  && expandBlock.includes('onDraw(Canvas canvas)')
  && expandBlock.includes('canvas.drawLine')
  && expandBlock.includes('Phóng to trình phát video')
  && !expandBlock.includes('setText("⤢")'),
  'The expand control must draw a centered vector-style glyph instead of using an OEM-dependent text symbol.');
console.log('Media3 hardware volume and immersive focus regression: 7 assertions passed.');

const trackMenuStart = activity.indexOf('private void showAudioSubtitleMenu()');
const trackMenuEnd = activity.indexOf('private void toggleResizeMode', trackMenuStart);
assert.ok(trackMenuStart >= 0 && trackMenuEnd > trackMenuStart,
  'One Play-inspired native player must expose Vietnamese audio/subtitle track selection.');
const trackMenu = activity.slice(trackMenuStart, trackMenuEnd);
assert.ok(trackMenu.includes('"Chọn âm thanh"') && trackMenu.includes('"Chọn phụ đề"'),
  'Audio and subtitle track menus must be labeled in Vietnamese.');
assert.ok(trackMenu.includes('clearOverridesOfType(trackType)') && trackMenu.includes('setTrackTypeDisabled'),
  'Track selection must use the existing shared Media3 controller rather than a second player.');
assert.ok(trackMenu.includes('Tắt phụ đề') && trackMenu.includes('Tự động'),
  'Subtitle-off and adaptive audio choices must be available.');
assert.ok(activity.includes('0xFFFF174F')
  && activity.includes('new int[]{0xE8FF9AAC, 0xE8FF174F, 0xD9C9003A}'),
  'Local player buttons and the seek bar must use vivid translucent ruby red.');
assert.ok(activity.includes('0xB8F4F6F8')
  && activity.includes('0x9A858E98')
  && activity.includes('settingsRowBackground()'),
  'Player and settings panels must use reflective translucent silver/chrome glass.');
assert.ok(activity.includes('HorizontalScrollView controlsScroller')
  && activity.includes('controlsScroller.setHorizontalScrollBarEnabled(false)')
  && activity.includes('controlsRow.addView(settings, new LinearLayout.LayoutParams(dp(36), dp(38)))'),
  'Top controls must fit compact portrait screens and remain reachable without clipping after rotation.');
assert.ok(activity.includes('Math.round(availableWidth * 0.88f)')
  && activity.includes('Gravity.CENTER'),
  'The settings panel must remain usable and centered in portrait and landscape.');
const floatingOverlaySource = readFileSync(join(root, 'android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java'), 'utf8');
const videoService = readFileSync(join(root, 'android/app/src/main/java/com/viluong/ai/business/NativeVideoPlaybackService.java'), 'utf8');
assert.ok(floatingOverlaySource.includes('new ComponentName(this, NativeVideoPlaybackService.class)'),
  'The local video floating window must connect only to the dedicated local video Media3 session.');
assert.ok(floatingOverlaySource.includes('headphones.setOnClickListener')
  && floatingOverlaySource.includes('Ẩn khung nổi và tiếp tục phát âm thanh nền'),
  'The headphone action must hide the local floating window without stopping the Media3 session.');
assert.ok(floatingOverlaySource.includes('stopAndCloseVideoOverlayOnMain()')
  && floatingOverlaySource.includes('droppedOnTrash')
  && floatingOverlaySource.includes('controller.stop()'),
  'Close and drag-to-trash must stop local video playback, not merely hide its window.');
assert.ok(videoService.includes('new Intent(this, NativeVideoPlayerActivity.class)')
  && videoService.includes('FLAG_ACTIVITY_SINGLE_TOP'),
  'The local video media notification must reopen the native local video player.');
console.log('One Play-inspired Vietnamese track controls and Liquid Glass theme: 5 assertions passed.');
assert.ok(activity.includes('gestureHint.setMinWidth(dp(176))'),
  'Fullscreen gestures must show a stable, readable on-screen feedback panel.');
assert.ok(activity.includes('"☀  ĐỘ SÁNG\\\\n"'),
  'Left-side brightness swipes must show a brightness icon and live percentage.');
assert.ok(activity.includes('"🔊  ÂM LƯỢNG\\\\n"'),
  'Right-side volume swipes must show a volume icon and live percentage.');
assert.ok(activity.includes('"⏩  " + deltaLabel + "\\\\n"'),
  'Horizontal seek gestures must show seek direction, seconds, and target timestamp.');
assert.ok(activity.includes('"⏩  ĐÃ TUA ĐẾN\\\\n"'),
  'Seek completion must visibly confirm the target playback position.');
console.log('Fullscreen gesture feedback regression: 5 assertions passed.');


const downloader = bridge.slice(
  bridge.indexOf('public void sendMediaUrlToExternalDownloader'),
  bridge.indexOf('public void downloadDirectMediaUrl'),
);
assert.ok(downloader.includes('host.equals("youtube.com")') && downloader.includes('host.equals("youtu.be")'),
  'YouTube URLs must not be routed to third-party stream extractors.');
assert.ok(downloader.includes('googlevideo.com') && downloader.includes('không trích xuất luồng tải YouTube'),
  'YouTube media hosts must be blocked with a Vietnamese explanation.');

const localActivity = activity;
assert.ok(localActivity.includes("new ScaleGestureDetector(this"),
  "The dedicated local Media3 player must support two-finger pinch scaling.");
assert.ok(localActivity.includes("pinchScale = clampFloat(pinchScale * detector.getScaleFactor(), 0.5f, 3f)"),
  "Pinch zoom must be clamped and applied continuously without distorting the source aspect ratio.");
assert.ok(localActivity.includes("if (pinchInProgress || event.getPointerCount() > 1)"),
  "Multi-touch input must be isolated from seek, brightness, volume and long-press gestures.");
assert.ok(localActivity.includes("rotateVideoManually()") &&
  localActivity.includes("SCREEN_ORIENTATION_UNSPECIFIED"),
  "The local player must offer manual 90-degree rotation and a long-press route back to device auto-rotation.");
assert.ok(localActivity.includes("Settings.System.ACCELEROMETER_ROTATION"),
  "The local player must explain when automatic rotation is disabled in Android quick settings.");
assert.ok(localActivity.includes("immersive = false;") &&
  localActivity.includes("Start with system bars visible"),
  "Opening a local video must not implicitly enter immersive fullscreen.");
assert.ok(localActivity.includes("R.drawable.ic_player_settings"),
  "The settings control must use a centered vector icon instead of a font glyph.");
const manifest = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
assert.match(manifest, /android:name="\.NativeVideoPlayerActivity"[\s\S]*?android:screenOrientation="unspecified"/,
  "The dedicated local video Activity must follow the device's automatic rotation setting.");
console.log("Local Media3 pinch, rotation and fullscreen separation: 8 assertions passed.");
