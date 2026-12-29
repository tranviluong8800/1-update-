import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const player = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

assert.ok(browser.includes('settings.setMediaPlaybackRequiresUserGesture(!youtubeMediaPage)'),
  'YouTube pages may start media without an extra browser gesture; other sites retain the previous restriction.');
assert.ok(browser.includes('private static boolean isYouTubeMediaUrl(String rawUrl)'),
  'Only YouTube and youtu.be pages receive the default-audio behavior.');
assert.ok(browser.includes("v.muted=false;v.volume=1;"),
  'YouTube HTML video starts unmuted at full page gain so Android STREAM_MUSIC controls actual loudness.');
assert.ok(browser.includes("v.dataset.vlAudioInitialized==='1'"),
  'Each video is initialized once so a later user mute is not continuously overridden.');
assert.ok(browser.includes('new MutationObserver'),
  'Dynamically inserted YouTube video elements receive the same initial audio setup.');
assert.ok(assistant.includes("runAssistantMediaRequest('music', localIntent.songTitle"),
  'Voice music intent recognition remains intact.');
assert.ok(assistant.includes("playOrSearchMedia(query, 'music'"),
  'Voice music continues through the existing media search/playback pipeline.');
assert.ok(player.includes('showVisibleYouTubePlayer') && player.includes('ref={ytHostRef}'),
  'The existing music MediaSession player has a real YouTube iframe host to load the selected track.');
assert.ok(engine.includes('nativeStartYouTubePlayer('),
  'The existing native YouTube video engine remains in place.');
console.log('YouTube default audio and assistant media routing: 9 assertions passed.');
