import assert from 'node:assert/strict';
import { assertNativeBusinessRecordArrays } from '../src/utils/businessDataValidation.ts';

let assertions = 0;
const accepts = (value: unknown) => {
  assert.doesNotThrow(() => assertNativeBusinessRecordArrays(value));
  assertions += 1;
};
const rejects = (value: unknown) => {
  assert.throws(() => assertNativeBusinessRecordArrays(value), TypeError);
  assertions += 1;
};

// Empty arrays are valid and must remain distinguishable from missing/null data.
accepts({ vl_orders: [], vl_customers: [], vl_inventory: [] });
accepts({
  vl_orders: [{ id: 'order-1' }],
  vl_customers: [{ id: 'customer-1' }],
  vl_inventory: [{ id: 'inventory-1' }],
});
rejects(null);
rejects(undefined);
rejects([]);
rejects({});
rejects({ vl_orders: null, vl_customers: [], vl_inventory: [] });
rejects({ vl_orders: [], vl_customers: undefined, vl_inventory: [] });
rejects({ vl_orders: [], vl_customers: [], vl_inventory: '[]' });
rejects({ vl_orders: [], vl_customers: [] });
rejects({ vl_orders: [null], vl_customers: [], vl_inventory: [] });
rejects({ vl_orders: [{}], vl_customers: [], vl_inventory: [] });
rejects({ vl_orders: [{ id: '' }], vl_customers: [], vl_inventory: [] });
rejects({
  vl_orders: [{ id: 'order-1' }, { id: 'order-1' }],
  vl_customers: [],
  vl_inventory: [],
});
rejects({
  vl_orders: [{ id: 'order-1' }, { id: ' order-1 ' }],
  vl_customers: [],
  vl_inventory: [],
});
rejects({
  vl_orders: [{ id: 1 }, { id: '1' }],
  vl_customers: [],
  vl_inventory: [],
});

console.log(`Native business dataset guard: ${assertions} assertions passed.`);
