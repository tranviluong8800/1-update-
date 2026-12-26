import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const lookup = readFileSync('src/services/publicWebLookup.ts', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

const localStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const localEnd = assistant.indexOf("if (localIntent?.kind === 'stop_music')", localStart);
assert.ok(localStart >= 0 && localEnd > localStart, 'Direct movie/music intent branch must exist.');
const localFlow = assistant.slice(localStart, localEnd);
assert.ok(localFlow.includes('await runAssistantMediaSafeReply(mediaKind, localIntent.query'), 'Direct movie and music lookup must share safe handler.');
assert.ok(!localFlow.includes('playOrSearchMedia('), 'Direct media intents must not call the player router.');
assert.ok(!localFlow.includes('triggerPlayMusic('), 'Direct media intents must not call the playback helper.');
assert.ok(!localFlow.includes('lookupMusicPublic('), 'Direct music intents must not resolve playable tracks.');
assert.ok(!localFlow.includes('closeAndStopMedia('), 'Safe mode must not send Native stop commands.');
assert.ok(!localFlow.includes('onNavigateTab('), 'Direct media intents must not activate TabWeb.');
assert.ok(!localFlow.includes('onSetWebMediaPlayerVisible(true)'), 'Direct media intents must not reveal the in-app player.');

const musicStart = assistant.indexOf("if (localIntent?.kind === 'play_music') {");
const musicEnd = assistant.indexOf('// Multi-platform product / website search', musicStart);
assert.ok(musicStart >= 0 && musicEnd > musicStart, 'Standalone play_music intent must exist.');
const musicFlow = assistant.slice(musicStart, musicEnd);
assert.ok(musicFlow.includes("runAssistantMediaSafeReply('music', localIntent.songTitle"), 'Standalone play_music must use the safe handler.');
assert.ok(!musicFlow.includes('playOrSearchMedia(') && !musicFlow.includes('triggerPlayMusic('), 'Standalone play_music must never reach the player.');

const aiStart = assistant.indexOf("if (action.type === 'play_music' || action.type === 'play_movie' ||", assistant.indexOf('const action = data.action || {}'));
const aiEnd = assistant.indexOf("} else if (action.type === 'shopping') {", aiStart);
assert.ok(aiStart >= 0 && aiEnd > aiStart, 'AI media action branch must exist.');
const aiFlow = assistant.slice(aiStart, aiEnd);
assert.ok(aiFlow.includes('await runAssistantMediaSafeReply(mediaKind, title, artist, \'ai-action\')'), 'AI movie/music actions must use the safe handler.');
assert.ok(!aiFlow.includes('playOrSearchMedia(') && !aiFlow.includes('triggerPlayMusic('), 'AI actions must not call the player router.');
assert.ok(!aiFlow.includes('nativeOpenYouTubeMedia') && !aiFlow.includes('nativeResolveYouTubeTrack'), 'AI actions must not call Native media resolvers.');

const safeStart = assistant.indexOf('const runAssistantMediaSafeReply = async');
const safeEnd = assistant.indexOf('const speakAndGlow =', safeStart);
assert.ok(safeStart >= 0 && safeEnd > safeStart, 'Safe media coroutine must exist.');
const safeFlow = assistant.slice(safeStart, safeEnd);
assert.ok(safeFlow.includes('try {') && safeFlow.includes('} catch (error)') && safeFlow.includes('} finally {'), 'The full media coroutine must be protected by try/catch/finally.');
assert.ok(safeFlow.includes('try {\n        onAddMessage(') && safeFlow.includes('[VL-MEDIA-SAFE-CALLBACK]'), 'Assistant message callback must be guarded and logged.');
assert.ok(safeFlow.includes('[VL-MEDIA-SAFE-START]') && safeFlow.includes('[VL-MEDIA-SAFE-ERROR]') && safeFlow.includes('[VL-MEDIA-SAFE-RESULT]'), 'Safe media start/result/error markers must be logged.');
assert.ok(!safeFlow.includes('speakAndGlow(') && !safeFlow.includes('onSpeakText('), 'Safe media responses must not trigger TTS/AudioFocus.');
assert.ok(!safeFlow.includes('audioTaskManager.'), 'Safe media responses must not touch AudioCoordinator state.');
assert.ok(!safeFlow.includes('playOrSearchMedia(') && !safeFlow.includes('searchLegalMedia('), 'Safe media handler must not resolve or play tracks.');
assert.ok(safeFlow.includes('buildMusicTextOnlyReply(') && safeFlow.includes('lookupMoviePublic(query, { includeTrailers: false })'), 'Both media types must return non-player text results.');

assert.ok(assistant.includes('function buildMusicTextOnlyReply('), 'Music response must be plain text.');
assert.ok(assistant.includes('https://www.youtube.com/results?search_query='), 'Music response must provide a raw YouTube search URL.');
assert.ok(!assistant.includes('lookupMusicPublic('), 'Assistant must not resolve music metadata/streams during diagnostic mode.');
assert.ok(assistant.includes('!assistantMediaSafeMode && msg.mediaOptions'), 'Old media action buttons must be hidden in diagnostic mode.');

assert.ok(app.includes("visitedTabs.includes('web') && ("), 'TabWeb/AssistantMiniBrowser must remain mounted for both media types.');
assert.ok(app.includes("activeTab === 'web' && !assistantMediaSafeMode ? 'block' : 'hidden'"), 'TabWeb must be hidden rather than unmounted during media isolation.');
assert.ok(app.includes('assistantMediaSafeMode={assistantMediaSafeMode}'), 'App must pass the safe-mode state to TabWeb.');
assert.ok(web.includes('enabled: !assistantMediaSafeMode'), 'The YouTube iframe must be suspended without tearing down Native WebView ownership.');
assert.ok(engine.includes('if (!enabled) {') && engine.includes('stopEngine();'), 'Video engine must release its iframe while disabled.');
assert.ok(app.includes('assistantMediaSafeMode={assistantMediaSafeMode}'), 'App must pass the shared media isolation state.');
assert.ok(app.includes('onSetAssistantMediaSafeMode={setAssistantMediaSafeMode}'), 'Assistant must be able to enable media isolation.');
assert.ok(app.includes("if (tabId === 'web') setAssistantMediaSafeMode(false);"), 'Manual Web navigation must be the explicit restore path.');

assert.ok(lookup.includes('options.includeTrailers === false'), 'Movie metadata lookup must avoid media/trailer resolution.');
assert.ok(web.includes('useVideoPlayerEngine({'), 'Normal player engine remains available after manual restore.');
assert.ok(engine.includes('new YT.Player(mountEl'), 'Normal player creation remains in the regular Web flow.');

console.log('Assistant music/movie process-isolation guard: 29 assertions passed.');
