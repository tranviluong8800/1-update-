import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt', 'utf8');
const drive = readFileSync('src/components/GoogleDriveSyncPanel.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');

assert.ok(native.includes('Tự đồng bộ khách hàng vào Danh bạ'), 'Native Settings must expose automatic customer contact sync.');
assert.ok(native.includes('vl-native-settings-contact-sync-toggle'), 'Native Settings must dispatch an explicit contact-sync toggle.');
assert.ok(native.includes('vl_native_settings_contact_sync_result'), 'Native Settings must receive permission and sync status.');
assert.ok(native.includes('autoSyncCustomersToContacts = saved.optBoolean("autoSyncCustomersToContacts", false)'), 'Native Settings must load the persisted toggle.');
assert.ok(app.includes('nativeRequestWriteContactsPermission'), 'App must request Contacts permission before enabling sync.');
assert.ok(app.includes('nativeSyncCustomerToPhoneContacts(name, phone)'), 'Native customer sync must use the existing phone-contact bridge.');
assert.ok(app.includes('settings.autoSyncCustomersToContacts !== true'), 'Native customer sync must only run when explicitly enabled.');
assert.ok(app.includes('!businessHydrationReady || !isNativeAndroid()'), 'Native contact sync must wait until Room data hydration is complete.');
assert.ok(!app.includes('}, [appReady, businessHydrationReady, customers, settings.autoSyncCustomersToContacts]);'), 'Native contact effect must not reference a later-declared appReady state.');
assert.ok(app.includes('processedNativeContactSyncKeysRef.current.has(key)'), 'Native sync must deduplicate already processed customer records.');
assert.ok(app.indexOf('if (result.created) created += 1;') < app.indexOf('if (cancelled) return;', app.indexOf('const result = await nativeSyncCustomerToPhoneContacts')), 'A completed contact write must be recorded before a cancelled batch exits.');
assert.ok(app.includes('vl-native-settings-contact-sync-toggle'), 'App must handle the Native toggle event.');
assert.ok(drive.includes('isNativeAndroid() || settings?.autoSyncCustomersToContacts'), 'The Web panel must not start a second contact-sync loop on Android.');
assert.ok(bridge.includes('export async function nativeRequestWriteContactsPermission()'), 'The existing just-in-time Contacts permission API must be reused.');
assert.ok(bridge.includes('export async function nativeSyncCustomerToPhoneContacts('), 'The existing customer-to-contacts API must be reused.');
console.log('Native customer contact sync parity: 12 assertions passed.');
