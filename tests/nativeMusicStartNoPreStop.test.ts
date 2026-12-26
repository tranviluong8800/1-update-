import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const plugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const service = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');
const mediaStore = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');

const stopOwnerStart = mediaStore.indexOf('function stopCurrentMediaEngines(): void {');
const stopOwnerEnd = mediaStore.indexOf('\n}', stopOwnerStart);
assert.ok(stopOwnerStart >= 0 && stopOwnerEnd > stopOwnerStart, 'Shared media stop owner must exist.');
const stopOwner = mediaStore.slice(stopOwnerStart, stopOwnerEnd);
assert.ok(!stopOwner.includes('nativeControlMusicPlayback'), 'The store must not send a duplicate direct Native STOP.');
assert.ok(stopOwner.includes("emitCommand({ target: 'music', type: 'stop' })"), 'Native Music stop must be routed through the mounted player owner.');
assert.ok(stopOwner.includes("emitCommand({ target: 'video', type: 'stop' })"), 'Video engine must still receive its stop command.');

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
assert.ok(prepare.includes('player = nextPlayer;'), 'The service must publish the exact managed MediaPlayer instance.');
assert.ok(prepare.includes('if (player != mp || generation != playerGeneration) return;'), 'Late prepared callbacks from a released player must be ignored.');
assert.ok(prepare.includes('if (player != mp || generation != playerGeneration) return true;'), 'Late error callbacks from a released player must be ignored.');
assert.ok(service.includes('private long playerGeneration = 0L;'), 'Player replacement must have a monotonically increasing lifecycle generation.');
assert.ok(service.includes('playerGeneration++;'), 'Releasing a player must invalidate queued callbacks.');
assert.ok(service.includes('handleAudioFocusChange(change)'), 'AudioFocus callbacks must be contained by the service lifecycle guard.');
assert.ok(service.includes('catch (Throwable callbackError)'), 'OEM callback failures must not escape the native service callback.');
assert.ok(service.includes('private boolean isPlayerPlayingSafely()'), 'Native player state reads must be guarded against OEM IllegalStateException.');
assert.ok(service.includes('private void pausePlayerSafely()'), 'Pause callbacks must not query or pause a released MediaPlayer directly.');
assert.ok(service.includes('private void seekPlayerSafely(long positionMs)'), 'Seek callbacks must use the guarded player owner.');
assert.ok(service.includes('boolean playing = isPlayerPlayingSafely();'), 'Foreground notification state must use guarded player reads.');
assert.ok(prepare.includes('managedPlayer.prepareAsync();'), 'The managed player must retain asynchronous preparation.');
console.log('Native Music single-owner stop and player-lifecycle guards: 23 assertions passed.');
