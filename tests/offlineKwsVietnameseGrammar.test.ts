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

console.log('Vietnamese offline KWS grammar: all assertions passed.');
