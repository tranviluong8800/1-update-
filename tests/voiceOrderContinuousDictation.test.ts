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
const resultHandlerStart = voice.indexOf('recognition.onresult =');
const resultHandlerEnd = voice.indexOf('recognition.onerror =', resultHandlerStart);
const resultHandler = voice.slice(resultHandlerStart, resultHandlerEnd);
assert.ok(resultHandlerStart >= 0 && resultHandlerEnd > resultHandlerStart, 'Recognition result handler must exist.');
assert.doesNotMatch(resultHandler, /handleAiParseText\\(/,
  'Intermediate recognition results must not trigger order analysis.');

console.log('Voice order continuous dictation regression: all assertions passed.');


const orderParser = readFileSync('TabOrders.tsx', 'utf8');
assert.match(orderParser, /const hasUsableParsedOrder = \(parsed:/,
  'AI parser responses must be checked for actual extracted order fields.');
assert.match(orderParser, /if \(hasUsableParsedOrder\(parsedOrder\)\)[\s\S]*?applyAiParsedOrder\(parsedOrder\)[\s\S]*?else if \(!tryParseOrderLocally\(content\)\)/,
  'An empty AI response must fall back to local order extraction instead of silently leaving the form blank.');
assert.match(orderParser, /Đã nhận giọng nói nhưng chưa trích xuất được thông tin đơn hàng/,
  'If neither AI nor local extraction finds fields, show a clear error instead of claiming the order was filled.');
