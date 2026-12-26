import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

const localStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const localMovieStart = assistant.indexOf("if (mediaKind === 'movie')", localStart);
const localMusicStart = assistant.indexOf('// Music keeps its existing in-app/native playback path.', localMovieStart);
assert.ok(localStart >= 0 && localMovieStart > localStart && localMusicStart > localMovieStart, 'Direct movie and music routes must remain distinct.');
const localMovieFlow = assistant.slice(localMovieStart, localMusicStart);
assert.ok(localMovieFlow.includes('onSetMovieTextOnlyMode(true)'), 'Movie path must enter text-only mode.');
assert.ok(!localMovieFlow.includes('triggerPlayMusic('), 'Movie path must not enter the media router.');
assert.ok(!localMovieFlow.includes('miniBrowserRef'), 'Movie path must not dispatch to AssistantMiniBrowser.');
assert.ok(!localMovieFlow.includes('onNavigateTab'), 'Movie path must not activate the Web tab.');
assert.ok(!localMovieFlow.includes('onSetWebMediaPlayerVisible(true)'), 'Movie path must not reveal the player.');

const aiStart = assistant.indexOf("if (action.type === 'play_music' || action.type === 'play_movie' ||");
const aiMovieStart = assistant.indexOf("if (mediaKind === 'movie')", aiStart);
const aiMusicStart = assistant.indexOf('// Music is the only action routed through the in-app player.', aiMovieStart);
assert.ok(aiStart >= 0 && aiMovieStart > aiStart && aiMusicStart > aiMovieStart, 'AI movie and music routes must remain distinct.');
const aiMovieFlow = assistant.slice(aiMovieStart, aiMusicStart);
assert.ok(aiMovieFlow.includes('onSetMovieTextOnlyMode(true)'), 'AI movie path must enter text-only mode.');
assert.ok(!aiMovieFlow.includes('triggerPlayMusic('), 'AI movie path must not enter the media router.');
assert.ok(!aiMovieFlow.includes('openMovieInApp('), 'AI movie path must not open the mini browser.');
assert.ok(assistant.includes("return playOrSearchMedia(query, 'music', { searchOnlyMode })"), 'The retained player path must be music-only.');

assert.ok(app.includes("visitedTabs.includes('web') && !movieTextOnlyMode"), 'TabWeb and its mini-browser subtree must unmount during movie lookup.');
assert.ok(app.includes('{!movieTextOnlyMode && (\n        <MediaPlaybackErrorBoundary>'), 'The app-wide LiquidMediaPlayer must unmount during movie lookup.');
console.log('Assistant media ownership isolation: 10 assertions passed.');
