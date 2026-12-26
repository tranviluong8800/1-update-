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

assert.equal(indices.length, 2,
  'Only the two music handoff paths retain in-app Web player ownership');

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

console.log('Assistant media / mini-browser ownership regression: 8 assertions passed.');
