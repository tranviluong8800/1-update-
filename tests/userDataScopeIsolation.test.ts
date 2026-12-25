import assert from 'node:assert/strict';

class MemoryStorage {
  private values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(String(key)) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(String(key));
  }

  setItem(key: string, value: string): void {
    this.values.set(String(key), String(value));
  }

  rawGet(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  rawKeys(): string[] {
    return Array.from(this.values.keys());
  }
}

let assertions = 0;
function equal(actual: unknown, expected: unknown, label: string): void {
  assert.equal(actual, expected, label);
  assertions += 1;
}
function truthy(actual: unknown, label: string): void {
  assert.ok(actual, label);
  assertions += 1;
}

const storage = new MemoryStorage();

// Seed pre-login legacy data before the storage wrapper is installed.
storage.setItem('vl_orders', 'legacy-orders');
storage.setItem('vl_settings', 'legacy-settings');
storage.setItem('vl_google_profile_v1', 'global-google-profile');

Object.defineProperty(globalThis, 'Storage', {
  configurable: true,
  writable: true,
  value: MemoryStorage,
});
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  writable: true,
  value: {
    localStorage: storage,
    // Other test files load Capacitor Network after this module is evaluated.
    addEventListener: () => {},
    removeEventListener: () => {},
  },
});
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  writable: true,
  value: storage,
});

const scope = await import('../src/services/userDataScope.ts');

equal(scope.activateUserDataScope('uid-A'), true,
  'First account activation must claim legacy local data');
equal(scope.getActiveUserDataScope(), 'uid-A',
  'The first account UID must become active');
equal(storage.getItem('vl_orders'), 'legacy-orders',
  'First account must read the claimed legacy orders');
equal(storage.getItem('vl_settings'), 'legacy-settings',
  'First account must read the claimed legacy settings');
equal(storage.rawGet('vl_orders'), null,
  'Claimed legacy keys must no longer remain in the unscoped namespace');
equal(storage.rawGet('__vl_user__uid-A__vl_orders'), 'legacy-orders',
  'Legacy orders must be physically stored under the first account UID');
equal(storage.getItem('vl_google_profile_v1'), 'global-google-profile',
  'Global Google identity must remain outside per-account scoping');

equal(scope.activateUserDataScope('uid-B'), true,
  'Switching to another account must change the active scope');
equal(scope.getActiveUserDataScope(), 'uid-B',
  'The second account UID must become active');
equal(storage.getItem('vl_orders'), null,
  'A second account must not see the first account orders');
equal(storage.getItem('vl_settings'), null,
  'A second account must not see the first account settings');
equal(storage.getItem('vl_google_profile_v1'), 'global-google-profile',
  'Global Google identity remains available after account switching');
storage.setItem('vl_orders', 'account-B-orders');
storage.setItem('vl_settings', 'account-B-settings');

equal(scope.activateUserDataScope('uid-A'), true,
  'Returning to the first account must restore its scope');
equal(storage.getItem('vl_orders'), 'legacy-orders',
  'First account orders must remain intact after a second account login');
equal(storage.getItem('vl_settings'), 'legacy-settings',
  'First account settings must remain intact after a second account login');

equal(scope.activateUserDataScope('uid-B'), true,
  'Switching back to the second account must restore its own scope');
equal(storage.getItem('vl_orders'), 'account-B-orders',
  'Second account must read only its own orders');
equal(storage.getItem('vl_settings'), 'account-B-settings',
  'Second account must read only its own settings');

storage.removeItem('vl_orders');
equal(storage.getItem('vl_orders'), null,
  'Deleting an order key in the second account must remove its own value');
equal(storage.rawGet('__vl_user__uid-A__vl_orders'), 'legacy-orders',
  'Deleting from the second account must not remove first account orders');

equal(scope.activateUserDataScope('uid-A'), true,
  'The first account can be selected again after a scoped deletion');
equal(storage.getItem('vl_orders'), 'legacy-orders',
  'First account orders must remain after second account deletion');
equal(storage.getItem('vl_google_profile_v1'), 'global-google-profile',
  'Global identity data must remain independent of the account scope');

truthy(scope.clearUserDataScope(),
  'Clearing the active account context must succeed');
equal(scope.getActiveUserDataScope(), null,
  'Clearing the account context must not leave a UID active');

equal(scope.activateUserDataScope('uid-A'), true,
  'An existing account namespace must reactivate after clearing the context');
equal(storage.getItem('vl_orders'), 'legacy-orders',
  'Clearing and reactivating the account context must preserve its orders');

console.log(`User-scoped localStorage isolation: ${assertions} assertions passed.`);
