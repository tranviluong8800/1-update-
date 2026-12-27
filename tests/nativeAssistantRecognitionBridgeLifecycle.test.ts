import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');

const start = bridge.indexOf('export function createUnifiedSpeechRecCtor()');
const end = bridge.indexOf('\nexport async function nativePickDeviceContact', start);
assert.ok(start >= 0 && end > start, 'Unified recognition wrapper must exist.');
const wrapper = bridge.slice(start, end);

assert.ok(wrapper.includes('if (isNativeAndroid() && ViLuongBridge?.startNativeSpeechRecognition)'),
  'Android must select the Native SpeechRecognizer bridge before any browser fallback.');
assert.ok(wrapper.includes('return getBrowserSpeechRecCtor();'),
  'Browser recognition must remain available only as the non-Native fallback.');
assert.ok(wrapper.includes("'nativeSpeechResult'") && wrapper.includes("'nativeSpeechError'")
  && wrapper.includes("'nativeSpeechEnd'") && wrapper.includes("'nativeSpeechState'"),
  'The Native wrapper must subscribe to result, error, end and lifecycle events.');
assert.ok(wrapper.includes('data.sessionId !== this.activeSessionId'),
  'Late events from older recognizer sessions must be ignored.');
assert.ok(wrapper.includes('this.activeSessionId = res.sessionId'),
  'The wrapper must bind itself to the session ID returned by Android.');
assert.ok(wrapper.includes('if (this.stopped) {') && wrapper.includes('stopNativeSpeechRecognition?.('),
  'A stop during asynchronous startup must stop the session after its ID becomes available.');
assert.ok(wrapper.includes('const shouldStopNative = this.startInFlight || sessionId !== null'),
  'Stopping during startup must not leave a delayed native microphone session running.');
assert.ok(wrapper.includes('this.cleanupHandles();'),
  'All native event listeners must be removed when the wrapper ends or stops.');
assert.ok(wrapper.includes('private cleanupHandles()'),
  'Listener cleanup must be centralized and repeat-safe.');
assert.ok(wrapper.includes('audioTaskManager.setVoiceMicStage(\'IDLE\')'),
  'Native stop/end must return the shared microphone UI state to idle.');
assert.ok(assistant.includes('const SpeechRec = createUnifiedSpeechRecCtor();'),
  'The existing assistant UI must continue to use the unified Native/browser recognition adapter.');
assert.ok(assistant.includes('if (!isNativeAndroid()) {\n      await requestAecMicrophone();'),
  'Browser AEC capture must not open a second microphone engine on Android.');
assert.ok(assistant.includes('!isNativeAndroid() &&\n      !micPaused'),
  'The passive browser wake-word loop must stay disabled on Native Android.');

console.log('Native Assistant recognition bridge lifecycle: 13 assertions passed.');
