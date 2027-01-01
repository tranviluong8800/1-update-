import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');

// The mobile 7-tab bar must use the agreed hybrid interaction, without changing its markup.
assert.match(app, /bottomNavIdleTimerRef\.current = window\.setTimeout\(\(\) => \{[\s\S]*?setBottomNavAutoHidden\(true\);[\s\S]*?\}, 3000\)/,
  'The visible navigation must auto-hide after 3 seconds of inactivity.');
assert.match(app, /if \(delta > 2\) \{[\s\S]*?hideBottomNav\(\);[\s\S]*?\} else if \(delta < -2\) \{[\s\S]*?showBottomNav\(\);/,
  'Upward content movement must hide the bar and downward content movement must keep it visible.');
assert.match(app, /if \(dy < 0\) hideBottomNav\(\);\s*else showBottomNav\(\);/,
  'Touch direction must hide/show the bar even when the page is already at its scroll boundary.');
assert.match(app, /const handleBottomNavVerticalSwipe = \(direction: 'up' \| 'down'\) => \{\s*if \(direction === 'up'\) hideBottomNav\(\);\s*else showBottomNav\(\);/,
  'Native WebView upward/downward gestures must control the same seven-tab bar.');
assert.match(app, /onContentSwipe=\{handleBottomNavVerticalSwipe\}/,
  'The Web tab must forward native WebView vertical gestures to the app navigation controller.');
assert.match(app, /if \(!event\) return;/,
  'Directionless native scroll notifications must not hide the navigation bar.');
assert.doesNotMatch(app, /const hideBottomNav = \(\) => \{[\s\S]{0,220}activeTabRef\.current === 'web'/,
  'Web tab must not have a special-case lock that prevents upward swipe from hiding the bar.');
assert.match(app, /window\.addEventListener\('touchstart', onTouchStart, \{ capture: true, passive: true \}\)/,
  'Touch tracking must be passive and must not block native scrolling.');
assert.match(app, /window\.removeEventListener\('touchcancel', onTouchCancel, true\)/,
  'Touch listeners must all be removed when the active tab changes or the component unmounts.');
assert.match(app, /setSessionTabRestored\(true\);\s*showBottomNavTemporarily\(\);/,
  'Selecting a tab must reveal the navigation and restart its 3-second idle timer.');
assert.match(app, /keyboardOffset > 100 \|\| \(bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay'\)/,
  'The keyboard still hides the dock; OnePlay keeps the dock visible while related videos scroll.');
assert.match(app, /className=\{\`vl-bottom-nav lg:hidden z-40/,
  'The existing 7-tab mobile Liquid Glass navigation markup must be retained.');

assert.doesNotMatch(app, /main\.style\.(?:transform|willChange)|requestAnimationFrame\(\(\) => \{[\s\S]{0,180}applySwipeTransform/,
  'Horizontal tab swipe must not transform the entire heavy main/WebView scroll container.');
assert.doesNotMatch(app, /tabSlideDir|tab-slide-left|tab-slide-right/,
  'Tab changes must not animate the entire main scroll viewport.');
assert.match(app, /const TAB_SWIPE_THRESHOLD_PX = 64[\s\S]*?const handleMainTouchEnd/,
  'Horizontal swipe recognition and its deliberate threshold must remain active.');
assert.doesNotMatch(app, /vl-bottom-nav-reserved-hidden/,
  'Hiding the dock must not resize the shared content viewport and trigger layout reflow.');

console.log('Directional 7-tab navigation behavior: upward hides, downward reveals persistently, native WebView gestures wired.');


const videoCss = readFileSync('src/index.css', 'utf8');
const webTab = readFileSync('src/components/TabWeb.tsx', 'utf8');
assert.doesNotMatch(videoCss, /@media \(orientation: portrait\)\s*\{\s*\.vl-video-fullscreen-shell \.vl-video-fullscreen-host > iframe\s*\{\s*width: 100% !important;\s*height: 100% !important;/,
  'Portrait orientation must not override the selected fullscreen fit/fill/original video aspect mode.');
assert.match(videoCss, /\.vl-video-fullscreen-stage\[data-video-display="fit"\]/,
  'Fullscreen fit mode must keep its own aspect-ratio sizing rules after orientation changes.');
assert.match(webTab, /layer\.addEventListener\('touchstart', onStart, \{ passive: false \}\)/,
  'Fullscreen touch gestures must be handled by the non-passive touch listener on the gesture layer.');
assert.match(webTab, /if \(!videoFullscreenRef\.current \|\| event\.changedTouches\.length !== 1\) return;/,
  'Touch seeking must only capture a single-finger gesture while fullscreen is active.');
