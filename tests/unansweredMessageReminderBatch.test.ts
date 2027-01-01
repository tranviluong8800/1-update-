import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java',
  'utf8',
);
const worker = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/UnansweredMessageReminderWorker.java',
  'utf8',
);
const assistant = readFileSync('src/services/proactiveNotificationAssistant.ts', 'utf8');
const history = readFileSync('src/components/TabHistory.tsx', 'utf8');
const nativeHistory = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeHistoryScreen.kt', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

assert.ok(service.includes('addUnansweredMessageToBatch('),
  'Native listener must persist an aggregate per sender/conversation.');
assert.ok(service.includes('prefs.getStringSet(idsKey, new HashSet<>())')
  && service.includes('ids.add(eventId)'),
  'Repeated Android callbacks for the same event must not increment the message count.');
assert.ok(service.includes('putInt(storageKey + "_count", count).commit()'),
  'Distinct incoming messages must update the durable count synchronously.');
assert.ok(service.includes('getUnansweredMessageBatchCount('),
  'The reminder worker must be able to restore the current batch count after process restart.');
assert.ok(service.includes('pendingMessageCount'),
  'Each scheduled reminder must carry the aggregated message count.');
assert.ok(!service.includes('cancelUnansweredMessageReminder(getApplicationContext(), reminderKey)'),
  'Opening or reading a source notification must not cancel an unanswered reminder.');
assert.ok(service.includes('Opening/reading a source notification is NOT equivalent to replying.'),
  'Notification removal must document that only an explicit user action ends the reminder.');

assert.ok(worker.includes('getUnansweredMessageBatchCount(context, conversationKey)'),
  'Periodic reminders must read the latest durable conversation count, not a stale single message.');
assert.ok(worker.includes('đã gửi " + countLabel')
  && worker.includes('countLabel = messageCount + " tin nhắn"'),
  'The user-facing notification and voice reminder must announce the aggregate message count.');
assert.ok(worker.includes('KEY_MESSAGE_COUNT, messageCount'),
  'The recurring worker must preserve the batch count across its 15-minute cycle.');
assert.ok(worker.includes('if (messageCount <= 0) return Result.success();'),
  'A stale scheduled job must not resurrect a conversation after the user marks it handled.');

assert.ok(assistant.includes('eventIdentity = normalizeAsciiLower(item.id || item.timestamp || \'\')'),
  'Separate messages with identical text must remain distinct when their notification IDs differ.');
assert.ok(assistant.includes('}]).slice(-200);'),
  'History must retain enough individual evidence to display larger message batches.');
assert.ok(assistant.includes('${nextEvidence.length} tin nhắn từ ${candidate.sender}'),
  'The merged proactive prompt must announce the total number of messages from one sender.');

assert.ok(history.includes("replied: 'Đã xử lý'"),
  'The terminal message status must be labelled Đã xử lý.');
assert.ok(history.includes('Chờ xử lý') && history.includes('Đã xử lý'),
  'React History must expose explicit waiting and handled actions.');
assert.ok(nativeHistory.includes('history:markSuggestionReplied')
  && nativeHistory.includes('Text("Chờ xử lý")')
  && nativeHistory.includes('Text("Đã xử lý"'),
  'Native History must expose the same waiting and handled actions.');
assert.ok(app.includes("'history:markSuggestionReplied':")
  && app.includes('handleMarkProactiveMessageReplied(id)'),
  'Native handled action must route to the existing shared reply handler and stop the reminder.');

console.log('Unanswered message aggregation, deduplication and repeat-reminder contract: all assertions passed.');
