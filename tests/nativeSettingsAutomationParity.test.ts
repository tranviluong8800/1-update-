import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);

const app = readFileSync('src/App.tsx', 'utf8');
const defaults = readFileSync('src/data/defaults.ts', 'utf8');
const panel = native.slice(
  native.indexOf('Text("TỰ ĐỘNG HÓA & PHẢN HỒI"'),
  native.indexOf('Text("GIỌNG NÓI & MICRO"'),
);
assert.ok(panel.includes('Nói khi bấm nút'), 'Native Settings must expose button voice prompts.');
assert.ok(panel.includes('Đọc lại đơn sau khi lưu'), 'Native Settings must expose order read-back.');
assert.ok(panel.includes('Tự tạo đơn từ thông báo ngân hàng'), 'Native Settings must expose bank notification order creation.');
assert.ok(panel.includes('Cảnh báo mưa bão'), 'Native Settings must expose storm alerts.');
assert.ok(panel.includes('Đồng bộ bảo hành lên Google Lịch'), 'Native Settings must expose Calendar warranty sync.');
assert.ok(panel.includes('Âm thanh ting khi nghe'), 'Native Settings must expose assistant listening tone.');
assert.ok(panel.includes('Chia sẻ tốc độ đọc với thông báo'), 'Native Settings must expose shared TTS rate.');
assert.ok(panel.includes('Ưu tiên gọi AI Online trước'), 'Native Settings must expose online AI priority.');
assert.ok(native.includes('buttonVoicePromptsEnabled = saved.optBoolean'), 'Native automation toggles must load persisted settings.');
assert.ok(native.includes('stormAlertsEnabled = saved.optBoolean'), 'Storm alert toggle must load both shared flags.');
assert.ok(native.includes('saveWebSettings(JSONObject().put("calendarWarrantySync", next))'), 'Calendar toggle must update the shared App setting.');
assert.ok(native.includes('saveWebSettings(JSONObject().put("autoOrderFromBankEnabled", next))'), 'Bank notification action must update the shared App setting.');
assert.ok(app.includes('useState<AppSettings>'), 'App settings remain the shared source of truth.');
assert.ok(defaults.includes('calendarWarrantySync: true'), 'Native defaults must match the Web setting defaults.');
assert.ok(defaults.includes('autoOrderFromBankEnabled: true'), 'Native bank-order default must match Web.');
console.log('Native Settings automation parity: 15 assertions passed.');
