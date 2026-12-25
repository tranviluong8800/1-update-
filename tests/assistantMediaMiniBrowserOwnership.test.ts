import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'src/components/TabAssistant.tsx'), 'utf8');
const ownershipComment = '// The dedicated player owns this surface; avoid mounting a second full-screen browser.';
const indices = [...source.matchAll(new RegExp(ownershipComment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))]
  .map((match) => match.index ?? -1);

assert.equal(indices.length, 3,
  'All three Assistant media handoff paths must declare dedicated-player ownership');

for (const index of indices) {
  const handoff = source.slice(index, index + 500);
  assert.ok(handoff.includes('setShowMiniBrowser(false);'),
    'Each Assistant handoff must hide the legacy mini-browser');
  assert.ok(handoff.includes('onNavigateTab('),
    'Each Assistant handoff must navigate after transferring media ownership');
  assert.ok(handoff.indexOf('setShowMiniBrowser(false);') < handoff.indexOf('onNavigateTab('),
    'The mini-browser must be hidden before navigation to the dedicated player');
}

console.log('Assistant media / mini-browser ownership regression: 7 assertions passed.');
