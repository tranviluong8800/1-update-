import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const voice = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongVoiceInteractionService.java',
  'utf8',
);
const launchStart = voice.indexOf('public static void launchAssistantUi(');
const launchEnd = voice.indexOf('\n    }\n}', launchStart);
assert.ok(launchStart >= 0 && launchEnd > launchStart, 'VoiceInteraction lockscreen launcher must exist.');
const launch = voice.slice(launchStart, launchEnd);
const loadConfig = launch.indexOf('AiForegroundService.loadConfig(context)');
const masterGate = launch.indexOf('if (!AiForegroundService.assistantMasterEnabled)');
const keyguardLookup = launch.indexOf('getSystemService(Context.KEYGUARD_SERVICE)');
const lockGate = launch.indexOf('if (locked && !AiForegroundService.lockScreenAssistantEnabled)');
const micStart = launch.indexOf('AiForegroundService.startMicForegroundFromVoiceInteraction(\n            context, cleanRem');
assert.ok(loadConfig >= 0 && masterGate > loadConfig,
  'Cold-start lockscreen invocation must load saved assistant switches before checking master state.');
assert.ok(keyguardLookup > masterGate && lockGate > keyguardLookup,
  'Persisted lockscreen permission must be checked after reading current keyguard state.');
assert.ok(micStart > lockGate,
  'The native mic foreground service must not start before the persisted lockscreen permission gate.');
assert.ok(launch.includes('AiForegroundService.startMicForegroundFromVoiceInteraction(\n            context, cleanRem'),
  'Explicit voice invocation must route through the foreground service that owns the single floating assistant session.');
assert.ok(voice.includes('onLaunchVoiceAssistFromKeyguard()'),
  'The Android system lockscreen assistant entry point must remain registered in code.');
console.log('Native VoiceInteraction cold-start keyguard config: 7 assertions passed.');

const session = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongVoiceInteractionSession.java',
  'utf8',
);
const sessionShowStart = session.indexOf('public void onShow(Bundle args, int showFlags)');
const sessionShowEnd = session.indexOf('\n    }\n\n    @Override', sessionShowStart);
assert.ok(sessionShowStart >= 0 && sessionShowEnd > sessionShowStart,
  'VoiceInteractionSession onShow handler must exist.');
const sessionShow = session.slice(sessionShowStart, sessionShowEnd);
const sessionLoad = sessionShow.indexOf('AiForegroundService.loadConfig(ctx)');
const sessionMasterGate = sessionShow.indexOf('if (!AiForegroundService.assistantMasterEnabled)');
const sessionKeyguard = sessionShow.indexOf('getSystemService(Context.KEYGUARD_SERVICE)');
const sessionLockGate = sessionShow.indexOf('if (locked && !AiForegroundService.lockScreenAssistantEnabled)');
const sessionMicStart = sessionShow.indexOf('AiForegroundService.startMicForegroundFromVoiceInteraction(\n            ctx, prefilledQuery');
assert.ok(sessionLoad >= 0 && sessionMasterGate > sessionLoad,
  'Cold VoiceInteractionSession must load saved assistant switches before checking the master switch.');
assert.ok(sessionKeyguard > sessionMasterGate && sessionLockGate > sessionKeyguard,
  'VoiceInteractionSession must evaluate the persisted lock-screen switch after loading config and checking keyguard.');
assert.ok(sessionMicStart > sessionLockGate,
  'VoiceInteractionSession must not start microphone capture before lock-screen permission is validated.');
console.log('VoiceInteractionSession cold-start keyguard regression: 4 assertions passed.');

const signedWake = sessionShow.indexOf('MainActivity.authorizeInternalWakeIntent(wakeIntent)');
const voiceActivityLaunch = sessionShow.indexOf('startVoiceActivity(wakeIntent)');
assert.ok(signedWake >= 0 && voiceActivityLaunch > signedWake,
  'The VoiceInteractionSession must sign its internal lock-screen wake Intent before launching MainActivity.');


const fgs = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java',
  'utf8',
);
const queuedStart = fgs.indexOf('public static boolean startMicForegroundFromVoiceInteraction(\n        Context context, String remainder');
const onStartCommand = fgs.indexOf('public int onStartCommand');
const foregroundPromotion = fgs.indexOf(
  'ensureForegroundStartedSafely(fromBoot, action, systemStickyRestart);',
  onStartCommand,
);
const foregroundFailureGate = fgs.indexOf('if (!foregroundStarted)', foregroundPromotion);
const foregroundFailureReturn = fgs.indexOf('return START_NOT_STICKY;', foregroundFailureGate);
const queuedBubble = fgs.indexOf('FloatingBubbleService.startWakeSession(', foregroundFailureReturn);
assert.ok(queuedStart >= 0, 'VoiceInteraction must pass bubble launch data through the existing microphone FGS.');
assert.ok(
  foregroundPromotion >= onStartCommand
    && foregroundFailureGate > foregroundPromotion
    && foregroundFailureReturn > foregroundFailureGate
    && queuedBubble > foregroundFailureReturn,
  'The bubble service must start only after AiForegroundService promotion succeeds and its failure path has returned.',
);
assert.ok(sessionShow.indexOf('AiForegroundService.startMicForegroundFromVoiceInteraction(\n            ctx, prefilledQuery') >= 0,
  'VoiceInteractionSession must queue the bubble through AiForegroundService, not start it directly.');
assert.ok(!sessionShow.includes('FloatingBubbleService.startWakeSession('),
  'VoiceInteractionSession must not race a background start of FloatingBubbleService.');
assert.ok(launch.includes('AiForegroundService.startMicForegroundFromVoiceInteraction(\n            context, cleanRem'),
  'The legacy keyguard entry point must use the same foreground-service handoff.');
assert.ok(!launch.includes('FloatingBubbleService.startWakeSession('),
  'The legacy keyguard entry point must not start the bubble service before microphone FGS promotion.');
console.log('VoiceInteraction foreground-service bubble handoff: 6 assertions passed.');


import { createDirectVideoTrack } from '../src/services/mediaSearchService';

const mp4Track = createDirectVideoTrack('https://cdn.example.com/video/test.mp4?token=abc');
assert.ok(mp4Track && mp4Track.directPlaybackUrl?.includes('test.mp4?token=abc'));
assert.equal(mp4Track?.mediaMimeType, 'video/mp4');
const hlsTrack = createDirectVideoTrack('https://cdn.example.com/live/master.m3u8');
assert.equal(hlsTrack?.mediaMimeType, 'application/x-mpegURL');
const dashTrack = createDirectVideoTrack('https://cdn.example.com/vod/manifest.mpd');
assert.equal(dashTrack?.mediaMimeType, 'application/dash+xml');
assert.equal(createDirectVideoTrack('https://www.youtube.com/watch?v=abcdefghijk'), null);
assert.equal(createDirectVideoTrack('javascript:alert(1)'), null);
assert.equal(createDirectVideoTrack('https://user:pass@cdn.example.com/video.mp4'), null);
console.log('Native Media3 direct stream routing: 6 assertions passed.');

const videoEngine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const directNativeCommandStart = videoEngine.indexOf('if (directNativeVideoRef.current) {', videoEngine.indexOf('subscribeMediaPlayerCommands((command)'));
const directNativeCommandEnd = videoEngine.indexOf('\n    if (command.type === \'play\' || command.type === \'pause\') {', directNativeCommandStart);
assert.ok(directNativeCommandStart >= 0 && directNativeCommandEnd > directNativeCommandStart,
  'Direct Media3 playback must have its own command-routing branch before the iframe-only handler.');
const directNativeCommandBlock = videoEngine.slice(directNativeCommandStart, directNativeCommandEnd);
assert.ok(directNativeCommandBlock.includes('nativeControlVideoPlayback(command.type'),
  'React play/pause controls must reach the shared Media3 session for direct video.');
assert.ok(directNativeCommandBlock.includes("nativeControlVideoPlayback('seek'") &&
  directNativeCommandBlock.includes('positionMs: Math.max(0, Math.round(command.seconds * 1000))'),
  'React seek controls must reach the shared Media3 session for direct video.');
assert.ok(directNativeCommandBlock.includes('audioTaskManager.notifyMediaPlaybackState'),
  'React play/pause controls must keep audio interruption state synchronized with Media3.');
console.log('React-to-Media3 direct video transport bridge: 4 assertions passed.');

assert.ok(fgs.includes('if (micFgsActive) {') &&
  fgs.includes('FloatingBubbleService.postWakeTapNotification('),
  'The lock-screen bubble must not start a second mic owner when Android denied the microphone foreground-service type.');


const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const assistantMediaStart = assistant.indexOf('const runAssistantMediaRequest = async (');
const assistantMediaEnd = assistant.indexOf('\n  const speakAndGlow =', assistantMediaStart);
assert.ok(assistantMediaStart >= 0 && assistantMediaEnd > assistantMediaStart,
  'Assistant must keep one shared media request path for voice and AI media actions.');
const assistantMedia = assistant.slice(assistantMediaStart, assistantMediaEnd);
assert.ok(assistantMedia.includes("playOrSearchMedia(query, 'movie'"),
  'Assistant movie requests must use the shared verified video search/playback pipeline.');
assert.ok(assistantMedia.includes("playOrSearchMedia(query, 'music'"),
  'Assistant music requests must use the shared media search/playback pipeline.');
assert.ok(!assistantMedia.includes('youtube.com/results?search_query='),
  'Assistant requests must not stop at a YouTube search page.');
assert.ok(assistantMedia.includes("kind === 'movie'")
  && assistantMedia.includes("onOpenDedicatedMediaPlayer('oneplay')")
  && !assistantMedia.includes("onNavigateTab('web'")
  && !assistantMedia.includes('onSetWebMediaPlayerVisible(true)')
  && assistantMedia.includes('target: \'standalone-oneplay-inline\', fullscreen: false'),
  'Assistant movie requests must open independent inline OnePlay without selecting Web or entering fullscreen.');

const mediaStore = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const playSearchStart = mediaStore.indexOf('export async function playOrSearchMedia(');
const playSearchEnd = mediaStore.indexOf('\nexport ', playSearchStart + 10);
const playSearch = mediaStore.slice(playSearchStart, playSearchEnd > playSearchStart ? playSearchEnd : undefined);
assert.ok(playSearch.includes('playVideoTrackList(result.playableItems, 0)'),
  'Assistant video requests with playable results must enter the app video track queue.');
assert.ok(playSearch.includes('playMusicTrackList(result.playableItems, 0'),
  'Assistant music requests with playable results must enter the app music track queue.');

const musicEngine = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');
assert.ok(musicEngine.includes('if (isNativeAndroid() && track.fullTrackAudioUrl)') &&
  musicEngine.includes('nativeStartMusicPlayback({'),
  'Android assistant music with a verified full audio stream must enter Native Media3.');
assert.ok(musicEngine.includes('Official YouTube IFrame remains the in-app source on Android and web') &&
  musicEngine.includes('YouTube IDs are never treated as audio URLs or sent to Media3') &&
  musicEngine.includes('nativeSetWebViewMediaPlaybackActive(true)') &&
  musicEngine.includes('nativeIsAppInForeground()'),
  'YouTube-only Android music must remain inside the app while using the native background media lease and lifecycle recovery.');

const assistantVideoEngine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
assert.ok(assistantVideoEngine.includes('if (isNativeAndroid() && track.directPlaybackUrl)') &&
  assistantVideoEngine.includes('nativeOpenVideoPlayer({'),
  'Android assistant video with a verified direct stream must enter Native Media3.');
assert.ok(assistantVideoEngine.includes('if (!track.youtubeVideoId)') &&
  assistantVideoEngine.includes('loadYouTubeIframeApi()'),
  'YouTube-only video must use the official IFrame fallback and not claim Native Media3 playback.');

const nativeMedia = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeVideoPlaybackService.java', 'utf8');
const nativeMusicMedia = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');
assert.ok(nativeMedia.includes('ACTION_START_VIDEO') && nativeMedia.includes('startDirectVideo(intent)')
  && nativeMedia.includes('vl_native_video_state'),
  'Direct video must be accepted and persisted by its dedicated Native Media3 service.');
assert.ok(nativeMusicMedia.includes('startMusicQueue(intent)') &&
  nativeMusicMedia.includes('replaceQueue(accepted, mediaItems, queueIndex, "music", true, requestedPositionMs)')
  && !nativeMusicMedia.includes('ACTION_START_VIDEO'),
  'Authorized full music tracks must be started by the independent music-only Media3 service and restore their saved position.');
console.log('Assistant music/video to Media3 routing: 8 assertions passed.');
