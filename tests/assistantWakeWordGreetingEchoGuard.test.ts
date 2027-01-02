import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const engine = readFileSync('src/utils/assistantEngine.ts', 'utf8');
const tab = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const audio = readFileSync('android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java', 'utf8');
const nativeWake = readFileSync('android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java', 'utf8');
const offlineKws = readFileSync('android/app/src/main/java/com/viluong/ai/business/OfflineKwsEngine.java', 'utf8');

for (const alias of ['o ke tro ly', 'oke tro ly', 'okay tro ly', 'okie tro ly', 'o ky tro ly', 'ke tro ly']) {
  assert.ok(engine.includes("'" + alias + "'"), 'JavaScript wake matcher must recognize ' + alias);
}
assert.ok(engine.includes('function sanitizeWakeRemainder'),
  'JavaScript wake extraction must sanitize a standalone polite filler.');
assert.ok(nativeWake.includes('private static String sanitizeWakeRemainder'),
  'Native wake extraction must sanitize a standalone polite filler.');
assert.ok(!nativeWake.includes('noAccent.equals("ok tro ly oi")'),
  'A polite "OK trợ lý ơi" wake phrase must not be rejected.');
assert.ok(!offlineKws.includes('norm.equals("ok tro ly oi")'),
  'Offline KWS must accept the polite wake phrase and let wake extraction remove its filler.');
assert.ok(tab.includes('if (isExactWakeWord(text) && !extractAfterWakeWord(text))'),
  'handleSend must stop wake-only text before adding a user message or running knowledge lookup.');
assert.ok(tab.includes('isExactWakeWord(rawTranscript)'),
  'The active command recognizer must ignore wake-only final transcripts.');
assert.ok(audio.includes('COMMAND_POST_TTS_ECHO_COOLDOWN_MS = 650L'),
  'The command microphone must wait for the greeting TTS acoustic tail.');
assert.ok(audio.includes('"assistant_tts_echo_cooldown"'),
  'The microphone handoff wait must be visible in diagnostic logs.');
console.log('Wake-only transcript and assistant greeting echo regression checks passed.');
