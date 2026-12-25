import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const invoice = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeInvoiceScreen.kt', 'utf8');

assert.ok(native.includes('businessLogoPicker.launch("image/*")'), 'Native Settings must provide a logo image picker.');
assert.ok(native.includes('signaturePicker.launch("image/*")'), 'Native Settings must provide a signature image picker.');
assert.ok(native.includes('BitmapFactory.Options().apply { inJustDecodeBounds = true }'), 'Image dimensions must be checked before full decode.');
assert.ok(native.includes('720f / longest.toFloat()'), 'Selected invoice images must be resized before persistence.');
assert.ok(native.includes('encoded.size > 420 * 1024'), 'The image payload must have a strict compressed size limit.');
assert.ok(native.includes('withContext(Dispatchers.IO) { compressInvoiceAsset(uri) }'), 'Image decoding/compression must run off the UI thread.');
assert.ok(native.includes('saveWebSettings(JSONObject().put("businessLogoUrl", dataUrl))'), 'The logo must persist through the shared App settings bridge.');
assert.ok(native.includes('saveWebSettings(JSONObject().put("signatureImageUrl", dataUrl))'), 'The signature must persist through the shared App settings bridge.');
assert.ok(native.includes('businessLogoUrl = saved.optString("businessLogoUrl", "")'), 'Native Settings must restore the saved logo state.');
assert.ok(native.includes('signatureImageUrl = saved.optString("signatureImageUrl", "")'), 'Native Settings must restore the saved signature state.');
assert.ok(app.includes('settings.businessLogoUrl'), 'Android Print Manager must use the persisted business logo.');
assert.ok(app.includes('settings.signatureImageUrl'), 'Android Print Manager must use the persisted signature.');
assert.ok(invoice.includes('options.includeSignature'), 'The print screen must still respect the signature visibility option.');
console.log('Native invoice logo/signature assets: 13 assertions passed.');
