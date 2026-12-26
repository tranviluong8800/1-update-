import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const embedded = readFileSync(resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java'), 'utf8');
const network = readFileSync(resolve(process.cwd(), 'android/app/src/main/res/xml/network_security_config.xml'), 'utf8');
const manifest = readFileSync(resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'), 'utf8');

assert.ok(manifest.includes('android:usesCleartextTraffic="true"'),
  'Cleartext must remain explicit while the user-facing browser supports user-selected HTTP pages and LAN endpoints.');
assert.ok(network.includes('<base-config cleartextTrafficPermitted="true">'),
  'The Android network policy must document the current hybrid HTTP/LAN compatibility boundary.');
assert.ok(embedded.includes('lower.startsWith("https://") || lower.startsWith("http://")'),
  'The embedded browser must continue accepting explicit HTTP and HTTPS top-level navigation.');
assert.ok(embedded.includes('settings.setAllowFileAccess(false);') && embedded.includes('settings.setAllowContentAccess(false);'),
  'HTTP compatibility must not re-enable file or content URI access.');
assert.ok(embedded.includes('settings.setAllowFileAccessFromFileURLs(false);') && embedded.includes('settings.setAllowUniversalAccessFromFileURLs(false);'),
  'HTTP compatibility must not permit file-origin cross-origin access.');
assert.ok(embedded.includes('WebSettings.MIXED_CONTENT_NEVER_ALLOW'),
  'Mixed HTTP subresources must remain blocked by default.');
assert.ok(embedded.includes('isShopeeHost(rawUrl)') && embedded.includes('WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE'),
  'The legacy mixed-content exception must remain limited to the explicit Shopee host allowlist.');
const sslStart = embedded.indexOf('public void onReceivedSslError(');
const sslEnd = embedded.indexOf('\n            }', sslStart);
assert.ok(sslStart >= 0 && sslEnd > sslStart, 'The embedded browser SSL error handler must exist.');
const sslHandler = embedded.slice(sslStart, sslEnd).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
assert.ok(sslHandler.includes('handler.cancel()') && !/handler\\.proceed\\s*\\(/.test(sslHandler),
  'Invalid HTTPS certificates must always be rejected, never bypassed.');

console.log('Native cleartext / embedded-browser security boundary: 9 assertions passed.');
