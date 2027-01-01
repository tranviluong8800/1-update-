import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/TabWeb.tsx', 'utf8');
const headerStart = source.indexOf('data-vl-video-controls-top');
const headerEnd = source.indexOf('data-vl-video-controls-bottom', headerStart);
const header = source.slice(headerStart, headerEnd);

assert.match(header, /vl-video-3d-control/, 'Fullscreen toolbar must use the shared 3D glass control surface');
assert.match(header, /aria-label="ONE PLAY"[\s\S]*?bg-white\/10/, 'ONE PLAY brand chip must use the shared glass surface');
assert.match(header, /title="Tỷ lệ"[\s\S]*?bg-white\/10/, 'Aspect-ratio selector must use the shared glass surface');
assert.match(header, /data-vl-video-quality="true"[\s\S]*?bg-white\/10/, 'Quality selector must use the shared glass surface');
assert.match(header, /title="Chế độ tai nghe"[\s\S]*?bg-white\/10/, 'Headphone button must use the shared glass surface');
assert.match(header, /title="Thu nhỏ"[\s\S]*?bg-white\/10/, 'Minimize button must use the shared glass surface');
assert.match(header, /title="Đóng cửa sổ trình phát"[\s\S]*?bg-white\/10/, 'Close button must use the shared glass surface');

console.log('Fullscreen Liquid Glass toolbar consistency: 7 assertions passed.');
