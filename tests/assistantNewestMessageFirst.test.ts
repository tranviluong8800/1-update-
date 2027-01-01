import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/TabAssistant.tsx', 'utf8');

assert.ok(source.includes('[...messages].reverse().map((msg) => ('),
  'Assistant conversation must render newest messages first.');
assert.ok(source.includes('pane.scrollTop = 0;'),
  'New assistant messages must keep the viewport at the newest message at the top.');
assert.ok(source.includes('shouldAutoScrollChatRef.current = pane.scrollTop <= 72;'),
  'Auto-scroll must track whether the user is viewing the newest messages at the top.');
console.log('Assistant newest-message-first ordering: 3 assertions passed.');
