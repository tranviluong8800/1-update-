import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseVoiceOrderDraft } from '../src/utils/voiceBusinessParser';

// Test the component imported by src/App.tsx, not the unused root-level legacy copy.
const source = readFileSync('src/components/TabOrders.tsx', 'utf8');
const start = source.indexOf('const finishVoiceOrderCapture =');
const end = source.indexOf('const handleProductImageUpload', start);
assert.ok(start >= 0 && end > start, 'The active order component must own a voice capture lifecycle.');
const voice = source.slice(start, end);

assert.match(voice, /recognition\.continuous = true/,
  'Order dictation must continue across speech segments.');
assert.match(voice, /recognition\.interimResults = true/,
  'Interim speech results must be used to detect the end of the utterance.');
assert.match(voice, /voiceOrderTranscriptRef\.current = current \? current \+ ' ' \+ value : value/,
  'Final recognition segments must be appended rather than replacing earlier speech.');
assert.match(voice, /window\.setTimeout\([\s\S]*?finishVoiceOrderCapture\(sessionId\)[\s\S]*?10_000/,
  'The capture session must finish only after ten seconds without speech.');
assert.match(voice, /recognition\.onspeechstart[\s\S]*?clearVoiceOrderSilenceTimeout\(\)/,
  'New speech must cancel the pending silence countdown.');
assert.match(voice, /recognition\.onspeechend[\s\S]*?armVoiceOrderSilenceTimeout\(sessionId\)/,
  'The ten-second silence countdown must begin after detected speech ends.');
assert.match(voice, /if \(heardSpeech\)[\s\S]*?armVoiceOrderSilenceTimeout\(sessionId\)/,
  'Speech result events must also refresh the silence watchdog when speech boundary events are unavailable.');
assert.match(voice, /recognition\.onend = \(\) => \{[\s\S]*?scheduleRecognitionRestart\(180\)/,
  'A platform recognition segment ending must restart capture, not finalize the order.');
assert.match(voice, /void handleAiParseText\(transcript\)/,
  'The accumulated transcript must be parsed after the capture session finishes.');
const resultHandlerStart = voice.indexOf('recognition.onresult =');
const resultHandlerEnd = voice.indexOf('recognition.onerror =', resultHandlerStart);
const resultHandler = voice.slice(resultHandlerStart, resultHandlerEnd);
assert.ok(resultHandlerStart >= 0 && resultHandlerEnd > resultHandlerStart, 'Recognition result handler must exist.');
assert.doesNotMatch(resultHandler, /handleAiParseText/,
  'Intermediate recognition results must never trigger order analysis.');

assert.match(source, /const hasUsableParsedOrder =/,
  'AI parser output must be checked before announcing a successful order fill.');
assert.match(source, /if \(hasUsableParsedOrder\(parsedOrder\)\)[\s\S]*?applyAiParsedOrder\(parsedOrder\)/,
  'An empty AI response must fall back to local order extraction.');

const parser = readFileSync('src/utils/voiceBusinessParser.ts', 'utf8');
assert.match(parser, /const addressMatch = text\.match/,
  'A delivery address spoken in the order transcript must be extracted.');
assert.match(parser, /base\.address = addressMatch\[1\]/,
  'The explicit spoken address must be retained in the draft.');
assert.match(parser, /const shippingMatch = text\.match/,
  'A spoken shipping fee must be extracted.');
assert.match(parser, /base\.shippingFee = fee/,
  'The spoken shipping fee must be retained in the draft.');

const spokenOrder = 'bán máy may 1 kim cho anh Nguyễn Văn an giá máy 8000000 máy may 1 kim. địa chỉ 33 đường 1 a Vĩnh Lộc b, bình chánh. vận chuyển 300k, số đt khách 0766660309';
const parsedSpokenOrder = parseVoiceOrderDraft(spokenOrder, [], [], {} as any);
assert.ok(parsedSpokenOrder, 'The complete spoken example must produce a local order draft.');
assert.equal(parsedSpokenOrder.customerName, 'Nguyễn Văn An',
  'The spoken honorific must not be saved as part of the customer name.');
assert.equal(parsedSpokenOrder.productName, 'máy may 1 kim',
  'The product name must stop before the customer clause.');
assert.equal(parsedSpokenOrder.totalPrice, 8_000_000,
  'The spoken machine price must be extracted.');
assert.equal(parsedSpokenOrder.address, '33 đường 1 a Vĩnh Lộc b, bình chánh',
  'The explicit spoken delivery address must be extracted.');
assert.equal(parsedSpokenOrder.shippingFee, 300_000,
  'The spoken shipping fee must be extracted.');
assert.equal(parsedSpokenOrder.phone, '+84766660309',
  'The spoken customer phone number must be extracted.');

console.log('Voice order continuous dictation regression: all assertions passed.');
