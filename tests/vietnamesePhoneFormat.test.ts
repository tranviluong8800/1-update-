import assert from 'node:assert/strict';
import { extractVNPhoneNumber, isValidVNPhone, normalizeVNPhone, normalizeVNPhoneInput } from '../src/utils/format.ts';

const equivalentInputs = [
  '0901234567',
  '+84901234567',
  '84901234567',
  '0084901234567',
  '(+84) 901-234-567',
  '0084 901-234-567',
];

for (const input of equivalentInputs) {
  assert.equal(normalizeVNPhone(input), '0901234567', `Failed to normalize ${input}`);
}

assert.equal(normalizeVNPhoneInput('0084901234567'), '+84901234567');
assert.equal(normalizeVNPhoneInput('0084 901-234-567'), '+84901234567');
assert.equal(normalizeVNPhoneInput('090 123 4567'), '+84901234567');

assert.equal(isValidVNPhone('0084901234567'), true);
assert.equal(isValidVNPhone('0084 901-234-567'), true);
assert.equal(isValidVNPhone('+84901234567'), true);
assert.equal(isValidVNPhone('84901234567'), true);
assert.equal(isValidVNPhone('090-123-4567'), true);
assert.equal(isValidVNPhone('090+1234567'), false);
assert.equal(isValidVNPhone('090123456'), false);

assert.notEqual(normalizeVNPhone('0901234567'), normalizeVNPhone('1901234567'));

const spokenPhoneInputs = [
  'SĐT 0901234567',
  'SĐT 090 123 4567',
  'SĐT +84901234567',
  'SĐT 84901234567',
  'SĐT 0084901234567',
  'SĐT (+84) 901-234-567',
];
for (const input of spokenPhoneInputs) {
  assert.equal(extractVNPhoneNumber(input), '+84901234567', \`Failed to extract from \${input}\`);
}
assert.equal(extractVNPhoneNumber('Mã đơn 1234567890'), '');
assert.equal(extractVNPhoneNumber('SĐT 1901234567'), '');
console.log('Vietnamese phone format: 25 assertions passed.');
