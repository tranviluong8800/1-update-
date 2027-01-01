import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const shopProfile = readFileSync('src/services/shopLocationService.ts', 'utf8');
const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');

assert.ok(native.includes('Lấy GPS hiện tại làm cửa hàng'), 'Native Settings must expose the shop GPS action.');
assert.ok(native.includes('vl-native-settings-use-shop-gps'), 'Native Settings must dispatch the shared shop GPS action.');
assert.ok(native.includes('vl_native_settings_shop_gps_result'), 'Native Settings must receive GPS completion/error status.');
assert.ok(native.includes('shopLat = if (saved.has("shopLat")'), 'Native Settings must display the saved shop latitude.');
assert.ok(native.includes('shopLon = if (saved.has("shopLon")'), 'Native Settings must display the saved shop longitude.');
assert.ok(app.includes("window.addEventListener('vl-native-settings-use-shop-gps'"), 'The React app must handle the Native shop GPS action.');
assert.ok(app.includes('const gps = await nativeGetCurrentGps();'), 'The location action must reuse the existing Capacitor/native GPS implementation.');
assert.ok(app.includes('const resolvedAddress = await osmReverseGeocode(lat, lon)'), 'The location action must reverse-geocode the selected coordinates.');
assert.ok(app.includes('saveShopLocationProfile({'), 'The location action must persist the shared shop profile.');
assert.ok(app.includes('shopAddressConfigured: true'), 'A successful location save must mark the shop address as configured.');
assert.ok(bridge.includes('export async function nativeGetCurrentGps()'), 'The existing Native GPS API must remain the data source.');
assert.ok(shopProfile.includes('export async function saveShopLocationProfile'), 'The existing shop profile store must be reused.');

assert.ok(tabWeb.includes('nativeIsGpsEnabled()'), 'Tab Web must observe Android GPS enabled/disabled state.');
assert.ok(tabWeb.includes('nativeGetCurrentGps()'), 'Tab Web must request the current Android location while directions are visible.');
assert.ok(tabWeb.includes("activeEmbed?.type !== 'maps_directions'"), 'GPS synchronization must be scoped to the directions map.');
assert.ok(tabWeb.includes("parsed.searchParams.set(originKey, lat + ',' + lon)"), 'A successful GPS fix must update the map route origin coordinates.');
assert.ok(tabWeb.includes('gpsSyncAttemptedRef.current = false'), 'GPS synchronization must be retryable after Android location is switched back on.');

console.log('Native Settings and Tab Web GPS parity assertions passed.');
