import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const service = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');

const start = bridge.indexOf('export async function nativeStartMusicPlayback(');
const end = bridge.indexOf('export async function nativeControlMusicPlayback(', start);
assert.ok(start >= 0 && end > start, 'Native music start wrapper must exist.');
const startFlow = bridge.slice(start, end);
assert.ok(startFlow.includes('ViLuongBridge.startNativeMusicPlayback('), 'Native start wrapper must invoke the service start method.');
assert.ok(!startFlow.includes("controlNativeMusicPlayback({ action: 'stop' })"), 'Starting a new queue must not launch an empty foreground-service STOP first.');

const pluginStart = plugin.slice(plugin.indexOf('public void startNativeMusicPlayback('), plugin.indexOf('public void controlNativeMusicPlayback('));
assert.ok(pluginStart.includes('startForegroundService(intent)'), 'Native music start must promote the playback service through the foreground-service API.');

const onStart = service.slice(service.indexOf('@Override public int onStartCommand('), service.indexOf('private void prepareCurrent()'));
assert.ok(onStart.includes('if (A_START.equals(action))'), 'Playback service must handle the new queue action.');
assert.ok(onStart.includes('startForeground(NOTIFICATION_ID, buildNotification())'), 'Playback service must enter foreground before preparing media.');
assert.ok(onStart.includes('prepareCurrent();'), 'The new queue must prepare through the existing player lifecycle.');

const prepare = service.slice(service.indexOf('private void prepareCurrent()'), service.indexOf('private void handle('));
assert.ok(prepare.includes('releasePlayer();'), 'Preparing a replacement queue must release the previous MediaPlayer before creating a new one.');
assert.ok(prepare.includes('player = new MediaPlayer();'), 'Replacement playback must create exactly through the managed service player path.');
console.log('Native Music foreground-service start ordering: 7 assertions passed.');
