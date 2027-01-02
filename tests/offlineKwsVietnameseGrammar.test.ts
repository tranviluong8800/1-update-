import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const engine = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/OfflineKwsEngine.java',
  'utf8',
);

const grammarStart = engine.indexOf('private String buildGrammarJson(');
const grammarEnd = engine.indexOf('\n    public synchronized KwsMatchResult feedAudio(', grammarStart);
assert.ok(grammarStart >= 0 && grammarEnd > grammarStart,
  'Offline Vosk wake-word grammar builder must exist.');
const grammar = engine.slice(grammarStart, grammarEnd);

for (const phrase of [
  'ok trợ lý',
  'ô kê trợ lý',
  'okê trợ lý',
  'okay trợ lý',
  'okie trợ lý',
  'o ky trợ lý',
  'kê trợ lý',
  'hey vĩ lương',
  'hây vĩ lương',
]) {
  assert.ok(grammar.includes(`"${phrase}"`),
    `Vosk grammar must include the Vietnamese wake-word spelling: ${phrase}`);
}

assert.ok(grammar.includes('addGrammarPhraseVariants(phrases, customWakeKey)'),
  'A user-customized wake phrase must also get its accentless grammar variant.');
assert.ok(grammar.includes('phrases.add(withoutAccents)'),
  'Accentless variants must be added to the constrained Vosk grammar.');
assert.ok(grammar.includes('phrases.add("[unk]")'),
  'The grammar must retain its unknown-word fallback token.');
assert.ok(!grammar.includes('"kê trợ"'),
  'Bare "kê trợ" must stay out of Vosk grammar because it is too short and is rejected as a noise false-trigger.');


const assistant = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java',
  'utf8',
);
assert.ok(assistant.includes('noAccent.equals("ke tro")'),
  'The final Vosk transcript variant "kê trợ" must be accepted as a wake phrase.');
assert.ok(assistant.includes('kê\\\\s+trợ(?:\\\\s+lý)?'),
  'Wake-word extraction must strip the short Vosk alias before forwarding the command.');

console.log('Vietnamese offline KWS grammar: all assertions passed.');
