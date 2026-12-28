import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const assistantTab = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const bubble = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java',
  'utf8',
);

const holdStart = app.indexOf('const beginAssistantNavHold = () =>');
const holdEnd = app.indexOf('const endAssistantNavHold = () =>', holdStart);
assert.ok(holdStart >= 0 && holdEnd > holdStart, 'Assistant nav long-press handler must exist.');
const holdHandler = app.slice(holdStart, holdEnd);

assert.ok(!holdHandler.includes("if (activeTab === 'assistant') return;"), 'Long-press must work even while the Assistant tab is active.');
assert.ok(holdHandler.includes("bridge.showFloatingBubble({"), 'Long-press outside the Assistant tab must request the existing native floating bubble.');
assert.ok(holdHandler.includes("trigger: 'nav_hold'"), 'The floating bubble must identify navigation long-press as its trigger.');
assert.ok(!app.includes("new CustomEvent('vl-assistant-nav-hold')"), 'The old web-tab listener event must not start a second microphone session.');
assert.ok(!assistantTab.includes("window.addEventListener('vl-assistant-nav-hold'"), 'The hidden Assistant tab must not react to navigation long-press.');
assert.ok(bubble.includes('AudioCoordinator.getInstance(this)'), 'The floating bubble must use the shared native AudioCoordinator.');
assert.ok(bubble.includes('armSilenceTimeoutOnMain(sessionId, silenceTimeoutMs)'), 'The native bubble must arm its existing silence timeout.');
assert.ok(bubble.includes('finishAndHideSessionOnMain(sessionId, true)'), 'Silence timeout must finish and hide the floating bubble.');

console.log('Assistant nav long-press bubble behavior: 8 assertions passed.');
