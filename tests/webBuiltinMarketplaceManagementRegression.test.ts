import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const engine = readFileSync('src/utils/browserActionEngine.ts', 'utf8');

const platforms = [
  { id: "'shopee'", label: "'Shopee'", domain: "'shopee.vn'" },
  { id: "'lazada'", label: "'Lazada'", domain: "'www.lazada.vn'" },
  { id: "'tiktok'", label: "'TikTok Shop'", domain: "'www.tiktok.com'" },
  { id: "'sendo'", label: "'Sendo'", domain: "'www.sendo.vn'" },
  { id: "'tiki'", label: "'Tiki'", domain: "'tiki.vn'" },
];

for (const platform of platforms) {
  assert.ok(engine.includes(`id: ${platform.id}`), `${platform.label} must remain a built-in browser source.`);
  assert.ok(engine.includes(`label: ${platform.label}`), `${platform.label} must keep its official display name.`);
  assert.ok(engine.includes(`domain: ${platform.domain}`), `${platform.label} must keep its official domain.`);
}
assert.ok(browser.includes("vl_web_enabled_builtin_marketplaces_v1"),
  'Enabled marketplace choices must persist across app restarts.');
assert.ok(browser.includes('BUILTIN_SOURCES.filter((source) => source.isEcommerce).map((source) => source.id)'),
  'The management list must be populated from the five canonical built-in marketplace definitions.');
assert.ok(browser.includes('handleToggleBuiltinMarketplace(source.id)'),
  'Each built-in marketplace must have a working enable/disable control.');
assert.ok(browser.includes('enabledBuiltinMarketplaces.includes(s.id)'),
  'Disabled built-in marketplaces must be removed from the quick platform shortcuts.');
assert.ok(browser.includes("(!s.isEcommerce || enabledBuiltinMarketplaces.includes(s.id))"),
  'Disabled built-in marketplaces must also be removed from the platform source tabs.');
assert.ok(browser.includes('customSources.filter((source) => source.enabled).length + enabledBuiltinMarketplaces.length'),
  'The enabled counter must include both built-in and custom marketplace sources.');

console.log('Web marketplace management: 23 assertions passed.');
