import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const database = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeBusinessDatabase.java', 'utf8');
const migration = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java', 'utf8');
const sales = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java', 'utf8');
const dao = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMigrationDao.java', 'utf8');
const projection = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeRoomPiiProjection.java', 'utf8');

const orderStart = migration.indexOf('private void parseOrders(');
const customerStart = migration.indexOf('private void parseCustomers(', orderStart);
const inventoryStart = migration.indexOf('private void parseInventory(', customerStart);
assert.ok(orderStart >= 0 && customerStart > orderStart && inventoryStart > customerStart,
  'Typed Room import parsers must remain present.');
const orderParser = migration.slice(orderStart, customerStart);
const customerParser = migration.slice(customerStart, inventoryStart);
assert.ok(orderParser.includes('NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization)'),
  'Order must be encrypted before PII summary projection.');
assert.ok(orderParser.includes('row.customerName = NativeRoomPiiProjection.summaryValue('),
  'Order customer name must not be stored in plaintext summary columns.');
assert.ok(orderParser.includes('row.phone = NativeRoomPiiProjection.summaryValue('),
  'Order phone must not be stored in plaintext summary columns.');
assert.ok(customerParser.includes('NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization)'),
  'Customer must be encrypted before PII summary projection.');
assert.ok(customerParser.includes('row.name = NativeRoomPiiProjection.summaryValue('),
  'Customer name must not be stored in plaintext summary columns.');
assert.ok(customerParser.includes('row.phone = NativeRoomPiiProjection.summaryValue('),
  'Customer phone must not be stored in plaintext summary columns.');
assert.ok(customerParser.includes('row.address = NativeRoomPiiProjection.summaryValue('),
  'Customer address must not be stored in plaintext summary columns.');

const orderWriteStart = sales.indexOf('for (JSONObject value : orders)');
const customerWriteStart = sales.indexOf('for (JSONObject value : customers)', orderWriteStart);
const inventoryWriteStart = sales.indexOf('for (JSONObject value : inventory)', customerWriteStart);
assert.ok(orderWriteStart >= 0 && customerWriteStart > orderWriteStart && inventoryWriteStart > customerWriteStart,
  'Native Room CRUD writer must retain its order/customer/inventory batches.');
const orderWriter = sales.slice(orderWriteStart, customerWriteStart);
const customerWriter = sales.slice(customerWriteStart, inventoryWriteStart);
assert.ok(orderWriter.includes('NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization)'),
  'Native CRUD must encrypt order payload before projecting its summary.');
assert.ok(orderWriter.includes('NativeRoomPiiProjection.summaryValue('),
  'Native CRUD must not reintroduce plaintext order contact fields.');
assert.ok(customerWriter.includes('NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization)'),
  'Native CRUD must encrypt customer payload before projecting its summary.');
assert.ok(customerWriter.includes('NativeRoomPiiProjection.summaryValue('),
  'Native CRUD must not reintroduce plaintext customer identity fields.');

assert.ok(projection.includes('iv != null && !iv.trim().isEmpty()'),
  'Projection must require a non-empty encryption IV.');
assert.ok(projection.includes('ciphertext != null && !ciphertext.trim().isEmpty()'),
  'Projection must require a non-empty ciphertext.');
assert.ok(projection.includes('if (encryptedPayloadAvailable) return "";'),
  'Projection may blank the summary only when an encrypted payload is available.');
assert.ok(projection.includes('return plaintextValue == null ? "" : plaintextValue;'),
  'Projection must preserve legacy data when encryption metadata is incomplete.');

assert.ok(database.includes('.addCallback(new RoomDatabase.Callback()'),
  'Room open must invoke the verified legacy PII cleanup.');
assert.ok(database.includes('redactVerifiedPiiSummaries(database)'),
  'Room open must attempt the legacy summary cleanup.');
assert.ok(database.includes('NativePayloadCipher.decrypt(iv, ciphertext)'),
  'Legacy summary cleanup must decrypt the payload before changing stored values.');
assert.ok(database.includes('matchesOrderPiiPayload(payload, id, customerName, phone)'),
  'Order PII must match the authenticated encrypted payload before it is erased.');
assert.ok(database.includes('matchesCustomerPiiPayload(payload, id, name, phone, address)'),
  'Customer PII must match the authenticated encrypted payload before it is erased.');
assert.ok(database.includes("UPDATE native_orders SET customerName='', phone=''"),
  'Only verified legacy order summary PII fields may be blanked.');
assert.ok(database.includes("UPDATE native_customers SET name='', phone='', address=''"),
  'Only verified legacy customer summary PII fields may be blanked.');
assert.ok(database.includes('db.beginTransaction()') && database.includes('db.setTransactionSuccessful()'),
  'The legacy summary cleanup must be transactional.');
assert.ok(database.includes('Unable to redact verified Room PII summaries'),
  'A failed cleanup must be logged without exposing personal values.');

assert.match(dao, /SELECT \* FROM native_customers WHERE uid = :uid ORDER BY id ASC/,
  'Customer reads must stay deterministic after removing plaintext name sort fields.');
assert.match(dao, /SELECT \* FROM native_orders WHERE uid = :uid ORDER BY createdAt DESC, id ASC/,
  'Order chronology must remain unchanged.');
assert.ok(/version\s*=\s*3\s*,/.test(database),
  'The additive encrypted browser-state table must use an explicit Room schema migration without rebuilding existing business tables.');
assert.ok(database.includes('new Migration(2, 3)') && database.includes('CREATE TABLE IF NOT EXISTS native_browser_state'),
  'Browser persistence must be added through a non-destructive v2-to-v3 Room migration.');


const payloadMigrationStart = database.indexOf('private static void encryptLegacyPayloadCopies(');
const payloadMigrationEnd = database.indexOf('private static int redactVerifiedOrderPii(', payloadMigrationStart);
assert.ok(payloadMigrationStart >= 0 && payloadMigrationEnd > payloadMigrationStart,
  'Room must retain its fail-closed legacy payload migration before PII summary cleanup.');
const payloadMigration = database.slice(payloadMigrationStart, payloadMigrationEnd);
for (const table of [
  'native_records',
  'native_staging_records',
  'native_orders',
  'native_customers',
  'native_inventory',
  'native_browser_state',
]) {
  assert.ok(payloadMigration.includes(`migrateLegacyPayloadTable(db, "${table}"`),
    `Legacy plaintext payloads must be migrated for ${table}.`);
}
assert.ok(database.includes('encryptLegacyPayloadCopies(database);'),
  'Room open must run legacy payload encryption before clearing PII summaries.');
assert.ok(payloadMigration.includes('boolean allowKeyInitialization = !hasAnyEncryptedPayload(db)'),
  'A new Room key may be initialized only when every Room payload table has no ciphertext.');
assert.ok(payloadMigration.includes('private static boolean hasAnyEncryptedPayload(SupportSQLiteDatabase db)'),
  'Legacy migration must inspect all Room payload tables before deciding whether key creation is safe.');
assert.ok(/NativePayloadCipher\.encryptForStore\(\s*legacyJson,\s*allowKeyInitialization\s*\)/.test(payloadMigration),
  'Legacy payload migration must pass its precomputed key-safety decision into the encryptor.');
assert.ok(payloadMigration.includes('boolean allowKeyInitialization = !hasAnyEncryptedPayload(db)')
  && /NativePayloadCipher\.encryptForStore\(\s*legacyJson,\s*allowKeyInitialization\s*\)/.test(payloadMigration),
  'Room legacy payload encryption must use the one-time safe key policy computed before table migration.');
assert.ok(payloadMigration.includes('legacyJson.equals(NativePayloadCipher.decrypt(encrypted[0], encrypted[1]))'),
  'New ciphertext must be decrypted and compared byte-for-byte before plaintext removal.');
assert.ok(payloadMigration.includes('legacyJson.equals(NativePayloadCipher.decrypt(oldIv, oldCiphertext))'),
  'An existing encrypted mirror may be removed only when its decrypted payload matches exactly.');
assert.ok(payloadMigration.includes('oldIv.isEmpty() && oldCiphertext.isEmpty()'),
  'Only rows with both encryption fields empty may be freshly encrypted.');
assert.ok(payloadMigration.includes('else if (!oldIv.isEmpty() && !oldCiphertext.isEmpty())'),
  'Rows with complete existing encryption metadata must be verified, not overwritten.');
assert.ok(payloadMigration.includes('Partial metadata is ambiguous; keep the original plaintext for recovery.'),
  'Partial encryption metadata must preserve original plaintext rather than risking data loss.');
assert.ok(payloadMigration.includes('AND payloadJson=? AND IFNULL(payloadIv, \'\')=? AND IFNULL(payloadCiphertext, \'\')=?'),
  'Cleanup update must compare the original payload and crypto fields before replacing them.');
assert.ok(database.includes('private static final class LegacyPayloadUpdate'),
  'Legacy payload migration must retain original values until verification completes.');
assert.ok(payloadMigration.includes('db.beginTransaction()') && payloadMigration.includes('db.setTransactionSuccessful()'),
  'Legacy payload encryption must run transactionally.');
const cipher = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativePayloadCipher.java', 'utf8');
assert.ok(cipher.includes('public static synchronized String[] encryptWithExistingKey(String plainText)'),
  'Payload migration must expose an encryption path that requires the original alias.');
assert.ok(cipher.includes('allowKeyInitialization ? getOrCreateKey() : getExistingKey()'),
  'Legacy migration encryption must never create a replacement Keystore key.');

const cipherSource = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativePayloadCipher.java', 'utf8');
const migrationPlugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeDataMigrationPlugin.java', 'utf8');
const salesRepository = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeSalesRepository.java', 'utf8');
const defaultEncryptStart = cipherSource.indexOf('public static synchronized String[] encrypt(String plainText)');
const defaultEncryptEnd = cipherSource.indexOf('public static synchronized String[] encryptForStore(', defaultEncryptStart);
assert.ok(defaultEncryptStart >= 0 && defaultEncryptEnd > defaultEncryptStart,
  'Default payload encryption must remain existing-key-only.');
assert.ok(cipherSource.slice(defaultEncryptStart, defaultEncryptEnd).includes('encryptForStore(plainText, false)'),
  'Default encryption must never initialize a missing Room key.');
assert.ok(database.includes('public synchronized boolean hasEncryptedPayloadRows()'),
  'Room must expose a check for existing encrypted payload rows.');
assert.ok(database.includes('blocking new-key initialization'),
  'Failure to inspect Room encryption state must block key creation.');
assert.ok(migrationPlugin.includes('!database().hasEncryptedPayloadRows()')
  && migrationPlugin.includes('NativePayloadCipher.encryptForStore('),
  'Native snapshot/staging writes must use the Room-derived key policy.');
assert.ok(salesRepository.includes('boolean allowKeyInitialization = !db.hasEncryptedPayloadRows();')
  && salesRepository.includes('NativePayloadCipher.encryptForStore('),
  'Native CRUD writes must use the Room-derived key policy.');
assert.ok(!migrationPlugin.includes('NativePayloadCipher.encrypt(')
  && !salesRepository.includes('NativePayloadCipher.encrypt('),
  'No production snapshot or CRUD writer may use implicit key creation.');
console.log('Native Room PII summary privacy: 56 assertions passed.');
