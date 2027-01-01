import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const nativeEngine = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantLocalQueryEngine.kt',
  'utf8'
);
const nativeScreen = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8'
);
const bridge = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java',
  'utf8'
);
const bridgeTypes = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

assert.ok(nativeEngine.includes('NativeSalesRepository'), 'Native assistant reads the Native sales repository.');
assert.ok(nativeEngine.includes('repository.orders(accountUid)'), 'Order summaries must read Room order payloads.');
assert.ok(nativeEngine.includes('repository.customers(accountUid)'), 'Customer summaries must read Room customer payloads.');
assert.ok(nativeEngine.includes('repository.inventory(accountUid)'), 'Inventory summaries must read Room inventory payloads.');
assert.ok(nativeEngine.includes('NativeSalesRepository.sharedExecutor()'), 'Room reads must use the shared serialized Native executor.');
assert.ok(nativeEngine.includes('ORDER_COUNT') && nativeEngine.includes('ORDER_VALUE'), 'A first read-only order query slice must be available.');
assert.ok(nativeEngine.includes('CUSTOMER_COUNT') && nativeEngine.includes('INVENTORY_SUMMARY'), 'Customer and inventory summaries must be available natively.');
assert.ok(nativeEngine.includes('ORDER_OUTSTANDING') && nativeEngine.includes('UNPAID_ORDER_COUNT') && nativeEngine.includes('CUSTOMER_DEBT'), 'Outstanding balances and unpaid-order summaries must be available natively.');
assert.ok(nativeEngine.includes('order.optString("orderCode"') && nativeEngine.includes('order.optString("customerName"') && nativeEngine.includes('order.optString("productName"'), 'Native unpaid-order replies must identify each order, customer and machine.');
assert.ok(nativeEngine.includes('CUSTOMERS_WITH_DEBT') && nativeEngine.includes('MISSING_DEPOSIT_ORDER_COUNT') && nativeEngine.includes('CUSTOMER_PURCHASE_COUNT') && nativeEngine.includes('SOLD_MACHINE_CUSTOMER_LIST'), 'Customer debtors, missing deposits, customer purchase history and sold-machine lookup must be available natively.');
assert.ok(nativeEngine.includes('repository.orders(accountUid)') && nativeEngine.includes('remainingAmount'), 'Aggregate customer debt must use the same order-balance source as the original offline assistant.');
assert.ok(nativeEngine.includes('repository.ordersForCustomer(accountUid, customerId)'), 'Customer purchase history must use the canonical Native customer-link rules.');
const salesRepository = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java', 'utf8');
assert.ok(salesRepository.includes('ordersForCustomer(String uid, String customerId)'), 'Native sales repository must expose a customer-scoped order query.');
assert.ok(salesRepository.includes('if (sameCustomer(order, customer, allCustomers))'), 'Customer-scoped order query must reuse authoritative ID, unique phone, and unique name identity rules.');
assert.ok(salesRepository.includes('customersWithDebt(String uid)'), 'Native debtor lists must aggregate linked order balances per customer.');
assert.ok(nativeEngine.includes('repository.customersWithDebt(accountUid)'), 'The Native assistant must not rely on a potentially stale cached customer debt total.');
assert.ok(nativeEngine.includes('TODAY_REVENUE_SUMMARY') && nativeEngine.includes('todayOrders'), 'Daily revenue summaries must retain existing offline assistant calculation semantics.');
const nativeMatcher = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantQueryMatcher.java',
  'utf8'
);
assert.ok(nativeMatcher.includes('"bao nhieu"'), 'Natural Vietnamese count questions must be recognized by the Java matcher.');
assert.ok(nativeMatcher.includes('"bao nhieu khach"'), 'Customer-count terms must be recognized by the Java matcher.');
assert.ok(nativeMatcher.includes('"cap nhat "'), 'Record-mutation requests must be excluded from the read-only Native engine.');
assert.ok(nativeMatcher.includes('isKnowledgeQuestion(String rawCommand)'), 'General knowledge questions must be offered to the Native offline knowledge engine before React.');
assert.ok(nativeMatcher.includes('"wikipedia"') && nativeMatcher.includes('"thoi tiet"') && nativeMatcher.includes('"chi duong"'), 'Wikipedia, weather and directions intents must stay on their existing specialized assistant paths.');
assert.ok(bridge.includes('NativeAssistantQueryMatcher.isKnowledgeQuestion(clean)'), 'The global native voice bridge must route supported offline knowledge questions through Native first.');
assert.ok(nativeEngine.includes('NativeAssistantQueryMatcher.classify(rawCommand)'), 'Native assistant must use the deterministic Java query matcher.');
assert.ok(nativeEngine.includes('NativeOfflineMathSolver.solve(rawCommand)'), 'Offline arithmetic must be processed in Native before falling back to React.');
assert.ok(nativeEngine.includes('NativeMachineCatalog.answer(rawCommand)'), 'Offline machine catalogue and combo queries must be processed in Native.');
assert.ok(nativeEngine.includes('NativeOfflineKnowledgeEngine.answer(context.applicationContext, rawCommand)'), 'Offline knowledge packs must be queried by Native before the existing React fallback.');
assert.ok(nativeEngine.includes('kind == null && !NativeAssistantQueryMatcher.isKnowledgeQuestion(rawCommand)'), 'Unrelated Native Shell commands must bypass offline-pack scanning and keep the immediate existing fallback.');
assert.ok(nativeEngine.includes('NativeSalesRepository.sharedExecutor().execute'), 'Native knowledge JSON parsing must run on the existing background executor, not the Compose UI thread.');
assert.ok(nativeScreen.includes('reply?.takeIf { it.isNotBlank() }'), 'A missing offline knowledge match must return to the existing assistant route.');
assert.ok(nativeEngine.includes('java.time.Instant.now().toString().take(10)'), 'Daily revenue must use the same UTC ISO date semantics as the existing React offline assistant.');
assert.ok(nativeEngine.includes('val totalStock = inventory.sumOf'), 'Daily revenue summary must retain the original inventory stock total.');
const nativeKnowledgeEngine = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeOfflineKnowledgeEngine.kt', 'utf8');
const nativeKnowledgeMatcher = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeOfflineKnowledgeMatcher.java', 'utf8');
assert.ok(nativeKnowledgeEngine.includes('CapacitorStorage'), 'Native offline knowledge must read the existing Capacitor Preferences group.');
assert.ok(nativeKnowledgeEngine.includes('vl_offline_knowledge_pack_v1_'), 'Native offline knowledge must retain the existing pack storage keys.');
assert.ok(nativeKnowledgeEngine.includes('SUPPORTED_PACK_IDS'), 'Native offline search must use only the 21 packs exposed by the existing React catalogue.');
const offlineKnowledgeSource = readFileSync('src/services/offlineKnowledgeEngine.ts', 'utf8');
const supportedKnowledgePackIds = [...offlineKnowledgeSource.matchAll(/id:\s*'([^']+)'/g)].map((entry) => entry[1]);
assert.equal(supportedKnowledgePackIds.length, 21, 'The existing offline knowledge catalogue should retain all 21 packs.');
for (const packId of supportedKnowledgePackIds) {
  assert.ok(nativeKnowledgeEngine.includes(`"${packId}"`), `Native offline allowlist is missing pack ${packId}.`);
}
assert.ok(nativeKnowledgeEngine.includes('skip one damaged pack, keep searching the others'), 'A corrupt offline pack must not block valid installed knowledge packs.');
assert.ok(nativeKnowledgeEngine.includes('bách-khoa') && nativeKnowledgeEngine.includes('may-dap-in-logo'), 'Native offline allowlist must cover the existing general and specialist knowledge packs.');
assert.ok(nativeKnowledgeEngine.includes('getSharedPreferences'), 'Native offline knowledge must read the persisted packs without rewriting them.');
assert.ok(nativeKnowledgeEngine.includes('Theo thư viện kiến thức offline'), 'Native offline answers must preserve the existing attribution and reference warning.');
assert.ok(nativeKnowledgeMatcher.includes('Match second = matches.get(1);') && nativeKnowledgeMatcher.includes('second.score >= best.score * 0.85'), 'Native knowledge search must retain the existing ambiguity guard.');
const machineCatalogSource = readFileSync('src/data/machineCatalog.ts', 'utf8');
const nativeMachineCatalog = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMachineCatalog.java', 'utf8');
const catalogEntries = [...machineCatalogSource.matchAll(/id: '([^']+)'[\s\S]*?name: '([^']+)'[\s\S]*?category: '([^']+)'[\s\S]*?price: (\d+)/g)];
assert.equal(catalogEntries.length, 11, 'The source machine catalogue should retain all 11 products.');
for (const entry of catalogEntries) {
  assert.ok(nativeMachineCatalog.includes(`"${entry[1]}"`), `Native catalogue is missing ${entry[1]}.`);
  assert.ok(nativeMachineCatalog.includes(`"${entry[2]}"`), `Native catalogue name mismatch for ${entry[1]}.`);
  assert.ok(nativeMachineCatalog.includes(`${entry[4]}L`), `Native catalogue price mismatch for ${entry[1]}.`);
}
assert.ok(readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeAssistantQueryMatcher.java', 'utf8').includes('return null'), 'Unsupported prompts must be left to the existing assistant engine.');
assert.ok(nativeScreen.includes('NativeAssistantLocalQueryEngine.tryHandle'), 'Native Assistant must try the Native engine before dispatching to React.');
assert.ok(nativeScreen.includes('continueWithExistingAssistant()'), 'Unsupported or unavailable Native handling must preserve the existing assistant fallback.');
assert.ok(nativeScreen.includes('messages.size.coerceAtMost(58)'), 'Assistant processing must finish correctly when the displayed chat history is capped at 60 messages.');
assert.ok(bridge.includes('NativeAssistantLocalQueryEngine.tryHandle('), 'Main voice commands must try supported Native processing before the React event route.');
assert.ok(bridge.includes('dispatchNativeVoiceCommandToWeb(\n                        sessionId, clean, isLocked, trig, true'), 'Native-owned commands must still notify the UI layer so it acknowledges the active voice session.');
assert.ok(bridge.includes('emitNativeAssistantLocalReply(clean, reply, sessionId)'), 'Native reply must preserve the active floating-bubble session ID.');
assert.ok(bridge.includes('!"native_shell".equals(trig)'), 'Native Shell fallback events must not be routed recursively.');
assert.ok(bridge.includes('!isLocked'), 'Locked-screen voice commands must keep the existing restricted route.');
assert.ok(bridge.includes('data.put("nativeProcessing", nativeProcessing);'));
assert.ok(app.includes('if (payload?.nativeProcessing === true) return;'), 'The UI must not execute a Native-owned command again in React.');
assert.ok(app.includes('setActiveNativeBubbleSession(sessionId)'), 'Native replies must restore the active bubble session before TTS.');
assert.ok(app.includes("nativeUpdateFloatingBubbleState('idle', '', sessionId)"), 'Silent Native replies must close the bubble session cleanly.');
assert.ok(bridge.includes('dispatchNativeVoiceCommandToWeb'), 'Unsupported Native commands must retain the existing React fallback.');
assert.ok(bridge.includes('notifyListeners("nativeAssistantLocalReply"'), 'Native replies must be returned over a distinct bridge event.');
assert.ok(bridgeTypes.includes("'nativeAssistantLocalReply'"), 'The new Native reply event must be represented in the typed bridge contract.');
assert.ok(app.includes("addListener('nativeAssistantLocalReply'"), 'The app must receive Native assistant replies.');
assert.ok(app.includes("actionSummary: 'Trả lời trực tiếp từ Trợ lý Native'"), 'Native answers must enter the shared chat history.');
assert.ok(app.includes("saveStorageSafe('vl_chat_messages', messages)"), 'Native assistant replies must use the existing persistent chat history.');
console.log('Native assistant local processing route: passed.');
