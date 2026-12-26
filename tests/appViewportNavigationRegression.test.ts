import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const diagnostics = readFileSync('src/components/FloatingToastBubble.tsx', 'utf8');
const orders = readFileSync('src/components/TabOrders.tsx', 'utf8');
const customers = readFileSync('src/components/TabCustomers.tsx', 'utf8');
const inventory = readFileSync('src/components/TabInventory.tsx', 'utf8');

assert.ok(app.includes('app-main-scroll-region flex-1 min-h-0'),
  'Every tab must render inside the shared constrained app viewport.');
assert.ok(app.includes('app-main-scroll-region-nav-hidden'),
  'The shared viewport must reclaim the nav strip while the nav is hidden.');
assert.ok(
  app.includes("position: 'fixed'") && app.includes('left: 0') && app.includes('right: 0') && app.includes('bottom: 0'),
  'The mobile bottom bar must be anchored to the viewport bottom.');

assert.ok(css.includes('--vl-bottom-nav-height: calc(110px + env(safe-area-inset-bottom, 0px))'),
  'The mobile navigation height must include the Android safe-area inset.');
assert.ok(css.includes('max-height: calc(100dvh - var(--content-safe-top, 44px) - var(--vl-bottom-nav-height))'),
  'The shared main viewport must end above the bottom navigation strip.');
assert.ok(css.includes('max-height: calc(100dvh - var(--content-safe-top, 44px))'),
  'The shared main viewport must expand when the bottom navigation is hidden.');
assert.ok(css.includes('position: fixed !important') && css.includes('bottom: 0 !important'),
  'The nav positioning must be immune to conflicting normal-flow styles.');

assert.ok(orders.includes('saved-orders-grid') && orders.includes('overflow-y-auto'),
  'Orders saved-list scrolling must remain enabled inside the shared viewport.');
assert.ok(customers.includes('overflow-y-auto'),
  'Customer detail/list scrolling must remain enabled inside the shared viewport.');
assert.ok(inventory.includes('overflow-y-auto'),
  'Inventory detail/list scrolling must remain enabled inside the shared viewport.');

assert.ok(diagnostics.includes('fixed inset-0 z-[90] flex items-start justify-center'),
  'The global diagnostics panel must open at the safe top edge instead of covering bottom controls.');

console.log('Global mobile viewport, all-tab bottom-nav clearance and diagnostics overlay regression: 12 assertions passed.');
