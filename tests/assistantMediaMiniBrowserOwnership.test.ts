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

assert.equal(indices.length, 1,
  'Only the local music handoff retains in-app Web player ownership; AI music uses its separate guarded path');

for (const index of indices) {
  const handoff = source.slice(index, index + 500);
  assert.ok(handoff.includes('setShowMiniBrowser(false);'),
    'Each music handoff must hide the legacy mini-browser');
  assert.ok(handoff.includes('onNavigateTab('),
    'Music handoff must navigate after transferring media ownership');
  assert.ok(handoff.indexOf('setShowMiniBrowser(false);') < handoff.indexOf('onNavigateTab('),
    'The mini-browser must be hidden before navigation to the dedicated player');
}

const movieStart = source.indexOf("if (mediaKind === 'movie')");
const movieEnd = source.indexOf('// Music keeps its existing in-app/native playback path.', movieStart);
assert.ok(movieStart >= 0 && movieEnd > movieStart, 'Assistant movie fallback must exist.');
const movieFlow = source.slice(movieStart, movieEnd);
assert.ok(!movieFlow.includes('setShowMiniBrowser('), 'Voice movie fallback must not mount AssistantMiniBrowser.');
assert.ok(!movieFlow.includes('onNavigateTab('), 'Voice movie fallback must not navigate into the Web player.');
assert.ok(movieFlow.includes('await openMovieExternally(localIntent.query'), 'Voice movie fallback must open YouTube through the native Intent helper.');
assert.ok(movieFlow.includes('speakAndGlow(movieConfirmation, false)'), 'Voice movie fallback must speak only its short confirmation.');

const aiActionStart = source.indexOf('const action = data.action || {}');
const aiMovieStart = source.indexOf("if (mediaKind === 'movie')", aiActionStart);
const aiMovieEnd = source.indexOf("} else {", aiMovieStart);
assert.ok(aiMovieStart >= 0 && aiMovieEnd > aiMovieStart, 'AI movie handoff branch must exist.');
const aiMovieFlow = source.slice(aiMovieStart, aiMovieEnd);
assert.ok(aiMovieFlow.includes('await openMovieExternally(title'), 'AI movie action must use native external playback.');
assert.ok(!aiMovieFlow.includes('onNavigateTab('), 'AI movie action must not enter the Web player.');

console.log('Assistant media / mini-browser ownership regression: 8 assertions passed.');
