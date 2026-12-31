import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

assert.ok(tabWeb.includes('d.minY = 12 - rect.top'), 'Mini-player drag bounds must use the popup viewport rectangle');
assert.ok(tabWeb.includes('d.maxY = window.innerHeight - 12 - rect.bottom'), 'Mini-player drag bounds must prevent leaving the viewport');
assert.ok(tabWeb.includes("style={{ touchAction: 'none', cursor: 'grab' }}"), 'Mini-player drag handle must prevent browser scroll from cancelling drag');
assert.ok(tabWeb.includes("surface.style.removeProperty('transform')"), 'Reset any previous drag transform before returning to inline layout');
assert.ok(!tabWeb.includes('aria-label="Mở Popup video"'), 'The separate large Popup button must be removed');
assert.ok(!tabWeb.includes('fixed left-1/2 top-[46%]'), 'The duplicate large centered popup surface must be removed');
assert.ok(tabWeb.includes('vl-video-inline-compact'), 'The normal inline player must remain available');
assert.ok(tabWeb.includes('onHideMediaPlayer?: () => void'), 'The player hide callback must remain available');
assert.ok(app.includes('onHideMediaPlayer={() => setShowWebMediaPlayer(false)}'), 'App must retain the player hide callback');

console.log('Single inline video player layout: 9 assertions passed.');
