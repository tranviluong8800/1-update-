import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

const localMediaStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const localMediaEnd = assistant.indexOf("if (localIntent?.kind === 'stop_music')", localMediaStart);
assert.ok(localMediaStart >= 0 && localMediaEnd > localMediaStart, 'Direct media intent branch must exist.');
const localMediaFlow = assistant.slice(localMediaStart, localMediaEnd);
assert.ok(localMediaFlow.includes('runAssistantMediaSafeReply('), 'Both direct media intents must use a common safe route.');
assert.ok(!localMediaFlow.includes('miniBrowserRef') && !localMediaFlow.includes('openMovieInApp('), 'Direct movie/music intent must not call AssistantMiniBrowser.');
assert.ok(!localMediaFlow.includes("onNavigateTab('web'"), 'Direct media intent must not enter TabWeb.');

const localMusicStart = assistant.indexOf("if (localIntent?.kind === 'play_music') {");
const localMusicEnd = assistant.indexOf('// Multi-platform product / website search', localMusicStart);
assert.ok(localMusicStart >= 0 && localMusicEnd > localMusicStart, 'Standalone local play_music branch must exist.');
const localMusicFlow = assistant.slice(localMusicStart, localMusicEnd);
assert.ok(localMusicFlow.includes("runAssistantMediaSafeReply('music'"), 'Standalone music command must use safe handler.');
assert.ok(!localMusicFlow.includes('miniBrowserRef') && !localMusicFlow.includes('onNavigateTab'), 'Music safe route must not dispatch/activate internal browser.');

const aiStart = assistant.indexOf("if (action.type === 'play_music' || action.type === 'play_movie' ||");
const aiEnd = assistant.indexOf("} else if (action.type === 'shopping') {", aiStart);
assert.ok(aiStart >= 0 && aiEnd > aiStart, 'AI media action branch must exist.');
const aiFlow = assistant.slice(aiStart, aiEnd);
assert.ok(aiFlow.includes("runAssistantMediaSafeReply(mediaKind, title, artist, 'ai-action')"), 'AI movie/music actions must use the common safe route.');
assert.ok(!aiFlow.includes('miniBrowserRef') && !aiFlow.includes('openMovieInApp('), 'AI media actions must not open AssistantMiniBrowser.');

assert.ok(assistant.includes("return playOrSearchMedia(") === false, 'Assistant component must not directly route media commands to playback.');
assert.ok(app.includes("visitedTabs.includes('web') && !assistantMediaSafeMode"), 'TabWeb/mini-browser subtree must unmount while safe mode is active.');
assert.ok(app.includes("className={assistantMediaSafeMode ? 'hidden' : ''}") && app.includes('<LiquidMediaPlayer'), 'Global LiquidMediaPlayer must unmount while safe mode is active.');
console.log('Assistant music/movie browser and player ownership guard: 12 assertions passed.');
