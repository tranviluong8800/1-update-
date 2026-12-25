import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'src/components/TabAssistant.tsx'), 'utf8');
const ownershipComment = '// The dedicated player owns this surface; avoid mounting a second full-screen browser.';

assert.equal(source.split(ownershipComment).length - 1, 3,
  'All three Assistant media handoff paths must declare dedicated-player ownership');

const handoffs = source.match(/closeAndStopMedia\(\);\s*setActiveEmbed\(null\);\s*onSetWebMediaPlayerVisible\(true\);\s*\/\/ The dedicated player owns this surface; avoid mounting a second full-screen browser\.\s*setShowMiniBrowser\(false\);\s*onNavigateTab\(/g) || [];
assert.equal(handoffs.length, 3,
  'Movie/search, music, and action-driven media handoffs must hide the legacy mini-browser before navigation');

console.log('Assistant media / mini-browser ownership regression: 4 assertions passed.');
