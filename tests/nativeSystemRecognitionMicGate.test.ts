import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sourcePath = resolve(
  process.cwd(),
  'android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java',
);
const source = readFileSync(sourcePath, 'utf8');
let assertions = 0;

function check(condition: boolean, label: string): void {
  assert.ok(condition, label);
  assertions += 1;
}

function section(start: string, end: string): string {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `Missing source section: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `Missing end marker: ${end}`);
  return source.slice(from, to);
}

const bridge = section(
  'public void startSystemRecognitionBridge(',
  'private SpeechRecognizer createPlatformSpeechRecognizerOnMain(',
);
const wait = section(
  'private void startSystemRecognitionBridgeWhenMicIdle(',
  'private void finishSystemRecognitionBridgeOnMain(',
);
const suppression = section(
  'public boolean shouldSuppressWakeAudio() {',
  'public ',
);
const commandFlow = section(
  'private void startCommandRecognitionInternal(\\n        CommandSpeechCallback callback,',
  'public void startWakeRecognitionWindow(',
);
const stop = section(
  'private void stopCommandRecognitionInternal(boolean onlyIfBackgroundBubble)',
  'public void startWakeRecognitionWindow(',
);
const state = section(
  'public AssistantAudioState getAudioState() {',
  'public void setProcessingState(',
);
const busy = section(
  'public boolean isCommandMicBusy() {',
  'public boolean isNativeTtsSpeaking()',
);

check(source.includes('private volatile boolean systemRecognitionBridgePendingOrActive = false;'),
  'System RecognitionService must reserve the shared mic while starting and listening');
check(suppression.includes('systemRecognitionBridgePendingOrActive'),
  'The wake AudioRecord loop must yield while the system bridge owns the mic');
check(state.includes('systemRecognitionBridgePendingOrActive'),
  'Audio status must report the pending system bridge as microphone-busy');
check(busy.includes('systemRecognitionBridgePendingOrActive'),
  'Public mic-busy state must include a pending system bridge');
check(bridge.includes('systemRecognitionBridgePendingOrActive || commandMicBusy'),
  'Duplicate system and active command recognition sessions must be rejected');
check(bridge.indexOf('cancelWakeTimeoutOnMain()') < bridge.indexOf('wakeSessionCounter.incrementAndGet()')
    && bridge.indexOf('wakeSessionCounter.incrementAndGet()') < bridge.indexOf('startSystemRecognitionBridgeWhenMicIdle('),
  'The previous wake recognition session must be invalidated before waiting to start the system session');
check(bridge.includes('if (micMode == MicMode.WAKE_LISTENING)'),
  'The previous wake recognizer must be destroyed before taking system recognition ownership');
check(wait.includes('wakeAudioRecordActive || AiForegroundService.isWakeAudioRecordActive()'),
  'The system bridge must wait until the shared wake AudioRecord is released');
check(wait.indexOf('wakeAudioRecordActive || AiForegroundService.isWakeAudioRecordActive()')
    < wait.indexOf('createPlatformSpeechRecognizerOnMain()'),
  'SpeechRecognizer must not be created before the wake recorder release check');
check(wait.includes('releaseRetries >= MAX_WAKE_MIC_RELEASE_RETRIES')
    && wait.includes('WAKE_MIC_RELEASE_RETRY_MS'),
  'Wake-mic release must have bounded retries');
check(wait.includes('stableIdleChecks < 3'),
  'The bridge must confirm three idle intervals to cover an in-flight AudioRecord open');
check(commandFlow.includes('if (systemRecognitionBridgePendingOrActive)'),
  'In-app command recognition must not overlap a pending system bridge');
check(wait.includes('finishSystemRecognitionBridgeOnMain(requestId)'),
  'Success, error and timeout paths must release the system bridge reservation');
check(stop.includes('cancelPendingSystemRecognitionBridgeOnMain()'),
  'Stopping recognition must invalidate a delayed system bridge start');

console.log(`Native system recognition mic gate: ${assertions} assertions passed.`);
