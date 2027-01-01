import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java',
), 'utf8');

const marker = 'private void startCommandRecognitionInternal(';
const starts: number[] = [];
let cursor = -1;
while ((cursor = source.indexOf(marker, cursor + 1)) >= 0) starts.push(cursor);
assert.ok(starts.length >= 3, 'Command recognition overloads must remain available');
const start = starts[starts.length - 1];
const end = source.indexOf('public void stopCommandRecognition()', start);
assert.notEqual(end, -1, 'Command recognition section end marker must exist');
const body = source.slice(start, end);

const bridgeBusy = body.indexOf('if (systemRecognitionBridgePendingOrActive)');
const commandBusy = body.indexOf('if (commandMicBusy || micMode == MicMode.COMMAND_LISTENING)');
const waitWake = body.indexOf('if (wakeCaptureStillActive && waitRetries < MAX_WAKE_MIC_RELEASE_RETRIES)');
const timeoutWake = body.indexOf('if (wakeCaptureStillActive)', waitWake + 1);
const createRecognizer = body.indexOf('createPlatformSpeechRecognizerOnMain()');

assert.ok(bridgeBusy >= 0 && bridgeBusy < createRecognizer,
  'In-app recognition must reject while system RecognitionService owns the mic');
assert.ok(commandBusy > bridgeBusy && commandBusy < createRecognizer,
  'Concurrent tab/bubble command sessions must be rejected');
assert.ok(waitWake > commandBusy && waitWake < createRecognizer,
  'Command recognition must wait while the service AudioRecord or its capture worker is active');
assert.ok(source.includes('private static final int MAX_WAKE_MIC_RELEASE_RETRIES = 100;'),
  'Slow vendor AudioRecord shutdown must get a bounded 6-second handoff window without opening a competing mic engine');
assert.ok(body.indexOf('WAKE_MIC_RELEASE_RETRY_MS', waitWake) < createRecognizer,
  'Wake mic release retries must be delayed instead of opening a second engine');
assert.ok(timeoutWake > waitWake && timeoutWake < createRecognizer,
  'Command recognition must fail closed after bounded wake-mic release retries');
const timeoutBody = body.slice(timeoutWake, createRecognizer);
assert.ok(timeoutBody.includes('SpeechRecognizer.ERROR_RECOGNIZER_BUSY'),
  'Unreleased wake AudioRecord/worker must report recognizer busy');
assert.ok(timeoutBody.includes('callback.onError'),
  'The failed command request must notify its callback');
assert.ok(body.indexOf('wakeReleasePendingForSpeech = false;', timeoutWake) < createRecognizer,
  'Timed-out release must clear the pending handoff flag');
assert.ok(body.indexOf('destroyActiveRecognizerOnMain();') < createRecognizer,
  'Any previous SpeechRecognizer must be destroyed before a new one is created');
assert.ok(body.indexOf('micMode = MicMode.COMMAND_LISTENING;') < createRecognizer,
  'Command ownership state must be set before starting SpeechRecognizer');

const service = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java',
), 'utf8');
const pauseStart = service.indexOf('public static void setWakeListenerPaused(boolean paused)');
const pauseEnd = service.indexOf('\n    public static ', pauseStart + 1);
assert.ok(pauseStart >= 0 && pauseEnd > pauseStart,
  'Shared wake-listener pause handoff must remain available');
const pauseHandoff = service.slice(pauseStart, pauseEnd);
assert.ok(pauseHandoff.includes('if (effectivePaused)'),
  'Any explicit command-recognition pause must stop the wake recorder');
assert.ok(pauseHandoff.includes('svc.stopWakeAudioLoopAndReleaseMic();'),
  'In-app mic requests must release the background AudioRecord before SpeechRecognizer starts');
assert.ok(!pauseHandoff.includes('FloatingBubbleService.isSessionActive()'),
  'Microphone release must not depend on whether the request opened a floating bubble');

const bridge = readFileSync(resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
), 'utf8');
const nativeSpeechStart = bridge.indexOf('public void startNativeSpeechRecognition(PluginCall call)');
const nativeSpeechEnd = bridge.indexOf('\n    @PluginMethod', nativeSpeechStart + 1);
assert.ok(nativeSpeechStart >= 0 && nativeSpeechEnd > nativeSpeechStart,
  'Native in-app speech recognition bridge must exist');
const nativeSpeech = bridge.slice(nativeSpeechStart, nativeSpeechEnd);
assert.ok(nativeSpeech.indexOf('AiForegroundService.setWakeListenerPaused(true)')
    < nativeSpeech.indexOf('startCommandRecognition('),
  'The in-app mic must yield the background wake recorder before requesting SpeechRecognizer');

console.log('Native command recognition single-mic gate: 15 assertions passed.');
