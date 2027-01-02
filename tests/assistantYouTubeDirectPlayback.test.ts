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
  intentEngine.includes("const directSongCommand =") &&
    intentEngine.includes("openInYouTubeApp: !asksYouTubeMusic && (directSongCommand || explicitlyTargetsYouTube)"),
  'Direct song commands and requests for songs on YouTube must open the exact YouTube target.'
);
const directSongMatcherLine = intentEngine.split('\\n').find((line) => line.includes('const directSongCommand ='));
const directSongRegexLiteral = directSongMatcherLine?.match(/=\\s*(\\/.*\\/)\\.test\\(lower\\);/)?.[1];
assert.ok(directSongRegexLiteral, 'A direct song command matcher must be present.');
const directSongRegexEnd = directSongRegexLiteral.lastIndexOf('/');
const directSongMatcher = new RegExp(directSongRegexLiteral.slice(1, directSongRegexEnd));
assert.ok(
  directSongMatcher.test('mo bai tham thoat') && directSongMatcher.test('mo bai hat tham thoat'),
  'Natural commands such as "mở bài Thấm Thoát" must match without saying YouTube.'
);

const aiFallbackSongLine = assistant.split('\\n').find(
  (line) => line.includes('/^(?:hay') && line.includes('lowerClean')
);
const aiFallbackRegexLiteral = aiFallbackSongLine?.match(/(\\/\\^.*\\/)\\.test\\(lowerClean\\)/)?.[1];
assert.ok(aiFallbackRegexLiteral, 'The AI fallback must also recognize direct song commands.');
const aiFallbackRegexEnd = aiFallbackRegexLiteral.lastIndexOf('/');
const aiFallbackSongMatcher = new RegExp(aiFallbackRegexLiteral.slice(1, aiFallbackRegexEnd));
assert.ok(
  aiFallbackSongMatcher.test('mo bai tham thoat'),
  'The AI fallback must route the same natural song command to YouTube.'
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
assert.ok(
  nativeBridge.includes('ViLuongVoiceInteractionService.showLockScreenYouTubeMedia(safeVid, safeQuery)') &&
    nativeBridge.includes('"lock_screen_voice_interaction_youtube"') &&
    !nativeBridge.includes('return queueYouTubeUntilUnlock(ctx, safeVid, safeQuery, safeFallback);'),
  'When keyguard is active, YouTube playback must be handed to the system VoiceInteractionSession instead of waiting for unlock.'
);
const voiceService = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongVoiceInteractionService.java', 'utf8');
const voiceSession = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongVoiceInteractionSession.java', 'utf8');
assert.ok(
  voiceService.includes('showLockScreenYouTubeMedia(String videoId, String query)') &&
    voiceService.includes('args.putBoolean("vl_launch_youtube_media", true)') &&
    voiceSession.includes('args.getBoolean("vl_launch_youtube_media", false)') &&
    voiceSession.includes('startVoiceActivity(youtubeIntent)'),
  'The system-owned voice session must launch the exact YouTube watch target while the phone remains locked.'
);

assert.ok(
  /youtubeIntent\\.setComponent\\(youtubeTarget\\);\\s*startVoiceActivity\\(youtubeIntent\\)/.test(voiceSession),
  'The YouTube activity must be made explicit before startVoiceActivity adds CATEGORY_VOICE.'
);

console.log('Assistant direct YouTube song playback regression: all assertions passed.');
