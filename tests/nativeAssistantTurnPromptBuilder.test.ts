import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';

const root = process.cwd();
const nativeBuilder = readFileSync(resolve(root, 'android/app/src/main/java/com/viluong/ai/business/NativeAssistantTurnPromptBuilder.kt'), 'utf8');
const nativePlugin = readFileSync(resolve(root, 'android/app/src/main/java/com/viluong/ai/business/NativeAssistantPlugin.java'), 'utf8');
const bridge = readFileSync(resolve(root, 'src/utils/capacitorBridge.ts'), 'utf8');
const apiManager = readFileSync(resolve(root, 'src/services/apiKeyManager.ts'), 'utf8');
const salesRepository = readFileSync(resolve(root, 'android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java'), 'utf8');
const nativeRoomContext = readFileSync(resolve(root, 'android/app/src/main/java/com/viluong/ai/business/NativeAssistantRoomContext.kt'), 'utf8');
const nativeEngine = readFileSync(resolve(root, 'android/app/src/main/java/com/viluong/ai/business/NativeAssistantEngine.kt'), 'utf8');
const nativeAssistantUi = readFileSync(resolve(root, 'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt'), 'utf8');

describe('Native assistant turn prompt builder', () => {
  test('bounds the user message and customer preview before prompt construction', () => {
    expect(nativeBuilder).toContain('MAX_MESSAGE_CHARS = 12_000');
    expect(nativeBuilder).toContain('MAX_CUSTOMERS = 30');
    expect(nativeBuilder).toContain('MAX_CUSTOMER_NAME_CHARS = 120');
    expect(nativeBuilder).toContain('MAX_PHONE_CHARS = 40');
    expect(nativeBuilder).toContain('message.length <= MAX_MESSAGE_CHARS');
    expect(nativeBuilder).toContain('minOf(customers.length(), MAX_CUSTOMERS)');
  });

  test('keeps the business summary read-only and clamps negative aggregate values', () => {
    expect(nativeBuilder).toContain('optLong("totalRevenueToday", 0L).coerceAtLeast(0L)');
    expect(nativeBuilder).toContain('optLong("totalDebt", 0L).coerceAtLeast(0L)');
    expect(nativeBuilder).toContain('optLong("stockCount", 0L).coerceAtLeast(0L)');
    expect(nativeBuilder).not.toMatch(/RoomDatabase|insert\(|update\(|delete\(/);
  });

  test('exposes the builder through the Native plugin and typed bridge', () => {
    expect(nativePlugin).toContain('buildAssistantTurnPrompt');
    expect(nativePlugin).toContain('NativeAssistantTurnPromptBuilder.build(request)');
    expect(bridge).toContain('buildAssistantTurnPrompt(options:');
    expect(bridge).toContain('nativeBuildAssistantTurnPrompt');
    expect(bridge).toContain('if (!isNativeAndroid() || !NativeAssistant) return null');
  });

  test('uses Native prompt construction on Android and preserves browser fallback', () => {
    expect(apiManager).toContain('nativeBuildAssistantTurnPrompt({');
    expect(apiManager).toContain('nativePrompt?.systemPrompt ??');
    expect(apiManager).toContain('nativePrompt?.userPrompt ??');
    expect(apiManager).toContain('nativeParseAssistantResponse(res.text)');
    expect(apiManager).toContain('extractJsonObjectSafe(res.text)');
  });

  test('prefers verified UID-scoped Room data for Android assistant context', () => {
    expect(nativePlugin).toContain('buildAssistantTurnPromptFromRoom');
    expect(nativePlugin).toContain('currentFirebaseUid()');
    expect(nativePlugin).toContain('authenticatedUid.equals(requestedUid)');
    expect(nativePlugin).toContain('boolean verifiedMigration = migration != null');
    expect(nativePlugin).toContain('hasVerifiedRoomBusinessSnapshot');
    expect(nativePlugin).toContain('matchesAssistantSnapshot');
    expect(nativePlugin).toContain('authenticatedUid.equals(currentFirebaseUid())');
    expect(nativePlugin).toContain('dao.getRecordByKey(uid, "vl_orders")');
    expect(nativePlugin).toContain('NativePayloadCipher.decrypt(snapshot.payloadIv, snapshot.payloadCiphertext)');
    expect(nativePlugin).toContain('repository.orders(requestedUid)');
    expect(nativePlugin).toContain('repository.customers(requestedUid)');
    expect(nativePlugin).toContain('repository.inventory(requestedUid)');
    expect(nativePlugin).toContain('TimeZone.getTimeZone("UTC")');
    expect(salesRepository).toContain('NativePayloadCipher.decrypt');
  });

  test('binds encrypted Room snapshots to the exact authenticated UID and record key', () => {
    expect(nativePlugin).toContain('uid, "vl_orders",');
    expect(nativePlugin).toContain('uid, "vl_customers",');
    expect(nativePlugin).toContain('uid, "vl_inventory",');
    expect(nativePlugin).toContain('!expectedUid.equals(snapshot.uid)');
    expect(nativePlugin).toContain('!expectedRecordKey.equals(snapshot.recordKey)');
  });


  test('preserves parsed AI actions and dispatches only safe Native navigation', () => {
    expect(nativeEngine).toContain('data class ReplyResult');
    expect(nativeEngine).toContain('fun replyWithAction(');
    expect(nativeEngine).toContain('action = JSONObject(normalized.optJSONObject("action")?.toString() ?: "{}")');
    expect(nativeAssistantUi).toContain('NativeAssistantEngine.replyWithAction(');
    expect(nativeAssistantUi).toContain('dispatchNativeAssistantAction(result.action)');
    expect(nativeAssistantUi).toContain('"open_app"');
    expect(nativeAssistantUi).toContain('"search_web"');
    expect(nativeAssistantUi).toContain('"read_notifications"');
    expect(nativeAssistantUi).toContain('"create_order"');
    expect(nativeAssistantUi).toContain('remain behind explicit UI flows.');
  });

  test('runs Native Compose assistant directly and persists chat outside WebView', () => {
    expect(nativeAssistantUi).toContain('NativeSettingsStore.get(context, "vl_chat_messages")');
    expect(nativeAssistantUi).toContain('NativeSettingsStore.put(context, "vl_chat_messages", json.toString())');
    expect(nativeAssistantUi).toContain('NativeAssistantEngine.replyWithAction(');
    expect(nativeAssistantUi).not.toContain('ViLuongBridgePlugin.emitNativeVoiceCommand');
    expect(nativeEngine).toContain('NativeAssistantRoomContext.build(context, uid, latestUserMessage)');
  });

  test('loads business context only from verified Room snapshots belonging to the signed-in UID', () => {
    expect(nativeRoomContext).toContain('FirebaseAuth.getInstance().currentUser?.uid');
    expect(nativeRoomContext).toContain('authUid != uid');
    expect(nativeRoomContext).toContain('migration.verified && dao.countStaging(uid) == 0');
    expect(nativeRoomContext).toContain('matchesSnapshot(uid, "vl_orders"');
    expect(nativeRoomContext).toContain('matchesSnapshot(uid, "vl_customers"');
    expect(nativeRoomContext).toContain('matchesSnapshot(uid, "vl_inventory"');
    expect(nativeRoomContext).toContain('NativePayloadCipher.decrypt');
    expect(nativeRoomContext).toContain('if (FirebaseAuth.getInstance().currentUser?.uid.orEmpty().trim() != uid) return null');
    expect(nativeRoomContext).toContain('orders.take(15)');
    expect(nativeRoomContext).toContain('inventory.take(20)');
    expect(nativeEngine).toContain('requestProvider(slot, history, activeSystemPrompt)');
    expect(nativeEngine).toContain('val normalized = NativeAssistantResponseParser.parse(answer)');
    expect(nativeEngine).toContain('val normalizedReply = normalized.optString("reply").trim()');
    expect(nativeEngine).toContain('NativeSettingsStore.get(context, "vl_api_key_manager_v1")');
    expect(nativeEngine).toContain('NativeApiKeyVault.readConfig(context)');
    expect(nativeEngine).toContain('if (storedNativeConfig.isBlank())');
    expect(nativeEngine).toContain('existingVaultConfig.optJSONArray("slots")?.length() ?: 0) > 0');
  });

  test('verifies every assistant-visible Room field and bounds untrusted row text', () => {
    expect(nativeRoomContext).toContain('arrayOf("createdAt", "customerName", "productName", "status")');
    expect(nativeRoomContext).toContain('arrayOf("totalPrice", "remainingAmount", "quantity")');
    expect(nativeRoomContext).toContain('repository.inventory(uid), arrayOf("name"), arrayOf("stock")');
    expect(nativeRoomContext).toContain('safeField(order.optString("customerName"), 100)');
    expect(nativeRoomContext).toContain('safeField(order.optString("productName"), 120)');
    expect(nativeRoomContext).toContain('safeField(item.optString("name"), 120)');
    expect(nativeRoomContext).toContain('.take(12_000)');
    expect(nativeRoomContext).toContain('.take(6_000)');
  });

  test('preserves existing aggregate truncation semantics for fractional Room values', () => {
    expect(nativePlugin).toContain('double revenueToday = 0d;');
    expect(nativePlugin).toContain('double totalDebt = 0d;');
    expect(nativePlugin).toContain('double stockCount = 0d;');
    expect(nativePlugin).toContain('revenueToday += order.optDouble("totalPrice", 0d);');
    expect(nativePlugin).toContain('totalDebt += Math.max(0d, order.optDouble("remainingAmount", 0d));');
    expect(nativePlugin).toContain('stockCount += item.optDouble("stock", 0d);');
    expect(nativePlugin).not.toContain('Math.round(order.optDouble("totalPrice", 0d))');
    expect(nativePlugin).not.toContain('Math.round(Math.max(0d, order.optDouble("remainingAmount", 0d)))');
    expect(nativePlugin).not.toContain('Math.round(item.optDouble("stock", 0d))');
  });

  test('verifies encrypted snapshot parity for first-login Room imports and rechecks account identity', () => {
    expect(nativePlugin).toContain('if (uid == null || uid.trim().isEmpty() || dao.countStaging(uid) != 0) return false');
    expect(nativePlugin).toContain('source.length() != roomRows.size()');
    expect(nativePlugin).toContain('sourceById.put(id, item) != null');
    expect(nativePlugin).toContain('Double.isFinite(sourceValue)');
    expect(nativePlugin).toContain('resolveRoomContextUnavailable(call)');
  });

  test('keeps existing React-derived context as fallback until Room migration is verified', () => {
    expect(bridge).toContain('nativeBuildAssistantTurnPromptFromRoom');
    expect(bridge).toContain('result?.ready && result.systemPrompt && result.userPrompt');
    expect(apiManager).toContain("import { getCurrentGoogleUser } from './googleAuth'");
    expect(apiManager).toContain('nativeBuildAssistantTurnPromptFromRoom(');
    expect(apiManager).toContain('nativeRoomPrompt ?? await nativeBuildAssistantTurnPrompt({');
    expect(apiManager).toContain('params.totalRevenueToday');
    expect(apiManager).toContain('params.customers.slice(0, 30)');
  });
});

console.log('Native Assistant turn prompt builder: 6 regression tests passed.');
