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
assert.match(engine, /\[enabled, singleWebViewYouTube, playerState\.video\.engineGeneration, playerState\.activeChannel, retryVersion\]/,
  'Changing suspension state, explicit playback generation or retry generation must remount the engine without destroying it for an in-place queue track switch');
assert.doesNotMatch(engine, /\[enabled, singleWebViewYouTube, playerState\.video\.currentTrack\?\.id,/,
  'An in-place queue track switch must not remount the active fullscreen player.');
assert.match(engine, /if \(!enabled\) \{[\s\S]*?stopEngine\(\);\s*return;/,
  'Disabling the video engine must release the iframe while preserving the mounted TabWeb owner');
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

console.log('Current-video player retry control regression: 7 assertions passed.');
