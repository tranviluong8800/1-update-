import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeAssistantSettingsScreens.kt',
  'utf8',
);
const app = readFileSync('src/App.tsx', 'utf8');
const invoice = readFileSync('src/App.tsx', 'utf8');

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
assert.ok(invoice.includes('const signatureSource = options.includeSignature'), 'Android Print Manager must respect the signature visibility option.');
assert.ok(invoice.includes('imageTag(signatureSource'), 'Android Print Manager must render the selected signature image.');
assert.ok(helperOrder(native), 'Image-saving helpers must be declared after the shared saveWebSettings function.');
function helperOrder(source: string): boolean {
  return source.indexOf('fun saveWebSettings(patch: JSONObject)') < source.indexOf('fun compressInvoiceAsset(uri: Uri): String');
}
assert.ok(native.includes('val boundsRead = context.contentResolver.openInputStream(uri)?.use'), 'Bounds-only image decode must not expect BitmapFactory to return a Bitmap.');
assert.ok(!native.includes('BitmapFactory.decodeStream(it, null, bounds)\n            ?: throw'), 'Bounds-only image decode must not reject the normal null decoder result.');
console.log('Native invoice logo/signature assets: 13 assertions passed.');
