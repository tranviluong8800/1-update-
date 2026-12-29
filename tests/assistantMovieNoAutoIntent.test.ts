import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const lookup = readFileSync('src/services/mediaSearchService.ts', 'utf8');
const store = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

assert.ok(assistant.includes('playOrSearchMedia,'), 'Assistant must import the shared media playback router.');
assert.ok(assistant.includes('const runAssistantMediaRequest = async'), 'A single guarded media request handler must exist.');
assert.ok(assistant.includes('playOrSearchMedia(query, kind'), 'Assistant media handler must start real playback when a playable result exists.');
assert.ok(assistant.includes("onSetWebMediaPlayerVisible(kind === 'movie')"), 'Movie requests must show the TabWeb player surface.');
assert.ok(!assistant.includes('buildMovieTextOnlyReply(') && !assistant.includes('buildMusicTextOnlyReply('), 'Assistant media commands must not be replaced by text-only diagnostic replies.');
assert.ok(!assistant.includes('CHẾ ĐỘ KIỂM TRA AN TOÀN'), 'Assistant must not leave automatic media playback disabled.');
assert.ok(store.includes('export async function playOrSearchMedia('), 'Shared player router must remain available.');
assert.ok(lookup.includes('export async function searchLegalMedia('), 'Legal media lookup must remain available.');
assert.ok(assistant.includes("runAssistantMediaRequest('music', localIntent.songTitle"), 'Local music command must use the shared handler.');
assert.ok(assistant.includes('runAssistantMediaRequest(mediaKind, localIntent.query'), 'Local movie/search command must use the shared handler.');
assert.ok(assistant.includes("runAssistantMediaRequest(mediaKind, title, artist, 'ai-action')"), 'AI-returned music/movie action must use the shared handler.');
assert.ok(
  assistant.includes("if (isNativeAndroid()) {")
    && assistant.includes("https://www.youtube.com/results?search_query=\u0024{encodeURIComponent(query)}")
    && assistant.includes("type: 'open_url'")
    && assistant.includes("onSetWebMediaPlayerVisible(false)"),
  'Android assistant music/movie requests must open the official YouTube results page in the native browser instead of the overlapping custom player surface.',
);

assert.ok(app.includes("visitedTabs.includes('web') && ("), 'Web tab must stay mounted through assistant media handoff.');
assert.ok(web.includes('enabled: !assistantMediaSafeMode'), 'The video engine must suspend only when explicitly isolated.');
assert.ok(engine.includes('reportMediaPlaybackError(error, \'useVideoPlayerEngine.mount\')'), 'Normal player error reporting must remain.');
console.log('Assistant music/movie playback routing regression: 13 assertions passed.');
