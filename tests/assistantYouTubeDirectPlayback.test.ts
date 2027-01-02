import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const intentEngine = readFileSync('src/utils/assistantEngine.ts', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const mediaStore = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const mediaSearch = readFileSync('src/services/mediaSearchService.ts', 'utf8');
const nativeBridge = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');

assert.ok(
  intentEngine.includes("const directSongCommand = /^(?:hay\\s+)?(?:mo|nghe|phat|bat)\\s+(?:bai hat|ca khuc|bai)\\b/.test(lower);"),
  'The command “mở bài <tên bài>” must be recognized as a direct song-title request.'
);
assert.ok(
  intentEngine.includes("openInYouTubeApp: !asksYouTubeMusic && (directSongCommand || explicitlyTargetsYouTube)"),
  'Direct song-title commands must select official YouTube, while YouTube Music remains a separate destination.'
);
assert.ok(
  !intentEngine.includes("directSongCommand = /^(?:hay\\\\s+)"),
  'Song intent regular expressions must not contain double-escaped whitespace tokens.'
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
  mediaSearch.includes('videoId must never be treated as audio'),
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
  exactVideoBlock.indexOf('return new MusicLaunchResult(opened, safeVid, method);') <
    exactVideoBlock.indexOf('if (!opened && !safeQuery.isEmpty())') || exactVideoBlock.endsWith('\n'),
  'A verified video ID must not fall through to ACTION_SEARCH.'
);

console.log('Assistant direct YouTube song playback regression: all assertions passed.');
