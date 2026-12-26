import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const boundary = readFileSync('src/components/MediaPlaybackErrorBoundary.tsx', 'utf8');
const diagnostics = readFileSync('src/services/mediaCrashDiagnostics.ts', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

const movieStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const movieEnd = assistant.indexOf("if (localIntent?.kind === 'stop_music')", movieStart);
assert.ok(movieStart >= 0 && movieEnd > movieStart, 'Assistant movie intent branch must exist.');
const movieFlow = assistant.slice(movieStart, movieEnd);
assert.ok(movieFlow.includes("triggerPlayMusic(localIntent.query, '', 'movie', false)"), 'Movie request must use the in-app player when a direct playable result exists.');
assert.ok(movieFlow.includes('openMovieInApp('), 'Non-direct sources must fall back to the internal browser.');
assert.ok(movieFlow.includes("reportMediaPlaybackError(error, 'TabAssistant.voiceMovieSearch')"), 'Movie coroutine errors must be diagnosed.');

assert.ok(web.includes('!assistantMovieSessionActive'), 'TabWeb must protect the owned Assistant movie player session.');
assert.ok(app.includes('<MediaPlaybackErrorBoundary>\\n            <TabWeb'), 'TabWeb video UI must be isolated by an ErrorBoundary.');
assert.ok(app.includes("window.addEventListener('unhandledrejection', onUnhandledRejection)"), 'Global async failures must be observed.');
assert.ok(boundary.includes('componentDidCatch'), 'Render/lifecycle errors must be caught.');
assert.ok(engine.includes('reportMediaPlaybackError(error, \'useVideoPlayerEngine.mount\')'), 'Player mount failures must be diagnosed.');
assert.ok(engine.includes('reportMediaPlaybackError(error, \'useVideoPlayerEngine.onReady\')'), 'Player ready callback failures must be diagnosed.');
assert.ok(engine.includes('reportMediaPlaybackError(error, \'useVideoPlayerEngine.onStateChange\')'), 'Player state callback failures must be diagnosed.');
assert.ok(engine.includes('if (cancelled || hostRef.current !== host) return;'), 'Stale async player mounts must be cancelled after lifecycle changes.');
assert.ok(engine.includes('readyRef.current = false;'), 'Player teardown must reset readiness before destroying the iframe.');
assert.ok(diagnostics.includes('File/line gần nhất') && diagnostics.includes('Stacktrace:'), 'Diagnostics must retain exception, nearest file/line and stack.');

console.log('Assistant internal video crash containment guard: 14 assertions passed.');
