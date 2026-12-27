import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'android/app/src/main/java/com/viluong/ai/business/';
const parser = readFileSync(root + 'NativeAssistantResponseParser.kt', 'utf8');
const plugin = readFileSync(root + 'NativeAssistantPlugin.java', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const apiManager = readFileSync('src/services/apiKeyManager.ts', 'utf8');

assert.ok(parser.includes('private val allowedActions = setOf('),
  'Native Android must own the structured action allowlist.');
for (const action of [
  'weather_query', 'shopping', 'play_music', 'call_contact', 'send_message',
  'open_app', 'read_notifications', 'create_order', 'search_web', 'chat',
  'play_movie', 'search_media', 'web_embed', 'switch_source',
]) {
  assert.ok(parser.includes('"'+action+'"'), 'Native parser must preserve supported action: ' + action);
}
assert.ok(parser.includes('removePrefix("\\u0060\\u0060\\u0060json")')
  && parser.includes('lastIndexOf(\'}\')'),
  'Native parser must accept fenced JSON and safely extract a JSON object.');
assert.ok(parser.includes('take(4000)') && parser.includes('take(maxLength)'),
  'Native parser must bound untrusted model text and action fields.');
assert.ok(parser.includes('?: "chat"') && parser.includes('.put("parsed", false)'),
  'Invalid or unknown model actions must safely fall back to chat.');
assert.ok(plugin.includes('public void parseAssistantResponse(PluginCall call)')
  && plugin.includes('NativeAssistantResponseParser.parse(raw)'),
  'Capacitor must expose the Native parser without moving action execution into the parser.');
assert.ok(bridge.includes('parseAssistantResponse(options: { raw: string })')
  && bridge.includes('nativeParseAssistantResponse(raw: string)'),
  'The TypeScript bridge must use the typed Native parser contract.');
assert.ok(content.includes('return await NativeAssistant.parseAssistantResponse({ raw })') && content.includes('catch {\n    return null;\n  }'),
  'A Native parser bridge error must fall back safely without aborting the assistant turn.');
assert.ok(assistant.includes('await nativeParseAssistantResponse(directOutput)')
  && assistant.includes('Android action parsing is owned by NativeAssistant'),
  'Android assistant output must be parsed in Native before React dispatches existing UI actions.');
assert.ok(apiManager.includes('const nativeParsed = await nativeParseAssistantResponse(res.text)')
  && apiManager.includes('Browser Preview keeps its existing parser; Android parsing is Native-owned.'),
  'The primary unified AI request path must also parse Android action output in Native.');

console.log('Native assistant response parser contract: 24 assertions passed.');
