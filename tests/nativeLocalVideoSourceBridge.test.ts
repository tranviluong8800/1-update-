import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const resolver = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/LocalVideoSourceResolver.java',
  'utf8',
);
const activity = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java',
  'utf8',
);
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
const typescript = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');
const mainActivity = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/MainActivity.java',
  'utf8',
);

// Android file providers do not always label a video as video/*.
assert.match(manifest, /android:name="\.NativeVideoPlayerActivity"/);
assert.match(manifest, /android:scheme="content"/);
assert.match(manifest, /android:scheme="file"/);
assert.match(manifest, /android:mimeType="application\/octet-stream"/);

// Resolve the selected URI in the receiving Activity/process and stage it to a
// seekable private file before the MediaSessionService receives it.
assert.match(activity, /LocalVideoSourceResolver\.resolve\(/);
assert.match(activity, /incomingVideoExecutor\.execute\(/);
assert.match(activity, /launchResolvedVideoInMedia3\(source\)/);
const resolveStart = activity.indexOf('private void resolveIncomingVideoUri');
const resolveEnd = activity.indexOf('private boolean isAccessDeniedError', resolveStart);
const resolveBody = activity.slice(resolveStart, resolveEnd);
const launchStart = activity.indexOf('private void launchResolvedVideoInMedia3');
const launchEnd = activity.indexOf('@Override protected void onNewIntent', launchStart);
const launchBody = activity.slice(launchStart, launchEnd);
assert.ok(!resolveBody.includes('Đang đọc video từ bộ nhớ điện thoại') &&
  !resolveBody.includes('Đang đọc video...'),
  'Loading a local video must not show progress text over the playing video.');
assert.ok(!launchBody.includes('Đang nạp video...') &&
  !launchBody.includes('Đã gửi video cho Media3'),
  'A successful Media3 handoff must remain silent and keep the video unobstructed.');
assert.match(activity, /serviceIntent\.putExtra\("uri", source\.uri\.toString\(\)\)/);
const resolvedLaunch = activity.slice(
  activity.indexOf('private void launchResolvedVideoInMedia3'),
  activity.indexOf('@Override protected void onNewIntent', activity.indexOf('private void launchResolvedVideoInMedia3')),
);
assert.ok(!resolvedLaunch.includes('showGestureHint("Đã gửi video cho Media3")'),
  'Successful local-video handoff must not display a toast over the playing video.');
assert.match(resolvedLaunch, /catch \(Throwable error\)[\s\S]*?showGestureHint\(/,
  'Real Media3 launch failures must still be shown to the user.');
assert.match(activity, /LOCAL_VIDEO_RESOLVE_FAILED/);
assert.match(activity, /onPlayerError\(PlaybackException error\)/);

// If an external Gallery/Files intent arrives without a usable read grant,
// the native player must offer a runtime media permission request and a fresh
// Android document-picker grant without sending users out of the player.
assert.match(manifest, /android:name="android\.permission\.READ_MEDIA_VIDEO"/);
assert.match(manifest, /android:name="android\.permission\.READ_MEDIA_VISUAL_USER_SELECTED"/);
assert.match(activity, /buildAccessRecoveryPanel\(\)/);
assert.match(activity, /CẤP QUYỀN VIDEO/);
assert.match(activity, /CHỌN LẠI VIDEO/);
assert.match(activity, /requestPermissions\(new String\[\]\{/);
assert.match(activity, /READ_MEDIA_VIDEO/);
assert.match(activity, /READ_MEDIA_VISUAL_USER_SELECTED/);
assert.match(activity, /onRequestPermissionsResult\(int requestCode/);
assert.match(activity, /REQUEST_VIDEO_DOCUMENT_PICKER/);
assert.match(activity, /Intent\.ACTION_OPEN_DOCUMENT/);
assert.match(activity, /retryPendingVideoResolution\(\)/);
assert.match(activity, /showAccessRecoveryPanel\(/);

// SAF/Gallery providers may supply stream-backed content URIs. The resolver
// supports both ContentResolver APIs, retries a descriptor when needed, and
// refuses to hand Media3 an empty or partial cache file.
assert.match(resolver, /resolver\.openInputStream\(source\)/);
assert.match(resolver, /resolver\.openFileDescriptor\(source, "r"\)/);
assert.match(resolver, /catch \(SecurityException error\)[\s\S]*?openFileDescriptor/,
  'If an OEM stream wrapper denies access, the resolver must retry the granted URI through a file descriptor before reporting failure.');
assert.match(resolver, /copyStream\(input, target\)/);
assert.match(resolver, /copiedBytes <= 0L/);
assert.match(resolver, /File\.createTempFile\("vl-local-video-"/);
assert.match(resolver, /application\/vnd\.apple\.mpegurl/);
assert.match(resolver, /application\/dash\+xml/);
assert.match(resolver, /application\/octet-stream/);

// The in-app chooser is the Android Storage Access Framework, not broad
// READ_MEDIA_VIDEO permission. It sends the returned grant into the same
// NativeVideoPlayerActivity -> resolver -> Media3 pipeline.
assert.match(bridge, /Intent\.ACTION_OPEN_DOCUMENT/);
assert.match(bridge, /Intent\.CATEGORY_OPENABLE/);
assert.match(bridge, /Intent\.FLAG_GRANT_PERSISTABLE_URI_PERMISSION/);
assert.match(bridge, /localVideoDocumentPicked/);
assert.match(bridge, /NativeVideoPlayerActivity\.class/);
assert.match(bridge, /setClipData\(ClipData\.newRawUri/);

// The Capacitor bridge and the Web tab must expose the local-video picker.
// In-app direct content URIs use the same resolver, then wait using the
// resolved file URI rather than the original content URI.
assert.match(typescript, /pickLocalVideoFromStorage\?/);
assert.match(typescript, /nativePickLocalVideoFromStorage/);
assert.match(typescript, /result\.sourceUri \|\| options\.url/);
assert.match(bridge, /LocalVideoSourceResolver\.resolve\(/);
assert.match(bridge, /result\.put\("sourceUri", resolved\.uri\.toString\(\)\)/);
assert.match(tabWeb, /nativePickLocalVideoFromStorage/);
assert.match(tabWeb, /const openLocalVideoFromPhone = async \(\)/);
assert.match(tabWeb, /Video từ bộ nhớ máy/);
assert.ok(!tabWeb.includes('Video trong bộ nhớ điện thoại') && !tabWeb.includes('MỞ VIDEO'),
  'The local-video SAF feature must remain available through existing entry points without showing a dedicated banner in the Web tab.');

// The legacy Gallery/Files -> MainActivity route is retained: it stores the
// pending document until the Web bridge is ready, then TabWeb consumes it.
assert.match(mainActivity, /ViLuongBridgePlugin\.storePendingLocalVideo\(this, getIntent\(\)\)/);
assert.match(mainActivity, /ViLuongBridgePlugin\.storePendingLocalVideo\(this, intent\)/);
assert.match(bridge, /notifyListeners\("incomingLocalVideo", data, true\)/);
assert.match(bridge, /public void consumePendingLocalVideo\(PluginCall call\)/);
assert.match(tabWeb, /nativeConsumePendingLocalVideo\(\)/);
assert.match(tabWeb, /playVideoTrackList\(\[localTrack\], 0\)/);

// The dedicated video Media3 queue and state bridge must carry the same resolved URI.
// Generic application/octet-stream must not be forced as a MediaItem MIME.
assert.match(service, /item\.put\("fullTrackAudioUrl", sourceUri\.toString\(\)\)/);
assert.match(service, /item\.put\("audioPreviewUrl", sourceUri\.toString\(\)\)/);
assert.match(service, /item\.optString\("fullTrackAudioUrl", item\.optString\("audioPreviewUrl", ""\)\)/);
assert.match(service, /isUsableVideoMimeType\(mimeType\)/);
assert.match(service, /rememberFailedVideoStart\(intent\)/);
assert.match(service, /vl_native_video_state/);
assert.match(service, /vl\.video\.START/);
assert.match(bridge, /new Intent\(context, NativeVideoPlaybackService\.class\)/);
assert.match(bridge, /new ComponentName\(activity, NativeVideoPlaybackService\.class\)/);
assert.match(manifest, /android:name="\.NativeVideoPlaybackService"/);
assert.doesNotMatch(musicService, /ACTION_START_VIDEO|startDirectVideo|repeatVideo/,
  'NativeMusicPlaybackService must no longer own direct-video playback or video transport controls.');
assert.match(service, /failedItem\.put\("fullTrackAudioUrl", source\)/);
assert.match(service, /failedItem\.put\("audioPreviewUrl", source\)/);
assert.match(service, /if \(isUsableVideoMimeType\(mimeType\)\) \{[\s\S]*?mediaItem\.setMimeType\(mimeType\.trim\(\)\)/,
  'Only recognized video/HLS/DASH MIME values may be forced into the Media3 item.');


console.log('Native local-video URI, SAF picker, MIME and isolated video Media3 service regression: regression checks passed.');
