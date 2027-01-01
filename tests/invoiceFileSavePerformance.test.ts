import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const invoice = readFileSync('src/components/InvoiceModal.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const standaloneJpg = readFileSync('src/utils/invoiceCanvas.ts', 'utf8');

assert.ok(invoice.includes('captureSheetCacheKey'), 'Invoice raster cache must be keyed by order and print settings.');
assert.doesNotMatch(invoice, /setTimeout\(\(\) => \{\s*if \(!cancelled\) void captureSheetCanvas\(\)\.catch\(\(\) => undefined\)/, 'Invoice preview must not rasterize the entire sheet in the background while the user is trying to close it.');
assert.match(invoice, /const handleSavePdf = async \(\) => \{[\s\S]*?captureSheetCanvas\(\)/, 'PDF capture must still run when the user explicitly saves the file.');
assert.ok(invoice.includes('collection: \'downloads\''), 'PDF must use the direct native Downloads writer.');
assert.ok(invoice.includes('collection: \'images\''), 'JPG must use the direct native gallery writer.');
assert.ok(invoice.includes('gallerySave.saved'), 'JPG must use the direct gallery result before compatibility fallback.');
assert.ok(invoice.includes('Compatibility fallback for older APKs'), 'Older APKs must retain the existing Filesystem/Media fallback.');
assert.ok(bridge.includes("collection?: 'downloads' | 'images'"), 'Native bridge must expose the optional MediaStore collection.');
assert.ok(native.includes('MediaStore.Images.Media.EXTERNAL_CONTENT_URI'), 'JPG must be inserted directly into Android MediaStore Images.');
assert.ok(native.includes('Environment.DIRECTORY_PICTURES + "/ViLuongBusiness"'), 'JPG must remain in the ViLuongBusiness gallery folder.');
assert.ok(native.includes('MediaStore.Downloads.EXTERNAL_CONTENT_URI'), 'PDF must remain in the ViLuongAI Downloads folder.');
assert.ok(native.includes('MediaStore.MediaColumns.IS_PENDING'), 'MediaStore image writes must be published only after completion.');
assert.ok(standaloneJpg.includes('Promise.all(['), 'Standalone JPG export must load logo, product and signature images concurrently.');
assert.ok(standaloneJpg.includes("collection: 'images'"), 'Standalone JPG export must save directly to the image gallery.');
assert.ok(standaloneJpg.includes("collection: 'downloads'"), 'Standalone JPG export must retain a Downloads fallback.');
assert.ok(standaloneJpg.includes('canvas.toBlob('), 'Standalone JPG export must avoid synchronous canvas.toDataURL encoding.');
console.log('Invoice file save performance regression checks passed.');
