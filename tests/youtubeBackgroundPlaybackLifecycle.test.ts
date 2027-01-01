import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const bridge = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
), 'utf8');
const mainActivity = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/MainActivity.java',
), 'utf8');

const source = readFileSync(resolve(
  process.cwd(),
  'src/components/useVideoPlayerEngine.ts',
), 'utf8');
const nativeYouTubeManager = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/NativeYouTubePlayerManager.java',
), 'utf8');
const musicSource = readFileSync(resolve(
  process.cwd(),
  'src/components/LiquidMediaPlayer.tsx',
), 'utf8');

assert.ok(source.includes('const pauseRequestedByUserRef = useRef(false);'),
  'The player must distinguish explicit user pause from Android lifecycle pause');

const pauseStart = source.indexOf('else if (event.data === 2) {');
const pauseEnd = source.indexOf('} else if (event.data === 0)', pauseStart);
assert.ok(pauseStart >= 0 && pauseEnd > pauseStart,
  'YouTube pause-state handler must remain present');
const pauseHandler = source.slice(pauseStart, pauseEnd);

assert.ok(pauseHandler.includes('document.hidden || nativeAppInForeground === false')
  && pauseHandler.includes('nativeIsAppInForeground()'),
  'Lifecycle pause detection must use native Activity state as well as document visibility, because visibilitychange can arrive late');
assert.ok(pauseHandler.includes('&& !userPaused && !commandPaused && !interrupted')
  && pauseHandler.includes('const commandPaused = pauseRequestedByCommandRef.current;'),
  'Programmatic pause commands such as shell handoff and sleep timer must not be mistaken for Android lifecycle pauses');
assert.ok(source.includes('pauseRequestedByCommandRef.current = true;')
  && source.includes('pauseRequestedByCommandRef.current = false;'),
  'Explicit command intent must be tracked independently from user pause and AudioFocus interruption intent');
assert.ok(source.includes('if (command.type === \'loadTrack\') {\n      lifecycleResumeGenerationRef.current += 1;'),
  'Loading a new track must invalidate pending resume callbacks from the previous track');

assert.ok(pauseHandler.includes('!userPaused && !commandPaused && !interrupted'),
  'An explicit user pause, programmatic pause or audio interruption must never be auto-resumed');
assert.ok(pauseHandler.includes('nativeSetWebViewMediaPlaybackActive(true)'),
  'A transient background pause must retain the WebView media foreground service');
assert.ok(pauseHandler.includes('event.target.playVideo()'),
  'The existing YouTube player must be resumed after the Android background transition');
assert.ok(pauseHandler.includes('return;'),
  'A lifecycle pause must not publish a false stopped state to the player UI');
assert.match(pauseHandler,
  /if \(backgroundLifecyclePause\)\s*\{\s*resumeAfterLifecyclePause\(\);\s*return;\s*\}[\s\S]*?window\.setTimeout\([\s\S]*?nativeIsAppInForeground\(\)[\s\S]*?\}, 450\)/,
  'A PAUSED event that arrives before Activity.onPause must be rechecked after the lifecycle transition instead of being committed immediately');
assert.ok(source.includes('const lifecycleResumeGenerationRef = useRef(0);'),
  'Delayed lifecycle recovery must carry a generation token');
assert.ok(source.includes('engineGeneration: number;')
  && source.includes('storedSnapshot.engineGeneration !== playerState.video.engineGeneration'),
  'A new video request must discard the previous same-video paused snapshot so Assistant auto-play is not suppressed');
assert.ok(source.includes('observedEngineGenerationRef.current !== playerState.video.engineGeneration')
  && source.includes('pendingPlaybackCommandRef.current = null;'),
  'A fresh engine generation must clear stale pending Pause commands from an earlier session');
const autoplayLeaseStart = source.indexOf('const leaseReady = await nativeSetWebViewMediaPlaybackActive(true)');
const iframeApiLoad = source.indexOf('const YT = await loadYouTubeIframeApi()', autoplayLeaseStart);
const iframeNavigation = source.indexOf('mountEl.src = playerUrl.toString()', autoplayLeaseStart);
assert.ok(autoplayLeaseStart >= 0 && iframeApiLoad > autoplayLeaseStart && iframeNavigation > autoplayLeaseStart,
  'The native WebView media-policy lease must be applied before loading the YouTube API and navigating the iframe.');
assert.ok(source.includes('nativePlaybackLeaseActive')
  && source.includes('if (nativePlaybackLeaseActive) {\n                      startPlayback();\n                      schedulePlaybackRetries();'),
  'After IFrame readiness, the first Play and bounded retries must use the pre-acquired native playback lease.');
assert.match(source,
  /const currentTimeSec = Math\.floor\(rawPosition\);[\s\S]*?\}, 1000\)/,
  'The progress UI must publish stable whole-second positions at a one-second cadence instead of frequent fractional updates');
assert.ok(pauseHandler.includes('lifecycleResumeGenerationRef.current !== pauseGeneration'),
  'A delayed background resume must be cancelled when a newer player state or user command supersedes it');
assert.ok(source.includes('lifecycleResumeGenerationRef.current += 1;'),
  'Explicit Play, Pause, Stop and engine teardown must invalidate stale background recovery callbacks');

assert.ok(pauseHandler.includes('getPlayerState() !== 1'),
  'Background recovery must avoid sending a duplicate play command when the YouTube iframe has already resumed');

assert.ok(source.includes("if (command.type === 'play') {\n        const playGeneration = ++lifecycleResumeGenerationRef.current;\n        const player = playerRef.current;\n        pauseRequestedByUserRef.current = false;\n        pauseRequestedByInterruptRef.current = false;\n        pauseRequestedByCommandRef.current = false;"),
  'A new user Play command must invalidate stale lifecycle resumes and clear previous pause intent before calling the YouTube iframe');

const pauseCommandStart = source.indexOf("pauseRequestedByUserRef.current = Boolean(command.byUser)");
const pauseCommandEnd = source.indexOf("\n      }", pauseCommandStart);
const pauseCommand = source.slice(pauseCommandStart, pauseCommandEnd);
assert.ok(pauseCommand.includes('releaseVideoWebViewMediaLease()')
  && pauseCommand.includes('nativeUpdateMediaSession({')
  && pauseCommand.includes('playing: false'),
  'An explicit pause must update the native service and MediaSession even if YouTube does not emit a second PAUSED event');

assert.ok(source.includes('pauseRequestedByUserRef.current = Boolean(command.byUser)'),
  'Explicit user pause intent must be recorded before calling the YouTube iframe');

const keepAliveMethodStart = bridge.indexOf('public void setWebViewMediaPlaybackActive(PluginCall call)');
const keepAliveMethodEnd = bridge.indexOf('\n    @PluginMethod', keepAliveMethodStart + 10);
const keepAliveMethod = bridge.slice(keepAliveMethodStart, keepAliveMethodEnd > keepAliveMethodStart ? keepAliveMethodEnd : undefined);
assert.ok(keepAliveMethod.includes('mainWebViewMediaPlaybackActive = playing'),
  'Native bridge must publish the main-WebView playback intent synchronously before starting the foreground service');

const activityPauseStart = mainActivity.indexOf('public void onPause()');
const activityPauseEnd = mainActivity.indexOf('\n    /**', activityPauseStart);
const activityPause = mainActivity.slice(activityPauseStart, activityPauseEnd > activityPauseStart ? activityPauseEnd : undefined);
assert.match(activityPause,
  /super\.onPause\(\);[\s\S]*?ViLuongBridgePlugin\.isMainWebViewMediaPlaybackActive\(\)[\s\S]*?getBridge\(\)[\s\S]*?getWebView\(\)[\s\S]*?appWebView\.onResume\(\)/,
  'MainActivity must resume the actual Capacitor WebView after super.onPause when TabWeb YouTube is active');

assert.ok(mainActivity.includes('ViLuongBridgePlugin.isMainWebViewMediaPlaybackActive()'),
  'The Activity pause branch must use the native main-WebView playback ownership flag');

const preflightStart = source.indexOf("const leaseReady = await nativeSetWebViewMediaPlaybackActive(true)");
const preflightIframeApiLoad = source.indexOf("const YT = await loadYouTubeIframeApi()", preflightStart);
const iframeFirstNavigation = source.indexOf("mountEl.src = playerUrl.toString()", preflightStart);
assert.ok(preflightStart >= 0 && preflightIframeApiLoad > preflightStart && iframeFirstNavigation > preflightStart,
  'Android must open its native media-playback lease before loading the YouTube IFrame or its first navigation.');
assert.ok(source.includes('nativePlaybackLeaseActive')
  && source.includes('if (nativePlaybackLeaseActive) {\n                      startPlayback();\n                      schedulePlaybackRetries();'),
  'The initial Play and bounded retries must use the lease confirmed before iframe creation.');
const userPlayStart = source.indexOf("if (command.type === 'play') {\n        const playGeneration = ++lifecycleResumeGenerationRef.current;");
const userPlayEnd = source.indexOf("} else playWhenReady();", userPlayStart);
const userPlay = source.slice(userPlayStart, userPlayEnd);
assert.ok(userPlayStart >= 0
  && userPlay.includes('nativeSetWebViewMediaPlaybackActive(true)')
  && userPlay.indexOf('nativeSetWebViewMediaPlaybackActive(true)') < userPlay.indexOf('playWhenReady();'),
  'An explicit Play command must wait for the native keep-alive result before invoking the iframe play callback');
const interruptResumeStart = source.lastIndexOf("resumeFromInterrupt: () => {");
const interruptResumeEnd = source.indexOf("applyEffectiveVolume: applyVolume", interruptResumeStart);
const interruptResume = source.slice(interruptResumeStart, interruptResumeEnd);
assert.ok(interruptResumeStart >= 0
  && interruptResume.includes('nativeSetWebViewMediaPlaybackActive(true)')
  && interruptResume.indexOf('nativeSetWebViewMediaPlaybackActive(true)') < interruptResume.indexOf('if (ready) resume();'),
  'The iframe controller must wait for native keep-alive before resuming after an Assistant/AudioFocus interruption');

assert.ok(keepAliveMethod.includes('applyMainWebViewMediaGesturePolicy(playing, gesturePolicyApplied ->')
  && keepAliveMethod.includes('if (playing && !gesturePolicyApplied)')
  && keepAliveMethod.includes('call.resolve(result)'),
  'The native bridge must resolve only after the main WebView gesture policy has been applied and the keep-alive service request has been accepted');
assert.match(bridge,
  /private void applyMainWebViewMediaGesturePolicy\([\s\S]*?boolean allowBackgroundResume,[\s\S]*?setMediaPlaybackRequiresUserGesture\(!allowBackgroundResume\)[\s\S]*?onApplied\.accept\(applied\)/,
  'The native bridge must toggle the actual Capacitor WebView gesture gate and notify JavaScript only after the UI-thread update completes');
assert.match(activityPause,
  /applyMainWebViewMediaGesturePolicy\(true\);[\s\S]*?appWebView\.onResume\(\)/,
  'MainActivity must reassert the gesture policy before resuming Chromium during an active user-started media session');
assert.match(mainActivity,
  /applyMainWebViewMediaGesturePolicy\([\s\S]*?isMainWebViewMediaPlaybackActive\(\)/,
  'On Activity resume, the main WebView gesture policy must be restored from the active-session flag');
assert.ok(bridge.includes('applyMainWebViewMediaGesturePolicy(playing, gesturePolicyApplied ->')
  && bridge.includes('setMediaPlaybackRequiresUserGesture(!allowBackgroundResume)'),
  'Play and Pause must both apply the correct WebView gesture gate before the native request resolves');

assert.match(mainActivity,
  /public void onResume\(\)[\s\S]*?setAppInForeground\(true\)[\s\S]*?applyMainWebViewMediaGesturePolicy\([\s\S]*?isMainWebViewMediaPlaybackActive\(\)/,
  'Returning to foreground must restore the main WebView gesture policy from the current user-started media session');
assert.match(bridge,
  /private void applyMainWebViewMediaGesturePolicy\([\s\S]*?boolean allowBackgroundResume,[\s\S]*?activity\.runOnUiThread\(apply\)/,
  'Main WebView media gesture policy updates must be applied on the Activity UI thread');

const nativeActivityPauseCall = activityPause.indexOf('ViLuongBridgePlugin.onHostActivityPause();');
assert.ok(nativeActivityPauseCall >= 0
  && nativeActivityPauseCall < activityPause.indexOf('super.onPause();'),
  'The dedicated native YouTube WebView must be marked backgrounded before Android delivers lifecycle PAUSED callbacks');

assert.ok(nativeYouTubeManager.includes('boolean buffering = "state".equals(event)')
  && nativeYouTubeManager.includes('if (playing || buffering)'),
  'A user-started YouTube session must retain its foreground lease while the iframe is buffering');

assert.ok(nativeYouTubeManager.includes('private int backgroundResumeGeneration = 0;')
  && nativeYouTubeManager.includes('scheduleBackgroundResume(owner, generation, 300L)')
  && nativeYouTubeManager.includes('scheduleBackgroundResume(owner, generation, 900L)')
  && nativeYouTubeManager.includes('scheduleBackgroundResume(owner, generation, 1800L)'),
  'The native YouTube iframe must receive bounded recovery attempts after Android backgrounds the Activity');

assert.match(nativeYouTubeManager,
  /if \(webView != owner \|\| !playbackActive \|\| !activityBackgrounded[\s\S]*?backgroundResumeGeneration != generation \|\| !pageReady\) return;/,
  'Background recovery must be restricted to the same active player session and ready WebView');

assert.ok(nativeYouTubeManager.includes("if(s===2){vlPlayer.playVideo();return 'resume-requested';}")
  && nativeYouTubeManager.includes('backgroundResumeGeneration++'),
  'Recovery may resume only a YouTube PAUSED state and must be invalidated by newer playback intent');

assert.ok(nativeYouTubeManager.includes('if (playbackActive) ensureKeepAliveService();')
  && nativeYouTubeManager.includes('activityBackgrounded = false;'),
  'Returning to foreground must preserve the existing active media lease and cancel background-only recovery');

const musicLeaseStart = musicSource.indexOf('const leaseReady = await nativeSetWebViewMediaPlaybackActive(true)');
const musicIframeLoad = musicSource.indexOf('const YT = await loadYouTubeIframeApi()', musicLeaseStart);
assert.ok(musicLeaseStart >= 0 && musicIframeLoad > musicLeaseStart,
  'Android YouTube music must acquire the main-WebView foreground media lease before creating its IFrame.');
const musicPauseStart = musicSource.indexOf('} else if (e.data === 2) {', musicIframeLoad);
const musicPauseEnd = musicSource.indexOf('} else if (e.data === 3) {', musicPauseStart);
assert.ok(musicPauseStart >= 0 && musicPauseEnd > musicPauseStart,
  'YouTube music must distinguish its pause event from buffering and track end.');
const musicPauseHandler = musicSource.slice(musicPauseStart, musicPauseEnd);
assert.ok(musicPauseHandler.includes('nativeIsAppInForeground()')
  && musicPauseHandler.includes('document.hidden')
  && musicPauseHandler.includes('resumeAfterLifecyclePause()'),
  'A transient Android background pause must recheck native Activity state and resume the same music IFrame.');
assert.ok(musicPauseHandler.includes('musicPauseRequestedByUserRef.current')
  && musicPauseHandler.includes('musicPauseRequestedByCommandRef.current')
  && musicPauseHandler.includes('musicPauseRequestedByInterruptRef.current'),
  'A real user/command pause or Assistant audio interruption must never be mistaken for a lifecycle pause.');
assert.ok(musicPauseHandler.includes('nativeSetWebViewMediaPlaybackActive(true)')
  && musicPauseHandler.includes('e.target.playVideo()'),
  'The keep-alive lease must be reacquired before resuming YouTube music in the same in-app IFrame.');
assert.ok(musicPauseHandler.includes('e.target.getPlayerState() === 1'),
  'A stale PAUSED callback must not overwrite a newer Play that already resumed the same IFrame.');
assert.ok(musicSource.includes('nativeMusicYoutubeLeaseRef.current = false')
  && musicSource.includes('nativeSetWebViewMediaPlaybackActive(false)')
  && musicSource.includes('nativeClearMediaSession()'),
  'The YouTube music lease and system media card must be released on stop, error or track end.');
assert.ok(musicSource.includes('videoOwnsMainWebViewLease')
  && musicSource.includes("activeMedia.activeChannel === 'video'")
  && musicSource.includes('!videoOwnsMainWebViewLease'),
  'Cleaning up a previous music iframe must not release the shared WebView lease after YouTube video takes ownership.');
assert.ok(musicSource.includes("musicPauseRequestedByCommandRef.current = true;")
  && musicSource.includes('musicPauseRequestedByUserRef.current = Boolean(cmd.byUser)'),
  'Explicit music Pause commands must be recorded before calling the YouTube IFrame.');

assert.match(source,
  /const releaseVideoWebViewMediaLease = \(\) => \{[\s\S]*?const musicOwnsWebViewLease = Boolean\(music\.currentTrack\?\.youtubeVideoId\)[\s\S]*?music\.isPlaying \|\| music\.isLoading[\s\S]*?if \(!musicOwnsWebViewLease\) void nativeSetWebViewMediaPlaybackActive\(false\)/,
  'Video pause/error/teardown must preserve the shared WebView lease while YouTube music is playing or loading.');
assert.match(musicSource,
  /const releaseMusicWebViewMediaLease = \(\) => \{[\s\S]*?const videoOwnsWebViewLease = Boolean\(video\.currentTrack\?\.youtubeVideoId\)[\s\S]*?video\.isPlaying \|\| video\.isLoading[\s\S]*?if \(!videoOwnsWebViewLease\) void nativeSetWebViewMediaPlaybackActive\(false\)/,
  'Music pause/error/teardown must preserve the shared WebView lease while YouTube video is playing or loading.');
assert.equal((source.match(/nativeSetWebViewMediaPlaybackActive\(false\)/g) || []).length, 1,
  'Video must release the shared WebView lease only through its ownership guard.');
assert.equal((musicSource.match(/nativeSetWebViewMediaPlaybackActive\(false\)/g) || []).length, 1,
  'Music must release the shared WebView lease only through its ownership guard.');

console.log('YouTube background playback lifecycle: expanded regression assertions passed.');
