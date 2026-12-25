import assert from 'node:assert/strict';
import { getReturnedOrderStockQuantity } from '../src/utils/orderStock.ts';

const inventory = [
  { id: 'machine-a', name: 'Máy Ép Nhiệt 8 Tầng' },
  { id: 'machine-b', name: 'Máy Cắt Da' },
];
const selected = inventory[0];

assert.equal(
  getReturnedOrderStockQuantity(
    { productName: 'May Ep Nhiet 8 Tang' },
    selected,
    inventory,
  ),
  1,
  'A legacy order without stock metadata returns the single unit originally deducted.',
);

assert.equal(
  getReturnedOrderStockQuantity(
    { productName: 'May Ep Nhiet 8 Tang', quantity: 4 },
    selected,
    inventory,
  ),
  1,
  'Legacy name-matched deductions restore one unit, not the newly edited quantity.',
);

assert.equal(
  getReturnedOrderStockQuantity(
    { inventoryId: 'machine-a', quantity: 3 },
    selected,
    inventory,
  ),
  3,
  'ID-linked legacy orders without the flag restore their saved quantity.',
);

assert.equal(
  getReturnedOrderStockQuantity(
    { inventoryId: 'machine-b', quantity: 3 },
    selected,
    inventory,
  ),
  0,
  'An order linked to another inventory row does not increase this item.',
);

assert.equal(
  getReturnedOrderStockQuantity(
    { productName: 'May Ep Nhiet 8 Tang', quantity: 2, stockDeducted: true },
    selected,
    inventory,
  ),
  2,
  'Explicitly deducted name-matched orders return their saved quantity.',
);

assert.equal(
  getReturnedOrderStockQuantity(
    { productName: 'May Ep Nhiet 8 Tang', stockDeducted: false },
    selected,
    inventory,
  ),
  0,
  'Explicit stockDeducted=false must never return stock.',
);

assert.equal(
  getReturnedOrderStockQuantity(
    { productName: 'May Ep Nhiet 8 Tang' },
    selected,
    [
      ...inventory,
      { id: 'machine-c', name: 'MAY EP NHIET 8 TANG' },
    ],
  ),
  0,
  'Duplicate exact names are ambiguous and must not be guessed.',
);

assert.equal(
  getReturnedOrderStockQuantity(
    { productName: 'Máy khác' },
    selected,
    inventory,
  ),
  0,
  'Non-matching product names do not return stock.',
);

console.log('Order stock reconciliation: 8 assertions passed.');
