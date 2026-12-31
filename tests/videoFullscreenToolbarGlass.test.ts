import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/TabWeb.tsx', 'utf8');
const headerStart = source.indexOf('data-vl-video-controls-top');
const headerEnd = source.indexOf('data-vl-video-controls-bottom', headerStart);
const header = source.slice(headerStart, headerEnd);

assert.match(header, /bg-slate-950\/35[^']*backdrop-blur-2xl/, 'Fullscreen toolbar must use a translucent glass surface');
assert.match(header, /ONE PLAY[\s\S]*?bg-white\/10/, 'ONE PLAY brand chip must use the shared glass surface');
assert.match(header, /Tỷ lệ[\s\S]*?bg-white\/10/, 'Aspect-ratio selector must use the shared glass surface');
assert.match(header, /data-vl-video-quality[\s\S]*?bg-white\/10/, 'Quality selector must use the shared glass surface');
assert.match(header, /Chế độ tai nghe[\s\S]*?bg-white\/10/, 'Headphone button must use the shared glass surface');
assert.match(header, /Thu nhỏ[\s\S]*?bg-white\/10/, 'Minimize button must use the shared glass surface');
assert.match(header, /Đóng cửa sổ trình phát[\s\S]*?bg-white\/10/, 'Close button must use the shared glass surface');

console.log('Fullscreen Liquid Glass toolbar consistency: 7 assertions passed.');
