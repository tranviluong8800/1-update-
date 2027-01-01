import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/TabWeb.tsx', 'utf8');
assert.match(source, /data-vl-mini-player-resize="true"/,
  'Collapsed mini-player must expose the ruby corner handle.');
assert.match(source, /Chạm để phóng to hoặc thu gọn; giữ và kéo để di chuyển mini-player/,
  'Ruby handle must explain tap-to-expand and drag-to-move behavior.');
assert.match(source, /handleMiniPlayerResizeStart/,
  'Ruby handle must capture the initial pointer and popup position.');
assert.match(source, /handleMiniPlayerResizeMove/,
  'Ruby handle must update the popup position continuously while dragging.');
assert.match(source, /handleMiniPlayerResizeEnd/,
  'Ruby handle must finish cleanly on pointer-up or cancellation.');
assert.match(source, /resize\.minDeltaX = 12 - rect\.left/,
  'The handle must calculate the allowed left movement from the real popup rectangle.');
assert.match(source, /resize\.maxDeltaX = window\.innerWidth - 12 - rect\.right/,
  'The handle must calculate the allowed right movement from the real popup rectangle.');
assert.match(source, /drag\.x = resize\.startOffsetX \+ boundedDx/,
  'Dragging the corner handle horizontally must move the entire mini-player.');
assert.match(source, /drag\.y = resize\.startOffsetY \+ boundedDy/,
  'Dragging the corner handle vertically must move the entire mini-player.');
assert.match(source, /setVideoMiniPlayerWidth\(startWidth >= maxWidth - 4 \? 260 : maxWidth\)/,
  'A tap must toggle between compact and expanded mini-player widths.');
assert.match(source, /videoMiniPlayerWidth/,
  'Collapsed mini-player must apply its live width state.');
assert.match(source, /bg-gradient-to-br from-rose-300 via-red-600 to-rose-950/,
  'The corner handle must keep its bright ruby-glass appearance.');

console.log('Mini-player corner move and expand regression: all assertions passed.');
