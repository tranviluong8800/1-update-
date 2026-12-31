import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

assert.match(tabWeb, /d\.minY\s*=\s*12\s*-\s*rect\.top/, 'Drag bounds must use the popup viewport rectangle');
assert.match(tabWeb, /d\.maxY\s*=\s*window\.innerHeight\s*-\s*12\s*-\s*rect\.bottom/, 'Drag bounds must prevent the popup leaving the viewport');
assert.match(tabWeb, /videoPopupCollapsed\s*\?\s*`translate\(calc\(-50% \+ \$\{d\.x\}px\), \$\{d\.y\}px\)`/, 'Collapsed bottom-anchored popup must use vertical delta, not translateY(-50%)');
assert.match(tabWeb, /style=\{\{\s*touchAction:\s*'none'/, 'Collapsed popup drag handle must prevent browser scroll from cancelling drag');
assert.match(tabWeb, /const resetVideoPopupPosition = \(\) => \{[\s\S]*?surface\.style\.removeProperty\('transform'\)/, 'Closing the popup must clear the inline drag transform before returning to inline layout');
assert.match(tabWeb, /const closeVideoPopup = \(hidePlayer = false\) => \{[\s\S]*?resetVideoPopupPosition\(\);[\s\S]*?if \(hidePlayer\) onHideMediaPlayer\?\.\(\)/, 'Close action must reset popup position and optionally hide the player without stopping playback');
assert.match(tabWeb, /onClick=\{\(event\) => \{ event\.preventDefault\(\); event\.stopPropagation\(\); closeVideoPopup\(true\); \}\}/, 'Collapsed close button must use the safe close action');
assert.match(tabWeb, /onHideMediaPlayer\?: \(\) => void/, 'TabWeb must expose an explicit hide-player callback');
assert.match(app, /onHideMediaPlayer=\{\(\) => setShowWebMediaPlayer\(false\)\}/, 'App must connect popup dismissal to the Web media visibility state');

console.log('Video popup drag and dismiss: 7 assertions passed.');
