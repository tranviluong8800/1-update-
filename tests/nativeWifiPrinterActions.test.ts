import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const router = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeShellActionRouter.kt',
  'utf8',
);
const settings = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);

assert.ok(router.includes('"settings:scanWifiPrinters"') && router.includes('scanLocalPrinters()'),
  'Native Settings printer discovery must use the Android local-network scanner.');
assert.ok(router.includes('"settings:testWifiPrinter"') && router.includes('testPrinterPort(ip, port)'),
  'Native Settings must test a specific printer IP and TCP port.');
assert.ok(router.includes('listOf(9100, 631, 515)'),
  'Discovery must check common RAW, IPP and LPD printer ports.');
assert.ok(router.includes('Executors.newFixedThreadPool(24)') &&
  router.includes('invokeAll(tasks, 7, TimeUnit.SECONDS)'),
  'Wi-Fi printer discovery must be bounded and time-limited.');
assert.ok(router.includes('first == 10 || first == 192 && second == 168 || first == 172 && second in 16..31'),
  'Printer discovery must remain inside private IPv4 networks.');
assert.ok(router.includes('setRequestProperty') === false,
  'Printer discovery must not send credentials or API tokens to local printer addresses.');
assert.ok(settings.includes('sendSettingsAction("settings:scanWifiPrinters")') &&
  settings.includes('sendSettingsAction("settings:testWifiPrinter"'),
  'Native Settings buttons must be connected to the native printer handlers.');

console.log('Native Wi-Fi printer discovery and TCP test contracts passed.');
