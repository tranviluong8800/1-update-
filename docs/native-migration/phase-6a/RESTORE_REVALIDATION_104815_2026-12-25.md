# Restore path revalidation — Native Settings and Google Drive

- Date: 2026-12-25 (UTC+7)
- Audited source branch: `fix/video-player`
- Source HEAD at audit: `104815cd034b13ea4728f469991e98052bbb3408`
- `main` unchanged: `c9d42e2216c77ae5a2c6389e4bc275c280d33fb8`
- Read-only audit scope: restore code and tests; no production source/configuration changed.

## Findings rechecked

The earlier Phase 6A note recorded that Native Settings restore did not apply `classification` and `clearedHabitKeys`. That finding is stale at source HEAD `104815cd034b13ea4728f469991e98052bbb3408`.

Current `src/App.tsx` evidence:

- `handleApplyFullRestoreSnapshot()` calls `restoreClearedHabitKeys(full.clearedHabitKeys)` when supplied.
- It calls `saveClassificationConfig(full.classification)` when supplied.
- Learned habits are passed through `applyClearedHabitKeysToSnapshot()`, preventing cleared habits from being resurrected.
- `handleRestoreBackupFromSettings()` reads current Room rows for native restore, merges partial backup data with existing rows after applying deletion markers, then calls `nativeSyncBusinessRecordsToRoom(..., true)`.
- If the Room sync fails, the handler throws before applying the WebView/localStorage snapshot.
- Full localStorage overwrite, deletion-marker cleanup and React state/metadata application occur after the Room sync succeeds.

Current `src/services/googleDriveSync.ts` evidence:

- Snapshot collection includes `clearedHabitKeys` and `classification`.
- `overwriteLocalDatabase()` validates the three business arrays before its first localStorage mutation.
- The restore writer persists `vl_cleared_habit_keys` and `vl_classification_config`.

**Revised conclusion:** the previously documented missing Native Settings metadata restoration is **FIXED IN CURRENT SOURCE / STATICALLY VERIFIED**. The Google Drive JSON path also contains both fields in collect/parse/write logic.

## Regression test added

Added `tests/nativeSettingsRestoreContract.test.ts` with source-contract checks for:
- Restored classification and cleared-habit metadata.
- Native Room read-before-write ordering.
- Fail-closed behavior when Room sync rejects the restore.
- Post-sync localStorage write and deletion-marker cleanup.
- Partial restore preservation for orders, customers and inventory.
- Google Drive pre-write validation and metadata persistence.

This is a static wiring/order test. It does not execute Room, localStorage on a real Android WebView, OAuth, or Drive network operations.

## Runtime acceptance still pending

Keep DB/backup restore runtime acceptance blocked until a synthetic Room database and the HONOR device exercise:
- Full and partial restore through Native Settings.
- Google Drive backup download and restore.
- Null/omitted optional metadata semantics.
- Two-UID isolation and rollback after interrupted/failed sync.
- Post-restore screen reopen and process restart.

No user database or real customer records were accessed. No HONOR device test was performed.

## CI state at audit

- Native Data Guard Tests #3 passed on `104815cd034b13ea4728f469991e98052bbb3408`: 6 Bun tests passed; the Native JVM guard suites passed 95 assertions; the new Room duplicate-ID wiring contract passed 22 assertions.
- Build APK #1178 passed on prior source commit `3b8ce4124438f73686a8409df953b40f6e69bbe8`; V2 signature, configured certificate alias, package identity and version checks passed. Its APK SHA-256 was `2c1d9ecba83820cd75bb7cb42dc2b94bdc71e7ae3e817dbe090e0bcdaa006301`.
- Build APK #1179 for `104815cd034b13ea4728f469991e98052bbb3408` was `in_progress` at the last check; do not treat the prior #1178 artifact as the exact current HEAD build.

## Safety boundary

Only this audit note and `tests/nativeSettingsRestoreContract.test.ts` are added. The code under `src/App.tsx`, `src/services/googleDriveSync.ts`, Native Java, Room schema/DAO, Android Manifest, Capacitor/Gradle, Firebase/Google Drive transport, secrets, signing settings, app ID and user data are unchanged. No merge to `main`; no ZIP export.
