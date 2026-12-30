import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlatformSearchUrl } from '../src/utils/browserActionEngine.ts';

const mini = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const icon = readFileSync('src/components/Icon3D.tsx', 'utf8');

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
assert.match(mini, /onClick=\{handleGoHome\} aria-label="Trang chủ Web"/,
  'The address-bar leading control must be the Home button and return to the browser home page.');
assert.ok(mini.includes("localStorage.getItem('vl_web_speed_dial_v1')"),
  'Speed Dial shortcuts must restore from persistent browser storage.');
assert.ok(mini.includes("localStorage.setItem('vl_web_speed_dial_v1'"),
  'Speed Dial shortcuts must persist after adding or removing entries.');
assert.ok(mini.includes('Trang web đã ghim') && mini.includes('Ghim trang web') && mini.includes('Bỏ ghim'),
  'Browser home must show pinned websites and support adding and removing shortcuts.');
assert.ok(icon.includes("| 'home';") && icon.includes("case 'home':"),
  'The browser Home control must use a dedicated 3D Home glyph.');


// Verify actual URL generation for a generic search and retain explicit Zalo-source behavior.
const generic = new URL(buildPlatformSearchUrl('web', 'YouTube'));
assert.equal(generic.searchParams.get('q'), 'YouTube');
assert.ok(!generic.searchParams.get('q')?.includes('site:zalo.me'));
const explicitZalo = new URL(buildPlatformSearchUrl('custom:zalo', 'giày da'));
assert.equal(explicitZalo.searchParams.get('q'), 'site:zalo.me giày da');

console.log('Browser address bar and stale Zalo search scope regression: 7 assertions passed.');
