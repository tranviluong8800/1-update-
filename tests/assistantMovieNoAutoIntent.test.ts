import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const lookup = readFileSync('src/services/publicWebLookup.ts', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

assert.ok(assistant.includes('function buildMovieTextOnlyReply('), 'Movie response must be plain text.');
assert.ok(assistant.includes('function buildMusicTextOnlyReply('), 'Music response must be plain text.');
assert.ok(assistant.includes('CHẾ ĐỘ KIỂM TRA AN TOÀN'), 'Music response must explicitly explain safe mode.');
assert.ok(assistant.includes('https://music.youtube.com/search?q='), 'Music response must contain an external plain link.');
assert.ok(assistant.includes("lookupMoviePublic(query, { includeTrailers: false })"), 'Movie metadata lookup must skip trailer/media search.');
assert.ok(lookup.includes('options.includeTrailers === false'), 'Movie metadata service must not call searchLegalMedia in safe mode.');
assert.ok(!assistant.includes('playOrSearchMedia('), 'Assistant must not import/call the shared media player router.');
assert.ok(!assistant.includes('triggerPlayMusic('), 'Assistant must not use the automatic playback helper.');
assert.ok(!assistant.includes('lookupMusicPublic('), 'Assistant must not run music stream/preview resolution.');
assert.ok(!assistant.includes('nativeOpenYouTubeMedia') && !assistant.includes('nativeResolveYouTubeTrack'), 'Assistant safe flow must not invoke Native media resolver.');
assert.ok(assistant.includes("runAssistantMediaSafeReply('music', localIntent.songTitle"), 'Local play_music must use safe mode.');
assert.ok(assistant.includes("runAssistantMediaSafeReply(mediaKind, localIntent.query"), 'Local play_movie/search_media must use safe mode.');
assert.ok(assistant.includes("runAssistantMediaSafeReply(mediaKind, title, artist, 'ai-action')"), 'AI-returned media commands must use safe mode.');
assert.ok(assistant.includes('[VL-MEDIA-SAFE-ERROR]') && assistant.includes('[VL-MEDIA-SAFE-RESULT]'), 'Safe mode must log both successful and failed execution.');
assert.ok(assistant.includes('[VL-MEDIA-SAFE-CALLBACK]'), 'Message callback failures must have an independent guard.');
assert.ok(!assistant.includes('speakAndGlow(movieConfirmation'), 'Safe movie flow must not trigger assistant TTS.');
assert.ok(!assistant.includes('speakAndGlow(musicConfirmation'), 'Safe music flow must not trigger assistant TTS.');

assert.ok(app.includes('assistantMediaSafeMode={assistantMediaSafeMode}'), 'App must pass media safe mode into Assistant.');
assert.ok(app.includes('onSetAssistantMediaSafeMode={setAssistantMediaSafeMode}'), 'Assistant must be able to turn on safe mode.');
assert.ok(app.includes("if (tabId === 'web') setAssistantMediaSafeMode(false);"), 'Manual Web navigation must be the only restore path.');
assert.ok(app.includes("visitedTabs.includes('web') && ("), 'TabWeb must remain mounted while media safe mode is active.');
assert.ok(app.includes("activeTab === 'web' && !assistantMediaSafeMode ? 'block' : 'hidden'"), 'TabWeb must be hidden without destroying the Native WebView owner.');
assert.ok(app.includes('assistantMediaSafeMode={assistantMediaSafeMode}'), 'App must pass safe mode to TabWeb.');

assert.ok(web.includes('useVideoPlayerEngine({'), 'Normal in-app video remains available after manually leaving safe mode.');
assert.ok(engine.includes('reportMediaPlaybackError(error, \'useVideoPlayerEngine.mount\')'), 'Normal engine diagnostics remain in place.');
console.log('Assistant media safe-mode routing regression: 25 assertions passed.');
