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
assert.ok(orderParser.includes('NativePayloadCipher.encrypt(value.toString())'),
  'Order must be encrypted before PII summary projection.');
assert.ok(orderParser.includes('row.customerName = NativeRoomPiiProjection.summaryValue('),
  'Order customer name must not be stored in plaintext summary columns.');
assert.ok(orderParser.includes('row.phone = NativeRoomPiiProjection.summaryValue('),
  'Order phone must not be stored in plaintext summary columns.');
assert.ok(customerParser.includes('NativePayloadCipher.encrypt(value.toString())'),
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
assert.ok(orderWriter.includes('NativePayloadCipher.encrypt(value.toString())'),
  'Native CRUD must encrypt order payload before projecting its summary.');
assert.ok(orderWriter.includes('NativeRoomPiiProjection.summaryValue('),
  'Native CRUD must not reintroduce plaintext order contact fields.');
assert.ok(customerWriter.includes('NativePayloadCipher.encrypt(value.toString())'),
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
assert.ok(/version\s*=\s*2\s*,/.test(database),
  'This value-only privacy cleanup must not bump or destructively rebuild the Room schema.');

console.log('Native Room PII summary privacy: 27 assertions passed.');
