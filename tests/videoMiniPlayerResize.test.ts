import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/TabWeb.tsx', 'utf8');
assert.match(source, /data-vl-mini-player-resize="true"/,
  'Collapsed mini-player must expose a dedicated resize handle.');
assert.match(source, /Giữ và kéo để thay đổi kích thước mini-player/,
  'Resize handle must have an accessible Vietnamese label.');
assert.match(source, /handleMiniPlayerResizeStart/,
  'Resize handle must capture the start pointer and initial width.');
assert.match(source, /handleMiniPlayerResizeMove/,
  'Resize handle must update dimensions continuously while dragging.');
assert.match(source, /handleMiniPlayerResizeEnd/,
  'Resize handle must finish cleanly on pointer-up or cancellation.');
assert.match(source, /resize\.startWidth \+ \(\(event\.clientX - resize\.startX\) \+ \(event\.clientY - \(resize\.startY \?\? event\.clientY\)\)\) \/ 2/,
  'Diagonal bottom-right drag must grow or shrink the mini-player in the direction of the gesture.');
assert.match(source, /Math\.max\(180, Math\.min\(maxWidth, resize\.startWidth/,
  'Mini-player resize must enforce minimum and screen-bounded maximum widths.');
assert.match(source, /videoMiniPlayerWidth/,
  'Collapsed mini-player must apply its live width state.');
assert.match(source, /cursor: 'nwse-resize'/,
  'The corner handle must visually communicate diagonal resizing.');
assert.match(source, /bg-gradient-to-br from-rose-300 via-red-600 to-rose-950/,
  'Resize handle must use the requested bright ruby-glass appearance.');

console.log('Mini-player corner resize regression: all assertions passed.');
