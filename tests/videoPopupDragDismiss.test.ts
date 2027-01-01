import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

assert.ok(tabWeb.includes('d.minY = 12 - rect.top'), 'Mini-player drag bounds must use the popup viewport rectangle');
assert.ok(tabWeb.includes('d.minX = 12 - rect.left'), 'Mini-player drag bounds must protect the left viewport edge');
assert.ok(tabWeb.includes('d.maxX = window.innerWidth - 12 - rect.right'), 'Mini-player drag bounds must protect the right viewport edge');
assert.ok(tabWeb.includes('d.x = d.originX + Math.max(d.minX, Math.min(d.maxX, dx))'), 'Mini-player horizontal drag must use real left/right edge deltas instead of a center-only clamp');
assert.ok(tabWeb.includes('d.maxY = window.innerHeight - 12 - rect.bottom'), 'Mini-player drag bounds must prevent leaving the viewport');
assert.ok(tabWeb.includes("style={{ touchAction: 'none', cursor: 'grab' }}"), 'Mini-player drag handle must prevent browser scroll from cancelling drag');
assert.ok(tabWeb.includes("surface.style.removeProperty('transform')"), 'Reset any previous drag transform before returning to inline layout');
assert.ok(!tabWeb.includes('aria-label="Mở Popup video"'), 'The separate large Popup button must be removed');
assert.ok(!tabWeb.includes('fixed left-1/2 top-[46%]'), 'The duplicate large centered popup surface must be removed');
assert.ok(tabWeb.includes('vl-video-inline-compact'), 'The normal inline player must remain available');
assert.ok(tabWeb.includes('onHideMediaPlayer?: () => void'), 'The player hide callback must remain available');
assert.ok(app.includes('onHideMediaPlayer={() => setShowWebMediaPlayer(false)}'), 'App must retain the player hide callback');

console.log('Single inline video player layout: 9 assertions passed.');
