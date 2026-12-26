import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const mini = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');

const start = assistant.indexOf('const runAssistantMediaRequest = async');
const end = assistant.indexOf('const speakAndGlow =', start);
assert.ok(start >= 0 && end > start, 'Assistant media request handler must exist.');
const flow = assistant.slice(start, end);
assert.ok(flow.includes('playOrSearchMedia(query, kind'), 'Both media types must reach the shared player/search router.');
assert.ok(flow.includes("onSetAssistantMediaSafeMode(false)"), 'A real media request must restore player surfaces.');
assert.ok(flow.includes('setShowMiniBrowser(false)'), 'Existing embedded media must be hidden before player handoff.');
assert.ok(flow.includes("onSetWebMediaPlayerVisible(kind === 'movie')"), 'Movie requests must reveal the in-app video surface while music hides it.');
assert.ok(flow.includes("onNavigateTab('web', { assistantMovieSession: true })"), 'Movie requests must activate the in-app Web video surface.');
assert.ok(!flow.includes('onSetAssistantMediaSafeMode(true)'), 'A media request must not trigger destructive diagnostic teardown.');
assert.ok(!flow.includes('nativeCloseEmbeddedBrowser'), 'Assistant media requests must not directly close the Native WebView.');

assert.ok(app.includes("visitedTabs.includes('web') && ("), 'TabWeb must stay mounted after it has been visited.');
assert.ok(app.includes("activeTab === 'web' && !assistantMediaSafeMode ? 'block' : 'hidden'"), 'Safe mode must hide, not unmount, TabWeb.');
assert.ok(web.includes('enabled: !assistantMediaSafeMode'), 'The video iframe engine must suspend independently from WebView ownership.');
assert.ok(engine.includes('if (!enabled) {') && engine.includes('stopEngine();'), 'Video iframe suspension must release the player without unmounting TabWeb.');
assert.ok(mini.includes('nativePauseEmbeddedBrowserMedia();'), 'Hiding the mini browser must pause embedded media.');
assert.ok(mini.includes('nativeCloseEmbeddedBrowser();'), 'Native WebView close remains only in real MiniBrowser teardown.');
console.log('Assistant media/WebView lifecycle ownership: 14 assertions passed.');
