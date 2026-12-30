import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const logo = readFileSync('src/components/VLAssistantLogo.tsx', 'utf8');
const logoData = readFileSync('src/assets/vlAssistantLogo.ts', 'utf8');
const navCss = readFileSync('src/index.css', 'utf8');
const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java', 'utf8');
const nativeAsset = readFileSync('android/app/src/main/assets/viluong_assistant_mark.png');

assert.ok(!app.includes('FloatingAssistantBubble') && !app.includes('nativeBubbleOverlayActive'), 'React must not mount or track a second floating assistant overlay.');
assert.ok(!app.includes('wakeTestSignal') && !app.includes('wakeTestRemainder'), 'React must not retain the removed floating-bubble wake trigger state.');
assert.ok(app.includes('bridge.showFloatingBubble({') && app.includes('triggerAssistantWakeSession'), 'Manual wake requests must open the native singleton service directly.');
assert.ok(!app.includes('/viluong_business_icon.png'), 'The legacy floating assistant image must not be referenced by App.');
assert.ok(app.includes("import { VLAssistantLogo } from './components/VLAssistantLogo'"), 'Desktop and mobile navigation must use the shared VL logo.');
assert.ok((app.match(/label: 'Trợ lý AI'/g) || []).length === 1, 'The seven-tab navigation keeps one centered assistant tab.');
assert.ok(assistant.includes('state="listening"'), 'Listening stage must use the shared VL logo.');
assert.ok(assistant.includes("state={speakingGlow ? 'speaking' : 'thinking'}"), 'Thinking and assistant TTS must use the shared VL logo states.');
assert.ok(logo.includes("'idle' | 'listening' | 'thinking' | 'speaking'"), 'The shared logo component must expose all four visual states.');

assert.match(navCss, /\.vl-electric-arc\s*\{[^}]*animation:\s*vl-electric-flow 2\.8s linear infinite, vl-electric-flicker 1\.8s ease-in-out infinite/s, 'Assistant logo electric arcs animate in idle state.');
assert.match(navCss, /\.vl-electric-highlight\s*\{[^}]*animation:\s*vl-electric-flow 1\.5s linear infinite reverse/s, 'Assistant logo electric highlights animate in idle state.');
assert.match(navCss, /\.vl-electric-branch\s*\{[^}]*animation:\s*vl-electric-flicker 1\.1s steps\(2, end\) infinite/s, 'Assistant logo electric branches animate in idle state.');
assert.match(navCss, /\.vl-electric-spark\s*\{[^}]*animation:\s*vl-electric-spark 1\.2s ease-in-out infinite alternate/s, 'Assistant logo sparks animate in idle state.');
assert.match(navCss, /\.vl-assistant-wave-bar\s*\{[^}]*animation:\s*vl-assistant-wave-pulse \.68s ease-in-out infinite alternate/s, 'Assistant logo audio wave animates in idle state.');

assert.ok(logoData.includes("'/viluong_assistant_mark.png'"), 'The Web UI must use the original transparent VL assistant mark.');
assert.ok(nativeAsset.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), 'The Android asset must be the original PNG mark.');
assert.ok(native.includes('viluong_assistant_mark.png') && !native.includes('viluong_business_icon.png'), 'Native bubble must load the original shared VL mark instead of a corrupted derivative or legacy icon.');
assert.ok(native.includes('previous.removeOverlayImmediatelyOnMain()'), 'A previous service instance must detach its overlay before a new owner is accepted.');
assert.ok(native.includes('if (activeService == this)'), 'An old service instance must not clear the newer singleton owner.');
for (const state of ['IDLE', 'LISTENING', 'THINKING', 'SPEAKING']) {
  assert.ok(native.includes('BubbleState.' + state), 'Native animation/state machine must retain ' + state + '.');
}
assert.ok(!app.includes('setAssistantStopSignal') && app.includes('void nativeStopAssistantSpeechOnly();'), 'Assistant Work cancellation must stop native assistant speech without a React bubble.');
console.log('VL assistant shared logo and singleton overlay contract: 15+ assertions passed.');
