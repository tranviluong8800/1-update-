import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const foreground = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java',
  'utf8',
);
const bubble = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');

const wakeStart = foreground.indexOf('private void onNativeWakeWordConfirmed(');
const wakeEnd = foreground.indexOf('\n    private void launchAssistantActivityForWake(', wakeStart);
assert.ok(wakeStart >= 0 && wakeEnd > wakeStart, 'Native wake-word handler must exist.');
const wake = foreground.slice(wakeStart, wakeEnd);
const foregroundFastPath = wake.indexOf(
  'if (!locked && ViLuongBridgePlugin.isAppInForeground() && ViLuongBridgePlugin.isWebViewBridgeAlive())',
);
assert.ok(foregroundFastPath >= 0, 'Foreground WebView wake path must remain available.');
const foregroundBlockEnd = wake.indexOf('\n            }', foregroundFastPath + 10);
const foregroundBlock = wake.slice(foregroundFastPath, foregroundBlockEnd > foregroundFastPath ? foregroundBlockEnd + 14 : undefined);

assert.ok(
  foregroundBlock.includes('FloatingBubbleService.canDrawOverlaySafely(')
    && foregroundBlock.includes('FloatingBubbleService.startWakeSession(')
    && foregroundBlock.includes('cleanRem,')
    && foregroundBlock.includes('"wake_word"'),
  'When overlay permission exists, an in-app wake must create the native bubble session before routing the transcript.',
);
assert.ok(
  foregroundBlock.includes('if (cleanRem.isEmpty())')
    && foregroundBlock.includes('ViLuongBridgePlugin.emitLockScreenWakeEvent(false, true, "", "wake_word")'),
  'A wake-only phrase must show the bubble and let its single native recognizer own follow-up listening.',
);
assert.ok(
  foregroundBlock.includes('ViLuongBridgePlugin.emitNativeVoiceCommand(0L, cleanRem, false, "wake_word")'),
  'The sessionId=0 fallback may only be used when overlay permission is unavailable.',
);

const bubbleStart = bubble.indexOf('public static long startWakeSession(');
const bubbleEnd = bubble.indexOf('\n    public static void acknowledgeJsCommand(', bubbleStart);
assert.ok(bubbleStart >= 0 && bubbleEnd > bubbleStart, 'Native wake session API must exist.');
const startSession = bubble.slice(bubbleStart, bubbleEnd);
assert.ok(
  startSession.includes('EXTRA_START_LISTENING, true')
    && startSession.includes('beginWakeSessionOnMain('),
  'The bubble wake session must keep its existing single native microphone path.',
);

const appListener = app.indexOf(".addListener('nativeVoiceCommand',");
const appListenerEnd = app.indexOf("\n      })", appListener);
assert.ok(appListener >= 0 && appListenerEnd > appListener, 'App must keep the native voice command listener.');
const listener = app.slice(appListener, appListenerEnd);
assert.ok(
  listener.includes('if (sessionId > 0)')
    && listener.includes('setActiveNativeBubbleSession(sessionId)')
    && listener.includes("nativeUpdateFloatingBubbleState('thinking'"),
  'The same positive native session ID must connect the command response to the visible bubble state.',
);

assert.ok(
  wake.includes('FloatingBubbleService.startWakeSession(AiForegroundService.this, cleanRem, locked, "wake_word")')
    && wake.includes('ViLuongVoiceInteractionService.showLockScreenWakeSession(cleanRem, sessionId)'),
  'The lock-screen wake path must continue creating the native bubble before the system-owned lock-screen Activity handoff.',
);

console.log('Native wake-word bubble visibility and session ownership: all assertions passed.');
