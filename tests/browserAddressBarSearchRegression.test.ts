import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlatformSearchUrl } from '../src/utils/browserActionEngine.ts';

const mini = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');

// A generic address-bar search must not inherit a previously selected custom source.
assert.match(mini, /runSearch\(activeTab\.inputValue,\s*\{\s*source:\s*'web'\s*\}\)/,
  'Address-bar text searches must use ordinary Web/Google and must not inherit a stale Zalo site filter.');

// Search-result pages display the search term instead of pinning "google.com"
// in the address bar. Focusing the field selects the term so the next input replaces it.
assert.ok(mini.includes('const addressSearchQuery = activeTab.pageUrl'));
assert.match(mini, /value=\{addressBarEditing \? activeTab\.inputValue : \(addressSearchQuery \|\| \(activeTab\.pageUrl \? activeDomainLabel : activeTab\.inputValue\)\)\}/,
  'The idle address bar must show the current search term on Google/YouTube result pages, not the host name.');
assert.match(mini, /const prefill = extractBrowserSearchQueryFromUrl\(activeTab\.pageUrl\) \?\? currentExternalUrl/);
assert.match(mini, /window\.requestAnimationFrame\(\(\) => input\.select\(\)\)/,
  'Focusing the address bar must select the current term to avoid accidentally appending a new search.');
assert.ok(mini.includes('placeholder="Tìm kiếm hoặc nhập địa chỉ"'),
  'The address bar must use a generic search/address prompt instead of showing google.com as its placeholder.');

// Verify actual URL generation for a generic search and retain explicit Zalo-source behavior.
const generic = new URL(buildPlatformSearchUrl('web', 'YouTube'));
assert.equal(generic.searchParams.get('q'), 'YouTube');
assert.ok(!generic.searchParams.get('q')?.includes('site:zalo.me'));
const explicitZalo = new URL(buildPlatformSearchUrl('custom:zalo', 'giày da'));
assert.equal(explicitZalo.searchParams.get('q'), 'site:zalo.me giày da');

console.log('Browser address bar and stale Zalo search scope regression: 7 assertions passed.');
