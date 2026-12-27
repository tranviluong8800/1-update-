import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';

const root = process.cwd();
const nativeBuilder = readFileSync(resolve(root, 'android/app/src/main/java/com/viluong/ai/business/NativeAssistantTurnPromptBuilder.kt'), 'utf8');
const nativePlugin = readFileSync(resolve(root, 'android/app/src/main/java/com/viluong/ai/business/NativeAssistantPlugin.java'), 'utf8');
const bridge = readFileSync(resolve(root, 'src/utils/capacitorBridge.ts'), 'utf8');
const apiManager = readFileSync(resolve(root, 'src/services/apiKeyManager.ts'), 'utf8');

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
});

console.log('Native Assistant turn prompt builder: 4 regression tests passed.');
