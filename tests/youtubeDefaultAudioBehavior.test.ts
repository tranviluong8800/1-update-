import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const player = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const mediaSearch = readFileSync('src/services/mediaSearchService.ts', 'utf8');

assert.ok(browser.includes('settings.setMediaPlaybackRequiresUserGesture(!youtubeMediaPage)'),
  'YouTube pages may start media without an extra browser gesture; other sites retain the previous restriction.');
assert.ok(browser.includes('private static boolean isYouTubeMediaUrl(String rawUrl)'),
  'Only YouTube and youtu.be pages receive the default-audio behavior.');
assert.ok(browser.includes('applyYouTubeDefaultAudio(view)'),
  'Every YouTube browser navigation applies the startup unmute behavior.');
assert.ok(browser.includes('private void applyYouTubeDefaultAudio(WebView view)'),
  'The browser has a dedicated YouTube startup-audio correction.');
assert.ok(browser.includes("p.unMute()") && browser.includes("p.setVolume(100)"),
  'YouTube player-level mute is cleared when the player exposes its native API.');
assert.ok(browser.includes("v.addEventListener(name,function()"),
  'Late muted-autoplay changes are corrected on video startup and volume events.');
assert.ok(browser.includes('var vlUntil=Date.now()+12000'),
  "Unmute enforcement is limited to startup so the user's later mute action remains available.");
assert.ok(browser.includes('new MutationObserver(function(){')
  && browser.includes('vlObserver.observe(document.documentElement,{childList:true,subtree:true})')
  && browser.includes('vlLastMutationAt=now;vlUnmute();'),
  'Dynamically inserted YouTube video elements receive the throttled startup audio correction.');
const mainActivity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
assert.ok(mainActivity.includes('setVolumeControlStream(AudioManager.STREAM_MUSIC)'),
  'YouTube playback follows the phone current media-volume stream, not a forced app-wide volume setting.');
assert.ok(assistant.includes('await runAssistantMediaRequest(')
  && assistant.includes('localIntent.songTitle')
  && assistant.includes('localIntent.openInYouTubeApp'),
  'Voice music intent recognition and explicit YouTube-app routing remain intact.');
assert.ok(assistant.includes("playOrSearchMedia(query, 'music'"),
  'Voice music continues through the existing media search/playback pipeline.');
assert.ok(!player.includes('showVisibleYouTubePlayer') && !player.includes('fixed right-3 z-[90]'),
  'Android music must not create a floating YouTube mini-player window.');
assert.ok(player.includes('ref={ytHostRef}'),
  'The existing non-Android web player host remains available without a floating Android overlay.');
assert.ok(mediaSearch.includes('YouTube IDs are page/video references, not direct audio streams.')
  && !mediaSearch.includes('YouTube · Phát nhúng trong ứng dụng'),
  'Android music search must not promote YouTube IFrame IDs as in-app playable audio.');
assert.ok(player.includes('Official YouTube IFrame remains the in-app source on Android and web')
  && player.includes('YouTube IDs are never treated as audio URLs or sent to Media3')
  && player.includes('nativeSetWebViewMediaPlaybackActive(true)')
  && player.includes('resumeAfterLifecyclePause()'),
  'YouTube-only Android music must use its in-app IFrame and recover background lifecycle pauses without faking a direct audio URL.');
assert.ok(engine.includes('nativeStartYouTubePlayer('),
  'The existing native YouTube video engine remains in place.');
console.log('YouTube default audio and assistant media routing: 16 assertions passed.');
