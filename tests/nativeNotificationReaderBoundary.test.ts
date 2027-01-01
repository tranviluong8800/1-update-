import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeNotificationForProactivePrompt } from '../src/services/proactiveNotificationAssistant';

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
  && audioManager.includes("this.controllers.get(this.activeMediaKind || 'music')?.applyEffectiveVolume(this.getEffectiveMediaVolume())"),
  'The 20% duck multiplier must affect only registered app media playback, not the native TTS gain.');
assert.ok(app.includes('volume: settings.assistantVolume')
  && app.includes('nativeSyncNotificationTtsConfig'),
  'Assistant and notification reading must continue sharing the same user-controlled TTS volume setting.');

const listenerNative = readFileSync(
  resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java'),
  'utf8',
);
const bridge = readFileSync(resolve(process.cwd(), 'src/utils/capacitorBridge.ts'), 'utf8');
const plugin = readFileSync(
  resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java'),
  'utf8',
);
const media3 = readFileSync(
  resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java'),
  'utf8',
);
const videoMedia3 = readFileSync(
  resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/NativeVideoPlaybackService.java'),
  'utf8',
);
const historyUi = readFileSync(resolve(process.cwd(), 'src/components/TabHistory.tsx'), 'utf8');
const repeatWorker = readFileSync(
  resolve(process.cwd(), 'android/app/src/main/java/com/viluong/ai/business/UnansweredMessageReminderWorker.java'),
  'utf8',
);
const proactive = readFileSync(resolve(process.cwd(), 'src/services/proactiveNotificationAssistant.ts'), 'utf8');
const appTypes = readFileSync(resolve(process.cwd(), 'src/types/app.ts'), 'utf8');

assert.ok(bridge.includes('missedCallEnabled?: boolean')
  && bridge.includes('unansweredMessageEnabled?: boolean')
  && bridge.includes('messagePackagesCsv?: string'),
  'The Capacitor contract must expose all proactive call/message settings.');
assert.ok(plugin.includes('call.getBoolean("missedCallEnabled", true)')
  && plugin.includes('call.getBoolean("unansweredMessageEnabled", true)')
  && plugin.includes('call.getString("messagePackagesCsv"'),
  'The native bridge must read the independent call/message switches and selected package allowlist.');
assert.ok(listenerNative.includes('KEY_PROACTIVE_MISSED_CALL_ENABLED')
  && listenerNative.includes('KEY_PROACTIVE_UNANSWERED_MESSAGE_ENABLED')
  && listenerNative.includes('KEY_PROACTIVE_MESSAGE_PACKAGES')
  && listenerNative.includes('isProactiveMessagePackage'),
  'Native Notification Listener must persist and apply the independent Assistant Work package allowlist.');
assert.ok(listenerNative.includes('proactiveMessageAllowed')
  && listenerNative.includes('proactiveMissedCallAllowed'),
  'Disabling a package in Notification Reader must not disable a separately enabled Assistant Work reminder.');
assert.ok(listenerNative.includes('boolean willSpeakNative = matchesMode && globalTtsEnabled'),
  'An app enabled only for Assistant Work must not be silently read aloud by Notification Reader.');
assert.ok(listenerNative.includes('postBackgroundProactiveReminder')
  && listenerNative.includes('NotificationChannel')
  && listenerNative.includes('KEYGUARD_SERVICE')
  && listenerNative.includes('enqueueAssistantSpeech'),
  'Background and lock-screen reminders must use native notification delivery and the existing assistant speech coordinator.');
assert.ok(listenerNative.includes('bo lo cuoc goi')
  && listenerNative.includes('missed audio call'),
  'Native missed-call detection must accept common Vietnamese and English notification variants.');
assert.ok(proactive.includes("| 'replied';")
  && proactive.includes('unanswered_message:'),
  'Message reminders must have a dedicated category and user-confirmed replied state.');
assert.ok(appTypes.includes('unansweredReplyReminderPackages?: string[]')
  && appTypes.includes('unanswered_message?: boolean'),
  'The reminder allowlist and group toggle must be persisted in application settings.');
assert.ok(historyUi.includes('onMarkSuggestionReplied')
  && historyUi.includes('Đã xử lý'),
  'History must let the user confirm a message has been answered without guessing from notification dismissal.');
assert.ok(app.includes("status: 'replied' as const")
  && app.includes('Người dùng xác nhận đã trả lời'),
  'The replied state must only be set from the explicit user action.');
assert.ok(audioCoordinator.includes('NotificationTtsQueue.isSpeakingOrEchoCooldown()')
  && audioCoordinator.includes('NotificationTtsQueue.getQueueSize()')
  && audioCoordinator.includes('mediaPlayingBusy'),
  'Assistant TTS must wait for Notification Reader output and active Media3 playback.');
assert.ok(notificationTts.includes('coordinator.isAssistantSpeechActive()')
  && notificationTts.includes('coordinator.isCommandMicBusy()'),
  'Notification Reader TTS must wait for active Assistant speech and command listening.');
assert.ok(media3.includes('coordinator.setMediaPlayingState(mediaIsPlaying || isOtherMediaServicePlaying())')
  && videoMedia3.includes('coordinator.setMediaPlayingState(mediaIsPlaying || isOtherMediaServicePlaying())')
  && media3.includes('coordinator.setMediaPlayingState(isOtherMediaServicePlaying())')
  && videoMedia3.includes('coordinator.setMediaPlayingState(isOtherMediaServicePlaying())'),
  'Media3 playback and service teardown must update the shared assistant audio coordinator.');
assert.ok(listenerNative.includes('markRecentNotificationAssistantWorkBackgroundHandled')
  && listenerNative.includes('"assistantWorkBackgroundHandled"'),
  'Native background reminder handling must be persisted with each recent notification to prevent a second voice prompt after restart.');
assert.ok(plugin.includes('assistantWorkBackgroundHandled')
  && app.includes('alreadyRemindedInBackground')
  && app.includes('r.assistantWorkBackgroundHandled'),
  'The bridge and History scanner must preserve the native handled marker and show the item without speaking it again.');
assert.ok(appTypes.includes('assistantWorkBackgroundHandled?: boolean'),
  'Native background handling state must be represented in the History model.');
assert.ok(historyUi.includes('Bật nhắc tin nhắn chưa trả lời')
  && historyUi.includes('Cho phép nhắc lại mỗi 15 phút')
  && historyUi.includes('repeatUnansweredMessageReminderEnabled'),
  'History settings must expose a dedicated message reminder switch and an opt-in 15-minute repeat checkbox.');
assert.ok(appTypes.includes('unansweredMessageReminderEnabled?: boolean')
  && appTypes.includes('repeatUnansweredMessageReminderEnabled?: boolean')
  && bridge.includes('repeatUnansweredMessageReminderEnabled?: boolean')
  && plugin.includes('repeatUnansweredMessageReminderEnabled'),
  'Both reminder controls must persist through settings and the native bridge.');
assert.ok(repeatWorker.includes('PeriodicWorkRequest.Builder')
  && repeatWorker.includes('15L,')
  && listenerNative.includes('10L, TimeUnit.MINUTES')
  && listenerNative.includes('cancelUnansweredMessageReminder')
  && repeatWorker.includes('KEY_REPEAT_UNANSWERED_MESSAGE_REMINDER_ENABLED')
  && repeatWorker.includes('enqueueAssistantSpeech'),
  'Native WorkManager must repeat notification and shared-coordinator voice reminders every 15 minutes only while opted in.');
assert.ok(historyUi.includes('respectDeviceDoNotDisturb')
  && historyUi.includes('Tôn trọng giờ không làm phiền')
  && app.includes('entry.dndSuppressedAtArrival')
  && listenerNative.includes('dndSuppressedAtArrival')
  && listenerNative.includes('KEY_RESPECT_DEVICE_DND')
  && repeatWorker.includes('isDeviceInDoNotDisturb'),
  'DND-respect must suppress reminders for events arriving during quiet mode without replaying them later.');
assert.ok(proactive.includes('Trợ lý AI Vĩ Lương Business phát hiện anh có tin nhắn')
  && proactive.includes('Trợ lý AI Vĩ Lương Business phát hiện anh có cuộc gọi nhỡ')
  && listenerNative.includes('resolvePhoneContactName'),
  'Reminder speech must identify the app/sender and resolve phone contacts when permission is available.');
assert.ok(historyUi.includes("onClick={() => void handleScanReminderApps()}")
  && historyUi.includes("src={app.iconBase64}")
  && historyUi.includes("profileLabel")
  && plugin.includes('pkgLower.contains("wechat")')
  && plugin.includes('pkgLower.contains("tencent.mm")')
  && plugin.includes('pkgLower.contains("instagram")')
  && plugin.includes('pkgLower.contains("signal")')
  && app.includes('String(entry.profileId || \'0\') === \'0\''),
  'Reminder settings must scan newly installed messaging apps with icons and keep cloned-profile selection independent.');
assert.ok(repeatWorker.includes('PERIODIC_WORK_TAG')
  && listenerNative.includes('cancelAllWorkByTag(UnansweredMessageReminderWorker.PERIODIC_WORK_TAG)'),
  'Disabling repeats must cancel periodic work without cancelling the pending 10-minute first reminder.');
assert.ok(repeatWorker.includes('manager.notify(notificationKey, notificationId')
  && listenerNative.includes('Opening/reading a source notification is NOT equivalent to replying.')
  && !listenerNative.includes('cancelUnansweredMessageReminder(getApplicationContext(), reminderKey)')
  && app.includes('cancelUnansweredMessageReminder?.({ notificationKey: conversationKey })')
  && app.includes('const conversationKey = senderKey'),
  'Opening or reading a source message must keep reminders active; only explicit confirmation must stop the conversation repeat cycle.');
assert.ok(historyUi.includes('installedApps')
  && historyUi.includes('profileLabel')
  && historyUi.includes('isClone')
  && appTypes.includes('profileId?: string')
  && listenerNative.includes('configured.contains(monitoredAppKey(profileId, packageName))'),
  'Unanswered-message reminders must reuse the installed-app scan and keep clone/profile selections independent.');
assert.ok(app.includes('!audioSnap.mediaPlaying')
  && app.includes('!audioSnapshot.mediaPlaying'),
  'Foreground Assistant Work must defer its voice prompt while an app music or video session is active.');

console.log('Proactive reminder lifecycle and audio coordination: 14 assertions passed.');


const proactiveTestSettings = {
  proactiveNotifAssistantEnabled: true,
  proactiveNotifGroups: {
    bank_transfer: true,
    deposit_debt: true,
    customer_inquiry: true,
    delivery_warranty: true,
    missed_call: true,
    unanswered_message: true,
  },
};
const zaloMessage = analyzeNotificationForProactivePrompt({
  id: 'zalo-msg-1',
  packageName: 'com.zing.zalo',
  appName: 'Zalo',
  sender: 'Khách A',
  message: 'Anh có máy may 1 kim không?',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], proactiveTestSettings);
assert.equal(zaloMessage?.group, 'unanswered_message',
  'Zalo incoming messages must produce an independent unanswered-message candidate.');
const missedZaloCall = analyzeNotificationForProactivePrompt({
  id: 'zalo-call-1',
  packageName: 'com.zing.zalo',
  appName: 'Zalo',
  sender: 'Khách B',
  message: 'Bạn đã bỏ lỡ một cuộc gọi thoại',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], proactiveTestSettings);
assert.equal(missedZaloCall?.group, 'missed_call',
  'Vietnamese Zalo missed-call messages must be separated from normal message reminders.');
const suppressedMessage = analyzeNotificationForProactivePrompt({
  id: 'zalo-msg-2',
  packageName: 'com.zing.zalo',
  appName: 'Zalo',
  sender: 'Khách A',
  message: 'Có tin nhắn cần xem',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], {
  ...proactiveTestSettings,
  proactiveNotifGroups: { ...proactiveTestSettings.proactiveNotifGroups, unanswered_message: false },
});
assert.equal(suppressedMessage, null,
  'Disabling the unanswered-message group must suppress its Assistant Work candidate.');

const zaloMachineDeposit = analyzeNotificationForProactivePrompt({
  id: 'zalo-machine-deposit-1',
  packageName: 'com.zing.zalo',
  appName: 'Zalo',
  sender: 'Khách C',
  message: 'Em vừa chuyển khoản cọc máy may 1 kim 5 triệu nhé anh.',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], proactiveTestSettings);
assert.equal(zaloMachineDeposit?.group, 'deposit_debt',
  'Zalo machine deposit/payment messages must be classified before generic unanswered-message reminders.');

const bankMachineTransfer = analyzeNotificationForProactivePrompt({
  id: 'bank-machine-transfer-1',
  packageName: 'com.vietcombank.vcb',
  appName: 'Vietcombank',
  sender: 'Biến động số dư',
  message: 'TK 123456 +5,000,000 VND. ND: coc may may 1 kim',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], proactiveTestSettings);
assert.equal(bankMachineTransfer?.group, 'bank_transfer',
  'Incoming bank credits with an explicit machine-payment memo must produce a bank-transfer candidate.');

const smsBankTransfer = analyzeNotificationForProactivePrompt({
  id: 'sms-bank-transfer-1',
  packageName: 'com.google.android.apps.messaging',
  appName: 'Messages',
  sender: 'VCB',
  message: 'TK 123456 +5,000,000 VND. ND: chuyen tien',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], proactiveTestSettings);
assert.equal(smsBankTransfer?.group, 'bank_transfer',
  'Bank-origin SMS credits must be prioritized as bank transfers even when the transfer memo does not name a machine.');

const ordinarySms = analyzeNotificationForProactivePrompt({
  id: 'sms-ordinary-1',
  packageName: 'com.google.android.apps.messaging',
  appName: 'Messages',
  sender: 'Dich vu',
  message: 'Lich hen cua ban luc 15:00 ngay mai.',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], proactiveTestSettings);
assert.equal(ordinarySms?.group, 'unanswered_message',
  'Ordinary SMS may be tracked as an unread message when SMS is selected, but must never be classified as a bank transaction.');

assert.ok(listenerNative.includes('isSmsBankTransactionNotification')
  && listenerNative.includes('smsBankTransaction'),
  'Native Assistant Work must prioritize bank-origin SMS transaction alerts over generic chat reminders.');

assert.ok(listenerNative.includes('isStrictMachinePaymentNotification(appName, sender, message)')
  || listenerNative.includes('isStrictMachinePaymentNotification(paymentSourceIdentity, sender, message)'),
  'Native Notification Listener must actually invoke the strict machine-payment classifier.');
assert.ok(listenerNative.includes('postBackgroundMachinePaymentReminder')
  && listenerNative.includes('KEY_PROACTIVE_BANK_TRANSFER_ENABLED')
  && listenerNative.includes('KEY_PROACTIVE_DEPOSIT_DEBT_ENABLED'),
  'Native background Assistant Work must route enabled bank/deposit payment notifications to the existing shared TTS coordinator.');
assert.ok(listenerNative.includes('AudioCoordinator.getInstance(getApplicationContext())')
  && listenerNative.includes('audio.enqueueAssistantSpeech'),
  'Background payment reminders must reuse the shared AudioCoordinator rather than create another speech engine.');

assert.ok(listenerNative.includes('MACHINE_PAYMENT_CHANNEL_ID') && listenerNative.includes('NotificationManager.IMPORTANCE_HIGH'), 'Background machine-payment alerts must use a dedicated high-importance channel for heads-up display.');
assert.ok(listenerNative.includes('Notification.PRIORITY_HIGH') && listenerNative.includes('Notification.DEFAULT_ALL'), 'Pre-O and heads-up notification presentation must request high priority and normal alert feedback.');
assert.ok(listenerNative.includes("PROACTIVE_MACHINE_PAYMENT_SUPPRESSED_BY_DND") && listenerNative.includes("prefs.getBoolean(KEY_RESPECT_DEVICE_DND, false)"), 'Machine-payment reminders must respect the device DND preference while keeping the original notification in History.');
assert.ok(listenerNative.includes('hasStrongPaymentMemo') && listenerNative.includes('bankSource && hasStrongPaymentMemo'), 'Native background payment detection must recognize short unaccented bank memos containing coc, mua or tien may without treating chat purchase inquiries as confirmed payments.');

