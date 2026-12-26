import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'src/components/TabAssistant.tsx'), 'utf8');
const ownershipComment = '// The dedicated player owns this surface; avoid mounting a second full-screen browser.';
const indices: number[] = [];
let cursor = 0;
while (true) {
  const found = source.indexOf(ownershipComment, cursor);
  if (found < 0) break;
  indices.push(found);
  cursor = found + ownershipComment.length;
}
assert.equal(indices.length, 1, 'Only the local music handoff retains the legacy ownership comment.');

const movieStart = source.indexOf("if (mediaKind === 'movie')");
const movieEnd = source.indexOf('// Music keeps its existing in-app/native playback path.', movieStart);
assert.ok(movieStart >= 0 && movieEnd > movieStart, 'Assistant movie flow must exist.');
const movieFlow = source.slice(movieStart, movieEnd);
assert.ok(movieFlow.includes('triggerPlayMusic(localIntent.query, \'\', \'movie\', false)'), 'Movie request must search playable in-app video sources.');
assert.ok(movieFlow.includes('onSetWebMediaPlayerVisible(true)'), 'Direct movie results must show the in-app player.');
assert.ok(movieFlow.includes("onNavigateTab('web', { assistantMovieSession: true })"), 'Direct movie player owns its Web tab session.');
assert.ok(movieFlow.includes('openMovieInApp('), 'Non-direct movie results must open the internal browser.');

const helperStart = source.indexOf('const openMovieInApp =');
const helperEnd = source.indexOf('const speakAndGlow =', helperStart);
const helper = source.slice(helperStart, helperEnd);
assert.ok(helper.includes("setShowMiniBrowser(true)"), 'Non-direct movie results must show the internal mini-browser.');
assert.ok(helper.includes("onNavigateTab('web')"), 'Non-direct movie results must navigate to the in-app Web tab.');
assert.ok(helper.includes("source: 'youtube' as const"), 'Non-direct movie search must use internal YouTube search.');
assert.ok(helper.includes('miniBrowserRef.current?.dispatchAction(action)'), 'Movie navigation must dispatch into the existing mini-browser.');

const aiStart = source.indexOf("if (action.type === 'play_music' || action.type === 'play_movie' ||");
const aiEnd = source.indexOf("} else if (action.type === 'shopping')", aiStart);
const aiFlow = source.slice(aiStart, aiEnd);
assert.ok(aiFlow.includes("if (mediaKind === 'movie')"), 'Gemini movie branch must remain isolated.');
assert.ok(aiFlow.includes('openMovieInApp('), 'Gemini movie fallback must use internal browser.');

console.log('Assistant in-app media / mini-browser ownership regression: 11 assertions passed.');
