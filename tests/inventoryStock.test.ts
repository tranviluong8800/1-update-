import assert from 'node:assert/strict';
import { formatInventoryStock, parseInventoryStockInput } from '../src/utils/inventoryStock.ts';

assert.equal(parseInventoryStockInput('2.5', 0), 2.5);
assert.equal(parseInventoryStockInput('2,5', 0), 2.5);
assert.equal(parseInventoryStockInput('0', 0), 0);
assert.equal(parseInventoryStockInput('0', 1), 1);
assert.equal(parseInventoryStockInput('', 0), 0);
assert.equal(parseInventoryStockInput('not-a-number', 0), 0);
assert.equal(parseInventoryStockInput('-2.5', 0), 0);
assert.equal(parseInventoryStockInput('1000000', 0), 999999);
assert.equal(formatInventoryStock(2.5), '2.5');
assert.equal(formatInventoryStock(2.000000), '2');
assert.equal(formatInventoryStock(1.2345678), '1.234568');
assert.equal(formatInventoryStock(Number.NaN), '0');

console.log('Inventory stock precision: 12 assertions passed.');
