import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);
const start = bridge.indexOf('public void openAppByName(PluginCall call)');
const end = bridge.indexOf('@PluginMethod', start + 20);
assert.ok(start >= 0 && end > start, 'Voice app-name launcher method must remain available.');
const method = bridge.slice(start, end);

const normalizeIndex = method.indexOf('String normalizedRequested = Normalizer.normalize(requested');
const emptyGuardIndex = method.indexOf('if (normalizedRequested.isEmpty())');
const inventoryIndex = method.indexOf('pm.getInstalledApplications(PackageManager.GET_META_DATA)');
assert.ok(normalizeIndex >= 0, 'Voice app-name input must be normalized before matching.');
assert.ok(emptyGuardIndex > normalizeIndex, 'Empty normalized app-name requests must be rejected.');
assert.ok(inventoryIndex > emptyGuardIndex, 'Empty requests must be rejected before scanning installed apps.');
assert.ok(method.includes('ret.put("opened", false);'), 'Rejected empty input must return opened=false.');
assert.ok(method.includes('Thiếu tên ứng dụng cần mở.'), 'Rejected empty input must explain that an app name is required.');
assert.ok(method.includes('if (normalizedLabel.isEmpty()) continue;'), 'Empty package labels must never match a voice request.');
assert.ok(method.includes('normalizedLabel.equals(normalizedRequested)'), 'Exact normalized app names must keep the highest match score.');
assert.ok(method.includes('normalizedLabel.contains(normalizedRequested) || normalizedRequested.contains(normalizedLabel)'),
  'Accent-insensitive partial app-name matching must remain available.');

console.log('Native voice open-app empty-input guard: 8 assertions passed.');
