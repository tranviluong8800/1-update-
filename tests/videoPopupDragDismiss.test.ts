import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

assert.match(tabWeb, /d\\.minY\\s*=\\s*12\\s*-\\s*rect\\.top/, 'Mini-player drag bounds must use the popup viewport rectangle');
assert.match(tabWeb, /d\\.maxY\\s*=\\s*window\\.innerHeight\\s*-\\s*12\\s*-\\s*rect\\.bottom/, 'Mini-player drag bounds must prevent leaving the viewport');
assert.match(tabWeb, /style=\\{\\{\\s*touchAction:\\s*'none'/, 'Mini-player drag handle must prevent browser scroll from cancelling drag');
assert.match(tabWeb, /const resetVideoPopupPosition = \\(\\) => \\{[\\s\\S]*?surface\\.style\\.removeProperty\\('transform'\\)/, 'Reset any previous drag transform before returning to inline layout');
assert.doesNotMatch(tabWeb, /aria-label="Mở Popup video"/, 'The separate large Popup button must be removed');
assert.doesNotMatch(tabWeb, /fixed left-1\\/2 top-\\[46%\\].*max-h-\\[58dvh\\]/, 'The duplicate large centered popup surface must be removed');
assert.match(tabWeb, /vl-video-inline-compact/, 'The normal inline player must remain available');
assert.match(tabWeb, /onHideMediaPlayer\\?: \\(\\) => void/, 'The player hide callback must remain available');
assert.match(app, /onHideMediaPlayer=\\{\\(\\) => setShowWebMediaPlayer\\(false\\)\\}/, 'App must retain the player hide callback');

console.log('Single inline video player layout: 9 assertions passed.');
