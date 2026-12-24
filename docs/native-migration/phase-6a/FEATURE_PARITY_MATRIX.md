# Giai đoạn 6A — Ma trận đối chiếu tính năng Web và Native

- Repo: `tranviluong8800/1-update-`
- Nhánh: `fix/video-player`
- Ngày rà soát: 2026-12-25 (UTC+7)
- Mục tiêu: ghi nhận đường đi thực tế theo từng tab; không đánh dấu Native chỉ vì có service/plugin.

## Kết luận kiến trúc

`MainActivity` vẫn là launcher và kế thừa `BridgeActivity`. `NativeShellOverlayHost` gắn ComposeView lên content của MainActivity, giữ một Capacitor bridge và WebView hiện hữu. Đây là kiến trúc Native UI chạy song song với Capacitor, chưa phải APK thuần Native độc lập.

## Ma trận đối chiếu

| Tab/nhóm | Phần Native đã xác minh | Phần chưa Native hoặc chưa đủ bằng chứng | Trạng thái |
|---|---|---|---|
| Tổng quan | `OverviewScreen` đọc Room qua `NativeSalesRepository`; doanh thu, số đơn, khách, tồn kho, công nợ, 5 đơn gần nhất | React `TabOverview` còn thời tiết, nhật ký thông báo, xem/sửa/xóa đơn, kích hoạt trợ lý và luồng dashboard khác | PARTIAL |
| Đơn hàng | `NativeCreateOrderScreen` có tạo/sửa/xóa; repository cập nhật đơn/khách/kho trong Room transaction | Cần so sánh tất cả field React: địa chỉ, hình ảnh, bảo hành, nhiều khoản thanh toán, phí ship, lịch giao, chi tiết ngân hàng, file ảnh/video và lịch sử | PARTIAL |
| Khách hàng | `NativeCustomersScreen` thêm/sửa/xóa, tìm, bán thêm; Gọi (ACTION_DIAL), Zalo, geo map, mở system Contacts editor (ACTION_INSERT), hồ sơ chi tiết, lịch sử đơn theo customerId/phone/aliases, tổng mua/công nợ, thu nợ/sửa đơn từ hồ sơ, in A4 qua Android Print Manager; lịch giao/bảo hành mở Calendar INSERT; Google Contacts People API và Google Calendar direct sync dùng OAuth token/service hiện có, có xác nhận riêng trước khi PATCH sự kiện cũ | Geo map vẫn mở app ngoài, chưa có đầy đủ OSM/OSRM trong app; cần test OAuth hết hạn/thiếu scope, trùng contact, đồng bộ/confirm Calendar, print provider, resume sau system activity và thao tác HONOR. ACTION_INSERT không tự ghi ContactsProvider/Calendar Provider; Google Calendar direct sync đi qua HTTPS API đã allowlist | PARTIAL — expanded, CI #991 SUCCESS at af230a6; HONOR runtime pending |
| Kho hàng | `NativeInventoryScreen` có thêm/sửa/xóa và lọc danh mục cơ bản | React `TabInventory` có ảnh, nhiều ảnh, video, năm sản xuất, bảo hành, tình trạng, gắn máy vào đơn; phải kiểm tra đủ field và payload | PARTIAL |
| Trợ lý AI | Native services tồn tại: AudioCoordinator, AiForegroundService, recognition/voice interaction, bridge, floating bubble | Nhánh `VlMainTab.ASSISTANT` gọi về tab Assistant React; chưa có Compose assistant UI thay thế TabAssistant | WEB FALLBACK |
| Web | `NativeWebScreen` dùng Compose và `EmbeddedBrowserManager`, quản lý tab/URL/history/bookmark | Nội dung website vẫn chạy trong browser/WebView; không dùng nó làm bằng chứng cho các tab nghiệp vụ khác đã Native | NATIVE SHELL + WEB CONTENT |
| Đọc thông báo | `NativeNotificationScreen` có quyền Notification Listener, công tắc độc lập, thông báo gần đây và TTS replay | Nút cài đặt nâng cao quay về React; kiểm tra mark-read, quản lý app, lọc và chính sách nâng cao còn thiếu | PARTIAL + WEB FALLBACK |
| Lịch sử | `NativeHistoryScreen` đọc notification logs và proactive suggestions từ Room | Nút quản lý đầy đủ quay về React History; xóa, retention, replay, dismiss/defer chưa được chứng minh trên Native | PARTIAL + WEB FALLBACK |
| Cài đặt | Có item trong thanh điều hướng Native | `VlMainTab.SETTINGS` gọi `openMainAppTab("settings")`; chưa có Settings Compose thay thế TabSettings | WEB FALLBACK |
| Hóa đơn/in | Có native bridge/plugin/dịch vụ ngoại vi | Nút “Hóa đơn & máy in” từ Native Sales quay về Orders React; preview/template/export/PDF/Bluetooth/Wi-Fi chưa parity | WEB FALLBACK |
| Google Drive/khôi phục | Có `NativeGoogleDrivePlugin`, token Google Drive lưu mã hóa native | UI backup/restore vẫn ở React; snapshot Drive chỉ gồm trường chọn lọc. Xem `DATA_COVERAGE_AUDIT.md` | WEB UI + NATIVE TRANSPORT |
| Quick Settings/widgets | Manifest có tile/service và 5 widget provider; CI có bước kiểm tra 5 widgets | Cần test thao tác thực trên HONOR: add/remove/update/click/reboot; khai báo/CI không thay test thiết bị | DEVICE TEST REQUIRED |
| API keys | Có API-key manager và store dịch vụ ở frontend; token Drive có mã hóa native | Chưa chứng minh API secrets được lưu hoàn toàn trong Keystore, không xuất ra backup/log và có quy trình re-auth phù hợp | OPEN SECURITY AUDIT |

## Test tối thiểu trước nghiệm thu

### Sales — chỉ dùng DB bản sao
- Tạo đơn với khách mới/đã có/không gắn khách; các phương thức cọc và thanh toán còn lại.
- Sửa từng field, đổi khách/số điện thoại, đổi mặt hàng/số lượng, phí ship/người trả ship, COD, ngày giao.
- Xóa đơn: kiểm tra hoàn tồn kho, công nợ, thống kê khách.
- Thêm/sửa/xóa khách; đổi điện thoại; bán thêm từ khách.
- Thêm/sửa/xóa hàng kho; ảnh/video/giá/tồn kho/bảo hành/năm sản xuất/tình trạng.
- So sánh JSON payload đầy đủ trước/sau với React, không chỉ so sánh các cột summary.

### AI/notification/history
- Độc quyền microphone; chuyển WAKE → COMMAND; TTS trong khi nhạc phát; không chạy hai mic engine.
- Notification Reader chỉ đọc; Assistant Work mới xử lý gợi ý tạo đơn.
- Cấp/thu hồi Notification Listener; test thông báo ngân hàng/Zalo/Messenger, replay, mark-read, retention và clear history.
- Mở màn hình quản lý Web từ Native rồi Back: trở lại đúng tab, đúng state, không khởi tạo trùng service.

### Settings/Drive/invoice/browser/device
- Settings: API key, voice, backup schedule, permission wizard, printer, invoice template, shop location, maps, calendar.
- Drive: test Native transport và WebView fallback; field optional/null; không upload secret.
- Invoice/print: preview, PDF/JPG, Bluetooth/Wi-Fi, template, logo/chữ ký và tiếng Việt.
- Browser: tab restore, bookmark, custom source, file chooser, download, fullscreen và media lifecycle.
- HONOR: test tile/widget thực, assistant/notification tile phải độc lập.

## Điều kiện PASS

1. Mỗi thao tác React có Native tương ứng, hoặc xác định rõ đó là nội dung website/browser được giữ có chủ đích.
2. Dữ liệu đầu vào/đầu ra đầy đủ, không mất field, không đổi owner UID.
3. Back/resume/rotate/process death/reopen không làm mất trạng thái.
4. Có test result, commit SHA, thiết bị và Android API level.
5. Không gỡ đường lui, không xóa Web UI cũ trước khi nghiệm thu.

**Không dùng build xanh hoặc tên class Native để thay bằng chứng feature parity.** Tại HEAD được rà soát, repository chưa có test source tự động `src/test`, `androidTest`, `__tests__`, `*.test.*` hay `*.spec.*`. Workflow Release hiện vẫn build Web bundle và sync Capacitor; nó chứng minh pipeline hybrid build được, không chứng minh APK Native-only.


## 6. Bảo mật transport và Android Auto Backup

Static review tại HEAD `06f95a9` phát hiện:
- Global cleartext HTTP được cho phép bằng `usesCleartextTraffic=true` và `base-config cleartextTrafficPermitted=true`.
- `allowBackup=true`, thiếu `fullBackupContent`/`dataExtractionRules`; system Auto Backup có thể lấy SharedPreferences, Room DB và external app files.
- Native DB ZIP lưu trong external app files; Room có summary PII plaintext dù full JSON payload mã hóa.
- Room ciphertext dựa Android Keystore; backup file không tự bảo đảm key có thể portable sang máy mới.
Xem bằng chứng, mức độ và test bắt buộc trong `SECURITY_BOUNDARY_AUDIT_2026-12-25.md`.


## 7. Exported Intent security

`MainActivity` được export để nhận ACTION_ASSIST/ACTION_VOICE_COMMAND; code hiện lấy extra `vl_pending_voice_command` rồi đẩy vào AI assistant handler mà chưa thấy xác minh caller/default-assistant identity. Xem SEC-INTENT-01 trong `SECURITY_BOUNDARY_AUDIT_2026-12-25.md`; cần test companion APK, không thử trên tài khoản/dữ liệu thực.


## 8. Permission scope

- `contactsSms` alias gộp READ_CONTACTS/CALL_PHONE/SEND_SMS; cần tách just-in-time.
- CALL_PHONE được dùng với ACTION_CALL trực tiếp khi permission có sẵn; kết hợp SEC-INTENT-01 tạo rủi ro gọi điện qua lệnh ngoài không xác thực.
- Native `sendSms()` có direct SmsManager call nhưng chưa tìm thấy frontend call site trong các file TS đã kiểm tra; không kết luận đang được sử dụng.
- Các VoiceInteraction, Recognition, NotificationListener và Quick Settings services exported có bind permission; MainActivity là ngoại lệ cần xác thực nguồn lệnh.
Xem `PERMISSION_SCOPE_AUDIT_2026-12-25.md`.


## 9. Native customer contact actions — HEAD 89e973d

Commit 89e973dbd2e57de84f4b5f3661203c3a3693ce1e bổ sung:
- Gọi: mở system dialer bằng ACTION_DIAL; người dùng tự bấm Gọi.
- Zalo: mở URL zalo.me theo số điện thoại.
- Bản đồ: mở geo search theo địa chỉ.
- Lưu danh bạ: mở system contact editor bằng ACTION_INSERT; người dùng hoàn tất lưu trong UI hệ thống.
- Xóa khách tách thành nút riêng.

Đây là đường thao tác an toàn hơn direct call/direct contacts write từ màn hình khách hàng. Nó không đóng SEC-INTENT-01 vì external assistant intent vẫn có đường khác vào TabAssistant/bridge. Cần test quay lại app sau khi đóng system contact editor, số điện thoại thiếu/sai và không có app xử lý Zalo/Maps.


## 10. Widget provider registration check

Manifest hiện đăng ký năm widget provider: WeatherCalendar, SplitGlass, HeroCenter, UltraClear và Horizon. FlipClockWeatherWidgetProvider.java cùng XML metadata tồn tại nhưng không có receiver entry trong Manifest nên không phải widget độc lập có thể bind từ launcher tại HEAD 4d47150. Nếu sản phẩm muốn có FlipClock làm widget thứ sáu, cần quyết định và thêm đăng ký sau khi chủ sở hữu Giai đoạn 3/5 bàn giao; nếu không, đánh dấu class/resource này là legacy/orphan. Android yêu cầu provider subclass được đăng ký trong Manifest với APPWIDGET_UPDATE filter và provider metadata.
