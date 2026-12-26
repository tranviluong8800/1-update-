import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const lookup = readFileSync('src/services/publicWebLookup.ts', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

const localStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const localMovieStart = assistant.indexOf("if (mediaKind === 'movie')", localStart);
const localMusicStart = assistant.indexOf('// Music keeps its existing in-app/native playback path.', localMovieStart);
assert.ok(localStart >= 0 && localMovieStart > localStart && localMusicStart > localMovieStart, 'Assistant movie intent branch must exist.');
const localMovieFlow = assistant.slice(localMovieStart, localMusicStart);
assert.ok(localMovieFlow.includes('onSetMovieTextOnlyMode(true)'), 'Direct movie commands must enable text-only isolation.');
assert.ok(localMovieFlow.includes("lookupMoviePublic(localIntent.query, { includeTrailers: false })"), 'Direct movie lookup must skip trailer/media search.');
assert.ok(!localMovieFlow.includes('triggerPlayMusic('), 'Direct movie commands must not call the media router/player.');
assert.ok(!localMovieFlow.includes('openMovieInApp('), 'Direct movie commands must not open AssistantMiniBrowser.');
assert.ok(!localMovieFlow.includes('onNavigateTab(\'web\''), 'Direct movie commands must not navigate to TabWeb.');
assert.ok(!localMovieFlow.includes('onSetWebMediaPlayerVisible(true)'), 'Direct movie commands must not mount the Web player.');
assert.ok(!localMovieFlow.includes('movieInfo:'), 'Direct movie output must not include thumbnail/movie cards.');
assert.ok(!localMovieFlow.includes('mediaOptions:'), 'Direct movie output must use plain-text URLs only.');

const aiStart = assistant.indexOf("if (action.type === 'play_music' || action.type === 'play_movie' ||", assistant.indexOf('const action = data.action || {}'));
const aiMovieStart = assistant.indexOf("if (mediaKind === 'movie')", aiStart);
const aiMusicStart = assistant.indexOf('// Music is the only action routed through the in-app player.', aiMovieStart);
assert.ok(aiStart >= 0 && aiMovieStart > aiStart && aiMusicStart > aiMovieStart, 'AI movie action branch must exist.');
const aiMovieFlow = assistant.slice(aiMovieStart, aiMusicStart);
assert.ok(aiMovieFlow.includes('onSetMovieTextOnlyMode(true)'), 'AI movie actions must enable text-only isolation.');
assert.ok(aiMovieFlow.includes("lookupMoviePublic(title, { includeTrailers: false })"), 'AI movie lookup must skip trailer/media search.');
assert.ok(!aiMovieFlow.includes("triggerPlayMusic(title, artist, 'movie'"), 'AI movie actions must not call the media router/player.');
assert.ok(!aiMovieFlow.includes('openMovieInApp('), 'AI movie actions must not open AssistantMiniBrowser.');
assert.ok(assistant.includes("triggerPlayMusic(title, artist, Boolean(action.searchOnly))"), 'Music actions must retain the music-only player route.');

assert.ok(assistant.includes("return playOrSearchMedia(query, 'music', { searchOnlyMode })"), 'The shared Assistant playback helper must be music-only.');
assert.ok(assistant.includes('!movieTextOnlyMode && msg.mediaOptions'), 'Movie-only mode must suppress old media-option buttons.');
assert.ok(assistant.includes('!movieTextOnlyMode && msg.movieInfo'), 'Movie-only mode must suppress old thumbnail/movie cards.');

assert.ok(app.includes("visitedTabs.includes('web') && !movieTextOnlyMode"), 'Movie-only mode must unmount the entire TabWeb/AssistantMiniBrowser subtree.');
assert.ok(app.includes('{!movieTextOnlyMode && (\n        <MediaPlaybackErrorBoundary>'), 'Movie-only mode must unmount the app-wide LiquidMediaPlayer.');
assert.ok(app.includes('movieTextOnlyMode={movieTextOnlyMode}'), 'App must pass movie-only state to TabAssistant.');
assert.ok(app.includes('if (tabId === \'web\') setMovieTextOnlyMode(false);'), 'Explicit manual Web navigation must restore normal Web/player surfaces.');

assert.ok(lookup.includes('options: { includeTrailers?: boolean } = {}'), 'Movie lookup must expose an option to skip trailer/media retrieval.');
assert.ok(lookup.includes('options.includeTrailers === false'), 'Movie lookup must skip searchLegalMedia when requested.');
assert.ok(web.includes('useVideoPlayerEngine({'), 'The regular Web tab must retain its player engine when not isolated.');
assert.ok(engine.includes('reportMediaPlaybackError(error, \'useVideoPlayerEngine.mount\')'), 'Player mount failures must remain diagnosable.');

console.log('Assistant movie text-only crash-isolation guard: 20 assertions passed.');
