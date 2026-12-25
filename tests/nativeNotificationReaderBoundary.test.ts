import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
const start = app.indexOf('const handleIncomingNotification = (');
const end = app.indexOf('\n  const ', start + 1);
assert.ok(start >= 0 && end > start, 'Notification handler section must exist');
const handler = app.slice(start, end);

const historyWrite = handler.indexOf('upsertNotificationHistoryLog(item');
const proactiveGuard = handler.indexOf('const proactiveCandidate = fromSystemStatusBar');
const analyzer = handler.indexOf('analyzeNotificationForProactivePrompt(');
assert.ok(historyWrite >= 0 && proactiveGuard > historyWrite,
  'Native notifications must be retained in searchable History before Assistant Work is gated');
assert.ok(proactiveGuard >= 0 && analyzer > proactiveGuard,
  'Proactive analysis must remain available for non-native/internal notification sources');
assert.ok(/const proactiveCandidate = fromSystemStatusBar\s*\?\s*null\s*:\s*analyzeNotificationForProactivePrompt\(/.test(handler),
  'Native Notification Reader events must never invoke the proactive Assistant Work analyzer');
assert.ok(handler.includes('const shouldSpeak =') && handler.includes('opts?.skipJsTts'),
  'Native Notification Reader must continue to respect Native TTS ownership');
assert.ok(handler.includes('settings.notificationReadingEnabled !== false'),
  'Notification Reader settings must continue controlling ordinary notification speech');
assert.ok(handler.includes('const inquiry = fromSystemStatusBar ? null : detectCustomerInquiry('),
  'Native Reader events must not create Assistant inquiry prompts inside the Reader handler');
assert.ok(handler.includes('assistantWorkEligible: fromSystemStatusBar'),
  'New Native History entries must be marked for the separate Assistant Work scanner');
assert.ok(handler.includes("source: fromSystemStatusBar ? 'native' : 'internal'"),
  'History must retain the source boundary for the independent Assistant Work pipeline');
assert.ok(handler.includes("readMode !== 'off'"),
  'Notification Reader off mode must continue suppressing ordinary notification speech');
assert.ok(handler.includes('setActiveProactiveVoiceSuggestion(savedSuggestion)'),
  'Assistant Work behavior for eligible non-native/internal sources must remain intact');
assert.ok(handler.includes('handleCreateOrderFromProactiveSuggestion(savedSuggestion)'),
  'Existing create-order action must remain available to the separate Assistant Work flow');

console.log('Notification Reader / Assistant Work boundary: 12 assertions passed.');
