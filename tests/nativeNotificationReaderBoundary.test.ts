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


const notificationTts = readFileSync(
  resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/NotificationTtsQueue.kt'),
  'utf8',
);
const audioCoordinator = readFileSync(
  resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java'),
  'utf8',
);
const audioManager = readFileSync(resolve(process.cwd(), 'src/services/audioTaskManager.ts'), 'utf8');
assert.ok(notificationTts.includes('AudioAttributes.USAGE_MEDIA')
  && notificationTts.includes('AudioAttributes.CONTENT_TYPE_SPEECH')
  && !notificationTts.includes('AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY'),
  'Notification TTS must use the same Android media usage as assistant TTS, not a separately routed accessibility usage.');
assert.ok(notificationTts.includes('TextToSpeech.Engine.KEY_PARAM_STREAM')
  && notificationTts.includes('AudioManager.STREAM_MUSIC'),
  'Notification TTS must explicitly use STREAM_MUSIC like the shared assistant TTS engine.');
assert.ok(notificationTts.includes('TextToSpeech.Engine.KEY_PARAM_VOLUME')
  && notificationTts.includes('volumePercent / 100f'),
  'Notification TTS must apply only the configured TTS volume percentage.');
assert.ok(audioCoordinator.includes('params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC)')
  && audioCoordinator.includes('params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, liveVol01)'),
  'Assistant and legacy notification TTS must share the same explicit Android output stream and configured gain.');
assert.ok(audioManager.includes('const DUCK_MULTIPLIER = 0.2')
  && audioManager.includes('getEffectiveMediaVolume()')
  && audioManager.includes('controller?.applyEffectiveVolume(this.getEffectiveMediaVolume())'),
  'The 20% duck multiplier must affect only registered app media playback, not the native TTS gain.');
assert.ok(app.includes('volume: settings.assistantVolume')
  && app.includes('nativeSyncNotificationTtsConfig'),
  'Assistant and notification reading must continue sharing the same user-controlled TTS volume setting.');

console.log('Notification Reader / Assistant Work boundary: 18 assertions passed.');
