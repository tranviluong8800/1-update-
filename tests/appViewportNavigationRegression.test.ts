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
const miniBrowser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const mediaPlayer = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');
const mainActivity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');

assert.ok(app.includes('app-main-scroll-region relative isolate flex-1 min-h-0'),
  'Every tab must render inside the shared constrained app viewport.');
assert.ok(!app.includes('app-main-scroll-region-nav-hidden'),
  'Hiding the bottom navigation must not resize the shared scroll viewport during a gesture.');
assert.ok(
  app.includes("position: 'fixed'") && app.includes('left: 0') && app.includes('right: 0') && app.includes('bottom: 0'),
  'The mobile bottom bar must be anchored to the viewport bottom.');

assert.ok(mainActivity.includes('cutoutTouchesTopEdge'),
  'A landscape side cutout must never be treated as a vertical safe-top reservation for the whole app.');
assert.ok(mainActivity.includes('float contentSafeTop = cutoutTouchesTopEdge'),
  'Only a cutout intersecting the physical top edge may push the shared app viewport down.');
assert.ok(mainActivity.includes('public void onConfigurationChanged(Configuration newConfig)'),
  'Android orientation changes must explicitly refresh native WindowInsets after the WebView resizes.');
assert.ok(mainActivity.includes('uiHandler.postDelayed(refreshViewportInsets, 420L)'),
  'The shared viewport must remeasure after the landscape/portrait layout settles.');
assert.match(mainActivity,
  /boolean landscape = getResources\(\)\.getConfiguration\(\)\.orientation[\s\S]*?int horizontalLeft = landscape \? 0 : sysInsets\.left;[\s\S]*?int horizontalRight = landscape \? 0 : sysInsets\.right;[\s\S]*?view\.setPadding\(horizontalLeft, 0, horizontalRight, bottom\);/,
  'Landscape display-cutout insets must not become native root padding that leaves a blank gutter across the whole app; CSS still receives exact cutout metrics.');

assert.ok(css.includes('--vl-bottom-nav-height: calc(110px + env(safe-area-inset-bottom, 0px))'),
  'The mobile navigation height must include the Android safe-area inset.');
assert.ok(css.includes('max-height: calc(100dvh - var(--content-safe-top, 44px) - var(--vl-bottom-nav-height))'),
  'The shared main viewport must end above the bottom navigation strip.');
assert.match(miniBrowser, /fixed inset-x-0 top-\[var\(--content-safe-top,44px\)\] bottom-0 z-\[90\] h-auto/,
  'Fullscreen browser chrome must start below the fixed Android safe-top overlay so the address/search bar is never covered.');
assert.match(miniBrowser, /h-\[calc\(100dvh-var\(--content-safe-top,44px\)-var\(--vl-bottom-nav-height,110px\)\)\] min-h-0/,
  'The Web browser must match the app content viewport height after safe-top and seven-tab reservations.');
assert.ok(!css.includes('app-main-scroll-region-nav-hidden'),
  'The hidden navigation must not trigger a max-height layout change in the shared viewport.');
assert.ok(css.includes('position: fixed !important') && css.includes('bottom: 0 !important'),
  'The nav positioning must be immune to conflicting normal-flow styles.');
assert.ok(!app.includes("bottomNavAutoHidden ? 'vl-bottom-nav-reclaimed' : ''"),
  'Hiding the 7-tab dock must not change the shared main viewport class.');
assert.ok(!css.includes('.app-canvas > main.app-main-scroll-region.vl-bottom-nav-reclaimed'),
  'Hiding the 7-tab dock must never expand or resize the shared main viewport.');
assert.ok(
  miniBrowser.includes("fullScreenMode\n          ? 'h-[calc(100dvh-var(--content-safe-top,44px)-var(--vl-bottom-nav-height,110px))] min-h-0'\n          : expanded"),
  'The native browser viewport must keep the same nav-reserved height while the dock hides or shows.');
assert.ok(
  miniBrowser.includes("hideBottomActions ? 'invisible pointer-events-none' : ''")
    && !miniBrowser.includes('{!hideBottomActions && <div className="vl-web-bottom-actions'),
  'Hiding browser action buttons must retain their layout slot and never resize the native WebView viewport.');
assert.match(app,
  /if \(direction === 'up'\) hideBottomNav\(\);\s*else showBottomNav\(\);/,
  'Upward swipe must still hide the dock and downward swipe must still reveal it.');
assert.match(app, /onContentSwipe=\{handleBottomNavVerticalSwipe\}/,
  'Native WebView vertical-swipe events must remain connected to the dock visibility handler.');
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
assert.ok(mediaPlayer.includes('<audio ref={audioRef}'),
  'The shared media engine must mount the browser audio element it controls.');
assert.ok(mediaPlayer.includes('ref={ytHostRef}'),
  'The shared media engine must mount a visible YouTube iframe host for active music playback.');
assert.ok(lockModal.includes('pb-[max(12px,env(safe-area-inset-bottom))] sm:p-5'),
  'The lock-screen permissions sheet must clear the Android bottom safe area.');
assert.ok(customerModal.includes('pb-[max(12px,env(safe-area-inset-bottom))] sm:p-5'),
  'The customer calendar sheet must clear the Android bottom safe area.');
assert.ok(paymentSheet.includes('pt-[max(env(safe-area-inset-top),5vh)] pb-[max(env(safe-area-inset-bottom),12px)]'),
  'The payment sheet must clear both Android safe-area edges.');

console.log('Global mobile viewport, all-tab bottom-nav clearance and overlay safe-area regression: 20 assertions passed.');

assert.ok(!app.includes('nativeOpenNativeShell('),
  'Normal React navigation must never open the parallel Native Compose Shell.');
assert.ok(!app.includes('Mở Native Shell'),
  'The original React UI must remain the only user-facing tab shell.');
assert.ok(app.includes('onClick={() => handleSelectTab(tab.id)}'),
  'Every standard bottom-navigation item must stay on the original React tab router.');
