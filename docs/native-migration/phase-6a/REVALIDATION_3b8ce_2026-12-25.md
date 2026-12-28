# Revalidation — Native migration duplicate-ID guard

- Date checked: 2026-12-25 (UTC+7)
- Repository: `tranviluong8800/1-update-`
- Branch: `fix/video-player`
- Source HEAD audited: `3b8ce4124438f73686a8409df953b40f6e69bbe8`
- `main` verified unchanged: `c9d42e2216c77ae5a2c6389e4bc275c280d33fb8`
- Scope: read-only source revalidation plus a CI regression test. No production Java/Room/Capacitor/Firebase/Drive/signing files changed.

## Corrected status of the earlier duplicate-ID finding

The earlier `AUDIT_SNAPSHOT_f89e975.md` records that the Room import parsers did not reject duplicate IDs. That statement is stale for source HEAD `3b8ce4124438f73686a8409df953b40f6e69bbe8` and must not be used as a current finding.

Current source evidence:

- `NativeDataMigrationPlugin.parseOrders()` calls `NativeBusinessRecordGuard.requireUniqueId(...)` before adding an order entity.
- `parseCustomers()` and `parseInventory()` do the same with independent per-table `HashSet` instances.
- The legacy snapshot route goes through `addCompletedRecord()`, which dispatches all three business arrays through those guarded parsers.
- `syncLocalStorageToRoom()` parses all three arrays before opening `db.runInTransaction()`; therefore the duplicate guard also covers this replacement/sync route.
- `NativeBusinessRecordGuardTest` already exercises repeated IDs, null/blank IDs, whitespace around IDs, and independent entity collections.
- `NativeMigrationDao` still declares `OnConflictStrategy.REPLACE` for business-list inserts, so keeping validation before each write remains essential.

**Revised conclusion:** the previously reported duplicate-ID omission is **FIXED IN CURRENT SOURCE / STATICALLY VERIFIED**. It is not evidence of a currently open duplicate-ID parser defect.

## Remaining verification gap

The JVM guard tests exercise the pure duplicate-ID helper, not a real Room database transaction. The current source also does not perform an explicit DAO read-back count/payload comparison after each import/sync transaction. These are defense-in-depth and integration-test gaps, not proof that duplicate IDs can currently pass the guarded parser.

Keep the following acceptance cases open until an Android/Room fixture can execute them:

- DB-03/DB-04/DB-05: duplicate order/customer/inventory IDs reject without publishing.
- DB-10: read back each Room table and compare persisted counts/payloads with the validated fixture.
- DB-11: confirm the same IDs under two different UIDs remain isolated.
- DB-12: confirm interrupted staging/transaction recovery.

No user database was accessed. No HONOR device test was performed. CI source checks must not be reported as Room runtime acceptance.

## CI regression added

Added `tests/nativeDuplicateIdWiring.test.ts`. It checks that all three current Java parsers invoke the shared ID guard before adding entities, that both the legacy snapshot builder and full localStorage sync route through those parsers, and that the DAO's REPLACE semantics remain covered by pre-insert validation.

This is a source-contract regression test; it does not replace the Room integration cases above.

## Release workflow status when checked

- Build APK #1177: `in_progress`, commit `c9076ef37996450e5ad3af9d825e419e1841a12d`.
- Build APK #1178: `in_progress`, commit `3b8ce4124438f73686a8409df953b40f6e69bbe8`; stuck at `Clean & Build signed Release APK` at last observation. No completed job log/artifact was available.
- Build APK #1176 succeeded on earlier commit `7a8d1574eab9a283a56ebf4009d4eaf43e81affd`; that does not verify the current HEAD.
- Native Data Guard Tests #2 succeeded on `3b8ce4124438f73686a8409df953b40f6e69bbe8`: 6 Bun tests passed and all 5 standalone Native JVM suites passed (95 JVM assertions).

## Safety boundary

Only `tests/nativeDuplicateIdWiring.test.ts` and this audit note are added. No production source, Room schema/DAO, Android manifest, build configuration, Firebase/Google Drive integration, secrets, signing config, application ID, or user data were modified. No merge to `main`, no ZIP export.
