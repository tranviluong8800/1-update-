import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const engine = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantEngine.kt',
  'utf8',
);

assert.ok(engine.includes('MAX_SYSTEM_PROMPT_CHARS = 32_000'),
  'Native AI must cap system prompt size before network allocation.');
assert.ok(engine.includes('MAX_USER_PROMPT_CHARS = 48_000'),
  'Native AI must cap user prompt size before network allocation.');
assert.ok(engine.includes('MAX_HISTORY_MESSAGES = 12'),
  'Native AI must retain only a bounded recent conversation window.');
assert.ok(engine.includes('MAX_HISTORY_MESSAGE_CHARS = 8_000'),
  'Each retained history message must have a strict character limit.');
assert.ok(engine.includes('MAX_IMAGE_BASE64_CHARS = 12 * 1024 * 1024'),
  'Image payloads must be bounded before building provider requests.');
assert.ok(engine.includes('private fun validateRequestText('),
  'Both configured provider and service fallback must validate prompt sizes.');
assert.ok(engine.includes('private fun boundedHistory(input: JSONArray?): JSONArray'),
  'Both Native AI entry points must share one bounded history normalizer.');
assert.equal(
  engine.split('val history = boundedHistory(request.optJSONArray("history"))').length - 1,
  2,
  'Configured providers and Gemini fallback must both use the bounded history normalizer.',
);
assert.ok(engine.indexOf('require(imageBase64.length <= MAX_IMAGE_BASE64_CHARS)') <
  engine.indexOf('requestConfiguredProvider('),
  'Oversized image payloads must be rejected before the provider request is created.');

assert.ok(engine.includes('Never log the exception object'),
  'Native provider failures must explicitly avoid logging exception objects that can contain credential-bearing URLs.');
assert.ok(!engine.includes('trying next configured key.", error)'),
  'Native provider logs must not attach raw exceptions or request URLs.');

console.log('Native Assistant request bounds and credential-safe logging: 11 assertions passed.');
