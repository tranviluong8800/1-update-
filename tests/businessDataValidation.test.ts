import assert from 'node:assert/strict';
import {
  assertNativeBusinessRecordArrays,
  parseBusinessDeletionMarkers,
  parseNativeBusinessArrayLength,
} from '../src/utils/businessDataValidation.ts';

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
rejects({ vl_orders: [{ id: ' order-1' }], vl_customers: [], vl_inventory: [] });
rejects({ vl_orders: [{ id: 'order-1 ' }], vl_customers: [], vl_inventory: [] });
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


const parseLengthAccepts = (raw: string | undefined, expected: number, label: string) => {
  assert.equal(parseNativeBusinessArrayLength(raw, label), expected);
  assertions += 1;
};
const parseLengthRejects = (raw: string | undefined, label: string) => {
  assert.throws(() => parseNativeBusinessArrayLength(raw, label), TypeError);
  assertions += 1;
};

parseLengthAccepts('[]', 0, 'đơn hàng');
parseLengthAccepts('[{"id":"order-1"}]', 1, 'đơn hàng');
parseLengthRejects(undefined, 'đơn hàng');
parseLengthRejects('', 'đơn hàng');
parseLengthRejects('null', 'đơn hàng');
parseLengthRejects('{ }', 'đơn hàng');
parseLengthRejects('"[]"', 'đơn hàng');
parseLengthRejects('{invalid', 'đơn hàng');

const markerAccepts = (raw: string | null, expected: unknown) => {
  assert.deepEqual(parseBusinessDeletionMarkers(raw), expected);
  assertions += 1;
};
const markerRejects = (raw: string) => {
  assert.throws(() => parseBusinessDeletionMarkers(raw), TypeError);
  assertions += 1;
};

markerAccepts(null, { orders: [], customers: [], inventory: [] });
markerAccepts('{"orders":[" ord-1 ","ord-1"],"customers":[]}', {
  orders: ['ord-1'],
  customers: [],
  inventory: [],
});
markerRejects('null');
markerRejects('');
markerRejects('[]');
markerRejects('{invalid');
markerRejects('{"orders":"not-an-array"}');
markerRejects('{"inventory":[{"id":"object"}]}');

console.log(`Native business dataset guard: ${assertions} assertions passed.`);
