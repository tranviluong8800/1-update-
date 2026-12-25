import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business');
const audio = readFileSync(resolve(root, 'AudioCoordinator.java'), 'utf8');
const service = readFileSync(resolve(root, 'ViLuongRecognitionService.java'), 'utf8');

const stopStart = audio.indexOf('public void stopSystemRecognitionListening()');
const commandStopStart = audio.indexOf('public void stopCommandRecognition()', stopStart);
assert.ok(stopStart >= 0 && commandStopStart > stopStart,
  'System RecognitionService stop-listening path must be a separate coordinator method');
const stopMethod = audio.slice(stopStart, commandStopStart);
assert.ok(stopMethod.includes('activeRecognizer.stopListening()'),
  'System stop-listening must ask the recognizer to finalize captured speech');
assert.ok(stopMethod.includes('systemRecognitionBridgePendingOrActive'),
  'Stop-listening must only affect the currently owned system bridge');
assert.ok(stopMethod.includes('systemRecognitionStopRequested = true'),
  'A stop arriving while mic ownership is being transferred must be remembered');
assert.ok(!stopMethod.includes('commandSessionCounter.incrementAndGet()'),
  'Stop-listening must not invalidate the callback session');
assert.ok(!stopMethod.includes('cancelPendingSystemRecognitionBridgeOnMain()'),
  'Stop-listening must not cancel the active bridge reservation');
assert.ok(!stopMethod.includes('destroyActiveRecognizerOnMain()'),
  'Stop-listening must preserve the recognizer until final results or error');

const cancelStart = service.indexOf('protected void onCancel(Callback listener)');
const stopServiceStart = service.indexOf('protected void onStopListening(Callback listener)');
assert.ok(cancelStart >= 0 && stopServiceStart > cancelStart,
  'RecognitionService must keep distinct cancel and stop-listening callbacks');
const cancel = service.slice(cancelStart, stopServiceStart);
const stopServiceEnd = service.indexOf('\n    }', stopServiceStart + 1);
const stopService = service.slice(stopServiceStart, stopServiceEnd);
assert.ok(cancel.includes('existing.stopCommandRecognition()'),
  'Explicit onCancel must still cancel and destroy the recognition session');
assert.ok(stopService.includes('existing.stopSystemRecognitionListening()'),
  'onStopListening must use the non-cancelling stop path');
assert.ok(!stopService.includes('stopCommandRecognition()'),
  'Normal onStopListening must not call the cancellation path');

const bridgeStart = audio.indexOf('private void startSystemRecognitionBridgeWhenMicIdle(');
const finishStart = audio.indexOf('private void finishSystemRecognitionBridgeOnMain(', bridgeStart);
assert.ok(bridgeStart >= 0 && finishStart > bridgeStart, 'System recognition bridge body must exist');
const bridge = audio.slice(bridgeStart, finishStart);
assert.ok(bridge.includes('activeRecognizer.startListening(recIntent)'),
  'Delegated platform recognizer must still start normally');
assert.ok(bridge.includes('if (systemRecognitionStopRequested)'),
  'A stop received during mic-release wait must be applied after recognizer startup');
assert.ok(bridge.includes('activeRecognizer.stopListening()'),
  'Deferred stop must request recognition finalization, not cancellation');
assert.ok(audio.includes('systemRecognitionStopRequested = false'),
  'The deferred-stop flag must be reset on session start and completion');

console.log('Native RecognitionService stop/cancel ownership: 13 assertions passed.');
