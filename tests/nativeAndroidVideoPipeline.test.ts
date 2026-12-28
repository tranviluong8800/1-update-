import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const launcher = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMediaLauncher.kt', 'utf8');
const service = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');
const translation = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoTranslationEngine.java', 'utf8');
const pcmTap = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPcmTapAudioProcessor.java', 'utf8');
const assistantEngine = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeAssistantEngine.kt', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlayerActivity.java', 'utf8');
const surfaceHost = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoSurfaceHost.java', 'utf8');
const surfaceLayout = readFileSync('android/app/src/main/res/layout/native_video_surface.xml', 'utf8');
const mainActivity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const gradle = readFileSync('android/app/build.gradle', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');

// Android direct streams must enter the Native Bridge before the YouTube iframe path.
assert.match(engine, /if \(isNativeAndroid\(\) && track\.directPlaybackUrl\)[\s\S]*?nativeOpenVideoPlayer\(/,
  'Android direct video sources must be routed to the native Media3 player.');

assert.match(tabWeb, /nativeSetVideoPictureInPictureEligible\(eligible\)[\s\S]*?playerState\.video\.isPlaying/,
  'Android system PiP eligibility must follow active YouTube video playback.');
assert.match(tabWeb, /const minimizeVideoToSystemPip = async \(\) => \{[\s\S]*?nativeEnterVideoPictureInPicture\(\)[\s\S]*?setVideoPopupOpen\(true\)/,
  'The minimize action must request system PiP instead of only shrinking the in-app card.');
assert.match(mainActivity, /onUserLeaveHint\(\)[\s\S]*?AiForegroundService\.shouldAutoEnterVideoPictureInPicture\(\)[\s\S]*?enterVideoPictureInPicture\(\)/,
  'Pressing Home during active Web video must request Android system PiP.');
assert.match(engine, /if \(!track\.youtubeVideoId\)[\s\S]*?return;[\s\S]*?loadYouTubeIframeApi/,
  'YouTube IDs must remain on the official IFrame path rather than being converted to unsupported ExoPlayer URLs.');
assert.match(bridge, /export async function nativeOpenVideoPlayer[\s\S]*?ViLuongBridge\.openNativeVideoPlayer\(options\)/,
  'React must launch native video through the typed Capacitor bridge.');
assert.match(bridge, /export async function nativeStartMusicPlayback[\s\S]*?return runNativeMusicOperation\(async \(\) => \{/,
  'Native Media3 music starts must use the shared serialized media command lane.');
assert.match(bridge, /export async function nativeOpenVideoPlayer[\s\S]*?return runNativeMusicOperation\(async \(\) => \{[\s\S]*?ViLuongBridge\.openNativeVideoPlayer\(options\)/,
  'Native Media3 video starts must use the same serialized command lane as music starts and Stop/transport controls.');
assert.match(plugin, /public void openNativeVideoPlayer\(PluginCall call\)[\s\S]*?startForegroundService\(serviceIntent\)[\s\S]*?call\.resolve\(result\)/,
  'The bridge must start the native Media3 service while keeping the existing React player screen.');
assert.doesNotMatch(
  plugin.slice(plugin.indexOf('public void openNativeVideoPlayer(PluginCall call)'), plugin.indexOf('public void updateNativeVideoSurface(PluginCall call)')),
  /NativeVideoPlayerActivity\.class|startActivity\(/,
  'In-app playback must not replace the existing React UI with a separate Activity.'
);
assert.match(plugin, /public void updateNativeVideoSurface\(PluginCall call\)[\s\S]*?updateNativeVideoSurface\(/,
  'The bridge must position the native video texture over the current React viewport.');
assert.match(surfaceLayout, /app:surface_type="texture_view"[\s\S]*?app:use_controller="false"/,
  'Inline Media3 must declare its TextureView surface using supported PlayerView XML attributes.');
assert.match(surfaceHost, /inflate\(R\.layout\.native_video_surface, decor, false\)[\s\S]*?new MediaController\.Builder\(activity, token\)\.buildAsync\(\)[\s\S]*?playerView\.setPlayer\(controller\)/,
  'Inline Media3 must inflate the TextureView surface and attach the shared MediaSession controller.');
assert.doesNotMatch(surfaceHost, /setSurfaceType\(|SURFACE_TYPE_TEXTURE_VIEW/,
  'The inline PlayerView must not call unavailable or private surface-type APIs.');
assert.match(mainActivity, /updateNativeVideoSurface\(float left, float top, float width, float height, boolean visible\)[\s\S]*?nativeVideoSurfaceHost\.update/,
  'MainActivity must host and position the inline surface without replacing the WebView.');
assert.match(launcher, /NativeMusicPlaybackService::class\.java[\s\S]*?action = ACTION_START_VIDEO[\s\S]*?NativeVideoPlayerActivity::class\.java/,
  'Native shell launch must share the same native video service and Activity.');
assert.match(service, /private void startDirectVideo\(Intent intent\)[\s\S]*?replaceQueue\(singleQueue, items, 0, "video", true\)/,
  'Direct video must be prepared and played by the shared Media3 service.');
assert.match(service, /new ExoPlayer\.Builder\(this, renderersFactory\)[\s\S]*?new MediaSession\.Builder\(this, player\)/,
  'Exactly one service-owned ExoPlayer must back the MediaSession.');
assert.match(activity, /new MediaController\.Builder\(this, token\)\.buildAsync\(\)[\s\S]*?playerView\.setPlayer\(controller\)/,
  'The native video Activity must attach a MediaController to the service-owned player, not create a second player.');
assert.match(service, /new DefaultRenderersFactory\(this\)[\s\S]*?setAudioProcessors\(new AudioProcessor\[\] \{ videoPcmTap \}\)[\s\S]*?new ExoPlayer\.Builder\(this, renderersFactory\)/,
  'Media3 must tap decoded PCM for ASR while retaining one ExoPlayer and the original output audio.');
assert.match(pcmTap, /implements AudioProcessor[\s\S]*?inputBuffer\.position\(inputBuffer\.limit\(\)\)[\s\S]*?listener\.onPcm16Mono\(ready\)/,
  'The PCM tap must forward the original decoded buffer and send a separate mono 16 kHz copy to ASR.');
assert.match(assistantEngine, /fun transcribeConfiguredAudio[\s\S]*?transcribeGeminiAudio[\s\S]*?transcribeOpenAiCompatibleAudio[\s\S]*?audio\/transcriptions/,
  'ASR must support multilingual audio transcription through configured Gemini, OpenAI and Groq API slots.');
assert.match(translation, /void onAudioPcm16Mono\(byte\[\] pcm16\)[\s\S]*?buildWav\(audioChunk\)[\s\S]*?NativeAssistantEngine\.transcribeConfiguredAudio[\s\S]*?onSubtitleCue\(transcript\)/,
  'When no subtitle track is selected, decoded audio must be transcribed then passed to the Vietnamese translation/TTS queue.');
assert.match(service, /onTracksChanged\(androidx\.media3\.common\.Tracks tracks\)[\s\S]*?videoTranslationEngine\.setAsrEnabled\(!hasSelectedTextTrack\)/,
  'Use embedded subtitle cues when available and automatically enable ASR only when no selected text track exists.');
assert.match(translation, /pendingSynthesizedFiles[\s\S]*?onSynthesisCompleted\(utteranceId, true\)[\s\S]*?readySynthesizedFiles\.offer\(output\)/,
  'Translated TTS audio must only be played after the synthesizer confirms the output file is complete.');
assert.match(service, /case "volume":[\s\S]*?originalVideoVolume = nextVolume[\s\S]*?case "duck":[\s\S]*?originalVideoVolume : 1f[\s\S]*?case "unduck":[\s\S]*?originalVideoVolume : 1f/,
  'Ducking and volume changes must preserve the independent original-video gain.');
assert.ok(tabWeb.includes('nativeSetVideoTranslationSettings')
  && tabWeb.includes('Dịch lời thoại sang tiếng Việt')
  && tabWeb.includes('Tiếng gốc')
  && tabWeb.includes('Giọng dịch'),
  'Expose translation enablement and independent original/translated gains inside the existing React video menu.');
assert.match(service, /onCues\(CueGroup cueGroup\)[\s\S]*?videoTranslationEngine\.onSubtitleCue\(cue\.text\.toString\(\)\)/,
  'The background Media3 service must pass timed subtitle cues into the Vietnamese translation engine.');
assert.match(service, /ACTION_TRANSLATION_SETTINGS[\s\S]*?applyTranslationSettings\(intent\)[\s\S]*?videoTranslationEngine\.configure\(subtitleTranslationEnabled, translatedVolume\)/,
  'Translation enablement and translated-voice gain must be controlled by the running background service.');
assert.match(translation, /NativeAssistantEngine\.completeConfiguredSlot[\s\S]*?translateWebTextToVietnamese[\s\S]*?synthesizeToFile[\s\S]*?MediaPlayer[\s\S]*?setVolume\(voiceVolume, voiceVolume\)/,
  'Subtitle translation must use the configured AI provider, Vietnamese TTS and an independently adjustable voice output.');
assert.doesNotMatch(activity, /Dịch phụ đề sang tiếng Việt|addMixVolumeControl\(/,
  'The standalone file player appearance must remain unchanged by the in-app Media3 integration.');
assert.match(service, /videoTranslationEngine\.release\(\)[\s\S]*?oldPlayer\.release\(\)/,
  'The translation TTS pipeline must be released with the Media3 service lifecycle.');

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


assert.match(manifest, /android:name="\.NativeVideoPlayerActivity"[\s\S]*?android:configChanges="[^"]*orientation[^"]*screenSize[^"]*"/,
  'Native direct-video rotation must be handled as a configuration change instead of destroying the playback surface.');
assert.match(activity, /@Override public void onConfigurationChanged\(Configuration newConfig\)[\s\S]*?playerView\.getPlayer\(\) != controller[\s\S]*?playerView\.setPlayer\(controller\)[\s\S]*?refreshPictureInPictureParams\(\)/,
  'Native video must reattach its existing Media3 controller and refresh PiP after orientation or screen-size changes.');
assert.match(activity, /@Override protected void onStart\(\)[\s\S]*?playerView\.setPlayer\(controller\)/,
  'Returning from rotation/background must reattach the Media3 controller to the existing PlayerView.');
assert.match(activity, /@Override protected void onStop\(\)[\s\S]*?if \(!isChangingConfigurations\(\) && !isInPictureInPictureMode\(\)\)[\s\S]*?playerView\.setPlayer\(null\)/,
  'Rotation must not detach the native video surface as if playback were being closed.');
assert.match(service, /@Override public void onTaskRemoved\(@Nullable Intent rootIntent\)[\s\S]*?super\.onTaskRemoved\(rootIntent\)/,
  'Removing the app task from Recents must not stop an active direct-video MediaSession; explicit Stop remains the user stop path.');
assert.match(service, /@Override public void onTaskRemoved\(@Nullable Intent rootIntent\)[\s\S]*?super\.onTaskRemoved\(rootIntent\);\s*\}/,
  'Task removal must leave the active Media3 session running instead of stopping the video.');
assert.match(activity, /@Override protected void onDestroy\(\)[\s\S]*?params\.screenBrightness = initialScreenBrightness/,
  "Destroying the native video Activity must restore the user's previous screen brightness.");

assert.ok(service.includes('if ("vl.media.OPEN_LOCAL".equals(action))')
    && service.includes("startLocalMedia(intent);"),
  'Android external file-open intents must enter the Media3 local-media path.');
assert.match(service, /private void startLocalMedia\(Intent intent\)[\s\S]*?Uri uri = intent\.getData\(\)[\s\S]*?new MediaItem\.Builder\(\)[\s\S]*?\.setUri\(uri\)[\s\S]*?\.setMimeType\(mimeType\)[\s\S]*?replaceQueue\(/,
  'Local audio/video must use the same service-owned Media3 player through the caller-granted content URI.');
assert.match(activity, /openIncomingLocalMedia\(getIntent\(\)\)[\s\S]*?private void openIncomingLocalMedia\([\s\S]*?Intent\.ACTION_VIEW[\s\S]*?Intent\.ACTION_SEND[\s\S]*?FLAG_GRANT_READ_URI_PERMISSION[\s\S]*?startForegroundService\(serviceIntent\)/,
  'The native player Activity must forward Android VIEW/SEND file intents to the shared Media3 service with read access.');
assert.match(manifest, /android:name="\.NativeVideoPlayerActivity"\s+android:exported="true"[\s\S]*?android\.intent\.action\.VIEW[\s\S]*?android\.intent\.category\.DEFAULT[\s\S]*?android:scheme="content" android:mimeType="video\/\*"[\s\S]*?android:scheme="content" android:mimeType="audio\/\*"/,
  'The native player must be offered by Android as an app for local audio and video files.');

console.log('Native Android video pipeline, local media and rotation lifecycle contract passed.');
