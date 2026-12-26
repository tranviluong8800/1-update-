import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shell = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViluongNativeShell.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const invoice = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeInvoiceScreen.kt',
  'utf8',
);
const start = shell.indexOf('private fun OverviewScreen(');
const end = shell.indexOf('@Composable\nprivate fun SummaryTile', start);
assert.ok(start >= 0 && end > start, 'Native Overview screen must be defined in the shell.');
const overview = shell.slice(start, end);

assert.ok(shell.includes('onNavigate = { selectedTab = it }'), 'Overview shortcuts must navigate through the Native tab state.');
assert.ok(shell.includes('onOpenSalesSection = { section -> selectedSalesSection = section; selectedTab = VlMainTab.SALES }'), 'Overview Sales shortcuts must open the correct Native Sales subtab.');
assert.ok(shell.includes('onEditOrder = { order ->'), 'Overview must route recent order selection into the Native edit form.');
assert.ok(shell.includes('orderEditPrefill = JSONObject(order.toString())'), 'Overview order edit must pass the full saved order payload.');
assert.ok(overview.includes('repo.orders(uid)'), 'Overview orders must come from the current UID Room repository.');
assert.ok(overview.includes('repo.customers(uid)'), 'Overview customers must come from the current UID Room repository.');
assert.ok(overview.includes('repo.inventory(uid)'), 'Overview inventory must come from the current UID Room repository.');
assert.ok(overview.includes('val todayUtc = java.time.Instant.now().toString().take(10)'), 'Daily dashboard totals must use the same UTC date key format as the Web dashboard.');
assert.ok(overview.includes('val revenueToday = todayOrders.sumOf'), 'Dashboard revenue must only total orders created today.');
assert.ok(overview.includes('DOANH THU HÔM NAY'), 'Dashboard must label the daily revenue value accurately.');
assert.ok(overview.includes('onOpenSalesSection(VlSalesSection.CREATE)'), 'Overview must provide a direct create-order action.');
assert.ok(overview.includes('onOpenSalesSection(VlSalesSection.CUSTOMERS)'), 'Overview must provide direct customer navigation.');
assert.ok(overview.includes('onOpenSalesSection(VlSalesSection.INVENTORY)'), 'Overview must provide direct inventory navigation.');
assert.ok(overview.includes('onNavigate(VlMainTab.ASSISTANT)'), 'Overview must provide direct Assistant navigation.');
assert.ok(overview.includes('onNavigate(VlMainTab.NOTICES)'), 'Overview must provide direct Notification Reader navigation.');
assert.ok(overview.includes('onNavigate(VlMainTab.HISTORY)'), 'Overview must provide direct History navigation.');
assert.ok(overview.includes('onEditOrder(org.json.JSONObject(order.toString()))'), 'Recent orders must open the selected full record for editing.');
assert.ok(overview.includes('modifier = Modifier.clickable { loadData() }'), 'Overview must allow manual refresh after a data-loading error.');
assert.ok(overview.includes('"Tải lại"'), 'Overview must expose a manual refresh action.');
assert.ok(shell.includes('modifier.clickable(onClick = onClick)'), 'Overview KPI tiles must be interactive.');

assert.ok(overview.includes('readNativeWebStorage(nativeActivity, "vl_weather_snapshot")'), 'Native Overview must load the existing weather snapshot.');
assert.ok(overview.includes('vl-native-overview-refresh-weather'), 'Native Overview weather refresh must call the existing Web weather engine.');
assert.ok(overview.includes('readNativeWebStorage(nativeActivity, "vl_notification_logs")'), 'Native Overview must load the existing notification activity log.');
assert.match(overview, /NotificationReaderService\.replayLastNotificationTenTimes\(\s*context\s*,/, 'Native Overview must call the existing Notification Reader service directly with the Activity context.');
const normalizedOverview = overview.replace(/\s+/g, ' ');
assert.ok(normalizedOverview.includes('NotificationReaderService .getStoredRecentNotifications(context)'), 'Native Overview must retrieve the last notification from the existing native notification history.');
assert.ok(overview.includes('it.optString("appName", "")') && overview.includes('it.optString("sender", "")') && overview.includes('it.optString("message", "")'), 'Native replay fallback must preserve the latest app, sender and message content.');
assert.ok(overview.includes('?: "Kiểm tra đọc thông báo Vĩ Lương Business"'), 'Native replay must retain a safe fallback when no notification is stored.');
assert.ok(!overview.includes('vl-native-overview-replay-notification'), 'Native Overview notification replay must not depend on a WebView event.');
const notificationReader = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NotificationReaderService.java',
  'utf8',
);
const replayStart = notificationReader.indexOf('public static void replayLastNotificationTenTimes(');
const replayEnd = notificationReader.indexOf('// TTS CONFIGURATION', replayStart);
assert.ok(replayStart >= 0 && replayEnd > replayStart, 'Notification Reader must expose the existing replay service.');
const replayMethod = notificationReader.slice(replayStart, replayEnd);
assert.ok(replayMethod.includes('AudioCoordinator.getInstance(appCtx)'), 'Native replay must use the shared AudioCoordinator instance.');
assert.ok(replayMethod.includes('.replayNotificationBatchTenTimes(target.trim())'), 'Native replay must retain the existing notification TTS queue.');
assert.ok(overview.includes('vl-native-overview-open-zalo'), 'Native Overview must expose the existing Zalo action on recent orders.');
assert.ok(overview.includes('onOpenInvoice(org.json.JSONObject(order.toString()))'), 'Recent orders must open invoice preview for the selected order.');
assert.ok(overview.includes('repo.deleteOrder(uid, orderId)'), 'Dashboard deletion must use the existing inventory/customer reconciliation repository.');
assert.ok(overview.includes('.combinedClickable('), 'Native recent orders must support a long-press context menu.');
assert.ok(overview.includes('onLongClick = { activeOrderMenuId = order.optString("id") }'), 'Long-press must open actions for the selected order only.');
assert.ok(overview.includes('expanded = activeOrderMenuId == order.optString("id")'), 'The order context menu must be scoped to the pressed order.');
assert.ok(overview.includes('Text("Xóa đơn", color = Color(0xFFB3261E))'), 'The long-press menu must expose the confirmed delete path.');

assert.ok(overview.includes('Xóa đơn ${orderToDelete.optString("orderCode")}'), 'Dashboard deletion must require an order-specific confirmation dialog.');
assert.ok(overview.includes('Đang xóa...'), 'Dashboard deletion must expose an in-progress state.');
assert.ok(overview.includes('.take(6).forEach { order ->'), 'Native Overview must display the same six recent orders as Web.');
assert.ok(overview.includes('Hoạt động gần đây'), 'Native recent order section must remain present after delete action wiring.');
assert.ok(shell.includes('NativeInvoiceScreen(uid, initialOrderId = invoiceOrderId)'), 'Native invoice must receive the selected recent-order ID.');
assert.ok(invoice.includes('LaunchedEffect(initialOrderId)'), 'Native invoice must preselect an order opened from Overview.');
assert.ok(app.includes("window.addEventListener('vl-native-overview-open-zalo'"), 'The existing native Zalo opener must receive the Overview request.');
assert.ok(app.includes("window.addEventListener('vl-native-overview-refresh-weather'"), 'The existing App weather service must receive the Native refresh event.');
assert.ok(app.includes('const handleReplayLastNotificationTenTimes = async () =>'), 'React/Web Overview must retain its existing notification replay behavior.');
assert.ok(app.includes("window.addEventListener('vl-native-overview-replay-notification'"), 'The legacy replay event listener remains available for compatibility.');

console.log('Native Overview navigation, dashboard, weather, native notification replay, Zalo, invoice, long-press and delete parity: 49 assertions passed.');
