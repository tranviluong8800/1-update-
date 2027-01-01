import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('TabOrders.tsx', 'utf8');
const start = source.indexOf('const finishVoiceOrderCapture = () =>');
const end = source.indexOf('const handleProductImageUpload', start);
assert.ok(start >= 0 && end > start, 'Voice order capture lifecycle must exist.');
const voice = source.slice(start, end);

assert.match(voice, /recognition\.continuous = true/,
  'Voice order must use continuous recognition instead of a single short phrase.');
assert.match(voice, /recognition\.interimResults = true/,
  'Interim speech must keep the silence watchdog alive while the user is speaking.');
assert.match(voice, /voiceOrderTranscriptRef\.current = current \? current \+ ' ' \+ text : text/,
  'Final recognition segments must be appended, not replace the previous sentence.');
assert.match(voice, /window\.setTimeout\(finishVoiceOrderCapture, 10_000\)/,
  'The dictation session must finish only after ten seconds without detected speech.');
assert.match(voice, /if \(heardSpeech\) armVoiceOrderSilenceTimeout\(\)/,
  'Every detected speech segment must reset the ten-second silence timer.');
assert.match(voice, /recognition\.onend = \(\) => \{[\s\S]*?startRecognition\(\)/,
  'A platform recognition segment ending must restart capture, not finalize the order.');
assert.match(voice, /void handleAiParseText\(transcript\)/,
  'The complete transcript must be parsed once after the dictation session finishes.');
assert.doesNotMatch(voice, /handleAiParseText\(transcript\);[\s\S]*?recognition\.onresult/,
  'Intermediate recognition results must not trigger order analysis.');

console.log('Voice order continuous dictation regression: all assertions passed.');
