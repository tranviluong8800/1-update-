import assert from 'node:assert/strict';
import {
  collectLocalDatabase,
  serializeDatabaseToCsv,
  serializeDatabaseToJson,
} from '../src/services/googleDriveSync';

const secret = 'vl_test_api_key_must_not_leave_secure_vault';
const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const values = new Map<string, string>([
  ['vl_api_key_manager_v1', JSON.stringify({ slots: [{ provider: 'openai', apiKey: secret }] })],
  ['vl_orders', JSON.stringify([{ id: 'order-1', totalPrice: 100 }])],
  ['vl_customers', JSON.stringify([{ id: 'customer-1', name: 'Khách thử' }])],
  ['vl_inventory', JSON.stringify([{ id: 'machine-1', name: 'Máy thử' }])],
]);

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => values.get(key) ?? null,
  },
});

try {
  const snapshot = collectLocalDatabase();
  const json = serializeDatabaseToJson(snapshot);
  const csv = serializeDatabaseToCsv(snapshot);
  assert.ok(!json.includes(secret), 'JSON backup must never include raw API-key values');
  assert.ok(!csv.includes(secret), 'CSV export must never include raw API-key values');
  assert.ok(!('apiKeyManager' in snapshot), 'Backup snapshot must not expose API-key manager state');
  assert.ok(!('apiKeys' in snapshot), 'Backup snapshot must not expose API-key arrays');
  assert.ok(json.includes('order-1'), 'Business records must remain included in JSON backup');
  assert.ok(json.includes('customer-1'), 'Customer records must remain included in JSON backup');
} finally {
  if (original) Object.defineProperty(globalThis, 'localStorage', original);
  else Reflect.deleteProperty(globalThis, 'localStorage');
}

console.log('Backup API-key exclusion: 6 assertions passed.');
