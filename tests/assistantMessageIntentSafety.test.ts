import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/utils/assistantEngine.ts', 'utf8');
const matcherStart = source.indexOf('export function matchCustomerOrContact(');
const matcherEnd = source.indexOf('\nexport function openDeepLink(', matcherStart);
assert.ok(matcherStart >= 0 && matcherEnd > matcherStart, 'Contact matcher must remain available.');
const matcher = source.slice(matcherStart, matcherEnd);
assert.ok(matcher.includes('customers.filter((customer) => stripAccentsLower(customer.name) === q)'));
assert.ok(!matcher.includes('EXTRA_SAVED_CONTACTS'));
assert.ok(matcher.includes('matches.length === 1'), 'Ambiguous or absent customer matches must not resolve to a guessed contact.');

const intentStart = source.indexOf('const msgMatch = text.match(', source.indexOf('export function detectLocalIntent('));
const intentEnd = source.indexOf('\n  const callMatch', intentStart);
assert.ok(intentStart >= 0 && intentEnd > intentStart, 'Message intent parser must remain available.');
const messageParser = source.slice(intentStart, intentEnd);
assert.ok(messageParser.includes('\\s+(?:là|rằng|nội dung|:)\\s+(.+)$'));
assert.ok(messageParser.includes('if (msgMatch?.[1]?.trim() && msgMatch?.[2]?.trim())'));
assert.ok(!messageParser.includes("'Anh Sơn'"));
assert.ok(!messageParser.includes("'Chào bạn, nhắn từ Vĩ Lương Business'"));
assert.ok(!messageParser.includes("lower.startsWith('nhan tin')"));

console.log('Assistant message intent safety: no fabricated recipient/body and no ambiguous customer matching.');
