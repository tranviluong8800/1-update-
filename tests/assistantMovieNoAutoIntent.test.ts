import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const lookup = readFileSync('src/services/publicWebLookup.ts', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

assert.ok(assistant.includes('function buildMovieTextOnlyReply('), 'Movie response must be plain text.');
assert.ok(assistant.includes('Liên kết tham khảo (mở ngoài ứng dụng):'), 'Movie response must contain raw external links.');
assert.ok(assistant.includes("lookupMoviePublic(localIntent.query, { includeTrailers: false })"), 'Voice movie lookup must omit trailer-media search.');
assert.ok(assistant.includes("lookupMoviePublic(title, { includeTrailers: false })"), 'AI movie lookup must omit trailer-media search.');
assert.ok(lookup.includes('options.includeTrailers === false'), 'Movie lookup must bypass searchLegalMedia when text-only mode is requested.');
assert.ok(!assistant.includes("triggerPlayMusic(localIntent.query, '', 'movie'"), 'Voice movie lookup must not start video playback.');
assert.ok(!assistant.includes("triggerPlayMusic(title, artist, 'movie'"), 'AI movie lookup must not start video playback.');
assert.ok(assistant.includes('!movieTextOnlyMode && msg.mediaOptions'), 'Old movie/media buttons must be hidden during isolation.');
assert.ok(assistant.includes('!movieTextOnlyMode && msg.movieInfo'), 'Old thumbnail/movie cards must be hidden during isolation.');

assert.ok(app.includes('movieTextOnlyMode={movieTextOnlyMode}'), 'App must share the movie-only mode with Assistant.');
assert.ok(app.includes('onSetMovieTextOnlyMode={setMovieTextOnlyMode}'), 'Assistant must be able to engage the movie-only mode.');
assert.ok(app.includes("if (tabId === 'web') setMovieTextOnlyMode(false);"), 'Manual Web navigation must restore normal playback surfaces.');
assert.ok(app.includes("visitedTabs.includes('web') && !movieTextOnlyMode"), 'The entire TabWeb tree must unmount while movie-only mode is active.');
assert.ok(app.includes('{!movieTextOnlyMode && (\n        <MediaPlaybackErrorBoundary>'), 'The global LiquidMediaPlayer must unmount while movie-only mode is active.');
assert.ok(web.includes('useVideoPlayerEngine({'), 'Normal Web video playback remains available after manually opening Web.');
assert.ok(engine.includes('reportMediaPlaybackError(error, \'useVideoPlayerEngine.mount\')'), 'Normal player diagnostics remain intact.');
console.log('Assistant movie no-player routing: 16 assertions passed.');
