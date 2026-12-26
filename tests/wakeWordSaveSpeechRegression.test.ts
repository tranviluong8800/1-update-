import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const settings = readFileSync('src/components/TabSettings.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

assert.ok(settings.includes('onSpeakWakeWordSaved?: (text: string) => void;'),
  'TabSettings must expose a dedicated wake-word save confirmation callback.');
assert.ok(settings.includes('onSpeakWakeWordSaved?.(`Đã lưu từ đánh thức ${finalWord}.`);'),
  'Saving a wake word must request the exact spoken confirmation.');
assert.ok(!settings.includes('onSpeakText(`Đã đổi từ đánh thức thành ${finalWord}.`);'),
  'The save action must not use the assistant-toggle-gated generic speech callback.');

const dedicatedCallback = app.match(/onSpeakWakeWordSaved=\{\(t: string\) => speakVietnamese\(t, \{([\s\S]*?)\}\)\}/);
assert.ok(dedicatedCallback, 'App must wire the dedicated save confirmation to speakVietnamese.');
assert.match(dedicatedCallback[1], /enabled:\s*true/,
  'Wake-word save confirmation must not be blocked by assistantEnabled.');
assert.match(dedicatedCallback[1], /interrupt:\s*false/,
  'The confirmation must not interrupt ongoing assistant speech.');
assert.match(dedicatedCallback[1], /channel:\s*'assistant'/,
  'The confirmation must use the existing assistant AudioCoordinator channel.');

console.log('Wake-word save speech regression: 7 assertions passed.');
