import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const coordinator = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java',
  'utf8',
);
const bubble = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java',
  'utf8',
);

const holdStart = app.indexOf('const beginAssistantNavHold = () =>');
const holdEnd = app.indexOf('const endAssistantNavHold = () =>', holdStart);
assert.ok(holdStart >= 0 && holdEnd > holdStart, 'Navigation long-press handler must exist.');
const hold = app.slice(holdStart, holdEnd);
assert.match(hold, /bridge\.showFloatingBubble\(\{[\s\S]*?trigger: 'nav_hold'/);
assert.match(hold, /setActiveNativeBubbleSession\(result\.sessionId\)/,
  'The held navigation button must register the native session returned by the bridge.');
const navStateListenerStart = app.indexOf(".addListener('floatingBubbleState',");
const navStateListenerEnd = app.indexOf("\n      })", navStateListenerStart);
assert.ok(navStateListenerStart >= 0 && navStateListenerEnd > navStateListenerStart);
assert.match(app.slice(navStateListenerStart, navStateListenerEnd),
  /vl-assistant-nav-listening-state[\s\S]*?st === 'listening'/,
  'The center navigation button must only show its listening state after the native recognizer reports ready.');

const start = bubble.indexOf('private void beginWakeSessionOnMain(');
const startEnd = bubble.indexOf('private void dispatchTranscriptOnMain(', start);
assert.ok(start >= 0 && startEnd > start, 'Native bubble session start section must exist.');
const session = bubble.slice(start, startEnd);
const startupTimerAt = session.indexOf('armMicStartupTimeoutOnMain(sessionId)');
const micCallAt = session.indexOf('.startBackgroundCommandRecognition(');
assert.ok(startupTimerAt >= 0 && startupTimerAt < micCallAt,
  'The startup watchdog must run while the mic is being acquired.');
assert.ok(!session.slice(0, micCallAt).includes('armSilenceTimeoutOnMain(sessionId, silenceTimeoutMs)'),
  'The configured user silence timeout must not start before the recognizer request.');
const onReadyAt = session.indexOf('public void onReady()');
const onBeginningAt = session.indexOf('public void onBeginningOfSpeech()', onReadyAt);
assert.ok(onReadyAt >= micCallAt && onBeginningAt > onReadyAt,
  'The native ready callback must be wired after the recognizer start request.');
const readyCallback = session.slice(onReadyAt, onBeginningAt);
assert.match(readyCallback, /commandRecognitionReadyForSession = true;[\s\S]*?armSilenceTimeoutOnMain\(sessionId, silenceTimeoutMs\)/,
  'The user silence timeout must begin only inside the recognizer ready callback.');
assert.match(bubble, /MIC_ACQUIRE_TIMEOUT_MS = 40000L/);
assert.match(bubble, /private void armMicStartupTimeoutOnMain\(long sessionId\)/);
assert.match(bubble, /Micro chưa sẵn sàng\. Kiểm tra dịch vụ nhận giọng nói\./);

assert.match(coordinator, /private final AtomicLong backgroundCommandRequestCounter = new AtomicLong\(0L\)/);
assert.match(coordinator, /startBackgroundCommandRecognition\(CommandSpeechCallback callback, long diagnosticSessionId\)/,
  'Native mic diagnostics must be correlated with the bubble session id.');
assert.match(coordinator, /backgroundRequestId != backgroundCommandRequestCounter\.get\(\)/,
  'Delayed mic acquisition retries must abort after the bubble session is closed.');
assert.match(coordinator, /background_request_cancelled_before_mic_owner/,
  'Stopping the bubble must invalidate the pending request before mic ownership is claimed.');
assert.match(coordinator, /public void stopBackgroundCommandRecognition\(\) \{\s*\/\/ Do not wait for the main-thread cleanup to revoke a pending mic hand-off\.\s*backgroundCommandRequestCounter\.incrementAndGet\(\);/,
  'The stop call must invalidate queued retries synchronously before posting main-thread cleanup.');
assert.match(coordinator, /notificationTtsWaitRetries, backgroundRequestId/,
  'Wake AudioRecord retries must preserve the same cancellable request token.');

const genericStopStart = coordinator.indexOf('public void stopCommandRecognition() {');
const bubbleStopStart = coordinator.indexOf('public void stopBackgroundCommandRecognition()', genericStopStart);
assert.ok(genericStopStart >= 0 && bubbleStopStart > genericStopStart);
const genericStop = coordinator.slice(genericStopStart, bubbleStopStart);
assert.doesNotMatch(genericStop, /backgroundCommandRequestCounter\\.incrementAndGet\\(\\)/,
  'A regular tab/system stop must not cancel a pending bubble mic request.');
const bubbleStopEnd = coordinator.indexOf('private void stopCommandRecognitionInternal(', bubbleStopStart);
const bubbleStop = coordinator.slice(bubbleStopStart, bubbleStopEnd);
assert.match(bubbleStop, /backgroundCommandRequestCounter\\.incrementAndGet\\(\\)/,
  'Only a background-bubble stop should invalidate its pending mic request.');

console.log('Assistant navigation long-press mic startup regression: all assertions passed.');
