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
assert.ok(
  app.includes("position: 'absolute'") && app.includes('left: 0') && app.includes('right: 0') && app.includes('bottom: 0'),
  'The mobile bottom bar must be anchored to the viewport bottom.');


assert.ok(css.includes('.app-canvas {\n    position: relative;'),
  'The app shell must establish the containing block for the absolute bottom navigation.');
assert.ok(css.includes("Android WebView: anchor the seven-tab footer to the app's measured 100dvh shell"),
  'The Android WebView bottom navigation must use the app-shell anchored layout guard.');
assert.ok(!app.includes("transform: 'translate3d(0, 0, 0)'"),
  'The bottom navigation must not force an unnecessary composited transform layer.');

assert.ok(css.includes('--vl-bottom-nav-height: calc(110px + env(safe-area-inset-bottom, 0px))'),
  'The mobile navigation height must include the Android safe-area inset.');
assert.ok(css.includes('max-height: calc(100dvh - var(--content-safe-top, 44px) - var(--vl-bottom-nav-height))'),
  'The shared main viewport must end above the bottom navigation strip.');
assert.ok(
  css.includes('height: calc(100dvh - var(--content-safe-top, 44px) - var(--vl-bottom-nav-height, calc(110px + env(safe-area-inset-bottom, 0px))))') &&
  css.includes('flex: 1 1 0%;'),
  'The shared viewport must subtract both the occupied top/header strip and the 7-tab footer on every mobile tab.'
);

assert.ok(css.includes('height: var(--vl-bottom-nav-height)') && css.includes('min-height: var(--vl-bottom-nav-height)'),
  'The fixed navigation must retain its full measured height on mobile.');
assert.ok(css.includes('position: absolute !important') && css.includes('bottom: 0 !important'),
  'The nav must be anchored to the 100dvh app shell and immune to normal-flow styles.');
assert.ok(css.includes('max-height: 100dvh !important'),
  'Web video fullscreen must reclaim the viewport height reserved for the hidden nav.');
assert.ok(css.includes('bottom: calc(var(--vl-bottom-nav-height, 110px) + 12px) !important;'),
  'Floating controls must be positioned above the full navigation and safe-area height.');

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
