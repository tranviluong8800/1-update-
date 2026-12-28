import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const auth = readFileSync('src/services/googleAuth.ts', 'utf8');
const contacts = readFileSync('src/services/googleContacts.ts', 'utf8');
const calendar = readFileSync('src/services/googleCalendar.ts', 'utf8');
const drive = readFileSync('src/services/googleDriveSync.ts', 'utf8');

const start = auth.indexOf('const SCOPES = [');
const end = auth.indexOf('];', start);
assert.ok(start >= 0 && end > start, 'Google consent must keep one explicit centralized scope list.');
const scopeBlock = auth.slice(start, end);
const scopes = [...scopeBlock.matchAll(/'([^']+)'/g)].map(match => match[1]);
const requiredScopes = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];
assert.deepEqual(scopes, requiredScopes,
  'Google sign-in must request only file-scoped Drive, Calendar events, Contacts write, and basic profile scopes.');
assert.doesNotMatch(scopeBlock, /auth\/(?:drive|calendar|gmail)(?:['/]|$)/,
  'Google consent must not request full Drive, full Calendar or Gmail access.');
assert.ok(contacts.includes('people:searchContacts') && contacts.includes('people:createContact'),
  'Contacts scope must correspond to the People API read/create operations actually used.');
assert.ok(calendar.includes('/calendar/v3/calendars/primary/events'),
  'Calendar events scope must correspond to primary calendar event operations.');
assert.ok(drive.includes('drive/v3/files') || drive.includes('Drive API'),
  'Drive file scope must correspond to the app-managed Drive backup file operations.');
assert.ok(auth.includes('const signInOptions = { scopes: SCOPES };'),
  'Native Google sign-in must use the same centralized least-privilege scope list.');
assert.ok(auth.includes('scopes: SCOPES,'),
  'Web Google sign-in must use the same centralized least-privilege scope list.');

console.log('Google OAuth least-privilege scope contract: 8 assertions passed.');
