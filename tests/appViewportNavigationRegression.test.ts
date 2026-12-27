import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const diagnostics = readFileSync('src/components/FloatingToastBubble.tsx', 'utf8');
const orders = readFileSync('src/components/TabOrders.tsx', 'utf8');
const customers = readFileSync('src/components/TabCustomers.tsx', 'utf8');
const inventory = readFileSync('src/components/TabInventory.tsx', 'utf8');
const lockModal = readFileSync('src/components/LockScreenPermissionsModal.tsx', 'utf8');
const customerModal = readFileSync('src/components/TabCustomers.tsx', 'utf8');
const paymentSheet = readFileSync('src/components/PaymentMethodBottomSheet.tsx', 'utf8');
const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');
const mediaPlayer = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');

assert.ok(app.includes('app-main-scroll-region flex-1 min-h-0'),
  'Every tab must render inside the shared constrained app viewport.');
assert.ok(
  app.includes('bottomNavAutoHidden') &&
  app.includes('setBottomNavAutoHidden(dy < 0)') &&
  app.includes('touch.clientY >= window.innerHeight - 30'),
  'A shared vertical swipe must hide on upward gestures, reveal on downward gestures, and allow bottom-edge recovery on every tab.'
);
assert.ok(
  app.includes("bottomNavAutoHidden ? 'app-main-scroll-region-nav-hidden' : ''") &&
  app.includes('bottomNavAutoHidden ? "is-auto-hidden" : ""') &&
  css.includes('transform: translate3d(0, 100%, 0) !important'),
  'Hiding the navigation must reclaim its reserved viewport strip without changing tab content or layout.'
);
assert.ok(
  app.includes('keyboardOffset <= 100'),
  'Automatic navigation hiding must be suspended while the Android keyboard is open.'
);
assert.ok(
  app.includes('if (videoNavForceVisibleRef.current) {') &&
  app.includes('videoNavForceVisibleRef.current = false;') &&
  app.includes('if (keyboardOffset <= 100 && !videoNavForceVisibleRef.current)'),
  'The post-fullscreen navigation visibility guard must clear on the first touch so normal swipe auto-hide resumes.'
);
assert.ok(
  !css.endsWith('    transform: none !important;\n  }\n}\n'),
  'No trailing Android WebView rule may override the swipe-controlled navigation transform.'
);
assert.ok(
  app.includes('className={`vl-bottom-nav lg:hidden z-40 ${bottomNavAutoHidden ? "is-auto-hidden" : ""}`}') && app.includes("visibility: 'visible'") && app.includes("pointerEvents: 'auto'"),
  'The mobile seven-tab bar must remain visible and interactive.'
);
assert.ok(
  app.includes("canvas.style.setProperty('--vl-bottom-nav-height', `${nav.getBoundingClientRect().height}px`)") && !app.includes('height: keyboardOffset > 100'),
  'The measured navigation height must remain stable and must never be collapsed to zero.'
);
// The mobile shell uses a measured flex column: main content flexes, the tab bar
// remains a non-shrinking normal-flow footer, and safe-area padding is part of
// the footer's measured height. Do not regress to absolute positioning.
assert.ok(
  app.includes('h-[100dvh] lg:h-auto lg:min-h-[100dvh] flex flex-col overflow-hidden') &&
  app.includes('app-main-scroll-region flex-1 min-h-0') &&
  app.includes('flexShrink: 0') &&
  app.includes("canvas.style.setProperty('--vl-bottom-nav-height', `${nav.getBoundingClientRect().height}px`)"),
  'The mobile shell must size its main region and measured seven-tab footer as one flex column.'
);

const navRule = css.match(/\.vl-bottom-nav\s*\{([^}]*)\}/)?.[1] ?? '';
assert.ok(
  navRule.includes('min-height: 98px') &&
  navRule.includes('env(safe-area-inset-bottom') &&
  !/position\s*:\s*(absolute|fixed)/.test(navRule),
  'The seven-tab footer must retain its minimum height, include the bottom safe area, and stay in normal flow.'
);
assert.ok(
  app.includes('new ResizeObserver(updateReservedHeight)') &&
  app.includes('observer?.observe(nav)') &&
  app.includes("window.addEventListener('resize', updateReservedHeight"),
  'The reserved footer height must be remeasured when the real navigation size or viewport changes.'
);
assert.ok(
  css.includes('html.vl-video-fullscreen-active .vl-bottom-nav') &&
  css.includes('display: none !important;'),
  'Only actual video fullscreen may remove the bottom navigation from view.'
);
assert.ok(
  app.includes("nav?.classList.remove('is-auto-hidden')") &&
  app.includes("nav.style.visibility = 'visible'") &&
  app.includes("nav.style.pointerEvents = 'auto'") &&
  app.includes('setBottomNavAutoHidden(false)') &&
  app.includes("window.dispatchEvent(new Event('resize'))"),
  'Exiting video fullscreen must force the seven-tab navigation visible and remeasure the restored viewport.'
);


assert.ok(orders.includes('saved-orders-grid') && orders.includes('overflow-y-auto'),
  'Orders saved-list scrolling must remain enabled inside the shared viewport.');
assert.ok(customers.includes('overflow-y-auto'),
  'Customer detail/list scrolling must remain enabled inside the shared viewport.');
assert.ok(inventory.includes('overflow-y-auto'),
  'Inventory detail/list scrolling must remain enabled inside the shared viewport.');

assert.ok(diagnostics.includes('fixed inset-0 z-[90] flex items-start justify-center'),
  'The global diagnostics panel must open at the safe top edge instead of covering bottom controls.');
assert.ok(app.includes('pb-[max(12px,env(safe-area-inset-bottom))] sm:p-5'),
  'Global bottom-aligned confirmation sheets must clear the Android bottom safe area.');
assert.ok(app.includes('vl-float-above-bottom-nav'),
  'The global speech-unlock bubble must remain above the bottom navigation.');
assert.ok(tabWeb.includes('vl-float-above-bottom-nav'),
  'The minimized Web video player must remain above the bottom navigation.');
assert.ok(mediaPlayer.includes('<audio\n        className="hidden"'),
  'The headless audio element must not add an unmeasured flex item to the global app shell.');
assert.ok(lockModal.includes('pb-[max(12px,env(safe-area-inset-bottom))] sm:p-5'),
  'The lock-screen permissions sheet must clear the Android bottom safe area.');
assert.ok(customerModal.includes('pb-[max(12px,env(safe-area-inset-bottom))] sm:p-5'),
  'The customer calendar sheet must clear the Android bottom safe area.');
assert.ok(paymentSheet.includes('pt-[max(env(safe-area-inset-top),5vh)] pb-[max(env(safe-area-inset-bottom),12px)]'),
  'The payment sheet must clear both Android safe-area edges.');

console.log('Global mobile viewport, all-tab bottom-nav clearance and overlay safe-area regression: 20 assertions passed.');
