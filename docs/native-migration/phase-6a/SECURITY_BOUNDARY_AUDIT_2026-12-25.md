# Giai đoạn 6A — Kiểm toán ranh giới bảo mật, HTTP và Android Auto Backup

- Repository: `tranviluong8800/1-update-`
- Branch: `fix/video-player`
- HEAD mã nguồn tham chiếu: `412a0e6c896489018b732b66703e241d36252ea7`
- HEAD tài liệu trước audit này: `3c8f8ce1fc8562eb67db6daeac49a47e15b53abe`
- Ngày: 2026-12-25 (UTC+7)
- Phạm vi: static source review; không thay đổi AndroidManifest, Network Security Config, DB schema, token/API vault hay backup behavior.

## Kết luận điều hành

| Finding | Mức độ | Trạng thái |
|---|---|---|
| SEC-HTTP-01 — Cleartext HTTP được bật ở base-config toàn cục | P1 / HIGH | CONFIRMED |
| SEC-BACKUP-01 — Android Auto Backup bật với rule loại credentials, Room ciphertext không portable và pre-Room archive; Capacitor Preferences/WebView LevelDB vẫn cần forensic | P1 / HIGH | SOURCE POLICY MITIGATED; DATASET/RUNTIME REQUIRED |
| SEC-KEY-RESTORE-01 — Room/API vault ciphertext phụ thuộc Android Keystore, không portable tự động khi restore sang installation/thiết bị khác | P1 / HIGH AVAILABILITY | DESIGN RISK CONFIRMED; read path hardened fail-closed; recovery/runtime test REQUIRED |
| SEC-PII-DB-01 — Typed Room PII summary và legacy payloadJson có source migration; localStorage/LevelDB và archive lịch sử cần forensic | P1 / HIGH | ROOM SOURCE MITIGATED; LEGACY COPY FORENSIC REQUIRED |
| SEC-DRIVE-01 — Native Google Drive request có HTTPS host/path allowlist và không tự follow redirect | POSITIVE CONTROL | CONFIRMED |

Không tự ý tắt cleartext, Auto Backup hoặc đổi khóa trong lượt này. Những thay đổi này có thể ảnh hưởng WebView/browser, restore thiết bị và dữ liệu kinh doanh; cần inventory/test và migration có rollback trước.

---

## 1. SEC-HTTP-01 — Cleartext HTTP được cho phép ở phạm vi rộng

**P1 / HIGH — source confirmed**

### Bằng chứng

- `android/app/src/main/AndroidManifest.xml`:
  - `android:usesCleartextTraffic="true"`
  - `android:networkSecurityConfig="@xml/network_security_config"`
- `android/app/src/main/res/xml/network_security_config.xml`:
  - `<base-config cleartextTrafficPermitted="true">`
  - Không có `domain-config` để khoanh vùng ngoại lệ.
- `base-config` là cấu hình mặc định cho các host không được một domain-config khác bao phủ. Vì vậy các request dùng HTTP trong các host không có override sẽ được cho phép; đây không phải ngoại lệ cho một API host duy nhất.
- Native Google Drive transport có kiểm soát riêng: `NativeGoogleDrivePlugin.isAllowedDriveUrl()` chỉ nhận HTTPS với host/path Google Drive/Calendar/People được allowlist; `setInstanceFollowRedirects(false)` ngăn tự động theo redirect có thể mang Authorization header.

### Tác động

HTTP không dùng TLS để bảo vệ bí mật/toàn vẹn trên đường truyền. Request/response tới host dùng HTTP có thể bị quan sát hoặc sửa bởi thành phần trên đường truyền. WebView/browser cho phép người dùng mở URL tùy ý nên chưa thể kết luận mọi kết nối thực tế đều là app-owned API; cần tách browser-content policy khỏi endpoint nghiệp vụ/đăng nhập/backup.

Android Developers ghi rõ từ Android 9 (API 28), cleartext mặc định bị tắt; nếu cần bật cho domain thì có thể opt-in bằng domain-config. Tài liệu khuyến cáo tránh bật cleartext cho mọi domain bằng base-config khi có thể. [Android Network Security Configuration](https://developer.android.com/privacy-and-security/security-config?authuser=131)

### Hành động đề xuất khi chủ sở hữu nguồn bàn giao

1. Rà soát runtime network log/URL và phân biệt app API, printer LAN, browser user-entered, media/content hosts.
2. Bảo đảm endpoint do ứng dụng sở hữu (auth, dữ liệu khách hàng/đơn hàng, API AI, Google, backup, payment) chỉ dùng HTTPS.
3. Chỉ tạo ngoại lệ HTTP theo từng domain/device service đã chứng minh bắt buộc; không đổi toàn cục trước khi kiểm tra WebView, browser, máy in LAN và media.
4. Thêm CI/static check ngăn app-owned production endpoint dùng `http://`; log không ghi token/query nhạy cảm.

### Test bắt buộc

- HTTPS API, redirect, token header và certificate failures.
- Máy in Wi-Fi LAN/thiết bị nội bộ nào đang yêu cầu HTTP.
- Người dùng mở trang HTTP trong NativeWebScreen/WebView và hành vi mixed content.
- HTTP endpoint nội bộ không được nhận Authorization/token Google.
- Kiểm thử proxy/interception trên test device; không dùng token thật.

---

## 2. SEC-BACKUP-01 — Android Auto Backup không có rule giới hạn nội dung

**P1 / HIGH — configuration confirmed; actual dataset/runtime pending**

### Bằng chứng

- Manifest bật `android:allowBackup="true"`.
- Không khai báo `android:fullBackupContent` hoặc `android:dataExtractionRules` trong `<application>`.
- Không có file backup/data-extraction rule trong `android/app/src/main/res/xml/` tại HEAD được kiểm tra.
- Android Auto Backup mặc định bao gồm SharedPreferences, files trong internal app storage, database trong `getDatabasePath()`, và external app files trong `getExternalFilesDir()`.
- Android 12+ dùng data-extraction-rules để kiểm soát cloud backup và device transfer; tài liệu nói mode không có rule section thì được bật cho toàn bộ nội dung mặc định (trừ cache/no-backup). [Android Auto Backup](https://developer.android.com/identity/data/autobackup?authuser=0)

### Các vùng dữ liệu có thể nằm trong phạm vi

| Vị trí | Bằng chứng source | Rủi ro |
|---|---|---|
| Room DB `viluong_business_native.db` | `NativeBusinessDatabase.getInstance()` dùng `Room.databaseBuilder(..., "viluong_business_native.db")` | Typed customer name/phone/address summary được làm rỗng; payload JSON ở AES-GCM. Cần forensic file backup cũ/LevelDB/archive trên thiết bị |
| SharedPreferences `vl_secure_api_vault` | `ViLuongBridgePlugin.saveSecureApiKeys()` | Mã hóa AES-GCM thành công mới ghi; nếu lỗi thì reject và giữ nguyên entry cũ, không còn plaintext fallback. Legacy record từng lưu `is_enc=false` có thể còn tồn tại; cần inventory và xử lý migration |
| SharedPreferences `viluong_google_drive_auth_v1` | `NativeGoogleDrivePlugin.prefs()` | Access token được AES-GCM; IV/ciphertext/expiry/UID vẫn nằm trong vùng SharedPreferences có thể backup |
| Capacitor Preferences | `apiKeyManager.ts`, `serviceKeys.ts` | Config/key còn được lưu vào Preferences ngoài Native vault; cần kiểm tra backing file thực tế và chính sách backup |
| Internal app files | `NativeDatabaseBackupPlugin.captureBeforeRoomOpen()` | Archive mới được ghi trong `files/VILUONG_BUSINESS_DB_BACKUP`; legacy + Android 12+ rules exclude file domain. Archive cũ ở external-files được giữ nguyên và cần forensic |

### Tác động

- Android system backup là cơ chế riêng, không đồng nghĩa Google Drive JSON backup của ứng dụng. Người dùng có thể có thêm bản sao tự động của DB, preferences và ZIP DB dù không bấm “Sao lưu thông minh”.
- Bản ZIP DB trước di trú nằm trong external app files; nó không nằm trong `getNoBackupFilesDir()`, vì vậy cần kiểm tra có bị backup lặp cùng database gốc hay không.
- Room business tables có các cột tóm tắt không được mã hóa ở cấp cột:
  - Orders: orderCode, customerName, phone, productName, totalPrice, depositAmount, remainingAmount, status, deliveryDate, createdAt.
  - Customers: name, phone, address, totalSpent, totalDebt, orderCount.
  - Inventory: name, price, stock, createdAt.
  Các cột `payloadIv/payloadCiphertext` lưu JSON đầy đủ được mã hóa, nhưng summary columns vẫn là plaintext trong SQLite.
- Android Auto Backup được end-to-end encrypted trên Android 9+ khi có PIN/pattern/password. Điều đó bảo vệ backup transport/storage nhưng không thay thế việc chọn đúng dữ liệu, cũng không mã hóa các summary columns trong DB tại thiết bị. [Android Auto Backup](https://developer.android.com/identity/data/autobackup?authuser=0)

### Hành động đề xuất

1. Lập danh sách dữ liệu cần backup/không được backup; không disable toàn bộ Auto Backup trước khi xác định luồng khôi phục người dùng đang phụ thuộc.
2. Tạo rule riêng cho Android 11 trở xuống (`fullBackupContent`) và Android 12+ (`dataExtractionRules`) với chính sách cloud backup và device transfer rõ ràng.
3. Loại trừ API-key plaintext fallback, credentials/tokens nếu chưa có cơ chế restore an toàn, pre-Room raw DB ZIP và archive trùng lặp.
4. Quyết định backup Room DB trực tiếp hay chỉ backup dữ liệu đã mã hóa/đã xác minh qua cơ chế app-managed; không để đồng thời backup DB và ZIP DB không cần thiết.
5. Nếu vẫn backup Room DB, đánh giá bỏ summary PII plaintext hoặc bảo vệ ở cấp dữ liệu; giữ index/query behavior bằng thiết kế tương thích.
6. Kiểm tra giới hạn Auto Backup 25 MB; ảnh base64 trong payload Room và pre-Room DB ZIP có thể khiến backup mặc định vượt quota.

### Test bắt buộc

- Chạy Auto Backup trên test device và kiểm tra log/backup transport; không dùng tài khoản thực.
- Liệt kê chính xác files/SharedPreferences/DB được backup.
- Restore cùng thiết bị, thiết bị mới, Android 11, Android 12+ và HONOR/MagicOS.
- Kiểm tra API keys/tokens không bị khôi phục thành plaintext ngoài ý muốn.
- Kiểm tra Room DB restore có cùng schema, records, key availability và không làm mất dữ liệu.
- Xác minh ZIP backup trong external app files có bị nhân đôi vào cloud backup hay không.

---

## 3. SEC-KEY-RESTORE-01 — Android Keystore key không portable cùng DB backup

**P1 / HIGH AVAILABILITY — design risk; runtime test required**

### Bằng chứng

- `NativePayloadCipher` dùng alias `viluong_room_payload_v1` và AES/GCM/NoPadding với key trong AndroidKeyStore.
- `NativeGoogleDrivePlugin` lưu Google access token bằng AES/GCM với alias `viluong_google_drive_token_v1`; code này không có plaintext fallback.
- `ViLuongBridgePlugin` API-key vault dùng alias `ViLuongApiVaultAesKey`; từ commit `6bbee6c6`, save fail-closed nếu AES-GCM thất bại, load dùng `getExistingVaultSecretKey()`, đặt `decryptFailed=true` và giữ ciphertext nếu key thiếu/không giải mã được.
- `NativePayloadCipher.decrypt()` từ cùng commit dùng `getExistingKey()`; không tự gọi `getOrCreateKey()` trong đường đọc Room payload. Nếu alias bị mất/invalidated, payload không giải mã được và phải báo lỗi; không tạo khóa mới giả làm khóa cũ.
- Android Keystore giữ key material non-exportable; Auto Backup có thể restore file DB/preferences nhưng không nên giả định key hardware/device-bound gốc đi cùng dữ liệu. [Android Keystore](https://developer.android.com/privacy-and-security/keystore?authuser=131)

### Tác động

Restore DB ciphertext sang installation/thiết bị khác có thể dẫn tới payload không giải mã được. Không được kết luận restore tự hoạt động chỉ vì file DB đã được backup. Đây là rủi ro sẵn sàng/toàn vẹn dữ liệu, cần xác minh trên đúng API level/OEM.

### Hành động đề xuất

- Không backup ciphertext theo cách khiến app báo restore thành công trước khi xác minh khả năng giải mã.
- Thiết kế data-encryption key portable với cơ chế wrapping/recovery do người dùng xác nhận; không export Android Keystore key không-exportable.
- Nếu dùng account-derived recovery key/passphrase, cần threat model, KDF, versioning, authenticated encryption và quy trình mất passphrase.
- Phân tách device-only keys và cloud-restorable payloads; migration không ghi đè DB gốc.
- Thêm health check key alias/read-back/decrypt sample sau restore trước khi bật Native Shell.

### Test bắt buộc

1. Backup/restore cùng installation, không xóa app.
2. Backup, gỡ/cài lại, restore trên cùng thiết bị.
3. Chuyển sang thiết bị Android khác cùng tài khoản Google.
4. Test Keystore key alias mất/invalidated; verify app không regenerate key rồi âm thầm báo dữ liệu hợp lệ.
5. Test read-back giải mã một record mẫu ở mỗi bảng; lỗi phải hiển thị rõ, không overwrite source/legacy data.

---

## 4. SEC-PII-DB-01 — Các cột summary của Room chứa PII plaintext

**P1 / HIGH — source confirmed**

Các entity `NativeOrderEntity`, `NativeCustomerEntity`, `NativeInventoryEntity` lưu payload đầy đủ dưới `payloadIv/payloadCiphertext`; tuy nhiên các cột query/index được lưu riêng ở plaintext để lọc/sắp xếp và dựng UI nhanh. Các cột này chứa tên/điện thoại/địa chỉ khách, mã/tên đơn/sản phẩm, totals/status/delivery date và thông tin kho.

Đây không phải lỗi khi đã chủ động chọn schema summary, nhưng phải tính vào threat model và chính sách backup. Mã hóa payload JSON không đồng nghĩa toàn bộ DB đã được mã hóa. Index trên phone/name/orderCode cũng có thể chứa giá trị tương ứng.

### Hành động đề xuất

- Phân loại từng cột summary: bỏ khỏi schema/derive lúc đọc hay phải giữ để sort/search.
- Cân nhắc tokenized index (HMAC keyed index) hoặc query trong app nếu cần tìm kiếm private; không thay schema khi chưa test hiệu năng.
- Không xuất raw SQLite/ZIP ngoài app-managed encrypted export.
- Test forensic backup trên bản sao; không thao tác database gốc.

---

## 5. SEC-DRIVE-01 — Native Google Drive transport có kiểm soát tích cực

**POSITIVE CONTROL — confirmed**

- `NativeGoogleDrivePlugin.request()` chỉ nhận HTTPS.
- `isAllowedDriveUrl()` allowlist host/path cụ thể cho `www.googleapis.com` Drive/Calendar và `people.googleapis.com` People endpoints.
- `setInstanceFollowRedirects(false)` tránh tự động chuyển Authorization header theo redirect.
- Token lưu AES/GCM AndroidKeyStore; khi lỗi mã hóa, code reject thay vì fallback plaintext.

Giữ allowlist và không mở rộng bằng wildcard host.

---

## 6. Phân loại và thứ tự xử lý

| ID | Mức độ | Chủ sở hữu source (ước lượng) | Phạm vi xử lý sau khi bàn giao |
|---|---|---|---|
| SEC-HTTP-01 | P1 / HIGH | Android networking / WebView / browser | Endpoint inventory và per-domain policy; không sửa global flag trước compatibility test |
| SEC-BACKUP-01 | P1 / HIGH | Android Manifest/resources + backup owner | Rule cloud/D2D, test included data, bảo toàn backup hiện hữu |
| SEC-KEY-RESTORE-01 | P1 / HIGH availability | NativePayloadCipher / Room backup | Portable key wrapping/recovery design, không silently regenerate key |
| SEC-PII-DB-01 | P1 / HIGH | Room schema owner (Giai đoạn 3) | Data classification/column minimization/index strategy |
| SEC-DRIVE-01 | POSITIVE CONTROL | Native Google Drive transport | Giữ HTTPS allowlist/no redirect |

### Ràng buộc phối hợp

Không sửa `AndroidManifest.xml`, `network_security_config.xml`, entity/database/backup plugin, ViLuongBridgePlugin hoặc NativeGoogleDrivePlugin trong lượt này vì các vùng có thể giao thoa với Giai đoạn 3/5 và ảnh hưởng WebView/restore. Chỉ ghi nhận và chuyển findings cho đúng owner.

## 7. Nguồn tham chiếu chính thức

- Android Network Security Configuration — cleartext policy, base-config/domain-config: https://developer.android.com/privacy-and-security/security-config?authuser=131
- Android Auto Backup — file locations mặc định, allowBackup, backup rules và data-extraction-rules: https://developer.android.com/identity/data/autobackup?authuser=0
- Android Keystore — non-exportable key material and usage restrictions: https://developer.android.com/privacy-and-security/keystore?authuser=131



## 8. SEC-INTENT-01 — Exported MainActivity command-injection boundary

**Source mitigation implemented; third-party/default-assistant runtime validation remains OPEN.**

### Current source behavior (verified at HEAD before this documentation update)

- `MainActivity` remains exported for Android ACTION_ASSIST/ACTION_VOICE_COMMAND integration.
- Internal wake intents carry an HMAC-SHA256 signature generated and verified with an Android Keystore HMAC key. Timestamp/session fields are included in the authenticated material and the internal signature is consumed one-shot.
- `handleWakeIntent()` removes caller-controlled command/query extras when the intent is not authenticated. `pendingVoiceCmd` is read and sent to `emitNativeVoiceCommand()` only for a trusted internal intent.
- An unsigned system Assist/Voice Command entry is rejected unless Vĩ Lương Business is the selected default assistant. Even when selected, unsigned external text is stripped and cannot auto-start microphone listening.
- This is an application-level source mitigation; it does not prove that all OEM/system assistant invocation paths work correctly.

### Regression and remaining tests

- `tests/nativeAssistantIntentSecurity.test.ts` covers source-level HMAC/intent trust boundaries.
- Run a companion APK against the exported Activity while foregrounded, backgrounded, cold-started and locked. Untrusted extras must not enter the AI command pipeline or start microphone capture.
- Select Vĩ Lương Business as the Android default assistant and verify legitimate system invocation on supported Android versions and HONOR/MagicOS.
- Verify malformed, expired, replayed and tampered internal intents are rejected without exposing command text in logs.

**Status:** source-level mitigation implemented; device runtime and OEM compatibility remain OPEN. Do not mark the exported-intent risk fully closed until the runtime tests pass.

## 9. PERM-SCOPE-01 — Permission grouping và direct-call side effect

**P1 / HIGH (kết hợp SEC-INTENT-01); P2 permission minimization — source confirmed**

### Bằng chứng

- Capacitor permission alias `contactsSms` nhóm ba quyền riêng biệt: `READ_CONTACTS`, `CALL_PHONE`, `SEND_SMS`. `isContactsAndSmsGrantedInternal()` chỉ trả true khi cả ba quyền đã được cấp; `requestContactsAndSmsPermissions()` yêu cầu cả ba trong cùng một request.
- Alias `contactsWrite` là cặp `READ_CONTACTS` + `WRITE_CONTACTS`, tách riêng cho đồng bộ danh bạ.
- `findAndCallContact()` tra số rồi gọi `dialPhoneNumberInternal()`. Hàm này chọn `ACTION_CALL` khi `CALL_PHONE` granted và fallback sang `ACTION_DIAL` nếu chưa có quyền.
- `TabAssistant.handleSend()` gọi `nativeCallPhone()` khi lệnh cục bộ là `call_contact` và nguồn lệnh là voice; nhánh AI action `call_contact` cũng gọi nativeCallPhone.
- `sendSms()` Native Plugin có thể gọi `SmsManager.sendTextMessage()` nếu `SEND_SMS` granted. Trong các frontend file đã kiểm tra (`App.tsx`, `TabAssistant.tsx`, `capacitorBridge.ts`), chưa tìm thấy call site tới method trực tiếp này; luồng SMS trợ lý đang dùng `nativeOpenSmsComposer()` để người dùng tự bấm Gửi.

### Tác động

- Nếu permission alias `contactsSms` được dùng, người dùng có thể phải cấp CALL_PHONE/SEND_SMS chỉ để mở chức năng danh bạ; cần tách quyền theo từng hành động và hỏi đúng lúc.
- Kết hợp SEC-INTENT-01, một intent ngoài app giả mạo câu lệnh gọi có thể đi vào assistant pipeline; nếu CALL_PHONE được cấp, nhánh gọi dùng ACTION_CALL trực tiếp thay vì mở dialer xác nhận. Đây là tác động bảo mật thực tế cần ưu tiên kiểm thử.
- Direct SMS method vẫn là capability có side effect, nhưng chưa xác nhận có frontend call site; không coi đây là đường khai thác đã được chứng minh.

### Hành động đề xuất

1. Tách quyền READ_CONTACTS / WRITE_CONTACTS / CALL_PHONE / SEND_SMS theo use case; không dùng một alias rộng nếu tính năng chỉ cần danh bạ.
2. Yêu cầu explicit confirmation in-app trước ACTION_CALL khi command đi từ AI/Intent; không chỉ dựa vào raw voice extra.
3. Chỉ giữ direct SmsManager capability nếu có use case cần thiết; buộc user confirmation per message, validate phone/length/encoding và có audit event; nếu không dùng thì loại khỏi bridge sau khi xác minh không có dependency.
4. Phân biệt voice command do người dùng/system assistant phát ra với external app launch; RoleManager status được hiển thị trong UI hiện tại không tương đương xác thực caller trong MainActivity.
5. Audit `QUERY_ALL_PACKAGES`: source dùng `getInstalledApplications()` để dựng danh sách app theo dõi/khởi chạy; cần giữ dữ liệu app list ở local, giải thích mục đích, giới hạn kết quả ở những app user chọn và kiểm tra yêu cầu chính sách phân phối.
6. Kiểm tra permission photo/storage: Native picker đang dùng SAF URI grants cho nhiều ảnh/video; cần chứng minh quyền READ_MEDIA_IMAGES/legacy storage còn cần cho chức năng nào trước khi giữ hoặc bỏ.

### Positive controls đã thấy

- RECORD_AUDIO, CAMERA, Bluetooth, notification permission được kiểm tra/quản lý ở các method cụ thể.
- Notification Listener service có `BIND_NOTIFICATION_LISTENER_SERVICE`.
- VoiceInteraction/Session services có `BIND_VOICE_INTERACTION`; RecognitionService có `BIND_RECOGNITION_SERVICE`.
- Quick Settings tiles có `BIND_QUICK_SETTINGS_TILE`.
- MainActivity là exported public entrypoint duy nhất trong nhóm này chưa có permission gate; widgets/BootCompletedReceiver được export để phục vụ framework/system lifecycle.

### Test bắt buộc

- Companion APK giả mạo ACTION_VOICE_COMMAND với lệnh gọi điện: phải bị chặn trước khi xử lý.
- User nói “Gọi cho X” thông qua hệ thống Assistant được chọn: giữ chức năng, nhưng xác nhận trước cuộc gọi.
- Deny READ_CONTACTS nhưng grant CALL_PHONE; grant contacts but deny CALL_PHONE; grant SEND_SMS individually; verify UI still works per feature.
- Verify SMS composer remains the default and SmsManager direct method has no unintended call path.
- Test permission revocation while activity/service backgrounded; app must fail closed.

**Trạng thái:** OPEN; phối hợp MainActivity/Bridge/TabAssistant owner (Giai đoạn 3/5). Không sửa code trong 6A.


## 11. SEC-LOG-01 — Media query bị ghi vào Logcat và SharedPreferences

**P2 / PRIVACY — source confirmed**

### Bằng chứng
- ViLuongBridgePlugin.queueYouTubeUntilUnlock() ghi safeQuery, video ID, fallback URL và timestamp vào SharedPreferences vl_pending_media_unlock.
- Cùng method ghi toàn bộ safeQuery trong Log.w với nhãn LOCKED_MEDIA_DEFERRED.
- Android Auto Backup mặc định bao gồm SharedPreferences khi không có rule loại trừ; xem SEC-BACKUP-01.
- Trong các Native service đã rà soát, chưa thấy raw notification body, API key hoặc voice transcript trong Logcat. NotificationReaderService chỉ log package/id/reason khi nội dung trống/redacted; NativeDataMigrationPlugin, NativeGoogleDrivePlugin và NativeSalesRepository không có log calls trong các file đã kiểm tra.

### Tác động
Media query có thể chứa nội dung tìm kiếm riêng tư. Logcat có thể được thu thập trong quá trình chẩn đoán; SharedPreferences transient có thể đi vào Android Auto Backup. Chưa có bằng chứng query này chứa token, nhưng vẫn là user-intent text cần sanitize.

### Hành động đề xuất
1. Thay full query trong Logcat bằng metadata như độ dài, source enum và status.
2. Xem vl_pending_media_unlock là state tạm/device-only; clear sau launch/cancel và expire sau thời hạn hợp lý.
3. Không log fallback URL có query parameters hoặc user identifiers.
4. Exclude transient preferences khỏi cloud Auto Backup theo policy sau khi test restore.

**Trạng thái:** OPEN / P2. Không sửa ViLuongBridgePlugin trong 6A vì Giai đoạn 3/5 đang sở hữu bridge.


## 12. SEC-BOOT-01 — BootCompletedReceiver is private; QUICKBOOT action is not externally addressable

**Source boundary verified; OEM boot-delivery runtime remains OPEN.**

### Current evidence
- Current `AndroidManifest.xml` declares `.BootCompletedReceiver` with `android:exported="false"`. It listens for BOOT_COMPLETED, LOCKED_BOOT_COMPLETED, QUICKBOOT_POWERON and MY_PACKAGE_REPLACED.
- Current receiver handles those actions only after Android delivers the broadcast to this app's private receiver. Third-party applications cannot address the receiver directly because it is not exported.
- The earlier finding that the receiver was exported is stale and is withdrawn. The remaining uncertainty is whether HONOR/MagicOS delivers QUICKBOOT_POWERON to a non-exported manifest receiver and whether boot restoration works under OEM background limits.

### Required runtime validation
1. Reboot the HONOR device and verify standard BOOT_COMPLETED/LOCKED_BOOT_COMPLETED behavior.
2. Verify whether HONOR sends QUICKBOOT_POWERON to this private receiver; record logs without notification contents or credentials.
3. Test background assistant OFF/ON, lock-screen assistant OFF/ON, and Notification Access combinations; ensure no unwanted mic/FGS start.
4. Verify MY_PACKAGE_REPLACED migration still runs before backup can capture stale notification cache.

**Status:** external-trigger concern CLOSED by `exported=false`; HONOR boot-delivery and foreground-service behavior remain OPEN runtime checks.

## SEC-PACKAGE-01 — Broad installed-app visibility and Google Play policy eligibility

**P1 / PLAY DISTRIBUTION GATE — permission and call path confirmed; policy eligibility requires product declaration review**

### Bằng chứng source
- AndroidManifest declares `android.permission.QUERY_ALL_PACKAGES` and also has targeted `<queries>` entries for known bank, messaging, maps, media and utility packages.
- `ViLuongBridgePlugin.getInstalledApps()` uses `PackageManager.getInstalledApplications(GET_META_DATA)`, `queryIntentActivities(ACTION_MAIN/CATEGORY_LAUNCHER)` and `LauncherApps.getProfiles()/getActivityList(null, profile)` to enumerate installed/launchable apps visible to the app.
- Results populate the Notifications app scanner; users choose monitored apps. Scanned package names are persisted in SharedPreferences `vl_scanned_package_names`.
- `App.tsx` hydrates app state at startup, `TabNotifications` calls `getInstalledApps()` for the scanner, and `openAppByName()` enumerates installed applications to resolve app names.
- Source therefore uses broad visibility for user-facing app discovery/launch, not only a fixed set of targeted package queries.

### Google Play policy assessment — conditional on Play distribution
Google Play classifies installed-app inventory as personal and sensitive data. `QUERY_ALL_PACKAGES` is restricted; broad visibility is allowed only when necessary for a core user-facing feature requiring awareness/interoperability with any or all apps. Developers must submit a Play Console restricted-permission declaration explaining the core use case and why a less intrusive method is insufficient. Targeted `<queries>` is preferred when adequate.

The app's primary business workflows are orders, customers, inventory and invoicing; app scanning/notification monitoring/open-by-name are supporting functions. The product owner must decide whether broad inventory is genuinely core to the intended distribution. **This static audit does not prove a policy violation**, because the distribution channel, Play listing and Play Console declaration have not been inspected.

Official references:
- Google Play restricted permission `QUERY_ALL_PACKAGES`: https://support.google.com/googleplay/android-developer/answer/10158779
- Android package visibility and targeted `<queries>`: https://developer.android.com/training/package-visibility

### Privacy and remediation review
- Package inventory can reveal use of banking, messaging, media and personal apps.
- `vl_scanned_package_names` is app-usage metadata stored in SharedPreferences; classify it as device-only or backup-eligible and define retention.
- Verify only user-selected apps are used for Notification Listener filtering; do not upload all scanned packages to AI, Analytics or Drive without clear necessity/disclosure.
- For Play distribution, prepare the restricted-permission declaration/walkthrough. If broad visibility cannot be justified as core functionality, use targeted queries and a user-mediated selection path.

### Tests
1. Compare Android 11+ with `QUERY_ALL_PACKAGES` and targeted `<queries>`; measure app-picker, app launch, notification monitor and multi-profile behavior.
2. Known packages in `<queries>` remain discoverable when broad visibility is unavailable.
3. App outside the targeted set is reported as unsupported or selected through a supported Android-mediated path.
4. Uninstall apps/profiles and verify stale package entries are removed or ignored.
5. If Google Play distribution is intended, record declaration status/approved use case before submission.

**Status:** OPEN / P1 for Play distribution readiness; conditional policy review, not a confirmed violation.
## SEC-CONTACTS-01 — Google Contacts OAuth scope and customer-data synchronization

**P2 / PRIVACY & SCOPE — source confirmed; consent and real-account behavior require test**

### Bằng chứng
- `src/services/googleAuth.ts` requests OAuth scope `https://www.googleapis.com/auth/contacts`.
- Native customer profile dispatches `customers:syncGoogleContacts` through the existing App.tsx bridge.
- `syncCustomerToGoogleContacts()` searches Google People API by phone using `people:searchContacts` with readMask `names,phoneNumbers`; a normalized matching phone returns `alreadyExists` and existing contact data is deliberately left unchanged.
- If no match is found, it calls `people:createContact` with only the selected customer name and phone.
- Android requests go through the Native HTTPS allowlist to `people.googleapis.com`; this path uses Google OAuth, not Android `READ_CONTACTS/WRITE_CONTACTS`.

### Assessment
- This differs from the system contact editor (`ACTION_INSERT`), where the user completes the save locally.
- OAuth scope `contacts` is Google account-level read/write contact access; explain it and invoke only after the user explicitly chooses Google Contacts sync.
- Do not export full People API search responses or the entire Google address book into Room/Drive; process only the selected customer.
- Existing matching contacts are intentionally not overwritten, but phone matching needs normalization and idempotency tests.

### Required tests
1. Sign in without Contacts scope, invoke sync: clear re-consent error; no partial contact created.
2. Existing phone formats (0xxx, 84, +84, 0084, spaces and hyphens): report alreadyExists; do not alter name/phone/address.
3. Missing contact: create one; repeated sync creates no duplicate.
4. Multiple contacts with shared/alias numbers: deterministic handling; unresolved match asks user rather than overwriting.
5. Switch Google accounts; sync must use the currently signed-in account only.
6. Denied People API, expired token or API disabled: clear failure state and busy UI reset.

**Status:** OPEN / P2. No source changes in 6A.

## Addendum — Keystore fail-closed hardening (25-12-2026)

Commit `6bbee6c6aa3f368837c0a455a2e7283afc6fc711` đã thay đổi hai điểm trong mã nguồn so với bằng chứng ban đầu của static audit:

- `NativePayloadCipher.decrypt()` chỉ đọc alias `viluong_room_payload_v1` đã tồn tại; thiếu alias thì ném lỗi, không tạo key mới. Đường mã hóa dữ liệu mới vẫn được phép tạo alias lần đầu.
- `ViLuongBridgePlugin.saveSecureApiKeys()` chỉ ghi ciphertext AES-GCM sau khi mã hóa thành công. Khi lỗi, PluginCall bị reject và entry đang tồn tại không bị ghi đè bằng plaintext.
- `loadSecureApiKeys()` dùng khóa đã tồn tại; lỗi giải mã trả `decryptFailed=true`, không xóa hay ghi lại ciphertext.
- Regression `tests/nativePayloadCipherRestoreGuard.test.ts` và Native data-integrity Guard #121 đã PASS.

Các vấn đề sau **vẫn OPEN**:
- `src/services/apiKeyManager.ts` vẫn ghi toàn bộ config có giá trị API key vào `localStorage` và Capacitor Preferences; sau khi đọc vault, code còn đồng bộ nội dung trở lại các vùng này.
- `src/services/serviceKeys.ts` vẫn lưu các khóa Gemini/OpenWeather/YouTube/Google Maps trong localStorage/Preferences.
- Android Auto Backup chưa có rule kiểm chứng cho SharedPreferences, Capacitor Preferences, Room DB và external pre-migration archive.
- Room/API vault ciphertext vẫn có thể không đọc được sau khi cài lại/chuyển thiết bị vì khóa Android Keystore không tự di chuyển. Chưa có wrapped recovery key hay quy trình re-auth/data migration.
- Static CI không thay thế thử nghiệm restore cùng máy, gỡ/cài lại và thiết bị khác trên HONOR/MagicOS.

Vì vậy, kết luận đúng là **Native vault write/read đã fail-closed ở tầng plugin, nhưng toàn bộ hệ thống lưu API key chưa thể coi là Keystore-only hoặc restore-portable**.


## Addendum 2 — Native API key migration and secure storage (26-12-2026)

Source HEAD for this addendum: `930955562059ca1cd671170d64034b262a055151`.

The previously open plaintext-at-rest findings in `apiKeyManager.ts` and `serviceKeys.ts` have been addressed in the Android runtime path:

- Android AI-key configuration now uses the existing AES-GCM Android Keystore vault (`ViLuongApiVaultAesKey`) and an in-memory runtime cache; the Android save path no longer writes fresh API-key configuration into localStorage or Capacitor Preferences.
- Android service keys (Gemini, OpenWeather, YouTube and Google Maps) use a separate AES-GCM vault and distinct Keystore alias `ViLuongServiceApiVaultAesKey`; this prevents creating/rotating a service-key alias from changing the AI-key vault key.
- Legacy localStorage/Preferences values are read only as migration inputs. The code removes those mirrors only after encrypted write and exact payload read-back verification succeeds.
- A missing bridge, AES-GCM decrypt failure, or malformed decrypted vault payload leaves the existing encrypted value and legacy recovery copies untouched and raises a user-visible warning. Read paths require an existing key; they do not generate replacement keys.
- The widget weather-key store now requires the existing key for reads, commits encrypted writes, and surfaces a save failure instead of reporting success when encryption/storage fails.
- Browser/non-Android storage behavior remains unchanged for the web fallback.
- `tests/nativeApiKeyVaultSecurity.test.ts` covers these source boundaries, migration ordering, failure preservation and isolated aliases. Guard run #51860790465 passed 39 assertions in this suite, 11 Bun test groups with 0 failures, plus all isolated Native JVM data-integrity guards.

These are source/CI results, **not runtime device evidence**. The legacy plaintext migration, encrypted round-trip, alias survival, uninstall/reinstall and backup-restore behavior must still be exercised on an isolated test account/device before marking runtime acceptance PASS.

### Remaining open security/data availability items

- SEC-BACKUP-01 source policy is hardened but runtime remains OPEN: exact Room DB/WAL/SHM/journal, credentials, notification cache and archive paths are excluded; verify actual backup contents on supported Android/OEMs. Capacitor Preferences and WebView LevelDB remain shared containers. The mixed notification prefs file remains backup-eligible to preserve Reader/Quick Settings/TTS settings, so verify timing and failure behavior.
- SEC-KEY-RESTORE-01 remains OPEN: Room payload and encrypted Google Drive/API credentials depend on device-local Keystore keys. The secure API-key code preserves readable legacy fallbacks when available, but does not make ciphertext portable across reinstall/device migration.
- SEC-PII-DB-01 remains OPEN: Room query/summary columns still contain PII in plaintext while complete JSON payloads are encrypted. Do not change schema or query semantics until a reversible migration and performance tests exist.
- SEC-HTTP-01, exported-intent validation, QUERY_ALL_PACKAGES scope and runtime log/backup forensic tests remain subject to their existing audit/test requirements.



## Addendum 3 — Native credential, backup and intent boundary hardening (26-12-2026)

Source HEAD at the time of this addendum: `6497542a9528ff8352b77d92d7e426f1bdda0b33`.

### Source changes now present

- Android API-key manager and service-key writes use separate AES-GCM Android Keystore vaults. Native saves stage ciphertext, commit it, decrypt/read it back, compare the exact payload, and publish the new entry only after verification. The verified encrypted AI vault is authoritative even when it contains intentionally empty/deleted slots; stale plaintext mirrors cannot resurrect deleted keys.
- Legacy localStorage/Capacitor Preferences copies are migration inputs only. The migration removes those mirrors after a successful encrypted read-back. If the bridge or decryption is unavailable, the existing legacy recovery copy is retained and a warning is raised; no fresh plaintext fallback is written on Android.
- Google Drive OAuth tokens use a dedicated encrypted SharedPreferences vault, account-UID binding, read-back verification and an existing-key-only decrypt path. A failed Keystore save keeps the token in memory for the current session and does not create a new plaintext localStorage copy.
- Widget weather credentials use a dedicated SharedPreferences file and separate AES-GCM Keystore alias. Legacy ciphertext migration decrypts and verifies before best-effort cleanup; a durable clear tombstone prevents an uncleared legacy copy from resurrecting a user-cleared key.
- Android backup remains enabled. Explicit legacy and Android 12+ rules exclude device-bound credential preferences, private notification text, exact Room DB/WAL/SHM/journal files, and pre-Room archive directories. They do not exclude the entire database, files or external-files domains; unrelated data remains eligible.
- Internal voice intents from the app's own VoiceInteractionService, foreground service and bubble service are HMAC-SHA256 authenticated with an Android Keystore key. MainActivity strips untrusted command extras, refuses unauthorized system-assistant entry unless the app holds the default-assistant role, and only consumes command text from a valid signed intent.
- Assistant call-contact commands now prepare a pending call card. The dialer opens only after the user presses "Gọi ngay"; the app then accurately tells the user to confirm once more in the system dialer.
- Native Notification Reader events are retained in History but cannot trigger the separate proactive Assistant Work analyzer. Media search text is no longer written to Logcat; deferred playback requests expire after 24 hours.

### Regression coverage added/updated

- `nativeApiKeyVaultSecurity.test.ts`: 76 source assertions at the latest Guard run before this addendum.
- `nativeWidgetSecretStoreMigration.test.ts`: 17 assertions.
- `nativeBackupCredentialExclusion.test.ts`: 35 assertions for credential, notification cache, exact Room DB/sidecar and archive exclusions while preserving unrelated app data.
- `nativeGoogleDriveTokenVault.test.ts`: 17 assertions.
- `nativeAssistantIntentSecurity.test.ts`: 28 assertions.
- `nativeAssistantCallConfirmation.test.ts`: 11 assertions (latest commit queued for Guard at addendum time).
- `nativeNotificationReaderBoundary.test.ts`: 8 assertions.
- `nativeMediaPendingUnlockPrivacy.test.ts`: 8 assertions.

The Guard for commit `54b45cb2d2391af3c2834e83664d2cfcfa1b670a` completed successfully: 11 Bun test groups passed, 0 failed, and all isolated Native JVM data-integrity guards passed. The subsequent assistant dialer wording/test commit is still awaiting its own Guard and Release results; do not treat the earlier Guard as evidence for that newer HEAD.

### Remaining OPEN items — do not close from source checks alone

- SEC-BACKUP-01 source policy is hardened but runtime remains OPEN: exact Room DB/WAL/SHM/journal, credentials, notification cache and archive paths are excluded; verify actual backup contents on supported Android/OEMs. Capacitor Preferences and WebView LevelDB remain shared containers. Legacy notification text migrates before worker completion with a MainActivity pre-WebView fallback; the mixed prefs file remains backup-eligible to preserve Reader/Quick Settings/TTS settings, so verify timing and failure behavior.
- SEC-KEY-RESTORE-01 remains OPEN: Room payload and Android Keystore-bound credentials are device-bound. No wrapped recovery key or verified uninstall/reinstall/new-device recovery flow exists yet. Do not silently regenerate a key or claim cross-device portability.
- SEC-PII-DB-01 Room source-mitigated: typed identity summaries are redacted only after exact authenticated payload match and legacy Room payloadJson copies are migrated. Remaining PII in WebView localStorage/LevelDB, historical archives and existing backups requires forensic review before full closure.
- SEC-HTTP-01 remains OPEN because broad cleartext is still needed by hybrid browser/LAN pathways; inventory app-owned endpoints before narrowing. SEC-PKG-01 source mitigation is complete: `QUERY_ALL_PACKAGES` removed; remaining review is Android 11+/HONOR visibility and distribution declaration if Google Play is used.
- SEC-BOOT-01 partially mitigated: `BootCompletedReceiver` is now `exported=false`, so third-party apps cannot directly inject boot/update broadcasts while Android system boot/update delivery remains enabled. Vendor QUICKBOOT delivery/authenticity and HONOR boot recovery still require device testing.
- SEC-PKG-01 source mitigation: the broad `QUERY_ALL_PACKAGES` permission has been removed. Android package visibility is now limited to the `MAIN/LAUNCHER` intent query plus explicit package entries for supported messaging/social, media/maps, Vietnamese banks/e-wallets and system dialers. `getInstalledApplications()` therefore receives Android-filtered visible packages; profile duplicates continue through `LauncherApps.getActivityList()`. Remaining gate: Android 11+/HONOR runtime verification that the supported app inventory, notification-monitor choices, voice app-name lookup and cloned/work profiles retain expected coverage. Add a package-specific query for any newly supported target; do not restore broad visibility.
- SEC-CONTACTS-01 remains OPEN: Google People API OAuth scope, consent, account switching, expiry, duplicate handling and denial behavior require isolated-account tests.
- Runtime forensic checks remain required for backup contents, Logcat, permissions, process death, lock-screen wake, widgets/tiles, media, OAuth and physical printing.

**Conclusion:** source hardening has advanced, but the security audit and Giai đoạn 3 remain IN PROGRESS until the listed runtime/data-availability items are verified.



## Addendum 4 — Notification content at rest and in Logcat (26-12-2026)

Source commit with passing Guard #352: `7cfee1b5300e1c67844e1fcc2750c8e65cf6e0ba`.

- `NotificationReaderService` no longer writes the human-readable notification line to Logcat. It logs package/profile/notification IDs, message length and sender-presence only; the actual message remains in the app's History and is still passed to the Reader TTS path.
- The native recent-notification cache (`recent_notifications_json` and `last_notification_spoken`) has moved out of mixed `vl_bridge_prefs` into `vl_notification_recent_private.xml`.
- Legacy migration runs in the `MY_PACKAGE_REPLACED` worker before `pending.finish()`, in MainActivity before `BridgeActivity.onCreate`, and in the Reader record/read/replay methods. It commits the private copy and reads it back before removing the old keys. If commit/verification fails, callers continue using the old mixed preference file; no history is dropped. If legacy cleanup fails after verified migration, new writes continue in the private file and cleanup is retried.
- If an older APK is installed and writes new records into the legacy file while the private cache already exists, migration merges both arrays, deduplicates by `uniqueKey`, sorts by timestamp and keeps the newest bounded 2,000 entries. A corrupt legacy JSON copy cannot shadow a valid private cache and is retained for recovery rather than silently deleted.
- Android legacy backup and Android 12+ cloud/device-transfer rules exclude `vl_notification_recent_private.xml`. The mixed `vl_bridge_prefs.xml` is deliberately not excluded wholesale because it also contains Reader/Quick Settings/TTS configuration; after first successful migration only the two raw notification-text keys are removed.
- Regression: `nativeNotificationLogPrivacy.test.ts` 9 assertions; `nativeNotificationRecentCachePrivacy.test.ts` 29 assertions (migration, rollback merge, corrupt legacy preservation and backup timing); `nativeBackupCredentialExclusion.test.ts` 27 runtime assertions.
- Guard #352 SUCCESS at source commit `7cfee1b5300e1c67844e1fcc2750c8e65cf6e0ba`: 11 Bun test groups PASS, 0 FAIL; boot receiver 17 assertions, Assistant Work 43, recent-cache migration 29, Logcat privacy 9, backup exclusions 27; all isolated Native JVM data-integrity guards PASS. Release #1528 is running and must independently confirm the signed APK/V2/package/version/artifact.

### Remaining notification backup risk

- `SEC-NOTIF-BACKUP-01` remains OPEN but is further mitigated: the non-exported `BootCompletedReceiver` now runs the verified cache migration for `MY_PACKAGE_REPLACED` inside its `goAsync` worker before `pending.finish()`, regardless of the foreground-service auto-start preference; MainActivity also retries before WebView startup. Residual risk remains if backup begins before that worker completes or migration fails. The mixed `vl_bridge_prefs.xml` is not excluded wholesale because it also stores Reader/TTS/Quick Settings settings; verify backup timing and contents on supported Android/OEM versions.
- Logcat forensic verification on HONOR/MagicOS and confirmation that no other OEM/service log emits notification text remain runtime gates.

**Conclusion:** notification content logging and post-migration backup exposure are reduced by source changes, and package-replacement migration narrows the pre-first-launch window. Backup timing/contents and device forensic checks remain OPEN. Giai đoạn 3 remains IN PROGRESS.


## Addendum 5 — Customer address geocoding cache in Native map (26-12-2026)

- `NativeCustomerMapDialog` previously wrote normalized customer addresses as WebView `localStorage` cache keys and retained geocoder display labels in persistent LevelDB. This created an extra persistent PII copy outside the encrypted Room payload.
- The map now keeps only geocoded coordinates in a dialog-scoped in-memory `Map`; the address label is reconstructed from the current call. WebView DOM storage is disabled. Existing map tiles, geocoding and route requests remain HTTPS and the in-app OSM/OSRM experience is preserved. A visible notice now tells the operator that shop/customer addresses are sent to the public Nominatim and OSRM services for geocoding/routing.
- Regression `tests/nativeMapGeocodePrivacy.test.ts`: 10 assertions. Guard #? on source commit `36467056f3e3489358b92c300f33bf8bee9cc88f` passed 11 Bun groups, 0 failures, and all isolated Native JVM data-integrity guards.
- This closes only the additional map-cache copy. SEC-PII-DB-01 remains OPEN because Room query/summary columns still contain plaintext PII; backup forensic and HONOR runtime validation remain OPEN.

**Conclusion:** map geocoding no longer persists customer addresses in WebView DOM storage. This is source/CI evidence, not a device forensic result. Giai đoạn 3 remains IN PROGRESS.


## Addendum 6 — Narrow Android package visibility (26-12-2026)

- Removed `android.permission.QUERY_ALL_PACKAGES` from the application manifest. App inventory and voice app-name lookup still use Android PackageManager, but visibility is bounded by the manifest `MAIN/LAUNCHER` query and explicit package entries for supported messaging/social, media/maps, Vietnamese banks/e-wallets and system dialers.
- `getInstalledApps()` continues to enumerate accessible profiles through `LauncherApps.getProfiles()/getActivityList()`; PackageManager only returns packages Android considers visible to this app. Notification-monitor selection, launcher discovery and voice lookup code paths remain in place.
- Added `tests/nativePackageVisibilityScope.test.ts` to lock the absence of broad visibility, launcher intent query, supported explicit packages and both installed-app lookup paths. The regression contains 26 assertions.
- This is source-level scope reduction, not a claim of device parity. Android 11+/HONOR tests must confirm inventory completeness for supported banks/messengers, user-installed launchable apps, default SMS/dialer apps and cloned/work profiles. Add explicit package queries for new supported targets rather than requesting broad visibility.


## Addendum 7 — Empty voice app-name rejection (26-12-2026)

- Fixed a fail-open edge case in `ViLuongBridgePlugin.openAppByName()`: an empty normalized request made every label match through `contains("")`, potentially opening the first installed app.
- The bridge now rejects an empty request before package enumeration and skips empty application labels. Non-empty accent-insensitive matching is preserved.
- Added `tests/nativeVoiceOpenAppNameGuard.test.ts` with 8 source assertions. Runtime voice recognition and app launch still require HONOR/MagicOS device validation.


## Addendum 8 — Bind Google token writes to the active Firebase UID (26-12-2026)

- The Android Google token vault now rejects a write unless the supplied account UID is non-empty and exactly matches the currently authenticated native Firebase UID. The check happens before encryption, staging or publication; the existing encrypted read-back verification and read-time UID check remain intact.
- This closes the source-level gap where a delayed/mistargeted bridge call could persist a token under an account UID different from the current Firebase identity. No token is written when Firebase identity cannot be read or does not match.
- Expanded `tests/nativeGoogleDriveTokenVault.test.ts` to 22 assertions covering UID validation before encryption/staging. Still require account-switch and stale-request runtime tests on Android/HONOR.


## Addendum 9 — Remove verified PII from Room summary columns (26-12-2026)

- Order `customerName`/`phone` and customer `name`/`phone`/`address` are no longer written into plaintext typed-row summary columns by either the snapshot/import parser or Native CRUD repository. The full JSON record remains AES-GCM encrypted and is still decrypted by existing read paths; all unrelated amounts, status, IDs, inventory and stock behavior remain unchanged.
- A Room `onOpen` callback performs a value-only cleanup of legacy typed rows. It decrypts the stored payload using the existing-key-only `NativePayloadCipher.decrypt`, verifies ID and every PII field exactly match the plaintext summary, then clears those summary columns transactionally. A missing/invalid key, malformed ciphertext or mismatched payload causes that row to remain untouched. No schema version bump or destructive migration is introduced.
- Customer read order is now stable by ID rather than by the intentionally blank name summary. Order chronology remains sorted by `createdAt`.
- Added a pure JVM PII projection test and source-level regression checks. The cleanup does not rewrite encrypted payloads, create a replacement Keystore key, or log customer values.
- This does not close forensic gates for older raw `native_records` JSON, pre-Room archives, retained historical backups, or device restore behavior. Confirm on an isolated Android/HONOR test account before closing SEC-PII-DB-01.


## Addendum 10 — Bind queued Google API requests to their initiating account (26-12-2026)

- `NativeGoogleDrivePlugin.request()` captures the active native Firebase UID before queueing work on the Drive, Calendar or People executor. The queued operation now reads a token only when the stored token UID, captured request UID and current Firebase UID all match.
- The account is rechecked before Authorization is attached, before a request body is opened/written, and before response retrieval. If the account changes while a request is queued or running, the plugin returns `AUTH_REQUIRED` rather than sending the previous request payload with a later account's token.
- Expanded `nativeGoogleDriveTokenVault.test.ts` to 27 source assertions. Runtime account-switch tests with long-running Drive backup and Calendar/Contacts requests remain required.


## Addendum 11 — Restrict Google bearer-token URL authority (26-12-2026)

- The Google API bridge now rejects allowlisted hostnames when the URL specifies a non-default TLS port, user-info credentials, or a fragment. Bearer authorization is sent only to HTTPS requests on the exact Google API hosts using the standard HTTPS port.
- Added regression assertions to `nativeGoogleDriveTokenVault.test.ts`; existing Drive, Calendar and People API path allowlists remain unchanged.


## Addendum 12 — Serialize Google token vault mutations (26-12-2026)

- Android token save/read/clear methods are now synchronized on the plugin instance so concurrent bridge calls cannot interleave the shared staging slot. After ciphertext is decrypted and verified, publication uses the locally verified expiry and UID rather than re-reading mutable staging metadata.
- This closes a concurrent-write race where two near-simultaneous account token saves could otherwise mix staging metadata. UID validation and active-account rechecks remain in place.
- Expanded `nativeGoogleDriveTokenVault.test.ts` to 38 source assertions. A real account-switch test remains an Android runtime requirement.


## Addendum 13 — Enforce native Firebase UID at the Room migration bridge (26-12-2026)

- `NativeDataMigrationPlugin.normalizedUid()` no longer trusts a non-empty UID supplied by JavaScript. It resolves the current native FirebaseAuth user and rejects missing sessions or mismatches before any Room read, write, snapshot or restore operation is scheduled.
- This adds an authenticated identity gate in addition to the existing per-UID DAO predicates and the independent `openNativeShell` UID check.
- Extended `nativeDaoUidIsolation.test.ts` with 4 source assertions. Android account-switch and offline-session behavior still require runtime validation.


## Addendum 14 — Encrypt remaining legacy Room payloadJson copies (26-12-2026)

- Room open now checks legacy plaintext `payloadJson` copies across `native_records`, `native_staging_records`, `native_orders`, `native_customers` and `native_inventory`. A plaintext-only row is encrypted using an existing Room Keystore alias and removed from plaintext only after exact AES-GCM decrypt/read-back equality. An already-encrypted row loses a plaintext mirror only when the current ciphertext decrypts to exactly the same string.
- The migration never creates or rotates the Room alias. Missing aliases, partial IV/ciphertext metadata, oversized payloads, corrupt ciphertext or mismatched mirrors are preserved untouched. Each update compares the original payload and crypto metadata to avoid overwriting a changed row.
- The full pass runs transactionally before verified PII summary redaction. No schema bump or business payload rewrite is introduced.
- `nativeRoomPiiPrivacy.test.ts` now locks the five-table coverage, existing-key-only behavior, exact read-back and rollback-safe update conditions. This is source mitigation only; historical Android backups, pre-Room archive files and physical SQLite/WAL remnants still require device forensic inspection.


## Addendum 15 — Safe Room key initialization during legacy payload migration (26-12-2026)

- Legacy payload migration first scans all five Room payload tables. It may initialize the Room AES-GCM alias only if no row in any table has an IV or ciphertext; in that all-plaintext case, there is no ciphertext that could become unreadable due to alias replacement.
- If any ciphertext exists, migration uses `encryptWithExistingKey()` only. A missing alias, partial crypto metadata, decrypt failure or mismatch preserves plaintext rather than generating a replacement key.
- Regression `nativeRoomPiiPrivacy.test.ts` now verifies the conditional key-creation gate. Runtime restore/alias-loss behavior remains an Android forensic gate.


## Addendum 16 — Store new pre-Room raw database archives in app-private storage (26-12-2026)

- New pre-Room SQLite/WAL/SHM/journal snapshots are written under the application's internal `files/VILUONG_BUSINESS_DB_BACKUP` directory, not external app-specific Downloads. FileProvider grants temporary read access only when the user explicitly shares an archive; the existing system Sharesheet action remains unchanged.
- Android legacy and modern backup rules continue excluding this file path. Previously created archives under older external-files locations are retained untouched; no automatic migration or deletion is performed.
- Expanded `nativePreRoomBackupArchiveSafety.test.ts` to 11 assertions, covering internal storage, the FileProvider path and backup exclusions. Actual filesystem/backup forensic validation remains an Android runtime gate.


## Addendum 17 — Prevent implicit Room key regeneration on normal writes (26-12-2026)

- The default `NativePayloadCipher.encrypt()` is now existing-key-only. Application writes explicitly select the key policy from current Room DB state; a new alias is permitted only when all five payload tables contain no IV/ciphertext. Any DB inspection error is treated as ciphertext-present and blocks key initialization.
- Updated snapshot import, staging, raw-record and Native sales CRUD encryption call sites to pass this DB-derived policy. Existing encrypted rows therefore cannot be silently stranded by a newly generated alias after restore/key loss; write attempts fail closed until the original key is available.
- Legacy all-plaintext databases can still initialize a key safely, and their payloadJson rows are migrated transactionally with exact read-back verification. Runtime key-loss/restore remains an Android test gate.


## Addendum 18 — Remove direct-call and direct-SMS permissions (26-12-2026)

- Removed `CALL_PHONE` and `SEND_SMS` from the manifest after the native phone helper was confirmed to use only `ACTION_DIAL` and no direct-call branch exists.
- Kept the old `sendSms` bridge method for compatibility, but it now opens `ACTION_SENDTO` and explicitly returns `sent=false` / `composerOpened=true`; it never calls `SmsManager` and never claims a text was sent before the user confirms inside the SMS app.
- Added regression coverage that both manifest permissions stay absent, direct SMS sending remains absent, and the system dialer/SMS composer paths remain available. HONOR/MagicOS UI and permission-prompt testing remains open.


## Addendum 19 — Exclude device-bound Room ciphertext from Android system backup (26-12-2026)

- Excluded only `viluong_business_native.db` and its SQLite `-wal`, `-shm`, and `-journal` sidecars from legacy Android backup, Android 12+ cloud backup and device-to-device transfer. The AES-GCM ciphertext depends on an Android Keystore alias that is not portable to the destination device; backing up the database without the key creates an unusable restore.
- Android backup remains enabled for safe preferences and unrelated app files/database content. Business data migration between devices must use the app's portable JSON/Google Drive snapshot restore or an explicitly exported user archive; do not depend on OS restoration of the Room ciphertext file.
- Updated `nativeBackupCredentialExclusion.test.ts` to enforce these four exact exclusions in both modern backup modes while preventing a broad database-domain exclusion.
- This changes device-transfer behavior and requires a real HONOR clean-install/restore test before the Stage 3 gate can close.


## Addendum 20 — Consolidated current security status (26-12-2026)

- Supersedes older statements that still describe `CALL_PHONE`/`SEND_SMS` as present, `SmsManager` as active, `QUERY_ALL_PACKAGES` as required, Room typed PII summaries as unmitigated, or Android OS backup as including the Room ciphertext database.
- Current source state is documented in Addenda 6–19: broad package visibility removed; direct call/SMS permissions removed and user-confirmation intents retained; Room typed identity summaries and legacy Room payload copies have source migrations; normal Room writes cannot regenerate a missing key when encrypted rows exist; Google requests are bound to initiating Firebase UID; Android backup excludes exact non-portable Room DB/sidecars.
- The audit remains **OPEN for runtime/data-availability evidence**, not because those source findings remain unchanged. Remaining gates include WebView/localStorage/LevelDB and historic archive forensic, Auto Backup dataset verification, Keystore recovery across reinstall/device transfer, OAuth scopes/account switching, HTTP/LAN/browser separation, HONOR boot/permission/media and physical printer tests.


## Addendum 21 — Least-privilege Google scopes and bounded token lifetime (26-12-2026)

- Centralized Google consent requests exactly five scopes: `drive.file`, `calendar.events`, `contacts` (required for People API search/create), `userinfo.email`, and `userinfo.profile`. Full Drive, full Calendar and Gmail scopes are not requested by either native or web sign-in.
- Native Google token vault clamps persisted access-token lifetime to 60–3,600 seconds, even if a caller supplies an oversized expiry. Existing account UID checks, Keystore encryption/read-back and queued-request identity revalidation remain in place.
- Added `nativeGoogleOAuthScope.test.ts` with 8 source assertions and expanded `nativeGoogleDriveTokenVault.test.ts` to 40 assertions. Runtime consent screens, token revocation/expiry, account switching and Contacts permission denial remain OPEN.


## Addendum 22 — Explicit HTTP/LAN compatibility boundary for the embedded browser (26-12-2026)

- Inventory confirms that the broad Android cleartext allowance is currently required by the user-facing embedded browser, which deliberately accepts user-selected `http://` top-level pages. The browser is also used for local-network workflows; raw printer/LAN endpoints are not made safe by disabling browser HTTP.
- The native WebView still disables file/content access and file-origin universal access. Mixed-content resources are blocked by default; the compatibility exception is limited to the explicit Shopee host allowlist. Invalid HTTPS certificates are always cancelled; no SSL proceed path is present.
- Added `nativeCleartextBrowserBoundary.test.ts` to lock these eight source-level constraints and prevent accidental broadening of file access, mixed content or SSL bypass.
- **SEC-HTTP-01 remains OPEN:** do not flip the global cleartext switch until HTTP browser and LAN/printer paths are separated and validated on HONOR. The next safe architectural step is to route app-owned LAN operations through narrowly scoped native transports while preserving user-selected HTTP browsing as a separate, explicit capability.
