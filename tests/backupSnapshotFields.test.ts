import { parseBackupSnapshotText } from '../src/services/googleDriveSync';

function assertEqual(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const source = {
  app: 'VĨ LƯƠNG BUSINESS',
  version: '1.0.0',
  exportedAt: '2026-12-25T00:00:00.000Z',
  orders: [{ id: 'order-1' }],
  customers: [{ id: 'customer-1' }],
  inventory: [{ id: 'machine-1' }],
  notificationLogs: [{ id: 'log-1', title: 'Thông báo' }],
  proactiveSuggestions: [{ id: 'suggestion-1', status: 'pending' }],
  clearedHabitKeys: ['habit-1'],
  calendarReminders: [{ id: 'reminder-1' }],
  classification: { customerGroups: ['A'], inventoryGroups: ['B'] },
};

const restored = parseBackupSnapshotText(JSON.stringify(source));
assertEqual(restored.notificationLogs, source.notificationLogs, 'Notification history must survive backup parsing');
assertEqual(restored.proactiveSuggestions, source.proactiveSuggestions, 'Proactive suggestions must survive backup parsing');
assertEqual(restored.clearedHabitKeys, source.clearedHabitKeys, 'Cleared habit keys must survive backup parsing');
assertEqual(restored.calendarReminders, source.calendarReminders, 'Calendar reminders must survive backup parsing');
assertEqual(restored.classification, source.classification, 'Classification config must survive backup parsing');

const legacy = parseBackupSnapshotText(JSON.stringify({
  orders: [],
  customers: [],
  inventory: [],
}));
assertEqual(legacy.notificationLogs, undefined, 'Older backups without notification history remain compatible');
assertEqual(legacy.proactiveSuggestions, undefined, 'Older backups without proactive suggestions remain compatible');

let rejectedInvalidJson = false;
try {
  parseBackupSnapshotText('{invalid');
} catch {
  rejectedInvalidJson = true;
}
if (!rejectedInvalidJson) throw new Error('Invalid JSON backup must be rejected');

let rejectedIncompleteSnapshot = false;
try {
  parseBackupSnapshotText(JSON.stringify({
    orders: [{ id: 'order-2' }],
    customers: [],
  }));
} catch {
  rejectedIncompleteSnapshot = true;
}
if (!rejectedIncompleteSnapshot) {
  throw new Error('Incomplete backups must be rejected instead of restoring a missing category as an empty array');
}

const invalidBusinessBackups = [
  {
    orders: [{ id: 'duplicate-order' }, { id: 'duplicate-order' }],
    customers: [],
    inventory: [],
  },
  {
    orders: [],
    customers: [{ name: 'Missing ID' }],
    inventory: [],
  },
  {
    orders: [],
    customers: [],
    inventory: [null],
  },
];
for (const invalid of invalidBusinessBackups) {
  let rejected = false;
  try {
    parseBackupSnapshotText(JSON.stringify(invalid));
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error('Backup with invalid or duplicate business IDs must be rejected');
}

console.log('Backup snapshot field preservation: 12 assertions passed.');
