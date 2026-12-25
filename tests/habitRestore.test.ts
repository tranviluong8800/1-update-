import assert from 'node:assert/strict';
import { LearnedHabits } from '../src/types/app';
import {
  applyClearedHabitKeysToSnapshot,
  getClearedHabitKeys,
  restoreClearedHabitKeys,
} from '../src/utils/habitEngine.ts';

const values = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)); },
    removeItem: (key: string) => { values.delete(key); },
  },
});

const restoredKeys = restoreClearedHabitKeys([
  'topProduct',
  'unknown-key',
  'topProduct',
  'commonDeposit',
]);
assert.deepEqual(restoredKeys, ['topProduct', 'commonDeposit']);
assert.deepEqual(getClearedHabitKeys(), ['topProduct', 'commonDeposit']);

const snapshot: LearnedHabits = {
  topProduct: { name: 'Máy A', count: 2, typicalPrice: 100 },
  topDeliveryHour: { hour: 9, count: 3 },
  commonDeposit: { amount: 500, count: 2 },
  topCustomer: { name: 'Khách A', phone: '0900000000', orderCount: 2, totalSpent: 200 },
  updatedAt: '2026-12-25T00:00:00.000Z',
};
const masked = applyClearedHabitKeysToSnapshot(snapshot, restoredKeys);
assert.equal(masked.topProduct, null);
assert.equal(masked.commonDeposit, null);
assert.deepEqual(masked.topDeliveryHour, snapshot.topDeliveryHour);
assert.deepEqual(masked.topCustomer, snapshot.topCustomer);
assert.notEqual(masked, snapshot);
console.log('Restore cleared-habit metadata: 7 assertions passed.');
