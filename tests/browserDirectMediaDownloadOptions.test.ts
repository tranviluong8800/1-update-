import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');

assert.ok(browser.includes('WEB_DIRECT_MEDIA_OPTIONS_SCRIPT'), 'Browser must scan the current page for media files exposed as direct URLs.');
assert.ok(browser.includes("document.querySelectorAll('video')") && browser.includes("document.querySelectorAll('audio')"), 'Media scan must inspect both video and audio elements.');
assert.ok(browser.includes("if(host==='youtube.com'||host.endsWith('.youtube.com')||host==='youtu.be'||host.endsWith('.googlevideo.com'))return;"), 'Media scan must not attempt to extract YouTube/googlevideo streams.');
assert.ok(browser.includes('/^(mp4|webm|mov|mp3|m4a|aac|wav|ogg)$/i'), 'Only direct progressive media files may be offered for download.');
assert.ok(browser.includes('NGUỒN MEDIA CÓ THỂ TẢI') && browser.includes('Dung lượng do máy chủ xác định'), 'The quality/source picker must show honest format details without inventing file sizes.');
assert.ok(browser.includes('handleDownloadDetectedMedia') && browser.includes('nativeDownloadDirectMediaUrl'), 'Each detected direct media option must download through the existing native DownloadManager bridge.');
assert.ok(browser.includes('Quét nguồn tải được'), 'Browser settings must expose the direct-media scan action.');
assert.ok(bridge.includes('downloadDirectMediaUrl: (options:'), 'The existing typed native download bridge must remain the only download path.');
assert.ok(native.includes('host.contains("youtube.com") || host.contains("youtu.be") || host.contains("googlevideo.com")'), 'Native downloader must continue rejecting YouTube and protected streaming URLs.');

console.log('Direct media download options regression contract: all assertions passed.');
