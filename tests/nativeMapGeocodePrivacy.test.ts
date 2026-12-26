import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeCustomerMapDialog.kt',
  'utf8',
);
const cacheStart = source.indexOf('const geocodeCache = new Map();');
const cacheEnd = source.indexOf('function fitRoute()', cacheStart);
const geocodeCache = source.slice(cacheStart, cacheEnd);

assert.ok(cacheStart >= 0 && cacheEnd > cacheStart, 'Map geocoding must use a scoped in-memory cache.');
assert.ok(geocodeCache.includes('const geocodeCache = new Map();'), 'Geocode cache must be held in dialog memory only.');
assert.ok(!geocodeCache.includes('localStorage'), 'Customer addresses and geocode keys must never be persisted to WebView localStorage.');
assert.ok(geocodeCache.includes('geocodeCache.get(cacheKey)'), 'Repeated lookups in the open dialog must reuse in-memory coordinates.');
assert.ok(geocodeCache.includes('geocodeCache.set(cacheKey, {lat:point.lat, lon:point.lon})'), 'Only coordinates may be cached, not the geocoder display address.');
assert.ok(geocodeCache.includes('label:address'), 'The original address label must be reconstructed from the current call, not stored in persistent cache.');
assert.ok(source.includes('settings.domStorageEnabled = false'), 'The map WebView must not enable DOM storage for customer-address caching.');
assert.ok(source.includes('encodeURIComponent(address)'), 'Address must remain URL-encoded when sent to the geocoding service.');
assert.ok(source.includes("'https://nominatim.openstreetmap.org/search?format=jsonv2"), 'Geocoding must remain HTTPS.');
assert.ok(source.includes("'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'"), 'Map tiles must remain HTTPS.');
assert.ok(source.includes('Địa chỉ cửa hàng/khách được gửi tới Nominatim và OSRM công cộng'), 'The map must disclose that customer addresses are sent to public routing services.');
assert.ok(source.includes('#usage{position:static;'), 'The public-service disclosure must stay in the visible map panel rather than overlap route steps.');
assert.ok(source.indexOf('<div id="usage">') < source.indexOf('<div id="steps">'), 'The public-service disclosure must render before the route steps panel.');
console.log('Native map customer-address privacy: 13 assertions passed.');
