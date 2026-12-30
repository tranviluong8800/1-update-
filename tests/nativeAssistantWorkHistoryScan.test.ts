import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const types = readFileSync('src/types/app.ts', 'utf8');
const historyUi = readFileSync('src/components/TabHistory.tsx', 'utf8');

assert.ok(types.includes("source?: 'native' | 'internal'"), 'History entries must retain whether they came from Android Notification Reader.');
assert.ok(types.includes('assistantWorkEligible?: boolean'), 'History entries must distinguish new Assistant Work candidates from restored history.');
assert.ok(types.includes('assistantWorkScanned?: boolean'), 'History entries must persist the one-time Assistant Work scan state.');

const upsertStart = app.indexOf('const upsertNotificationHistoryLog = (');
const upsertEnd = app.indexOf('const handleReadNotification =', upsertStart);
const upsert = app.slice(upsertStart, upsertEnd);
assert.ok(upsert.includes('source: opts?.source || l.source'), 'Existing History entries must retain their source.');
assert.ok(upsert.includes('assistantWorkEligible: Boolean(opts?.assistantWorkEligible)'), 'New History entries must persist Assistant Work eligibility.');
assert.ok(upsert.includes('l.assistantWorkScanned'), 'A scanned History entry must not become eligible again.');

const recentStart = app.indexOf('nativeGetRecentNativeNotifications().then((recent)');
const recentEnd = app.indexOf('bridge\n      .addListener', recentStart);
const recentImport = app.slice(recentStart, recentEnd);
assert.ok(recentImport.includes("source: 'native' as const"), 'Newly imported Android notifications must be identified as Native History.');
assert.ok(recentImport.includes('assistantWorkEligible: true'), 'Newly imported Android notifications must enter the Assistant Work scan queue.');

const restoreStart = app.indexOf('const restoredLogs = pruneNotificationLogs(');
const restoreEnd = app.indexOf('setNotificationLogs(restoredLogs)', restoreStart);
const restore = app.slice(restoreStart, restoreEnd);
assert.ok(restore.includes('assistantWorkEligible: false'), 'Restored historical entries must not trigger old prompts again.');
assert.ok(restore.includes('assistantWorkScanned: true'), 'Restored historical entries must be marked as already scanned.');

const scannerStart = app.indexOf('// Assistant Work consumes newly recorded Native History entries separately');
const scannerEnd = app.indexOf('const handleReplayLastNotificationTenTimes', scannerStart);
const scanner = app.slice(scannerStart, scannerEnd);
assert.ok(scannerStart >= 0 && scannerEnd > scannerStart, 'A separate History-driven Assistant Work effect must exist.');
assert.ok(scanner.includes("entry.source === 'native'"), 'Assistant Work must read Native History, not run inside Notification Reader.');
assert.ok(scanner.includes('entry.assistantWorkEligible === true'), 'Assistant Work must process only newly eligible History entries.');
assert.ok(scanner.includes('entry.assistantWorkScanned !== true'), 'Assistant Work must skip previously scanned History entries.');
assert.ok(scanner.includes('!voicePromptQueued') && scanner.includes('voicePromptQueued = true'), 'Only one Assistant Work voice prompt may own the mic at a time.');
assert.ok(scanner.includes('!audioSnapshot.isListening'), 'Assistant Work must defer instead of interrupting an already active mic session.');
assert.ok(scanner.includes('analyzeNotificationForProactivePrompt(\n        historyItem,'), 'The Assistant Work scanner must analyze the reconstructed History item.');
assert.ok(scanner.includes('assistantWorkEligible: false, assistantWorkScanned: true'), 'History entries must be marked scanned before prompts are emitted.');
assert.ok(scanner.includes("label: 'Tạo đơn máy'"), 'Machine-payment History must offer an explicit create-order action.');
assert.ok(scanner.includes("label: 'Không'"), 'Assistant Work must offer an explicit No/dismiss action.');
assert.ok(scanner.includes('handleCreateOrderFromProactiveSuggestion(finalSuggestion)'), 'Create-order confirmation must use the existing order prefill path.');
assert.ok(scanner.includes('(!nativeUnansweredMessage || isMachinePayment)'), 'A chat alert merged into a bank-payment case must still surface the payment prompt instead of being hidden by the generic message delay.');
assert.ok(scanner.includes('handleDismissProactiveSuggestion(finalSuggestion.id)'), 'No must dismiss the pending Assistant Work suggestion.');
const clearStart = app.indexOf('const clearProactiveVoiceSession = (suggestionId: string)');
const clearEnd = app.indexOf('const handleCreateOrderFromProactiveSuggestion', clearStart);
const clearVoice = app.slice(clearStart, clearEnd);
assert.ok(clearVoice.includes('window.clearTimeout(proactiveReplyTimerRef.current)'), 'User actions must cancel the pending voice-reply timeout.');
assert.ok(clearVoice.includes('setActiveProactiveVoiceSuggestion(null)'), 'User actions must clear the active Assistant Work voice session.');
assert.ok(clearVoice.includes('void nativeStopAssistantSpeechOnly();'), 'User actions must stop the active native assistant mic owner immediately.');
assert.ok(clearVoice.includes('activeProactiveVoiceSuggestionRef.current?.id'), 'Mic cancellation must use a synchronous ref rather than a stale React state closure.');
const activeRefStart = app.indexOf('const activeProactiveVoiceSuggestionRef = useRef');
const activeRefEnd = app.indexOf('const proactiveReplyTimerRef', activeRefStart);
assert.ok(app.slice(activeRefStart, activeRefEnd).includes('activeProactiveVoiceSuggestionRef.current = value'), 'Active Assistant Work ownership must be updated synchronously before state rendering.');
const nativeBubble = readFileSync('android/app/src/main/java/com/viluong/ai/business/FloatingBubbleService.java', 'utf8');
assert.ok(!app.includes('FloatingAssistantBubble') && !app.includes('nativeBubbleOverlayActive'), 'React must not own a second assistant bubble or overlay-visibility state.');
assert.ok(app.includes('void nativeStopAssistantSpeechOnly();'), 'Assistant Work cancellation must stop the native assistant recognizer directly.');
assert.ok(nativeBubble.includes('stopBackgroundCommandRecognition'), 'The native singleton service remains the sole floating assistant speech owner.');
const dismissStart = app.indexOf('const handleDismissProactiveSuggestion = (suggestionId: string)');
const dismissEnd = app.indexOf('const beginProactiveVoiceReply', dismissStart);
assert.ok(app.slice(dismissStart, dismissEnd).includes('clearProactiveVoiceSession(suggestionId)'), 'No must stop the pending voice session immediately.');
const replayStart = app.indexOf('const handleReplayProactiveSuggestion');
const replayEnd = app.indexOf('const handleProactiveVoiceReply', replayStart);
assert.ok(app.slice(replayStart, replayEnd).includes("status: 'pending' as const"), 'Replaying a deferred suggestion must re-arm its voice confirmation state.');
assert.ok(scanner.includes("if (current?.status === 'pending') beginProactiveVoiceReply(finalSuggestion);"), 'A user action during prompt playback must prevent a stale onEnd callback from reopening the microphone.');
assert.ok(scanner.includes("if (current?.status !== 'pending') return;"), 'Queued Assistant Work TTS must be skipped after the user dismisses or resolves the suggestion.');

const voiceStart = app.indexOf('const beginProactiveVoiceReply = (sug: ProactiveNotifSuggestion)');
const voiceEnd = app.indexOf('const handleReplayProactiveSuggestion', voiceStart);
const voice = app.slice(voiceStart, voiceEnd);
assert.ok(voice.includes('window.setTimeout(') && voice.includes('10000'), 'Assistant Work voice reply must time out after ten seconds.');
assert.ok((voice.match(/window\.setTimeout\(/g) || []).length === 1, 'Assistant Work must open exactly one listening window.');
assert.ok(voice.includes('handleDeferProactiveSuggestion(sug.id)'), 'A ten-second timeout must save the suggestion as deferred.');
assert.ok(!voice.includes('Anh Lương, anh muốn tạo đơn hay để sau ạ?'), 'Timeout must not start a second voice prompt.');
const replyStart = app.indexOf('const handleProactiveVoiceReply = (command: string): boolean => {');
const replyEnd = app.indexOf('proactiveReplyHandlerRef.current = handleProactiveVoiceReply;', replyStart);
const reply = app.slice(replyStart, replyEnd);
assert.ok(!reply.includes('proactiveReplyRetryRef') && !reply.includes('speakVietnamese(') && !reply.includes('window.setTimeout('), 'Unclear speech must not reopen or extend the ten-second listening window.');
assert.ok(reply.includes('handleDeferProactiveSuggestion(pending.id)'), 'Unclear speech must save the suggestion for manual confirmation.');
assert.ok(!app.includes('proactiveReplyRetryRef'), 'The Assistant Work retry state must be removed when only one listening window is allowed.');
assert.ok(app.includes('if (/\\b(khong|khong can|bo qua|huy)\\b/.test(normalized))'), 'A spoken No must dismiss the pending suggestion.');
assert.ok(app.includes("const inquiry = fromSystemStatusBar ? null : detectCustomerInquiry("), 'Notification Reader must not generate customer inquiry prompts itself.');


assert.ok(app.includes('role="dialog"') && app.includes('Thông báo thanh toán máy đang chờ xử lý'), 'The app must render a real app-wide payment prompt instead of only setting unused banner state.');
assert.ok(app.includes('onClick={() => handleCreateOrderFromProactiveSuggestion(activeProactiveBanner)}'), 'The app-wide payment prompt must open the existing order-prefill flow.');
assert.ok(app.includes('onClick={() => handleDeferProactiveSuggestion(activeProactiveBanner.id)}') && app.includes('Để sau'), 'The app-wide payment prompt must persist a deferred suggestion for later handling.');
assert.ok(app.includes('pendingPaymentPromptShownRef') && app.includes('if (pending) setActiveProactiveBanner(pending)'), 'Opening the app must restore an unresolved payment prompt from History.');
assert.ok(historyUi.includes('label="Tôn trọng giờ không làm phiền"'), 'The DND checkbox must use the shorter exact Vietnamese label.');
assert.ok(historyUi.includes('sug.extracted.totalReceivedAmount') && historyUi.includes('sug.relatedEvidence?.length'), 'History must show the total verified bank receipts and the number of notifications aggregated into the customer case.');
assert.ok(historyUi.includes('sug.possibleDuplicate'), 'History must warn when a bank transfer may duplicate a previous receipt.');
assert.ok(historyUi.includes('viewingSuggestion.relatedEvidence?.map') && historyUi.includes('evidence.message'), 'History details must expose each linked chat and bank notification as separate evidence.');

assert.ok(!historyUi.includes('label="Tôn trọng giờ Không làm phiền của điện thoại"'), 'The old overflowing DND label must be removed.');

console.log('Assistant Work History scan, payment prompt visibility and Reader separation: 49 assertions passed.');
