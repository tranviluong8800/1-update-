import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
const tabWeb = readFileSync(resolve(process.cwd(), 'src/components/TabWeb.tsx'), 'utf8');

const shellMatch = css.match(/\.vl-video-fullscreen-shell\s*\{([\s\S]*?)\n\}/);
assert.ok(shellMatch, 'Fullscreen shell CSS must exist');
const shell = shellMatch[1];

for (const declaration of [
  'position: fixed !important;',
  'inset: 0 !important;',
  'width: auto !important;',
  'height: auto !important;',
  'min-width: 0 !important;',
  'min-height: 0 !important;',
  'overflow: hidden !important;',
]) {
  assert.ok(shell.includes(declaration), `Fullscreen shell must include ${declaration}`);
}

assert.doesNotMatch(shell, /\b(?:min-)?width:\s*100vw\b/,
  'Fullscreen shell must not force a vw width in addition to left/right insets');
assert.doesNotMatch(shell, /\b(?:min-)?height:\s*100(?:svh|dvh|vh)\b/,
  'Fullscreen shell must not force a viewport height in addition to top/bottom insets');

const stageMatch = css.match(/\.vl-video-fullscreen-shell\s*>\s*\.vl-video-fullscreen-stage\s*\{([\s\S]*?)\n\}/);
assert.ok(stageMatch, 'Fullscreen stage CSS must exist');
assert.ok(stageMatch[1].includes('position: absolute !important;')
  && stageMatch[1].includes('inset: 0 !important;'),
  'Video stage must fill the shell from all four edges');
assert.ok(tabWeb.includes('vl-video-fullscreen-shell'),
  'TabWeb must continue to apply the fullscreen shell to the active player');

assert.ok(tabWeb.includes('data-video-display={videoDisplayMode}'),
  'Fullscreen video stage must expose the selected display mode to its real rendering surface.');
for (const [mode, label] of [
  ['fit', 'Vừa màn hình'],
  ['fill', 'Lấp đầy'],
  ['stretch', 'Kéo giãn'],
  ['original', 'Nguyên tỷ lệ'],
] as const) {
  assert.ok(tabWeb.includes(`<option value="${mode}"`),
    `Fullscreen display menu must offer ${label}.`);
  assert.ok(css.includes(`data-video-display="${mode}"`),
    `Fullscreen ${label} mode must have an actual iframe sizing rule.`);
}
assert.ok(tabWeb.includes('livePlayer.seekTo(next, true)'),
  'Horizontal seek gesture must call the ready YouTube player directly rather than relying only on an asynchronous store command.');
assert.ok(tabWeb.includes('gesture.duration <= 0 && videoYtPlayerRef.current && videoYtReadyRef.current'),
  'Horizontal seek must recover the live duration if the first gesture sample arrived before duration telemetry.');

console.log('Video fullscreen viewport edge-sizing regression: 12 assertions passed.');
