import assert from 'node:assert/strict';
import {
  collectLocalDatabase,
  serializeDatabaseToCsv,
  serializeDatabaseToJson,
} from '../src/services/googleDriveSync';
import type { LocalDatabaseSnapshot } from '../src/services/googleDriveSync';

const secrets = [
  'vl_test_api_key_must_not_leave_secure_vault',
  'vl_test_weather_key_must_not_leave_backup',
  'vl_test_youtube_key_must_not_leave_backup',
  'vl_test_maps_key_must_not_leave_backup',
  'vl_test_google_access_token_must_not_leave_backup',
  'vl_test_firebase_web_key_must_not_leave_backup',
  'vl_test_settings_api_key_must_not_leave_backup',
  'vl_test_settings_access_token_must_not_leave_backup',
  'vl_test_settings_client_secret_must_not_leave_backup',
  'vl_test_settings_password_must_not_leave_backup',
  'vl_test_nested_firebase_api_key_must_not_leave_backup',
] as const;
const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const values = new Map<string, string>([
  ['vl_api_key_manager_v1', JSON.stringify({ slots: [{ provider: 'openai', apiKey: secrets[0] }] })],
  ['vl_service_api_keys_v1', JSON.stringify({
    gemini: secrets[0],
    openWeather: secrets[1],
    youtube: secrets[2],
    googleMaps: secrets[3],
  })],
  ['vl_google_access_token_v1', secrets[4]],
  ['vl_google_token_expiry_v1', String(Date.now() + 60_000)],
  ['vl_firebase_web_config_v1', JSON.stringify({
    apiKey: secrets[5], authDomain: 'test.invalid', projectId: 'test-project', appId: 'test-app',
  })],
  ['vl_orders', JSON.stringify([{ id: 'order-1', totalPrice: 100 }])],
  ['vl_customers', JSON.stringify([{ id: 'customer-1', name: 'Khách thử' }])],
  ['vl_inventory', JSON.stringify([{ id: 'machine-1', name: 'Máy thử' }])],
  ['vl_settings', JSON.stringify({
    ownerName: 'Chủ cửa hàng',
    businessName: 'Vĩ Lương',
    googleEmail: 'shop@example.invalid',
    googlePasswordMasked: '••••••',
    firebaseProjectId: 'viluong-test-project',
    apiKey: secrets[6],
    accessToken: secrets[7],
    clientSecret: secrets[8],
    password: secrets[9],
    nested: {
      firebaseConfig: { apiKey: secrets[10], projectId: 'viluong-test-project' },
      serviceApiKeys: { googleMaps: secrets[6] },
      safePreference: 'keep-this-value',
    },
  })],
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
  for (const secret of secrets) {
    assert.ok(!json.includes(secret), 'JSON backup must never include any AI or service API-key value');
    assert.ok(!csv.includes(secret), 'CSV backup must never include any AI or service API-key value');
  }
  assert.ok(!('apiKeyManager' in snapshot), 'Backup snapshot must not expose API-key manager state');
  assert.ok(!('apiKeys' in snapshot), 'Backup snapshot must not expose API-key arrays');
  assert.ok(!('serviceApiKeys' in snapshot), 'Backup snapshot must not expose service API-key state');
  assert.ok(!('googleAccessToken' in snapshot), 'Backup snapshot must not expose Google OAuth access tokens');
  assert.ok(!('firebaseConfig' in snapshot), 'Backup snapshot must not expose runtime Firebase configuration');
  assert.ok(json.includes('order-1'), 'Business records must remain included in JSON backup');
  assert.ok(json.includes('customer-1'), 'Customer records must remain included in JSON backup');
  assert.ok(json.includes('businessName'), 'Non-secret application settings must remain in the backup');
  assert.ok(json.includes('googleEmail'), 'The Google account label must remain in the backup');
  assert.ok(json.includes('viluong-test-project'), 'The non-secret Firebase project ID must remain in the backup');
  assert.ok(json.includes('••••••'), 'The masked legacy password display value must remain intact');
  assert.ok(json.includes('keep-this-value'), 'Nested non-secret settings must remain intact');

  const directSnapshot = {
    ...snapshot,
    settings: {
      ...snapshot.settings,
      apiKey: secrets[6],
      accessToken: secrets[7],
      clientSecret: secrets[8],
      password: secrets[9],
      nested: {
        firebaseConfig: { apiKey: secrets[10] },
        safePreference: 'direct-snapshot-safe-value',
      },
    },
  } as unknown as LocalDatabaseSnapshot;
  const directJson = serializeDatabaseToJson(directSnapshot);
  for (const secret of secrets.slice(6)) {
    assert.ok(!directJson.includes(secret),
      'Direct JSON serialization must also remove credential-shaped settings fields');
  }
  assert.ok(directJson.includes('direct-snapshot-safe-value'),
    'Direct JSON serialization must preserve non-secret nested settings');
} finally {
  if (original) Object.defineProperty(globalThis, 'localStorage', original);
  else Reflect.deleteProperty(globalThis, 'localStorage');
}

console.log('Backup credential exclusion: 40 assertions passed.');
