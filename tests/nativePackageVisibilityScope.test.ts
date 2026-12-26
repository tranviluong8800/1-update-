import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const bridge = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8',
);

const queriesStart = manifest.indexOf('<queries>');
const queriesEnd = manifest.indexOf('</queries>', queriesStart);
assert.ok(queriesStart >= 0 && queriesEnd > queriesStart, 'Android package visibility queries must remain declared.');
const queries = manifest.slice(queriesStart, queriesEnd);

assert.doesNotMatch(
  manifest,
  /<uses-permission[^>]*android\.permission\.QUERY_ALL_PACKAGES|android:name="android\.permission\.QUERY_ALL_PACKAGES"/,
  'App must not request broad QUERY_ALL_PACKAGES visibility.',
);
assert.match(queries, /<action android:name="android\.intent\.action\.MAIN"\s*\/>[\s\S]*?<category android:name="android\.intent\.category\.LAUNCHER"\s*\/>/,
  'Launcher intent query must keep user-launchable installed apps discoverable.');
for (const packageName of [
  'com.zing.zalo',
  'com.facebook.orca',
  'com.google.android.apps.messaging',
  'com.android.mms',
  'com.android.incallui',
  'com.google.android.dialer',
  'com.android.dialer',
  'com.VCB',
  'com.mbmobile',
  'vn.com.techcombank.bb.app',
  'com.mservice.momotransfer',
  'vn.com.vng.zalopay',
  'com.google.android.youtube',
  'com.spotify.music',
  'com.google.android.apps.maps',
]) {
  assert.ok(
    queries.includes(`<package android:name="${packageName}" />`),
    `Supported app visibility must retain the explicit query for ${packageName}.`,
  );
}

const getAppsStart = bridge.indexOf('public void getInstalledApps(PluginCall call)');
const getAppsEnd = bridge.indexOf('@PluginMethod', getAppsStart + 20);
assert.ok(getAppsStart >= 0 && getAppsEnd > getAppsStart, 'Native installed-app inventory method must remain.');
const getApps = bridge.slice(getAppsStart, getAppsEnd);
assert.ok(getApps.includes('pm.queryIntentActivities(launcherIntent, 0)'),
  'Installed-app inventory must query the launcher visibility contract.');
assert.ok(getApps.includes('launcherApps.getActivityList(null, profile)'),
  'Accessible cloned/work profiles must continue using LauncherApps.');
assert.ok(getApps.includes('pm.getInstalledApplications(PackageManager.GET_META_DATA)'),
  'Visible app metadata must still be read for selected and explicitly queried packages.');
assert.ok(getApps.includes('PackageManager filters this list to those'),
  'The source must document that Android package visibility filters the app inventory.');

const openByNameStart = bridge.indexOf('public void openAppByName(PluginCall call)');
const openByNameEnd = bridge.indexOf('@PluginMethod', openByNameStart + 20);
assert.ok(openByNameStart >= 0 && openByNameEnd > openByNameStart, 'Voice app-name lookup must remain available.');
const openByName = bridge.slice(openByNameStart, openByNameEnd);
assert.ok(openByName.includes('pm.getInstalledApplications(PackageManager.GET_META_DATA)'),
  'Voice app-name lookup must use the same Android-visible app set.');
assert.ok(openByName.includes('Launcher visibility is provided by the MAIN/LAUNCHER <queries> intent'),
  'Voice lookup must document the scoped visibility contract.');

console.log('Native package visibility scope: 26 assertions passed.');
