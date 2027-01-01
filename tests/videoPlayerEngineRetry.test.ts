import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const engine = readFileSync(resolve(process.cwd(), 'src/components/useVideoPlayerEngine.ts'), 'utf8');
const tabWeb = readFileSync(resolve(process.cwd(), 'src/components/TabWeb.tsx'), 'utf8');
const store = readFileSync(resolve(process.cwd(), 'src/services/mediaPlayerStore.ts'), 'utf8');
const loader = readFileSync(resolve(process.cwd(), 'src/components/LiquidMediaPlayer.tsx'), 'utf8');
assert.match(store, /engineGeneration: state\.video\.engineGeneration \+ 1/,
  'Every explicit video play request must advance the engine generation, including a repeated identical video ID.');
assert.match(store, /engineGeneration: number/,
  'Video channel state must expose an engine generation independent of the YouTube video ID.');


assert.match(loader, /if \(!api && ytApiPromise === pending\) ytApiPromise = null/,
  'A transient YouTube API timeout or script failure must clear the rejected cache so a later play request can retry.');
assert.match(engine, /playerReadyTimer = window\.setTimeout[\s\S]*?YouTube không phản hồi khi khởi tạo video[\s\S]*?15000/,
  'A YouTube iframe that never emits onReady must leave the infinite spinner and expose a retryable error.');
assert.match(engine, /if \(playerReadyTimer !== null\) \{ window\.clearTimeout\(playerReadyTimer\)/,
  'The player-ready watchdog must be cancelled when the player becomes ready or is torn down.');

assert.match(engine, /const \[retryVersion, setRetryVersion\] = useState\(0\)/,
  'Video engine must hold a retry generation');
assert.match(engine, /\[enabled, singleWebViewYouTube, playerState\.video\.engineGeneration, retryVersion\]/,
  'Suspension state, explicit playback generation or retry generation must remount the engine.');
assert.match(engine, /playerState\.activeChannel !== 'video' && !playerRef\.current && !directNativeVideoRef\.current/,
  'An inactive retained video must not mount and autoplay until the user taps its resume card.');
assert.match(engine, /command\.type === 'play' && getMediaPlayerState\(\)\.activeChannel === 'video'[\s\S]*?setRetryVersion\(\(version\) => version \+ 1\)/,
  'A resume command must mount the player on demand when TabWeb has not mounted it yet.');
assert.doesNotMatch(engine, /\[enabled, singleWebViewYouTube, playerState\.video\.currentTrack\?\.id,/,
  'An in-place queue track switch must not remount the active fullscreen player.');
assert.match(engine, /if \(!enabled\) \{[\s\S]*?stopEngine\(\);\s*return;/,
  'Disabling the video engine must release the iframe while preserving the mounted TabWeb owner');
const watchdogStart = engine.indexOf('// A buffering/ready iframe that never reaches PLAYING must not spin forever.');
const watchdogEnd = engine.indexOf('}, [', watchdogStart);
const watchdog = engine.slice(watchdogStart, watchdogEnd);
assert.ok(watchdog.includes('releaseVideoWebViewMediaLease()')
  && watchdog.includes('playback_watchdog_timeout')
  && watchdog.includes('playerStateCode')
  && watchdog.includes('current.currentIndex < current.queue.length - 1')
  && watchdog.includes('nextVideoTrack()')
  && watchdog.includes('playback_watchdog_skip'),
  'A failed 18-second YouTube startup must try the next queued candidate, then release the Android WebView media lease and log the actual player state.');
assert.match(engine, /const retryCurrentVideo = \(\) => \{[\s\S]*?isLoading: true,[\s\S]*?errorMessage: null,[\s\S]*?setRetryVersion\(\(version\) => version \+ 1\)/,
  'Retry action must reset failure telemetry and remount the player');
assert.match(engine, /forcePlayOnRetryRef\.current = true/,
  'A deliberate retry must restore playback intent after player teardown');
assert.match(engine, /resumeSnapshot\?\.wasPlaying \|\| forcePlayAfterRetry/,
  'Retry must seek to the previous position and resume instead of remaining paused');
assert.match(engine, /stopEngine, applyVolume, retryCurrentVideo/,
  'The player hook must expose the retry action');

assert.match(tabWeb, /retryCurrentVideo: retryVideoYtEngine/,
  'TabWeb must receive the current video retry action');
assert.match(tabWeb, /aria-label="Thử tải lại trình phát video"/,
  'A retry control must be available when the current video reports an error');
assert.match(tabWeb, /onClick=\{\(event\) => \{\s*event\.stopPropagation\(\);\s*retryVideoYtEngine\(\);\s*\}\}/,
  'The retry control must remount the current video without bubbling to popup gestures');

// Background playback must use Android's Activity lifecycle as the source of truth.
// document.hidden alone can arrive after Chromium has already emitted PAUSED.
const bridge = readFileSync(resolve(process.cwd(), 'src/utils/capacitorBridge.ts'), 'utf8');
const nativeBridge = readFileSync(resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java'), 'utf8');
const mainActivity = readFileSync(resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/MainActivity.java'), 'utf8');
assert.match(nativeBridge, /getAppLifecycleState\(PluginCall call\)[\s\S]*?appInForeground/,
  'The native bridge must expose the current Android Activity foreground state.');
assert.match(bridge, /nativeIsAppInForeground\(\)[\s\S]*?getAppLifecycleState/,
  'The TypeScript bridge must read the native Activity lifecycle state.');
assert.match(mainActivity, /setAppInForeground\(false\);[\s\S]*?ViLuongBridgePlugin\.onHostActivityPause\(\);[\s\S]*?super\.onPause\(\);[\s\S]*?EmbeddedBrowserManager\.getInstance\(\)\.onActivityPause/,
  'MainActivity must mark the native YouTube WebView backgrounded before Chromium emits PAUSED, then hand off the embedded browser after super.onPause().');
assert.match(mainActivity, /isMainWebViewMediaPlaybackActive\(\)[\s\S]*?appWebView\.onResume\(\)/,
  'MainActivity may keep the main Capacitor WebView resumed only while its own YouTube media session is active.');
assert.match(mainActivity, /EmbeddedBrowserManager\.getInstance\(\)\.onActivityPause\(isInPictureInPictureMode\(\)\)/,
  'EmbeddedBrowserManager must retain its separate WebView lifecycle handoff.');
const browserManager = readFileSync(resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java'), 'utf8');
assert.match(browserManager, /public void onActivityPause\(boolean preserveMediaForPictureInPicture\)[\s\S]*?if \(Looper\.myLooper\(\) == Looper\.getMainLooper\(\)\)\s*\{\s*pauseTask\.run\(\);/,
  'EmbeddedBrowserManager must apply the WebView pause decision synchronously on the Activity main thread to avoid lifecycle races.');
assert.match(browserManager, /browserMediaBackgroundEnabled[\s\S]*?WebViewMediaKeepAliveService\.isOwnerActive\("embedded-browser"\)/,
  'The browser keep-alive guard must remain the condition for preserving Chromium media.');
assert.match(mainActivity, /onResume\(\)[\s\S]*?activityResumed = true;[\s\S]*?setAppInForeground\(true\)/,
  'MainActivity must publish foregrounding immediately on resume to avoid stale background state.');
assert.match(engine, /nativeIsAppInForeground\(\)\.then\(\(nativeAppInForeground\) =>[\s\S]*?document\.hidden \|\| nativeAppInForeground === false/,
  'A YouTube PAUSED event must consult native Activity state instead of trusting document.hidden timing.');
assert.match(engine, /if \(document\.hidden \|\| confirmedForeground === false\)\s*\{\s*resumeAfterLifecyclePause\(\);/,
  'A native-confirmed screen-off/Home transition must enter the background resume path.');
assert.match(engine, /const resumeAfterLifecyclePause = \(\) => \{[\s\S]*?event\.target\.playVideo\(\)/,
  'The same YouTube iframe must resume after a native-confirmed screen-off/Home pause.');
assert.match(engine, /lifecycleResumeGenerationRef\.current !== pauseGeneration[\s\S]*?event\.target\.playVideo\(\)/,
  'A stale background resume must not override a newer user playback command.');

console.log('Current-video player retry + native background lifecycle regression: 12 assertions passed.');

const embedSkipStart = engine.indexOf("if (command.type === 'loadTrack') {");
const embedSkipEnd = engine.indexOf("if (command.type === 'play' || command.type === 'pause')", embedSkipStart);
const embedSkipHandler = engine.slice(embedSkipStart, embedSkipEnd);
assert.ok(embedSkipStart >= 0
  && embedSkipHandler.includes('embedAutoSkipPendingRef.current = false')
  && engine.includes('failedEmbedVideoIdsRef.current.add(currentVideoId)')
  && engine.includes('current.currentIndex < current.queue.length - 1'),
  'Every queue switch must re-arm one auto-skip attempt while preserving failed IDs and preventing wraparound.');
