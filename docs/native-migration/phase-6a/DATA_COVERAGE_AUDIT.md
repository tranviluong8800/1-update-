# Giai đoạn 6A — Kiểm toán phạm vi backup/restore và dữ liệu UID
Ngày kiểm tra: 2026-12-25 (UTC+7)
Repository: `tranviluong8800/1-update-`
Nhánh: `fix/video-player`
HEAD tham chiếu trước commit kiểm toán này: `f81b35fe74ece5967c40db7c03565be6567794ee`
Main đối chiếu: `c9d42e2216c77ae5a2c6389e4bc275c280d33fb8`

## 1. Kết luận nhanh

- Google Drive JSON backup hiện serialize một tập dữ liệu chọn lọc, không phải toàn bộ localStorage/native preferences.
- Có lỗi khôi phục đã xác nhận: `classification` được thêm vào snapshot nhưng không được ghi lại bởi `overwriteLocalDatabase()`. Đã sửa trong `src/services/googleDriveSync.ts` bằng cách ghi về đúng khóa hiện hữu `vl_classification_config`.
- Dữ liệu tài khoản UID hiện tại **không bị bỏ qua hoàn toàn** bởi native snapshot: `userDataScope` tạo lớp ánh xạ khóa logic cho UID đang hoạt động trước khi snapshot đọc localStorage. Bản audit trước đó nói tất cả `__vl_user__...` bị bỏ qua là không chính xác và đã được sửa.
- Chưa có thư mục kiểm thử tự động `src/test`, `androidTest`, `__tests__` hoặc file `.test.`/ `.spec.` trong cây mã được kiểm tra. Build CI chủ yếu type-check/build bundle/Release, chưa chứng minh round-trip backup/restore.

## 2. Những trường đang có trong Google Drive JSON snapshot

Nguồn: `src/services/googleDriveSync.ts` — `LocalDatabaseSnapshot`, `collectLocalDatabase()`.

| Dữ liệu local key | Thuộc tính snapshot | Tình trạng |
|---|---|---|
| `vl_orders` | `orders` | Được lưu và restore |
| `vl_customers` | `customers` | Được lưu và restore |
| `vl_inventory` | `inventory` | Được lưu và restore |
| `vl_settings` | `settings` | Được lưu và restore |
| `vl_saved_bank` | `savedBank` | Được lưu và restore |
| `vl_monitored_apps` | `monitoredApps` | Được lưu và restore |
| `vl_notifications` | `notifications` | Được lưu và restore |
| `vl_chat_messages` | `chatMessages` | Được lưu và restore |
| `vl_learned_habits` | `learnedHabits` | Được lưu; nếu null thì restore hiện tại không ghi đè khóa cũ |
| `vl_cleared_habit_keys` | `clearedHabitKeys` | Được lưu và restore |
| `vl_calendar_reminders` | `calendarReminders` | Được lưu và restore |
| `vl_classification_config` | `classification` | Đã lưu; thiếu ghi về ở restore — **đã vá** |

`AppSettings` hiện có các trường như media volume, shop latitude/longitude, default invoice template, saved Wi-Fi printers và các cài đặt khác. Những trường này nằm trong `vl_settings` được snapshot đưa vào; không được báo nhầm là bị bỏ sót riêng lẻ. Trạng thái quyền Android trong settings không thể thay thế trạng thái quyền hệ thống thực tế trên điện thoại mới; sau restore phải đọc lại runtime permissions.

## 3. Khóa đang có trong ứng dụng nhưng chưa thấy trong Google Drive JSON snapshot

Các khóa dưới đây được xác minh trong source hiện tại. Chưa tự ý thêm vào schema backup vì cần phân loại rõ dữ liệu cần đồng bộ, dữ liệu tạm thời, dữ liệu phụ thuộc thiết bị và bí mật.

| Local key / vùng dữ liệu | Nơi dùng đã xác minh | Đánh giá / việc cần quyết định |
|---|---|---|
| `vl_notification_logs` | `App.tsx` tải và lưu nhật ký thông báo; Native History đọc snapshot cùng tên | Dữ liệu lịch sử người dùng; cần xác định có đưa vào backup Drive và có giới hạn thời gian/dung lượng không |
| `vl_pending_sync_orders` | `App.tsx` tải và lưu hàng đợi đơn cần đồng bộ | Hàng đợi có thể tái tạo từ trạng thái đồng bộ; phải xác định khôi phục có gây gửi trùng hay không |
| `vl_weather_snapshot` | `App.tsx` lưu snapshot thời tiết | Dữ liệu tạm/được tái tạo; ưu tiên không backup, nhưng phải xác nhận |
| `vl_proactive_notifs_v1` | `proactiveNotificationAssistant.ts`; Native History đọc từ Room | Lịch sử/gợi ý trợ lý; cần quyết định backup và retention |
| `vl_customer_inquiries_v1` | `customerInquiryStore.ts` | Có thể là dữ liệu công việc; cần xác minh quyền sở hữu, đồng bộ và chính sách retention |
| `vl_order_draft` | `TabOrders.tsx` localStorage/sessionStorage | Bản nháp tạm; cân nhắc có backup hay chỉ khôi phục cục bộ |
| `vl_mini_browser_history_v1` | `NativeShellOverlayHost.kt` import/export WebView ↔ Native preferences | Lịch sử trình duyệt; lựa chọn backup riêng, không tự đồng bộ nội dung duyệt web |
| `vl_web_saved_pages_v1` | `NativeShellOverlayHost.kt` | Bookmark do người dùng lưu; nên có chính sách backup riêng |
| `vl_mini_browser_custom_sources_v1` | `NativeShellOverlayHost.kt` | Nguồn tìm kiếm tùy chỉnh; dữ liệu cấu hình người dùng |
| `vl_web_desktop_mode_v1`, `vl_web_ad_block_enabled_v1`, `web_auto_translate_vi` | `NativeShellOverlayHost.kt` | Tùy chọn trình duyệt; có thể khôi phục dạng preference nếu muốn đồng bộ thiết bị |
| `vl_api_key_manager_v1` | `apiKeyManager.ts` | Chứa API key và trạng thái routing; **bí mật**, không đưa lên Drive dạng rõ |
| `vl_service_api_keys_v1` | `serviceKeys.ts` | Chứa API key dịch vụ; **bí mật**, không đưa lên Drive dạng rõ |
| `vl_local_backup_files` | `googleDriveSync.ts` | Chỉ là metadata/archive local; không đưa nguyên archive ngược vào Drive |

Các global auth/token keys được giữ ngoài namespace user-data và không nằm trong snapshot backup nghiệp vụ; đây là hành vi cần giữ. Không được đưa access token, Firebase token hoặc API secret vào backup JSON không mã hóa.

## 4. Phạm vi user UID trong Native legacy snapshot — kết luận đã xác minh

Các đoạn mã liên quan:
- `src/main.tsx`: gọi `installUserScopedStorage()` trước khi React render.
- `src/services/userDataScope.ts`: thay `Storage.getItem/setItem/removeItem/key`; `key()` bỏ prefix `__vl_user__<encodedUid>__` đối với UID đang hoạt động, còn khóa của UID khác giữ nguyên tên prefix.
- `src/services/googleAuth.ts`: `activateAccountScope(uid)` gọi `activateUserDataScope(uid)` trước `snapshotLegacyStorageToNative(uid)`.
- `src/services/nativeDataMigration.ts`: snapshot dùng `storage.key(index)` và `storage.getItem(key)`; với scope hiện hành, hai thao tác đã được ánh xạ đến namespace UID đang active.

Do đó:
1. Snapshot đọc được khóa logic thuộc tài khoản hiện tại sau khi scope được kích hoạt.
2. Khóa vật lý thuộc UID khác bắt đầu bằng `__vl_user__` được bỏ qua.
3. Global credentials/tokens/config bị loại khỏi snapshot theo danh sách `NEVER_COPY_KEYS` và prefix firebase.
4. Khi scope vừa đổi, `activateAccountScope()` chờ snapshot xong rồi mới reload; với scope đã tồn tại, snapshot chạy nền và không được chờ. Cần kiểm thử/gating để tránh Native Shell đọc dữ liệu phụ trước khi snapshot nền hoàn tất hoặc sau khi snapshot thất bại.
5. Cần test account A → logout → account B → logout → account A; đối chiếu không trộn dữ liệu và không phục hồi nhầm tài khoản.

## 5. Lỗi đã sửa trong lượt kiểm toán này

Trong `overwriteLocalDatabase(snapshot)`, backup có trường `classification` nhưng restore trước đó chưa ghi lại `vl_classification_config`. Bản vá bổ sung:

```ts
if (snapshot.classification) {
  localStorage.setItem('vl_classification_config', JSON.stringify(snapshot.classification));
}
```

Không đổi tên khóa, không đổi cấu trúc JSON, không thay API, không động tới API key hay dữ liệu khác. Trạng thái: **đã sửa mã; chờ CI/build và kiểm thử runtime round-trip**.

## 6. Bộ kiểm thử bắt buộc trước khi đánh dấu PASS

1. Tạo bản sao localStorage test với marker riêng ở mỗi trường trong bảng mục 2; chạy collect → serialize → parse → overwrite; kiểm tra marker trở lại đúng key, đặc biệt `vl_classification_config`.
2. Dùng backup cũ không có trường `classification`; bảo đảm restore không xóa custom config hiện tại ngoài dự định.
3. Dùng backup mới có classification rỗng/default và classification custom; kiểm tra loadClassificationConfig() đọc đúng giá trị sau restore.
4. Kiểm tra field optional/null: learnedHabits null, calendarReminders rỗng, settings thiếu; quyết định rõ giữ dữ liệu hiện tại hay xóa theo ngữ nghĩa restore.
5. Kiểm thử các khóa ở mục 3: mỗi loại phải có chính sách `BACKUP`, `DEVICE_ONLY`, `TRANSIENT`, hoặc `SECRET_REAUTH`.
6. Kiểm thử UID A/B ở mục 4; snapshot sai UID hoặc snapshot lỗi phải không ghi dữ liệu sang UID khác.
7. Chạy restore bằng Native Drive bridge và WebView fallback; so sánh payload cuối không mất trường.

## 7. Trạng thái

- Google Drive backup snapshot: đang có phạm vi chọn lọc, chưa bao phủ mọi user-data key.
- Classification restore: mã đã vá, CI/runtime chưa xác nhận.
- UID snapshot scoping: cơ chế ánh xạ đúng theo static source review; còn cần test runtime đổi tài khoản và race với snapshot nền.
- Tổng thể: **OPEN — chưa nghiệm thu**.


## 8. Bảo mật API keys — phát hiện bổ sung 25-12-2026

Nguồn đã đối chiếu:
- `src/services/apiKeyManager.ts`: `saveApiKeyManagerConfig()` ghi serialized API-key config vào `localStorage`, đồng thời gọi `Preferences.set()` và `bridge.saveSecureApiKeys()`.
- `initApiKeyManagerVault()` đọc native secure vault, nhưng sau khi đọc vẫn ghi dữ liệu khôi phục về localStorage và đôi khi Preferences.
- `src/services/serviceKeys.ts`: `saveServiceApiKeys()` ghi `vl_service_api_keys_v1` vào localStorage và Capacitor Preferences; các service keys khác Gemini chưa có call trực tiếp tới Native Keystore vault.
- `ViLuongBridgePlugin.saveSecureApiKeys()`: dùng AES/GCM/NoPadding với khóa AndroidKeyStore; tuy nhiên khi mã hóa phát sinh exception, code fallback ghi plaintext payload vào SharedPreferences và trả `saved=true, encrypted=false`.

**Đánh giá:** có lớp vault AES-GCM native, nhưng không thể kết luận API secrets được lưu an toàn chỉ vì có vault. Các bản sao trong localStorage/Preferences vẫn có thể tồn tại ở dạng plaintext; service API keys còn chưa được chuyển qua vault chuyên biệt. Nhánh fallback plaintext trong native vault làm giảm bảo đảm khi Keystore lỗi.

**Mức độ:** HIGH — cần xử lý trước khi kết luận bảo mật hoàn tất.

**Ràng buộc sửa:** chưa chỉnh `apiKeyManager.ts`, `serviceKeys.ts`, `capacitorBridge.ts` hay `ViLuongBridgePlugin.java` trong lúc Giai đoạn 3/5 có thể chạm settings/bridge. Bản vá cần được thực hiện trong một lượt có kiểm kê migration tương thích, không xóa key cũ trước khi xác nhận secure-vault save + read-back thành công.

**Tiêu chí đóng:**
1. Mọi provider/service key được ghi vào Android Keystore-backed encrypted vault trước khi xác nhận save thành công.
2. Không ghi plaintext API keys vào localStorage/Preferences hoặc backup Drive.
3. Nếu encryption/vault unavailable: báo lỗi rõ ràng, không fallback âm thầm về plaintext.
4. Hỗ trợ migrate key cũ từ localStorage/Preferences sang vault, read-back verify, sau đó mới xóa bản plaintext cũ.
5. Test app upgrade, đăng xuất/đăng nhập, restore backup, key rotation, Android Keystore unavailable/invalidated.
6. Logs không chứa key value; UI status chỉ hiển thị metadata/masked values.


## 9. Native Settings restore route — lỗi còn lại sau Compose confirmation

Tại HEAD 06f95a9:
1. `NativeAssistantSettingsScreens.kt` → `requestNativeBackupSnapshot()` đọc JSON từ WebView localStorage gồm `classification`; export sau đó thay Orders/Customers/Inventory bằng các hàng đọc trực tiếp từ Room.
2. Import có hộp xác nhận, dispatch `settings:restoreBackup` về App.tsx.
3. Handler `settings:restoreBackup` đọc Room hiện tại, sync ba bảng `orders/customers/inventory` vào Room với `replaceExisting=true`, gọi `handleApplyFullRestoreSnapshot(snapshot)`, rồi persist ba list vào localStorage.
4. `handleApplyFullRestoreSnapshot()` hiện không cập nhật `classification`/`vl_classification_config` và không phục hồi `clearedHabitKeys`. Vì vậy bản vá trong `overwriteLocalDatabase()` chỉ áp dụng GoogleLoginRestoreModal path, không áp dụng Native Settings path.
5. Handler giữ dữ liệu Room hiện có nếu một trong ba array business bị thiếu; đây là partial-restore behavior cần test rõ.

**Trạng thái:** OPEN — không sửa `App.tsx` vì Giai đoạn 3 đang sở hữu luồng Native Settings/backup. Cần bàn giao để phục hồi classification/cleared keys, chốt optional/null semantics và chỉ báo thành công sau khi mọi bước hoàn tất.

### Test bắt buộc
- Export Native Settings rồi import custom classification; kiểm tra `loadClassificationConfig()`.
- Export/import `clearedHabitKeys`; thói quen đã xóa không tự xuất hiện.
- Restore partial backup chỉ có một/two arrays; xác minh chính sách merge.
- Inject lỗi ở read Room/write Room/localStorage; UI không báo thành công giả.
- Test bản cũ không có classification/cleared keys và giá trị null/empty.


## 10. Android OS Auto Backup coverage — khác với Google Drive JSON

Nguồn: `SECURITY_BOUNDARY_AUDIT_2026-12-25.md`.

Android Manifest hiện đặt `android:allowBackup=true`; không khai báo `fullBackupContent` hoặc `dataExtractionRules`, và không có file rule trong `res/xml`. Auto Backup mặc định bao gồm SharedPreferences, database trong `getDatabasePath()` và external app files trong `getExternalFilesDir()`. Android system backup là đường backup riêng, không được coi như đã loại trừ API-key vault hoặc Native DB ZIP.

Đáng chú ý:
- `vl_secure_api_vault` SharedPreferences có fallback plaintext khi AES-GCM fail.
- Room có summary columns plaintext: order/customer name, phone, address, totals, inventory name/price/stock; JSON full payload được AES-GCM mã hóa.
- `NativeDatabaseBackupPlugin` ghi pre-Room DB ZIP vào external app files, một vùng Auto Backup mặc định bao gồm.
- Room payload dùng Android Keystore. Backup/restore ciphertext sang installation/device khác có thể không giải mã được nếu key alias gốc không còn; cần test restore có read-back decrypt verify.

Không thay đổi Manifest/rules/DB trong lượt này. Cần chốt chính sách cloud backup và device-transfer riêng, tránh backup trùng raw DB ZIP, và chỉ báo restore thành công sau kiểm tra decrypt.


## 12. Media pending-unlock data — transient and log coverage

ViLuongBridgePlugin.queueYouTubeUntilUnlock() stores the user's media query, video ID, fallback URL and timestamp in SharedPreferences vl_pending_media_unlock, and logs the complete query via Logcat. It is transient state, not a business record. It needs an expiry/clear policy, log redaction and exclusion from cloud Auto Backup unless the product owner decides otherwise. See SEC-LOG-01 in SECURITY_BOUNDARY_AUDIT_2026-12-25.md.
