# Giai đoạn 6A — Kiểm toán phạm vi quyền Android và side effects

- Repo: `tranviluong8800/1-update-`
- Branch: `fix/video-player`
- Source HEAD: `06f95a99a416232fe8f3f20737d027c79fe2e8ad`
- Audit-doc HEAD trước cập nhật: `28def21bb009a4942a743cfd7f7031e3a7580393`
- Ngày: 2026-12-25 (UTC+7)
- Audit gốc là static source review; thay đổi Manifest/Bridge phát sinh sau đó được ghi riêng trong các mục cập nhật có Guard/Release xác minh.

## 1. Ma trận quyền

| Quyền/nhóm | Bằng chứng sử dụng | Đánh giá |
|---|---|---|
| RECORD_AUDIO | AiForegroundService kiểm tra trước AudioRecord; ViLuongBridgePlugin request alias microphone; RecognitionService/AudioCoordinator sử dụng mic | Cần thiết cho voice assistant; phải kiểm tra grant/revoke, foreground/background và không chạy hai mic engine |
| POST_NOTIFICATIONS | Plugin request runtime API 33+; thông báo foreground/background | Hợp lý; test từ chối, revoke và notification channel |
| BIND_NOTIFICATION_LISTENER_SERVICE | NotificationReaderService khai báo permission binding; trạng thái listener đọc từ Settings.Secure | Protected service; user bật riêng trong Android settings |
| SYSTEM_ALERT_WINDOW | UI permission wizard mở trang overlay; used by floating bubble | Special access, nên giữ giải thích rõ và cho user bật/tắt |
| REQUEST_IGNORE_BATTERY_OPTIMIZATIONS | Bridge mở cài đặt battery optimization; Assistant service background | Special access; yêu cầu đúng nhu cầu nền, test HONOR và không báo granted giả |
| ACCESS_FINE/COARSE_LOCATION | Weather/Maps/location services; runtime request alias location | Cần runtime; chỉ yêu cầu khi user bật tính năng định vị |
| READ_CONTACTS | findBestContactPhone/lookup contacts | Cần khi tra cứu contact; phân biệt với việc user chọn một contact qua system picker |
| WRITE_CONTACTS | syncCustomerToPhoneContacts; alias contactsWrite | Cần khi user bật đồng bộ danh bạ |
| CALL_PHONE | Đã gỡ khỏi Manifest; mọi luồng gọi dùng ACTION_DIAL / system dialer | Không có native direct-call path; Android dialer giữ bước xác nhận cuộc gọi cuối |
| SEND_SMS | Đã gỡ khỏi Manifest; bridge sendSms tương thích cũ chuyển sang ACTION_SENDTO và trả composerOpened, không gửi trực tiếp | Người dùng phải tự bấm Gửi trong ứng dụng SMS; không còn SmsManager side effect |
| QUERY_ALL_PACKAGES | Đã gỡ khỏi Manifest; PackageManager list bị Android giới hạn theo MAIN/LAUNCHER và package allowlist; LauncherApps xử lý hồ sơ khả dụng | Không yêu cầu quyền toàn bộ; còn phải kiểm tra Android 11+/HONOR để xác nhận danh sách app, ngân hàng, notification monitor và hồ sơ kép |
| CAMERA | setFlashlight() dùng CameraManager và request alias camera | Dùng cho đèn pin; tên quyền Camera có thể làm user hiểu là app chụp ảnh, UI phải giải thích đúng chức năng |
| BLUETOOTH_CONNECT/SCAN | Bridge request runtime permission khi kết nối/quét máy in | Cần cho Bluetooth printer; test Android 12+ và khi revoke |
| READ_MEDIA_IMAGES / READ_EXTERNAL_STORAGE / WRITE_EXTERNAL_STORAGE | Manifest khai báo; Native Inventory picker sử dụng system document picker/URI grants cho ảnh/video ở flow mới | Cần audit các flow legacy còn phụ thuộc quyền rộng; không xóa trước khi kiểm tra React/print/export |
| FOREGROUND_SERVICE, FGS_MICROPHONE, FGS_MEDIA_PLAYBACK, WAKE_LOCK, RECEIVE_BOOT_COMPLETED | AiForegroundService, music playback, boot restoration | Cần cho background assistant/media và reboot recovery; test start/restart/OEM limits |
| INTERNET / ACCESS_NETWORK_STATE | Network/API/Drive/browser | Cần cho hybrid/web/API; kết hợp với SEC-HTTP-01 để buộc app-owned API dùng HTTPS |

## 2. Permission alias quá rộng

`ViLuongBridgePlugin` hiện khai báo:
- Alias tên legacy `contactsSms` chỉ yêu cầu `READ_CONTACTS`; không còn gom `CALL_PHONE` hoặc `SEND_SMS`.
- `contactsWrite` gồm `READ_CONTACTS`, `WRITE_CONTACTS`.

Hàm `isContactsAndSmsGrantedInternal()` hiện chỉ phản ánh READ_CONTACTS; trạng thái danh bạ không phụ thuộc quyền gọi điện hoặc SMS. Tên alias còn chữ Sms là tên tương thích cũ. `CALL_PHONE` và `SEND_SMS` đã gỡ khỏi Manifest; legacy sendSms chỉ mở ACTION_SENDTO, không còn SmsManager/direct send.

## 3. Cuộc gọi — luôn chuyển sang system dialer

`dialPhoneNumberInternal()` hiện luôn dùng `Intent.ACTION_DIAL`, không còn nhánh `ACTION_CALL` kể cả khi CALL_PHONE được cấp. Assistant chỉ gọi helper sau khi người dùng bấm nút xác nhận “Gọi ngay”; sau đó Android dialer vẫn yêu cầu người dùng xác nhận cuộc gọi lần cuối. Regression `nativeAssistantCallConfirmation.test.ts`, `nativePermissionScope.test.ts` và `nativeDialerConfirmationBoundary.test.ts` khóa hành vi này.

CALL_PHONE đã được gỡ sau khi xác minh phone helper luôn dùng ACTION_DIAL; không còn quyền tự khởi phát cuộc gọi. Luồng exported intent cũng đã có source mitigation: HMAC Keystore cho intent nội bộ, loại bỏ command text từ intent ngoài và kiểm tra default-assistant role; runtime companion APK/HONOR vẫn cần test.

## 4. SMS direct capability

Legacy Native `sendSms()` bridge hiện dùng `ACTION_SENDTO` giống luồng SMS composer chung; không gọi `SmsManager`, không yêu cầu `SEND_SMS` và trả `sent=false` / `composerOpened=true` để không báo đã gửi trước khi người dùng bấm Gửi. Không có frontend call site trực tiếp trong các file ứng dụng đã kiểm tra; TypeScript result type vẫn giữ tương thích và bổ sung trạng thái composer.

## 5. Permission-protected exported services

Các service exported quan trọng có manifest permission bảo vệ:
- ViLuongVoiceInteractionService + SessionService: `BIND_VOICE_INTERACTION`.
- ViLuongRecognitionService: `BIND_RECOGNITION_SERVICE`.
- NotificationReaderService: `BIND_NOTIFICATION_LISTENER_SERVICE`.
- QuickAssistantTileService + NotificationReaderTileService: `BIND_QUICK_SETTINGS_TILE`.

Đây là positive controls. Trái lại, MainActivity exported để nhận ASSIST/VOICE_COMMAND không có permission gate; xem SEC-INTENT-01.

## 6. Test matrix trước nghiệm thu

1. Từng quyền denied/allowed/revoked khi app chạy và khi nền.
2. Chỉ cấp READ_CONTACTS: kiểm tra luồng danh bạ; xác nhận ACTION_DIAL và ACTION_SENDTO vẫn mở bình thường mà không xin CALL_PHONE/SEND_SMS.
3. Voice command call khi app được default assistant và khi không được chọn; third-party explicit Intent phải bị chặn.
4. Notification Listener revoke; service rebind không giả báo enabled.
5. Bluetooth scan/connect permission trên Android 12+ và HONOR MagicOS.
6. SAF photo/video URI sau reboot/process death/backup restore; không dựa vào broad storage permission nếu chỉ cần URI grant.
7. Camera permission chỉ xin khi gọi flashlight/camera feature, không xin lúc startup.
8. Overlay/battery optimization prompt phải xuất hiện đúng lúc và có thể dùng app khi user từ chối.

## 7. Trạng thái

- Permission inventory: static audit completed.
- User-facing runtime verification: NOT TESTED.
- MainActivity exported voice command: source mitigation implemented (HMAC Keystore + strip untrusted extras + default-assistant gate); device runtime validation remains OPEN.
- ContactsSms alias scope: source narrowed to READ_CONTACTS only; runtime permission UX still OPEN.
- Direct SmsManager call path: SOURCE CLOSED — legacy bridge opens ACTION_SENDTO only; Android 11+/HONOR runtime composer behavior remains to be tested.
- Không sửa code để tránh xung đột Giai đoạn 3/5.


## 8. Cập nhật Native Customer screen tại HEAD 89e973d

Commit 89e973dbd2e57de84f4b5f3661203c3a3693ce1e thêm:
- Gọi dùng ACTION_DIAL: không yêu cầu CALL_PHONE và không tự khởi phát cuộc gọi từ màn hình Native Customers.
- Lưu danh bạ dùng ACTION_INSERT: mở system contact editor, người dùng xác nhận và hoàn tất lưu; helper này không tự ghi ContactsProvider.
- Zalo và bản đồ dùng ACTION_VIEW/URI.

Đây là cách giảm quyền cho luồng khách hàng Native. Không suy ra CALL_PHONE/SEND_SMS có thể bỏ khỏi toàn app: TabAssistant/Bridge vẫn có direct call capability ở các luồng khác. Test Native Customer Screen khi CALL_PHONE/WRITE_CONTACTS bị từ chối và xác minh state khi quay lại từ system activity.


## 9. Boot receiver boundary

`BootCompletedReceiver` is declared `android:exported="false"`; third-party APKs cannot explicitly address it. It handles standard boot/package-replaced actions and the OEM-specific QUICKBOOT_POWERON only when Android delivers them to the app. The earlier audit statement that this receiver was exported is stale and withdrawn. Remaining checks are HONOR/MagicOS delivery of QUICKBOOT_POWERON, boot-time foreground-service restrictions and notification-cache migration timing. `WidgetActionReceiver` is also exported=false.


## 9. Mở rộng thao tác Khách hàng Native sau HEAD 89e973d

- `NativeCustomersScreen` sử dụng Android `ACTION_DIAL` và `ACTION_INSERT` cho cuộc gọi/danh bạ; hệ thống thực hiện thao tác sau khi người dùng xác nhận.
- Lịch giao/bảo hành mở `CalendarContract.Events.CONTENT_URI` bằng `ACTION_INSERT`; không đọc hoặc ghi Calendar Provider trực tiếp, không yêu cầu `READ_CALENDAR`/`WRITE_CALENDAR` cho luồng này.
- In hồ sơ dùng Android Print Manager/PrintDocumentAdapter; không thêm quyền storage rộng.
- Google Contacts tái sử dụng People API HTTPS được allowlist ở Native Google request plugin và token Google đã lưu mã hóa; không gọi `ContactsContract` trực tiếp và không tạo bản ghi danh bạ từ app nếu người dùng chưa xác nhận.
- Còn cần kiểm thử trên HONOR: quay lại foreground sau khi mở system editor, thu hồi quyền/đăng xuất Google, People API lỗi 401/403, bản in và Calendar provider không có trên máy. Đây là kiểm thử runtime, CI build không thay thế.

## 10. Google Calendar direct API từ Native Customer — 25-12-2026

- Native `NativeCustomersScreen` dispatch action `customers:syncGoogleCalendar` với các đơn Room của khách; App.tsx cập nhật reminder bằng `upsertOrderCalendarReminders` và gọi `syncRemindersBatch`.
- HTTP requests đi qua Native Google request bridge/allowlist hiện có; OAuth scope `calendar.events` và token Android Keystore hiện có được tái sử dụng. Không thêm `READ_CALENDAR`/`WRITE_CALENDAR`, không đọc/ghi Calendar Provider.
- Chỉ đồng bộ khi có token hợp lệ; nếu thiếu/hết hạn, UI báo người dùng kết nối lại qua luồng Google hiện hữu trong Settings, không tự bật đăng nhập hoặc đổi tài khoản.
- Các event đã sync trước đó không tự PATCH: kết quả trả số lượng cần xác nhận, nút riêng gửi `allowPatchExisting=true` sau khi người dùng xác nhận.
- Run #991 tại commit `af230a6035e742963720308ada8a8bb42a4ae573` SUCCESS: web lint/type-check/build, Capacitor sync, widget checks, signed Release, V2 signature, certificate/package/version verification và artifact upload. Đây chỉ là CI evidence; cần test trên HONOR: scope Calendar có sẵn/thiếu, token hết hạn, event mới, event cũ cần PATCH và nhấn “Để sau”/xác nhận.


## 11. Thu hẹp package visibility — 26-12-2026

- Đã bỏ `QUERY_ALL_PACKAGES`; giữ intent query `MAIN/LAUNCHER` để phát hiện ứng dụng người dùng có thể mở, cùng các package query tường minh cho Zalo/Messenger, ứng dụng nhắn tin, media/maps, ngân hàng/e-wallet và dialer hệ thống.
- Native app inventory tiếp tục dùng `getInstalledApplications()` trên tập package Android cho phép nhìn thấy; các hồ sơ có thể truy cập tiếp tục được duyệt qua `LauncherApps`. Voice lookup dùng cùng tập nhìn thấy và chỉ mở app có launch intent.
- Guard mới kiểm tra Manifest không xin quyền tổng, launcher visibility query, package allowlist và hai luồng inventory/voice lookup.
- **Chưa đóng nghiệm thu runtime:** phải xác nhận trên Android 11+ và HONOR/MagicOS rằng app list, notification-monitor, default SMS/dialer và app clone/work profile hoạt động như trước. Không bật lại `QUERY_ALL_PACKAGES` để khắc phục thiếu package; chỉ bổ sung package query cụ thể sau khi xác minh tên package.


## 12. Loại bỏ quyền gọi điện/SMS trực tiếp — 26-12-2026

- Gỡ `CALL_PHONE` và `SEND_SMS` khỏi Manifest. Không có nhánh `ACTION_CALL` hoặc `SmsManager.sendTextMessage` trong native flow.
- `dialPhoneNumberInternal` giữ `ACTION_DIAL`; Assistant cần xác nhận trước khi mở dialer và Android dialer tiếp tục yêu cầu người dùng xác nhận lần cuối.
- Legacy bridge `sendSms` được giữ tương thích nhưng chỉ mở `ACTION_SENDTO`; kết quả trả `sent=false`, `composerOpened=true`. Việc mở composer không bị báo nhầm là gửi thành công.
- Regression `nativePermissionScope.test.ts` xác nhận không còn hai quyền, không còn direct SmsManager và giữ nguyên composer/dialer.
- Còn cần thử trên HONOR/MagicOS: mở dialer/SMS composer khi cả hai quyền đều không tồn tại trong Manifest, và xác nhận app không hiện permission prompt.


## 13. Đồng bộ lại trạng thái sau thu gọn quyền — 26-12-2026

- Các dòng cũ mô tả CALL_PHONE/SEND_SMS còn trong Manifest và SmsManager gửi trực tiếp đã được supersede: hai quyền đã gỡ; ACTION_DIAL/ACTION_SENDTO giữ xác nhận hệ thống.
- QUERY_ALL_PACKAGES cũng đã gỡ; còn kiểm tra khả năng nhìn thấy đúng app hỗ trợ trên Android 11+/HONOR và rà Play declaration nếu phát hành Google Play.
- Chỉ READ_CONTACTS/WRITE_CONTACTS còn cho tra cứu/tạo danh bạ; runtime permission UX, Google People consent/account switch/expiry và revocation vẫn OPEN.


## 14. Thu hẹp tiếp package visibility cho cuộc gọi — 26-12-2026

- Gỡ intent query `android.intent.action.CALL` khỏi Manifest vì mọi luồng gọi hiện dùng `ACTION_DIAL`; giữ intent query `DIAL` để Android chọn system dialer.
- Regression `nativePackageVisibilityScope.test.ts` tăng lên 28 assertions, xác nhận DIAL còn và CALL không còn.
