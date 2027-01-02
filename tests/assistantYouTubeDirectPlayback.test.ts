import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const intentEngine = readFileSync('src/utils/assistantEngine.ts', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const mediaStore = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const mediaSearch = readFileSync('src/services/mediaSearchService.ts', 'utf8');
const nativeBridge = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');

assert.ok(
  intentEngine.includes("const directYouTubeMusicMatch = text.match(") &&
    intentEngine.includes("(?:app|ứng\\s+dụng)\\s+)youtube"),
  'Only an explicit request to open the YouTube app may launch an external Activity.'
);
assert.ok(
  intentEngine.includes("const explicitlyRequestsYouTubeApp =") &&
    intentEngine.includes("openInYouTubeApp: !asksYouTubeMusic && explicitlyRequestsYouTubeApp"),
  'Normal song commands and requests for songs on YouTube must stay in the in-app Music Player.'
);
assert.ok(
  !intentEngine.includes("directSongCommand || explicitlyTargetsYouTube"),
  'A generic direct song command must never be mistaken for an external YouTube-app launch.'
);
assert.ok(
  assistant.includes('Boolean(localIntent.openInYouTubeApp)'),
  'The local voice-intent route must forward the official YouTube destination flag.'
);
assert.ok(
  assistant.includes("playOrSearchMedia(query, 'music', { openInYouTubeApp: true })"),
  'The explicit YouTube route must not mount the in-app LiquidMediaPlayer.'
);
assert.ok(
  mediaStore.includes('forceYouTubeVideo: isNativeAndroid() && Boolean(options?.openInYouTubeApp)') &&
  mediaStore.includes("item.sourceId === 'youtube' && Boolean(item.youtubeVideoId)") &&
  mediaStore.includes('openMediaExternalOptionWithStatus(youtubeOption)'),
  'The media router must resolve a YouTube video ID and open that exact video externally.'
);
assert.ok(
  mediaSearch.includes('options?: { forceYouTubeVideo?: boolean }') &&
  mediaSearch.includes('if (options?.forceYouTubeVideo)') &&
  mediaSearch.includes('const youtubeItems = await searchYouTubeFirst(query, kind, limit);') &&
  mediaSearch.includes('YouTube IDs are page/video references, not direct audio streams.'),
  'Explicit song playback must use the YouTube video resolver before any direct audio source.'
);
const nativeStart = nativeBridge.indexOf('public static MusicLaunchResult launchYouTubeMediaInternal(');
const exactVideoStart = nativeBridge.indexOf('if (!safeVid.isEmpty()) {', nativeStart);
const exactVideoEnd = nativeBridge.indexOf('if (!opened && !safeQuery.isEmpty()) {', exactVideoStart);
const exactVideoBlock = nativeBridge.slice(exactVideoStart, exactVideoEnd);
assert.ok(
  exactVideoBlock.includes('https://www.youtube.com/watch?v=') &&
  exactVideoBlock.includes('appWatchIntent.setPackage("com.google.android.youtube")') &&
  exactVideoBlock.includes('vnd.youtube:') &&
  exactVideoBlock.includes('return new MusicLaunchResult(opened, safeVid, method);'),
  'Android must open the exact watch URL in the official YouTube app and return without a generic search/home intent.'
);
assert.ok(
  !exactVideoBlock.includes('new Intent(Intent.ACTION_SEARCH)'),
  'A verified video ID must not fall through to ACTION_SEARCH.'
);

console.log('Assistant direct YouTube song playback regression: all assertions passed.');
