import assert from 'node:assert/strict';
import {
  analyzeNotificationForProactivePrompt,
  mergeProactiveSuggestion,
  ProactiveNotifSuggestion,
} from '../src/services/proactiveNotificationAssistant';

const settings = {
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

const bankNotification = (memo: string, id = 'bank-1') => ({
  id,
  packageName: 'com.vcb',
  appName: 'VCB Digibank',
  sender: 'VCB',
  message: `Giao dich bao co +5,000,000 VND. TK 0987654321. Nguoi chuyen: NGUYEN VAN A. ND: ${memo}`,
  timestamp: new Date().toISOString(),
  readAloud: false,
});

for (const memo of ['coc', 'mua', 'tien may', 'coc may', 'ck coc', 'ck tien mua may']) {
  const suggestion = analyzeNotificationForProactivePrompt(bankNotification(memo), [], settings);
  assert.equal(suggestion?.group, 'bank_transfer', `Incoming VCB memo "${memo}" must be recognized as a machine-related bank payment.`);
  assert.equal(suggestion?.extracted.amount, 5_000_000, 'The incoming bank amount must be extracted accurately.');
  assert.equal(suggestion?.extracted.customerName, 'NGUYEN VAN A', 'The bank payer name must be extracted from the transfer alert.');
  assert.equal(suggestion?.extracted.phone, undefined, 'A bank account number must not be mistaken for the payer phone number.');
}

const chat = analyzeNotificationForProactivePrompt({
  id: 'zalo-1',
  profileId: '0',
  packageName: 'com.zing.zalo',
  appName: 'Zalo',
  sender: 'Nguyen Van A',
  message: 'Toi muon mua may may 1 kim. SDT: 0912345678',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], settings);
assert.ok(chat, 'A machine inquiry from Zalo must produce a customer case.');
assert.equal(chat.group, 'customer_inquiry', 'An inquiry to buy a machine must not be mistaken for a received deposit.');
assert.equal(chat.extracted.phone, '0912345678', 'A phone number in a chat notification must be extracted.');
const shortInquiry = analyzeNotificationForProactivePrompt({
  id: 'zalo-short-inquiry',
  packageName: 'com.zing.zalo',
  appName: 'Zalo',
  sender: 'Tran Van B',
  message: 'Mua may may 1 kim.',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], settings);
assert.equal(shortInquiry?.group, 'customer_inquiry', 'A short notification saying "mua may" must be classified as a machine inquiry, not a generic unread message.');


const bank = analyzeNotificationForProactivePrompt(bankNotification('coc may', 'bank-2'), [], settings);
assert.ok(bank, 'A bank payment suggestion must be created.');
const merged = mergeProactiveSuggestion(bank, [chat]);
assert.equal(merged.merged, true, 'The bank transfer must join the matching Zalo customer case by exact payer name.');
assert.equal(merged.suggestion.group, 'bank_transfer', 'A case becomes a bank-payment case only when bank evidence exists.');
assert.equal(merged.suggestion.extracted.customerName, 'NGUYEN VAN A', 'The merged case must retain the customer name.');
assert.equal(merged.suggestion.extracted.phone, '0912345678', 'The merged case must retain the phone from chat.');
assert.equal(merged.suggestion.extracted.productName, 'Máy may', 'The merged case must retain the machine product from chat.');
assert.equal(merged.suggestion.extracted.totalReceivedAmount, 5_000_000, 'The merged case must total the verified bank credit.');
assert.equal(merged.suggestion.relatedEvidence?.length, 2, 'Both chat and bank evidence must be retained.');

const secondPayment = analyzeNotificationForProactivePrompt(
  { ...bankNotification('tien may', 'bank-3'), message: 'Giao dich bao co +2,000,000 VND. Nguoi chuyen: NGUYEN VAN A. ND: tien may' },
  [],
  settings,
  [bank]
);
assert.ok(secondPayment, 'A second distinct payment notification must be analyzed.');
const twoPayments = mergeProactiveSuggestion(secondPayment, [merged.suggestion]);
assert.equal(twoPayments.suggestion.extracted.totalReceivedAmount, 7_000_000, 'Distinct incoming payments for the same customer must be totalled without losing evidence.');

const cloneChat = analyzeNotificationForProactivePrompt({
  id: 'zalo-clone-1',
  profileId: '128',
  packageName: 'com.zing.zalo',
  appName: 'Zalo · Bản kép',
  sender: 'Nguyen Van A',
  message: 'Toi muon mua may may 1 kim.',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], settings);
assert.ok(cloneChat, 'A cloned Zalo profile must still be independently recognized.');
const cloneCase = mergeProactiveSuggestion(cloneChat, [chat]);
assert.equal(cloneCase.merged, false, 'Same display names from different cloned profiles must not be auto-merged without a matching phone number.');

const claimOnly = analyzeNotificationForProactivePrompt({
  id: 'zalo-claim-1',
  packageName: 'com.zing.zalo',
  appName: 'Zalo',
  sender: 'Nguyen Van A',
  message: 'Toi da dat coc mua may may 5 trieu.',
  timestamp: new Date().toISOString(),
  readAloud: false,
}, [], settings);
assert.ok(claimOnly, 'A chat payment claim should remain trackable.');
assert.equal(claimOnly.group, 'deposit_debt', 'A chat claim must not be upgraded to verified bank-transfer evidence.');
assert.equal(claimOnly.extracted.totalReceivedAmount, undefined, 'A chat claim must not create a verified received-payment total.');

console.log('Proactive customer case aggregation and Vietnamese bank memo tests: 25 assertions passed.');
