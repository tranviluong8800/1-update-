import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');

// The mobile 7-tab bar must use the agreed hybrid interaction, without changing its markup.
assert.match(app, /bottomNavIdleTimerRef\.current = window\.setTimeout\(\(\) => \{[\s\S]*?setBottomNavAutoHidden\(true\);[\s\S]*?\}, 3000\)/,
  'The visible navigation must auto-hide after 3 seconds of inactivity.');
assert.match(app, /if \(delta > 2\) \{[\s\S]*?hideBottomNav\(\);[\s\S]*?\} else if \(delta < -2\) \{[\s\S]*?showBottomNavTemporarily\(\);/,
  'Upward content scrolling must hide the bar and downward scrolling must reveal it.');
assert.match(app, /if \(dy < 0\) hideBottomNav\(\);\s*else showBottomNavTemporarily\(\);/,
  'Touch direction must also work when the page is already at its scroll boundary.');
assert.match(app, /window\.addEventListener\('touchstart', onTouchStart, \{ capture: true, passive: true \}\)/,
  'Touch tracking must be passive and must not block native scrolling.');
assert.match(app, /window\.removeEventListener\('touchcancel', onTouchCancel, true\)/,
  'Touch listeners must all be removed when the active tab changes or the component unmounts.');
assert.match(app, /setSessionTabRestored\(true\);\s*showBottomNavTemporarily\(\);/,
  'Selecting a tab must reveal the navigation and restart its 3-second idle timer.');
assert.match(app, /keyboardOffset > 100 \|\| bottomNavAutoHidden/,
  'The existing keyboard-hide behavior must remain intact.');
assert.match(app, /className=\{\`vl-bottom-nav lg:hidden z-40/,
  'The existing 7-tab mobile Liquid Glass navigation markup must be retained.');

console.log('Hybrid 7-tab navigation behavior: 8 assertions passed.');
