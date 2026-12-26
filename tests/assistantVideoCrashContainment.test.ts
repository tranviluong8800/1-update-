import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const boundary = readFileSync('src/components/MediaPlaybackErrorBoundary.tsx', 'utf8');
const diagnostics = readFileSync('src/services/mediaCrashDiagnostics.ts', 'utf8');

const movieStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const movieEnd = assistant.indexOf("if (localIntent?.kind === 'stop_music')", movieStart);
assert.ok(movieStart >= 0 && movieEnd > movieStart, 'Assistant movie intent branch must exist.');
const movieBranchStart = assistant.indexOf("if (mediaKind === 'movie')", movieStart);
const movieBranchEnd = assistant.indexOf('// Music keeps its existing in-app/native playback path.', movieBranchStart);
assert.ok(movieBranchStart > movieStart && movieBranchEnd > movieBranchStart, 'Movie-only branch must be isolated from the music path.');
const movieFlow = assistant.slice(movieBranchStart, movieBranchEnd);
assert.ok(movieFlow.includes("triggerPlayMusic(localIntent.query, '', 'movie', true)"), 'Voice movie search must use search-only safe fallback.');
for (const forbidden of ["onNavigateTab('web')", 'onSetWebMediaPlayerVisible(true)', 'setShowMiniBrowser(', 'playVideoTrackList(']) {
  assert.ok(!movieFlow.includes(forbidden), `Assistant movie flow must not invoke legacy/in-app player path: ${forbidden}`);
}
assert.ok(movieFlow.includes('reportMediaPlaybackError(error, \'TabAssistant.voiceMovieSearch\')'), 'Movie coroutine errors must be diagnosed.');

assert.ok(web.includes('!assistantMovieSessionActive'), 'TabWeb must not auto-open legacy browser during Assistant movie session.');
assert.ok(app.includes('<MediaPlaybackErrorBoundary>\n            <TabWeb'), 'TabWeb video UI must be isolated by an ErrorBoundary.');
assert.ok(app.includes("window.addEventListener('unhandledrejection', onUnhandledRejection)"), 'Global async failures must be observed.');
assert.ok(boundary.includes('componentDidCatch'), 'Render/lifecycle errors must be caught.');
assert.ok(diagnostics.includes('File/line gần nhất') && diagnostics.includes('Stacktrace:'), 'Diagnostics must retain exception, nearest file/line and stack.');

console.log('Assistant video crash containment guard: 12 assertions passed.');
