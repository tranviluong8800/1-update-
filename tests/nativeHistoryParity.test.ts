import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeHistoryScreen.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const web = readFileSync('src/components/TabHistory.tsx', 'utf8');
const shell = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViluongNativeShell.kt', 'utf8');
const sales = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeSalesScreens.kt', 'utf8');

const start = native.indexOf('internal fun NativeHistoryScreen(');
assert.ok(start >= 0, 'Native History Compose screen must exist.');
const screen = native.slice(start);

assert.ok(screen.includes('dao.getRecordByKey(uid, "vl_notification_logs")'), 'Native History must read notification logs from the active UID Room snapshot.');
assert.ok(screen.includes('dao.getRecordByKey(uid, "vl_proactive_notifs_v1")'), 'Native History must read proactive suggestions from the active UID Room snapshot.');
assert.ok(screen.includes('NativePayloadCipher.decrypt'), 'Native History must decrypt the existing encrypted Room payloads.');
assert.ok(screen.includes('val group = row.raw.optString("group", "customer_inquiry")'), 'Native History must classify suggestions using the saved group.');
assert.ok(screen.includes('if (group == "bank_transfer" || group == "deposit_debt")'), 'Native History must only show direct order creation for bank-transfer and deposit/debt suggestions.');
assert.ok(screen.includes('historyGroupLabel(group)'), 'Native History must show the same group categories as React.');
assert.ok(screen.includes('row.raw.optString("appName", "Thông báo")'), 'Native History must show the source app.');
assert.ok(screen.includes('row.raw.optString("sender")'), 'Native History must show the sender.');
assert.ok(screen.includes('android.text.format.DateFormat.format("dd/MM/yyyy HH:mm", row.timestamp)'), 'Native History must show the original event timestamp.');
assert.ok(screen.includes('extracted.optString("customerName")'), 'Native History must show extracted customer names.');
assert.ok(screen.includes('extracted.optString("phone")'), 'Native History must show extracted phone numbers.');
assert.ok(screen.includes('extracted.optString("productName")'), 'Native History must show extracted products.');
assert.ok(screen.includes('extracted.optDouble("amount", 0.0)'), 'Native History must show extracted amounts.');
assert.ok(screen.includes('selectedSuggestionDetail = row'), 'Native History must open a detail modal for the selected suggestion.');
assert.ok(screen.includes('selectedSuggestionDetail?.let { row ->'), 'Native History must render the original notification modal.');
assert.ok(screen.includes('row.raw.optString("rawMessage", row.message)'), 'The detail modal must show the original notification body, not only the AI prompt.');
assert.ok(screen.includes('row.raw.optString("speechPrompt")'), 'The detail modal must show the AI speech prompt separately from the original body.');
assert.ok(screen.includes('TextButton(onClick = { selectedSuggestionDetail = row }) { Text("Xem gốc") }'), 'Each suggestion must expose an original-notification detail action.');
assert.ok(screen.includes('row.subheading != "deferred"'), 'Already deferred suggestions must not offer another defer action.');
assert.ok(screen.includes('row.subheading != "dismissed"'), 'Already dismissed suggestions must not offer another dismiss action.');
assert.ok(screen.includes('sendHistoryAction("history:deferSuggestion"'), 'Native defer must use the existing App handler.');
assert.ok(screen.includes('sendHistoryAction("history:dismissSuggestion"'), 'Native dismiss must use the existing App handler.');
assert.ok(app.includes("'history:createOrderFromSuggestion': (payload) =>"), 'The existing React order handler must remain available for the Web History flow.');
assert.ok(screen.includes('sendHistoryAction("history:saveReminderFromSuggestion"'), 'Native reminders must use the existing App handler.');
assert.ok(screen.includes('fun updateSuggestionStatus(suggestionId: String, status: String, deferReason: String? = null)'), 'Native History must update suggestion state immediately after user actions and retain an optional defer reason.');
assert.ok(screen.includes('row.copy(subheading = status, raw = updatedRaw)'), 'Native History must update both the visible status and the saved detail payload.');
assert.ok(screen.includes('fun persistHistoryRows(recordKey: String, rows: List<NativeHistoryRow>)'), 'Native History mutations must have a dedicated Room persistence path.');
assert.ok(screen.includes('NativePayloadCipher.encryptForStore('), 'Native History snapshots must be encrypted before persistence.');
assert.ok(screen.includes('!database.hasEncryptedPayloadRows()'), 'History writes may initialize a Room key only when no encrypted Room payload exists.');
assert.ok(screen.includes('this.uid = uid') && screen.includes('this.recordKey = recordKey'), 'History snapshots must remain partitioned by the active Firebase UID and exact storage key.');
assert.ok(screen.includes('this.payloadJson = ""') && screen.includes('this.payloadIv = encrypted[0]') && screen.includes('this.payloadCiphertext = encrypted[1]'), 'History writes must not store notification content in the plaintext payload column.');
assert.ok(screen.includes('database.runInTransaction { dao.insertRecords(listOf(record)) }'), 'History snapshots must commit atomically through the existing Room records table.');
assert.ok(screen.includes('persistHistoryRows("vl_proactive_notifs_v1", updatedSuggestions)'), 'Ordered/deferred/dismissed/reminded statuses must persist to the Room suggestions snapshot.');
assert.ok(screen.includes('persistHistoryRows("vl_notification_logs", emptyList())'), 'Clearing History must persist an empty Room notification-log snapshot.');
assert.ok(screen.includes('persistHistoryRows("vl_proactive_notifs_v1", emptyList())'), 'Clearing suggestions must persist an empty Room suggestions snapshot.');
assert.ok(screen.includes('historyWriteError') && screen.includes('Tải lại dữ liệu đã lưu'), 'A failed Room write must be visible and allow reloading the last committed state.');
assert.ok(screen.includes('deferReason: String? = null'), 'Native defer must preserve the existing defer-reason field.');
assert.ok(screen.includes('updatedRaw.put("deferReason", deferReason)'), 'Native History detail must show the same defer reason as React.');
assert.ok(screen.includes('updateSuggestionStatus(row.id, "deferred", "Người dùng chọn chờ xử lý; tiếp tục nhắc mỗi 15 phút")'), 'Native defer must retain the existing user-selected reason.');
assert.ok(screen.includes('updateSuggestionStatus(row.id, "reminded")'), 'Saving a reminder must immediately update its Native History status.');
assert.ok(screen.includes('updateSuggestionStatus(row.id, "deferred", "Người dùng chọn chờ xử lý; tiếp tục nhắc mỗi 15 phút")'), 'The Native “Chờ xử lý” action must persist its explicit reminder reason.');
assert.ok(screen.includes('updateSuggestionStatus(row.id, "dismissed")'), 'Dismissing a suggestion must immediately update its Native History status.');
assert.ok(screen.includes('fun openNativeOrderFromSuggestion(row: NativeHistoryRow)'), 'Native History must route create-order actions through one shared handler.');
assert.ok(screen.includes('updateSuggestionStatus(row.id, "ordered")'), 'Opening the order form must immediately update the suggestion status.');
assert.ok(screen.includes('openNativeOrderFromSuggestion(row)'), 'Both History order entry points must call the Native order route.');
assert.ok(screen.includes('sendHistoryAction("history:markSuggestionOrdered"'), 'Native order routing must persist only the suggestion status, without invoking the React order form.');
assert.ok(app.includes("'history:markSuggestionOrdered': (payload) =>"), 'App must persist Native order status independently from the Web order-prefill flow.');
assert.ok(!screen.includes('sendHistoryAction("history:createOrderFromSuggestion"'), 'Native order routing must not create a second hidden Web order prefill.');
assert.ok(screen.includes('onCreateOrderFromSuggestion: (JSONObject) -> Unit'), 'Native History must expose a callback to open the Native order form.');
assert.ok(screen.includes('onCreateOrderFromSuggestion(JSONObject(row.raw.toString()))'), 'Native History must pass the complete original suggestion into the Native order callback.');
assert.ok(shell.includes('onCreateOrderFromSuggestion = { suggestion ->'), 'Native Shell must handle the History-to-order navigation natively.');
assert.ok(shell.includes('selectedTab = VlMainTab.SALES'), 'Creating an order from Native History must switch to the Native Sales screen.');
assert.ok(shell.includes('selectedSalesSection = VlSalesSection.CREATE'), 'Creating an order from Native History must open the Native create-order section.');
assert.ok(sales.includes('val productName: String = ""'), 'Existing customer prefill callers must remain source-compatible while allowing a suggested product.');
assert.ok(sales.includes('productName = prefill.productName'), 'Native order form must prefill the suggested product.');
assert.ok(sales.includes('deposit = prefill.depositAmount?.takeIf { it > 0.0 }'), 'Native order form must prefill a detected bank-transfer deposit.');
assert.ok(sales.includes('bankName = detectedBank?.shortName ?: prefill.bankName'), 'Native order form must resolve a detected bank name to its existing bank option.');
assert.ok(sales.includes('bankCode = detectedBank?.code.orEmpty()'), 'Native order form must set the known bank code when a bank is detected.');
assert.ok(sales.includes('bankLogo = detectedBank?.logo.orEmpty()'), 'Native order form must set the detected bank logo without stale values.');
assert.ok(sales.includes('shippingPaidBy = "customer"'), 'A new suggestion-driven order must not inherit a previous order shipping payer.');
assert.ok(sales.includes('warranty = ""'), 'A new suggestion-driven order must not inherit warranty text from a previous order.');
assert.ok(sales.includes('notes = prefill.notes'), 'Native order form must preserve extracted notes.');
assert.ok(screen.includes('sendHistoryAction("history:replaySuggestion"'), 'Native replay must use the existing shared speech handler.');

for (const action of [
  'history:replaySuggestion',
  'history:createOrderFromSuggestion',
  'history:saveReminderFromSuggestion',
  'history:deferSuggestion',
  'history:dismissSuggestion',
  'history:clearSuggestions',
  'history:clearAll',
]) {
  assert.ok(app.includes("'" + action + "':"), 'App must keep the shared history action handler ' + action + '.');
}
const detail = screen.slice(screen.indexOf('selectedSuggestionDetail?.let'));
assert.ok(detail.includes('updateSuggestionStatus(row.id, "reminded")'), 'Saving a reminder from the original-notification dialog must update the visible status immediately.');
assert.ok(detail.includes('if (group == "bank_transfer" || group == "deposit_debt")'), 'The original-notification dialog must restrict direct order creation to supported suggestion groups.');
assert.ok(web.includes('Xem thông báo gốc'), 'Native detail action must match the React history detail feature.');
assert.ok(web.includes('sug.group === \'bank_transfer\' || sug.group === \'deposit_debt\''), 'Native quick order condition must match React suggestion groups.');

assert.ok(screen.includes('NativeDriveSyncScheduler.requestSync(context.applicationContext)'), 'A committed Native History update must enqueue the existing Drive backup worker.');
assert.ok(screen.indexOf('database.runInTransaction { dao.insertRecords(listOf(record)) }') < screen.indexOf('NativeDriveSyncScheduler.requestSync(context.applicationContext)'), 'History backup must be scheduled only after the Room transaction commits.');
assert.ok(screen.includes('NativePayloadCipher.encryptForStore('), 'History backup scheduling must not bypass encrypted Room persistence.');

console.log('Native History detail, encrypted Room state and Native order routing parity: 72 assertions passed.');
